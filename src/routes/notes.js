'use strict';
const express = require('express');
const { query, withTx } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { bad, forbidden, notFound } = require('../errors');
const { audit } = require('../services/audit');
const { lireCsv } = require('../services/csv');
const { notesEnregistrees } = require('../metrics');

const router = express.Router();
const TYPES = ['cc', 'td', 'tp', 'exam', 'rattrapage'];
const SAISIE = ['admin', 'scolarite', 'enseignant'];

/**
 * Valide puis enregistre une liste de notes [{ etudiant_id, module_id, type, valeur, ligne? }].
 * valeur vide/null = suppression. Retourne { enregistrees, erreurs } ; dryRun = contrôle sans écrire.
 */
async function saveNotes(user, entries, { dryRun = false } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) throw bad('Aucune note à enregistrer');
  if (entries.length > 5000) throw bad('Trop de lignes (5000 maximum)');
  const modIds = [...new Set(entries.map((e) => Number(e.module_id)))].filter(Number.isInteger);
  const etuIds = [...new Set(entries.map((e) => Number(e.etudiant_id)))].filter(Number.isInteger);
  const mods = modIds.length ? await query('SELECT * FROM modules WHERE id IN (?)', [modIds]) : [];
  const etus = etuIds.length ? await query('SELECT id FROM etudiants WHERE id IN (?)', [etuIds]) : [];
  const modMap = new Map(mods.map((m) => [m.id, m]));
  const etuSet = new Set(etus.map((e) => e.id));

  const erreurs = [];
  const valides = [];
  entries.forEach((e, i) => {
    const ligne = e.ligne ?? i + 1;
    const err = (erreur) => erreurs.push({ ligne, erreur });
    const m = modMap.get(Number(e.module_id));
    if (!m) return err('module inconnu');
    if (user.role === 'enseignant' && m.enseignant_id !== user.id) return err(`le module ${m.code} ne vous est pas attribué`);
    if (m.verrouille) return err(`le module ${m.code} est verrouillé`);
    if (!TYPES.includes(e.type)) return err(`type de note invalide (${TYPES.join(', ')})`);
    if (e.type !== 'rattrapage' && !(m[`poids_${e.type}`] > 0)) return err(`la composante « ${e.type} » n'est pas utilisée par ${m.code}`);
    if (!etuSet.has(Number(e.etudiant_id))) return err('étudiant inconnu');
    let valeur = null;
    if (e.valeur !== null && e.valeur !== undefined && String(e.valeur).trim() !== '') {
      valeur = Number(String(e.valeur).replace(',', '.'));
      if (!Number.isFinite(valeur) || valeur < 0 || valeur > 20) return err('la note doit être comprise entre 0 et 20');
      valeur = Math.round(valeur * 100) / 100;
    }
    valides.push({ etudiant_id: Number(e.etudiant_id), module_id: m.id, type: e.type, valeur });
  });
  if (dryRun || valides.length === 0) return { enregistrees: 0, valides: valides.length, erreurs };

  const existantes = await query('SELECT etudiant_id, module_id, type, valeur FROM notes WHERE module_id IN (?)', [
    [...new Set(valides.map((v) => v.module_id))],
  ]);
  const avant = new Map(existantes.map((n) => [`${n.etudiant_id}|${n.module_id}|${n.type}`, n.valeur]));
  const modifications = valides.filter((v) => (avant.get(`${v.etudiant_id}|${v.module_id}|${v.type}`) ?? null) !== v.valeur);

  await withTx(async (conn) => {
    for (const v of modifications) {
      if (v.valeur === null) {
        await conn.query('DELETE FROM notes WHERE etudiant_id = ? AND module_id = ? AND type = ?', [v.etudiant_id, v.module_id, v.type]);
      } else {
        await conn.query(
          `INSERT INTO notes (etudiant_id, module_id, type, valeur, auteur_id) VALUES (?,?,?,?,?)
           ON DUPLICATE KEY UPDATE valeur = VALUES(valeur), auteur_id = VALUES(auteur_id)`,
          [v.etudiant_id, v.module_id, v.type, v.valeur, user.id]
        );
      }
    }
  });
  notesEnregistrees.inc(modifications.length);
  const parModule = {};
  for (const v of modifications) {
    (parModule[v.module_id] ||= []).push({
      etudiant: v.etudiant_id, type: v.type, avant: avant.get(`${v.etudiant_id}|${v.module_id}|${v.type}`) ?? null, apres: v.valeur,
    });
  }
  for (const [moduleId, changes] of Object.entries(parModule)) {
    await audit(user, 'saisie_notes', 'modules', Number(moduleId), { modifications: changes.slice(0, 200), total: changes.length });
  }
  return { enregistrees: modifications.length, valides: valides.length, erreurs };
}

async function moduleAccessible(user, id) {
  const [m] = await query(
    `SELECT m.*, u.code AS ue_code, s.id AS semestre_id, s.filiere_id, s.niveau, s.numero, s.annee, s.publie
     FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id WHERE m.id = ?`,
    [id]
  );
  if (!m) throw notFound('Module introuvable');
  if (user.role === 'enseignant' && m.enseignant_id !== user.id) throw forbidden('Ce module ne vous est pas attribué');
  return m;
}

/** Modules sur lesquels l'utilisateur peut intervenir (ses modules s'il est enseignant). */
router.get('/mes-modules', requireRole(...ROLES.PERSONNEL), async (req, res) => {
  const enseignant = req.user.role === 'enseignant';
  res.json(await query(
    `SELECT m.id, m.code, m.nom, m.verrouille, m.poids_cc, m.poids_td, m.poids_tp, m.poids_exam,
            s.id AS semestre_id, s.niveau, s.numero, s.annee, s.publie, f.code AS filiere_code
     FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id JOIN filieres f ON f.id = s.filiere_id
     ${enseignant ? 'WHERE m.enseignant_id = ?' : ''} ORDER BY s.annee DESC, s.numero, m.code`,
    enseignant ? [req.user.id] : []
  ));
});

/** Grille de saisie d'un module : étudiants du niveau + notes existantes. */
router.get('/notes', requireRole(...ROLES.PERSONNEL), async (req, res) => {
  const m = await moduleAccessible(req.user, req.query.module_id);
  const etudiants = await query(
    'SELECT id, matricule, nom, prenom, groupe FROM etudiants WHERE filiere_id = ? AND niveau = ? ORDER BY nom, prenom',
    [m.filiere_id, m.niveau]
  );
  const notes = await query('SELECT etudiant_id, type, valeur FROM notes WHERE module_id = ?', [m.id]);
  for (const e of etudiants) {
    e.notes = {};
    for (const n of notes) if (n.etudiant_id === e.id) e.notes[n.type] = n.valeur;
  }
  const composantes = ['cc', 'td', 'tp', 'exam'].filter((c) => m[`poids_${c}`] > 0).concat('rattrapage');
  res.json({ module: m, composantes, etudiants });
});

router.put('/notes', requireRole(...SAISIE), async (req, res) => {
  const { module_id, notes } = req.body || {};
  await moduleAccessible(req.user, module_id);
  const r = await saveNotes(req.user, (notes || []).map((n) => ({ ...n, module_id })));
  res.status(r.enregistrees === 0 && r.erreurs.length ? 422 : 200).json(r);
});

/** Import CSV : matricule, module (code), type, valeur. ?apercu=1 = contrôle sans enregistrer. */
router.post('/notes/import', requireRole(...SAISIE), async (req, res) => {
  const rows = lireCsv(req.body, ['matricule', 'module', 'type', 'valeur']);
  const etus = new Map((await query('SELECT id, matricule FROM etudiants')).map((e) => [e.matricule, e.id]));
  const mods = new Map((await query('SELECT id, code FROM modules')).map((m) => [m.code.toLowerCase(), m.id]));
  const erreurs = [];
  const entries = [];
  rows.forEach((r, i) => {
    const ligne = i + 2;
    if (!etus.has(r.matricule)) return erreurs.push({ ligne, erreur: `matricule « ${r.matricule} » inconnu` });
    if (!mods.has(r.module.toLowerCase())) return erreurs.push({ ligne, erreur: `module « ${r.module} » inconnu` });
    entries.push({ ligne, etudiant_id: etus.get(r.matricule), module_id: mods.get(r.module.toLowerCase()), type: r.type.toLowerCase(), valeur: r.valeur });
  });
  const r = entries.length ? await saveNotes(req.user, entries, { dryRun: req.query.apercu === '1' }) : { enregistrees: 0, valides: 0, erreurs: [] };
  res.json({ apercu: req.query.apercu === '1', enregistrees: r.enregistrees, valides: r.valides, erreurs: [...erreurs, ...r.erreurs].sort((a, b) => a.ligne - b.ligne) });
});

module.exports = router;

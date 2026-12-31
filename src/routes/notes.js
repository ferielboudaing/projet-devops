'use strict';
const express = require('express');
const ExcelJS = require('exceljs');
const { query, withTx } = require('../db');
const { can } = require('../middleware/auth');
const { HttpError, bad } = require('../errors');
const { audit } = require('../services/audit');
const { lireTableau } = require('../services/csv');
const { chargerModule } = require('../services/perimetre');
const { chargerSemestre, notesParEtudiant, dispensesParAnnee } = require('../services/resultats');
const engine = require('../engine/calcul');
const { notesEnregistrees } = require('../metrics');

const router = express.Router();

/**
 * Grille d'un module : étudiants (filtrables par groupe), notes, moyenne et convocation au rattrapage.
 * session = 'rattrapage' : seulement les étudiants convoqués.
 */
async function grille(user, moduleId, { groupe, session } = {}) {
  const m = await chargerModule(user, moduleId);
  const { sem, ues } = await chargerSemestre(m.semestre_id);
  const notes = await notesParEtudiant(m.semestre_id);
  let etudiants = await query(
    `SELECT id, matricule, nom, prenom, groupe FROM etudiants
     WHERE filiere_id = ? AND niveau = ? AND (? IS NULL OR groupe = ?) ORDER BY nom, prenom`,
    [m.filiere_id, m.niveau, groupe || null, groupe || null]);
  const dispenses = await dispensesParAnnee(sem);
  for (const e of etudiants) {
    const toutes = notes[e.id] || {};
    e.notes = toutes[m.id] || {};
    e.moyenne = engine.calculerSemestre(sem, ues, toutes).ues.flatMap((u) => u.modules).find((x) => x.id === m.id).moyenne;
    e.convoque = !dispenses.has(e.id) && engine.modulesRattrapage(sem, ues, toutes).includes(m.id);
  }
  if (session === 'rattrapage') etudiants = etudiants.filter((e) => e.convoque);
  const composantes = session === 'rattrapage' ? ['rattrapage'] : ['cc', 'td', 'tp', 'exam'].filter((c) => m[`poids_${c}`] > 0);
  return { module: m, composantes, etudiants, stats: engine.statistiques(etudiants.map((e) => e.moyenne), m.seuil) };
}

/** Contrôle une liste [{ etudiant_id, type, valeur, ligne? }] ; valeur vide = suppression. */
async function controler(user, moduleId, entrees) {
  if (!Array.isArray(entrees) || entrees.length === 0) throw bad('Aucune note à enregistrer');
  if (entrees.length > 5000) throw bad('Trop de lignes (5000 maximum)');
  const g = await grille(user, moduleId);
  const m = g.module;
  if (m.verrouille) throw new HttpError(409, `Le module ${m.code} est verrouillé : demandez le déverrouillage à la scolarité`);
  const etudiants = new Map(g.etudiants.map((e) => [e.id, e]));
  const erreurs = [];
  const valides = [];
  entrees.forEach((n, i) => {
    const err = (erreur) => erreurs.push({ ligne: n.ligne ?? i + 1, erreur });
    const e = etudiants.get(Number(n.etudiant_id));
    if (!e) return err('étudiant non inscrit à ce module');
    if (n.type === 'rattrapage') {
      if (!e.convoque && e.notes.rattrapage == null) return err(`${e.matricule} n’est pas convoqué au rattrapage`);
    } else if (!(m[`poids_${n.type}`] > 0)) {
      return err(`la composante « ${n.type} » n’est pas utilisée par ${m.code}`);
    }
    let valeur = null;
    const brut = String(n.valeur ?? '').trim().replace(',', '.');
    if (brut !== '') {
      valeur = Number(brut);
      if (!/^\d+(\.\d+)?$/.test(brut) || valeur > 20) return err(`${n.type} : la note doit être comprise entre 0 et 20`);
      valeur = engine.arrondi(valeur);
    }
    valides.push({ etudiant_id: e.id, type: n.type, valeur, avant: e.notes[n.type] ?? null });
  });
  return { module: m, erreurs, valides };
}

async function enregistrer(user, moduleId, valides) {
  const modifs = valides.filter((v) => v.avant !== v.valeur);
  await withTx(async (c) => {
    for (const v of modifs) {
      if (v.valeur === null) {
        await c.query('DELETE FROM notes WHERE etudiant_id = ? AND module_id = ? AND type = ?', [v.etudiant_id, moduleId, v.type]);
      } else {
        await c.query(
          `INSERT INTO notes (etudiant_id, module_id, type, valeur, auteur_id) VALUES (?,?,?,?,?)
           ON DUPLICATE KEY UPDATE valeur = VALUES(valeur), auteur_id = VALUES(auteur_id)`,
          [v.etudiant_id, moduleId, v.type, v.valeur, user.id]);
      }
    }
  });
  if (modifs.length) {
    notesEnregistrees.inc(modifs.length);
    await audit(user, 'saisie_notes', 'modules', moduleId, {
      total: modifs.length,
      modifications: modifs.slice(0, 200).map((v) => ({ etudiant: v.etudiant_id, type: v.type, avant: v.avant, apres: v.valeur })),
    });
  }
  return modifs.length;
}

router.get('/notes', can('notes.voir'), async (req, res) => res.json(await grille(req.user, req.query.module_id, req.query)));

router.put('/notes', can('notes.saisir'), async (req, res) => {
  const { module_id, notes } = req.body || {};
  const r = await controler(req.user, module_id, notes);
  const enregistrees = await enregistrer(req.user, r.module.id, r.valides);
  res.status(!r.valides.length && r.erreurs.length ? 422 : 200).json({ enregistrees, erreurs: r.erreurs });
});

/** Modèle Excel prérempli : une ligne par étudiant, une colonne par composante. */
router.get('/notes/modele', can('notes.saisir'), async (req, res) => {
  const g = await grille(req.user, req.query.module_id, req.query);
  const classeur = new ExcelJS.Workbook();
  const feuille = classeur.addWorksheet('Notes');
  feuille.columns = ['matricule', 'nom', 'prenom', 'groupe', ...g.composantes].map((c) => ({ header: c, key: c, width: 16 }));
  for (const e of g.etudiants) feuille.addRow({ ...e, ...e.notes });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="notes-${g.module.code}.xlsx"`);
  res.send(Buffer.from(await classeur.xlsx.writeBuffer()));
});

/**
 * Import Excel/CSV. ?apercu=1 contrôle sans écrire. Rien n'est enregistré s'il reste une erreur
 * (note manquante, négative, supérieure à 20, matricule inconnu ou en double).
 */
router.post('/notes/import', can('notes.saisir'), async (req, res) => {
  const { module_id, session } = req.query;
  const g = await grille(req.user, module_id, { session });
  const rows = await lireTableau(req.body, ['matricule', ...g.composantes]);
  const parMatricule = new Map(g.etudiants.map((e) => [e.matricule, e.id]));
  const vus = new Set();
  const erreurs = [];
  const entrees = [];
  for (const r of rows) {
    const err = (erreur) => erreurs.push({ ligne: r.ligne, erreur });
    const id = parMatricule.get(r.matricule);
    if (!id) { err(`matricule « ${r.matricule} » inconnu ou non concerné`); continue; }
    if (vus.has(id)) { err(`matricule « ${r.matricule} » en double`); continue; }
    vus.add(id);
    for (const type of g.composantes) {
      if (String(r[type] ?? '').trim() === '') err(`${type} : note manquante`);
      else entrees.push({ ligne: r.ligne, etudiant_id: id, type, valeur: r[type] });
    }
  }
  const c = entrees.length ? await controler(req.user, module_id, entrees) : { erreurs: [], valides: [] };
  const toutes = [...erreurs, ...c.erreurs].sort((a, b) => a.ligne - b.ligne);
  const apercu = req.query.apercu === '1';
  const enregistrees = !apercu && !toutes.length ? await enregistrer(req.user, g.module.id, c.valides) : 0;
  res.status(!apercu && toutes.length ? 422 : 200).json({ apercu, valides: c.valides.length, enregistrees, erreurs: toutes });
});

module.exports = router;

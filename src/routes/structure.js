'use strict';
const express = require('express');
const { query, withTx } = require('../db');
const { can } = require('../middleware/auth');
const { parse, check } = require('../validate');
const { HttpError, bad, notFound } = require('../errors');
const { audit } = require('../services/audit');
const { porteeNiveau, niveauxDe, verifierNiveau, chargerModule, listerModules } = require('../services/perimetre');

const router = express.Router();
const NIVEAUX = { L1: [1, 2], L2: [3, 4], L3: [5, 6], M1: [1, 2], M2: [3, 4] };
const FILIERE = { code: 'code', nom: 'str' };
const REGLES = { seuil: 'num?', compensation: 'bool?', rattrapage_mode: 'enum:remplace|max?' };
const UE = { code: 'code', nom: 'str' };
const MODULE = { code: 'code', nom: 'str', coefficient: 'num', credits: 'int', poids_cc: 'num?', poids_td: 'num?', poids_tp: 'num?', poids_exam: 'num' };

const publie = () => new HttpError(409, 'Semestre publié : il doit être dépublié avant de modifier sa structure');

async function supprimer(req, res, table) {
  const r = await query(`DELETE FROM ${table} WHERE id = ?`, [req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'suppression', table, Number(req.params.id));
  res.status(204).end();
}

/* ---------- Filières ---------- */
router.get('/filieres', can('stats.voir'), async (req, res) => {
  const p = req.user.role === 'enseignant'
    ? { sql: 'f.id IN (SELECT s.filiere_id FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id WHERE m.enseignant_id = ?)', params: [req.user.id] }
    : req.user.role === 'responsable'
      ? { sql: 'f.id IN (SELECT filiere_id FROM responsables_niveau WHERE user_id = ?)', params: [req.user.id] }
      : { sql: '1 = 1', params: [] };
  const filieres = await query(`SELECT f.* FROM filieres f WHERE ${p.sql} ORDER BY f.code`, p.params);
  const responsables = await query(
    `SELECT r.filiere_id, r.niveau, r.user_id, CONCAT(u.prenom, ' ', u.nom) AS nom
     FROM responsables_niveau r JOIN users u ON u.id = r.user_id ORDER BY r.niveau`);
  res.json(filieres.map((f) => ({ ...f, responsables: responsables.filter((r) => r.filiere_id === f.id) })));
});

router.post('/filieres', can('filieres.gerer'), async (req, res) => {
  const d = parse(req.body, FILIERE);
  const r = await query('INSERT INTO filieres SET ?', [d]);
  await audit(req.user, 'creation', 'filieres', r.insertId, d);
  res.status(201).json({ id: r.insertId, ...d });
});

router.put('/filieres/:id', can('filieres.gerer'), async (req, res) => {
  const d = parse(req.body, FILIERE, { partial: true });
  if (!Object.keys(d).length) throw bad('Aucun champ à modifier');
  const r = await query('UPDATE filieres SET ? WHERE id = ?', [d, req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'modification', 'filieres', Number(req.params.id), d);
  res.json({ id: Number(req.params.id), ...d });
});
router.delete('/filieres/:id', can('filieres.gerer'), (req, res) => supprimer(req, res, 'filieres'));

/* ---------- Affectations (administrateur) ---------- */
async function affecter(req, res, { table, colonne, role }) {
  const uid = check(colonne, 'int?', req.body?.[colonne]);
  if (uid) {
    const [u] = await query('SELECT id FROM users WHERE id = ? AND role = ? AND actif = 1', [uid, role]);
    if (!u) throw bad(`Choisissez un compte actif de rôle « ${role} »`);
  }
  const r = await query(`UPDATE ${table} SET ${colonne} = ? WHERE id = ?`, [uid, req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'affectation', table, Number(req.params.id), { [colonne]: uid });
  res.json({ id: Number(req.params.id), [colonne]: uid });
}
/** Un responsable par niveau d'une filière (valeur vide = retirer). */
router.put('/filieres/:id/niveaux/:niveau/responsable', can('affectations.gerer'), async (req, res) => {
  const niveau = check('niveau', `enum:${Object.keys(NIVEAUX).join('|')}`, req.params.niveau);
  const uid = check('responsable_id', 'int?', req.body?.responsable_id);
  const [f] = await query('SELECT id FROM filieres WHERE id = ?', [req.params.id]);
  if (!f) throw notFound('Filière introuvable');
  if (uid) {
    const [u] = await query("SELECT id FROM users WHERE id = ? AND role = 'responsable' AND actif = 1", [uid]);
    if (!u) throw bad('Choisissez un compte actif de rôle « responsable »');
    await query('REPLACE INTO responsables_niveau SET ?', [{ filiere_id: f.id, niveau, user_id: uid }]);
  } else {
    await query('DELETE FROM responsables_niveau WHERE filiere_id = ? AND niveau = ?', [f.id, niveau]);
  }
  await audit(req.user, 'affectation', 'filieres', f.id, { niveau, responsable_id: uid });
  res.json({ filiere_id: f.id, niveau, responsable_id: uid });
});
router.put('/modules/:id/enseignant', can('affectations.gerer'), (req, res) =>
  affecter(req, res, { table: 'modules', colonne: 'enseignant_id', role: 'enseignant' }));
/** Comptes pouvant être affectés (sans données sensibles). */
router.get('/affectables', can('affectations.gerer'), async (_req, res) => {
  res.json(await query("SELECT id, nom, prenom, role FROM users WHERE actif = 1 AND role IN ('responsable','enseignant') ORDER BY nom"));
});

/* ---------- Niveaux et semestres (administrateur) ---------- */
router.get('/semestres', can('stats.voir'), async (req, res) => {
  const p = req.user.role === 'enseignant'
    ? { sql: 's.id IN (SELECT u.semestre_id FROM modules m JOIN ues u ON u.id = m.ue_id WHERE m.enseignant_id = ?)', params: [req.user.id] }
    : porteeNiveau(req.user, 's.filiere_id', 's.niveau');
  res.json(await query(
    `SELECT s.*, f.code AS filiere_code FROM semestres s JOIN filieres f ON f.id = s.filiere_id
     WHERE ${p.sql} ORDER BY s.annee DESC, f.code, s.niveau, s.numero`, p.params));
});

/** Ouvre un niveau pour une année : crée toujours ses DEUX semestres ; la base interdit les doublons. */
router.post('/filieres/:id/niveaux', can('filieres.gerer'), async (req, res) => {
  const d = parse(req.body, { niveau: `enum:${Object.keys(NIVEAUX).join('|')}`, annee: 'annee', ...REGLES });
  const [f] = await query('SELECT id FROM filieres WHERE id = ?', [req.params.id]);
  if (!f) throw notFound('Filière introuvable');
  if (d.seuil != null && d.seuil > 20) throw bad('Le seuil doit être compris entre 0 et 20');
  const regles = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null));
  const [deja] = await query('SELECT id FROM semestres WHERE filiere_id = ? AND niveau = ? AND annee = ?', [req.params.id, d.niveau, d.annee]);
  if (deja) throw new HttpError(409, `Le niveau ${d.niveau} existe déjà pour ${d.annee} dans cette filière`);
  await withTx(async (c) => {
    for (const numero of NIVEAUX[d.niveau]) await c.query('INSERT INTO semestres SET ?', [{ ...regles, filiere_id: Number(req.params.id), numero }]);
  });
  await audit(req.user, 'creation', 'niveaux', Number(req.params.id), d);
  res.status(201).json({ filiere_id: Number(req.params.id), semestres: NIVEAUX[d.niveau] });
});

router.put('/semestres/:id', can('filieres.gerer'), async (req, res) => {
  const [s] = await query('SELECT publie FROM semestres WHERE id = ?', [req.params.id]);
  if (!s) throw notFound();
  if (s.publie) throw publie();
  const d = parse(req.body, REGLES, { partial: true });
  if (d.seuil > 20) throw bad('Le seuil doit être compris entre 0 et 20');
  if (!Object.keys(d).length) throw bad('Aucun champ à modifier');
  await query('UPDATE semestres SET ? WHERE id = ?', [d, req.params.id]);
  await audit(req.user, 'modification', 'semestres', Number(req.params.id), d);
  res.json({ id: Number(req.params.id), ...d });
});

router.delete('/semestres/:id', can('filieres.gerer'), async (req, res) => {
  const [s] = await query('SELECT publie FROM semestres WHERE id = ?', [req.params.id]);
  if (s?.publie) throw publie();
  await supprimer(req, res, 'semestres');
});

/* ---------- UE et modules (administrateur, responsable de la filière) ---------- */
/** Vérifie le périmètre et l'état du semestre qui contient l'élément. */
async function verifierSemestre(user, semestreId) {
  const [s] = await query('SELECT filiere_id, niveau, publie FROM semestres WHERE id = ?', [semestreId]);
  if (!s) throw notFound('Semestre introuvable');
  await verifierNiveau(user, s.filiere_id, s.niveau);
  if (s.publie) throw publie();
}
async function chargerUe(user, id) {
  const [u] = await query('SELECT * FROM ues WHERE id = ?', [id]);
  if (!u) throw notFound('UE introuvable');
  await verifierSemestre(user, u.semestre_id);
  return u;
}
async function moduleModifiable(user, id) {
  const m = await chargerModule(user, id);
  if (m.publie) throw publie();
  if (m.valide || m.verrouille) throw new HttpError(409, 'Module verrouillé ou validé : la scolarité doit d’abord le déverrouiller');
  return m;
}
function verifierPoids(m) {
  if (Number(m.poids_cc) > 0) throw bad('Le CC ne se saisit pas : il est calculé à partir du TD et du TP (indiquez poids_td et poids_tp)');
  if (m.poids_td > 0 && m.poids_tp > 0 && Number(m.poids_td) !== Number(m.poids_tp)) {
    throw bad('CC = (TD + TP) / 2 : le TD et le TP doivent avoir le même poids');
  }
  const poids = ['cc', 'td', 'tp', 'exam'].map((c) => Number(m[`poids_${c}`] || 0));
  if (Math.abs(poids.reduce((a, b) => a + b, 0) - 100) > 0.001) throw bad('La somme des pondérations (TD + TP + examen) doit valoir 100 %');
  if (!(poids[3] > 0)) throw bad('Chaque module doit avoir un examen (poids > 0)');
  if (!(m.coefficient > 0) || !(m.credits > 0) || m.credits > 30) throw bad('Coefficient positif et crédits entre 1 et 30 attendus');
}
const sansNull = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? 0]));

router.get('/structure', can('structure.voir'), async (req, res) => {
  const id = Number(req.query.filiere_id);
  let semestres = await query('SELECT * FROM semestres WHERE filiere_id = ? ORDER BY annee DESC, niveau, numero', [id]);
  if (req.user.role === 'responsable') {
    const miens = await niveauxDe(req.user, id);
    if (!miens.length) throw new HttpError(403, 'Cette filière n’est pas sous votre responsabilité');
    semestres = semestres.filter((s) => miens.includes(s.niveau));
  }
  const ues = await query('SELECT u.* FROM ues u JOIN semestres s ON s.id = u.semestre_id WHERE s.filiere_id = ? ORDER BY u.id', [id]);
  const modules = (await listerModules(req.user)).filter((m) => m.filiere_id === id);
  for (const u of ues) u.modules = modules.filter((m) => m.ue_id === u.id);
  for (const s of semestres) s.ues = ues.filter((u) => u.semestre_id === s.id);
  res.json(semestres);
});

router.post('/ues', can('modules.gerer'), async (req, res) => {
  const d = parse(req.body, { semestre_id: 'int', ...UE });
  await verifierSemestre(req.user, d.semestre_id);
  const r = await query('INSERT INTO ues SET ?', [d]);
  await audit(req.user, 'creation', 'ues', r.insertId, d);
  res.status(201).json({ id: r.insertId, ...d });
});
router.put('/ues/:id', can('modules.gerer'), async (req, res) => {
  await chargerUe(req.user, req.params.id);
  const d = parse(req.body, UE, { partial: true });
  if (!Object.keys(d).length) throw bad('Aucun champ à modifier');
  await query('UPDATE ues SET ? WHERE id = ?', [d, req.params.id]);
  await audit(req.user, 'modification', 'ues', Number(req.params.id), d);
  res.json({ id: Number(req.params.id), ...d });
});
router.delete('/ues/:id', can('modules.gerer'), async (req, res) => {
  await chargerUe(req.user, req.params.id);
  await supprimer(req, res, 'ues');
});

router.get('/modules', can('stats.voir'), async (req, res) => res.json(await listerModules(req.user)));

router.post('/modules', can('modules.gerer'), async (req, res) => {
  const { ue_id, ...d } = parse(req.body, { ue_id: 'int', ...MODULE });
  await chargerUe(req.user, ue_id);
  const donnees = { ue_id, ...sansNull(d) };
  verifierPoids(donnees);
  const r = await query('INSERT INTO modules SET ?', [donnees]);
  await audit(req.user, 'creation', 'modules', r.insertId, donnees);
  res.status(201).json({ id: r.insertId, ...donnees });
});
router.put('/modules/:id', can('modules.gerer'), async (req, res) => {
  const m = await moduleModifiable(req.user, req.params.id);
  const d = sansNull(parse(req.body, MODULE, { partial: true }));
  if (!Object.keys(d).length) throw bad('Aucun champ à modifier');
  verifierPoids({ ...m, ...d });
  await query('UPDATE modules SET ? WHERE id = ?', [d, m.id]);
  await audit(req.user, 'modification', 'modules', m.id, d);
  res.json({ id: m.id, ...d });
});
router.delete('/modules/:id', can('modules.gerer'), async (req, res) => {
  await moduleModifiable(req.user, req.params.id);
  await supprimer(req, res, 'modules');
});

/* ---------- Cycle de vie : saisie, validation, publication ---------- */
/** Scolarité : verrouille ou déverrouille (motif obligatoire ; la validation est alors annulée). */
async function verrou(req, res, table, condition) {
  const verrouille = check('verrouille', 'bool', req.body?.verrouille);
  const motif = verrouille ? null : check('motif', 'str', req.body?.motif);
  const [cible] = await query(`SELECT id FROM ${table} WHERE id = ?`, [req.params.id]);
  if (!cible) throw notFound();
  await query(
    `UPDATE modules m JOIN ues u ON u.id = m.ue_id SET m.verrouille = ?${verrouille ? '' : ', m.valide = 0'} WHERE ${condition} = ?`,
    [verrouille, req.params.id]);
  await audit(req.user, verrouille ? 'verrouillage' : 'deverrouillage', table, cible.id, { motif });
  res.json({ id: cible.id, verrouille });
}
router.post('/modules/:id/verrou', can('notes.verrouiller'), (req, res) => verrou(req, res, 'modules', 'm.id'));
router.post('/semestres/:id/verrou', can('notes.verrouiller'), (req, res) => verrou(req, res, 'semestres', 'u.semestre_id'));

/** Responsable : valide un module de ses filières, uniquement si toutes les notes sont saisies. */
router.post('/modules/:id/validation', can('notes.valider'), async (req, res) => {
  const m = await chargerModule(req.user, req.params.id);
  const composantes = ['cc', 'td', 'tp', 'exam'].filter((c) => m[`poids_${c}`] > 0);
  const [{ etudiants, notes }] = await query(
    `SELECT COUNT(DISTINCT e.id) AS etudiants, COUNT(n.id) AS notes FROM etudiants e
     LEFT JOIN notes n ON n.etudiant_id = e.id AND n.module_id = ? AND n.type IN (?)
     WHERE e.filiere_id = ? AND e.niveau = ?`, [m.id, composantes, m.filiere_id, m.niveau]);
  if (!etudiants) throw new HttpError(409, 'Aucun étudiant inscrit : rien à valider');
  const manquantes = etudiants * composantes.length - notes;
  if (manquantes > 0) throw new HttpError(409, `Validation impossible : ${manquantes} note(s) manquante(s)`);
  await query('UPDATE modules SET valide = 1, verrouille = 1 WHERE id = ?', [m.id]);
  await audit(req.user, 'validation', 'modules', m.id);
  res.json({ id: m.id, valide: 1 });
});

/**
 * Responsable du niveau : publie à tout moment, même si des notes manquent (elles s'affichent « — »),
 * ou dépublie avec un motif.
 */
router.post('/semestres/:id/publication', can('resultats.publier'), async (req, res) => {
  const publier = check('publie', 'bool', req.body?.publie);
  const [s] = await query('SELECT id, filiere_id, niveau FROM semestres WHERE id = ?', [req.params.id]);
  if (!s) throw notFound('Semestre introuvable');
  await verifierNiveau(req.user, s.filiere_id, s.niveau);
  let motif = null;
  if (publier) {
    const [{ total }] = await query('SELECT COUNT(*) AS total FROM modules m JOIN ues u ON u.id = m.ue_id WHERE u.semestre_id = ?', [s.id]);
    if (!total) throw new HttpError(409, 'Ce semestre ne contient aucun module');
  } else {
    motif = check('motif', 'str', req.body?.motif);
  }
  await query('UPDATE semestres SET publie = ? WHERE id = ?', [publier, s.id]);
  await audit(req.user, publier ? 'publication' : 'depublication', 'semestres', s.id, { motif });
  res.json({ id: s.id, publie: publier });
});

module.exports = router;

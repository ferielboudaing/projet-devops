'use strict';
const express = require('express');
const { query } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { parse, check } = require('../validate');
const { HttpError, notFound } = require('../errors');
const { audit } = require('../services/audit');

const router = express.Router();

// Une structure pédagogique ne se modifie plus une fois le semestre publié.
const GARDE_ID = {
  semestres: 'SELECT publie FROM semestres WHERE id = ?',
  ues: 'SELECT s.publie FROM ues u JOIN semestres s ON s.id = u.semestre_id WHERE u.id = ?',
  modules: 'SELECT s.publie FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id WHERE m.id = ?',
};
const GARDE_PARENT = {
  ues: ['SELECT publie FROM semestres WHERE id = ?', 'semestre_id'],
  modules: ['SELECT s.publie FROM ues u JOIN semestres s ON s.id = u.semestre_id WHERE u.id = ?', 'ue_id'],
};
async function verifierNonPublie(sql, id) {
  const [r] = await query(sql, [id]);
  if (r?.publie) throw new HttpError(409, 'Semestre publié : dépubliez-le avant de modifier sa structure');
}

/** Génère les routes GET / POST / PUT / DELETE d'une table de structure. */
function crud(chemin, table, schema, filtres = [], liste = {}) {
  router.get(`/${chemin}`, requireRole(...ROLES.PERSONNEL), async (req, res) => {
    const where = [];
    const params = [];
    for (const f of filtres) {
      if (req.query[f] !== undefined) {
        where.push(`${table}.${f} = ?`);
        params.push(req.query[f]);
      }
    }
    res.json(await query(
      `SELECT ${liste.colonnes || '*'} FROM ${liste.from || table} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${table}.id`, params));
  });

  router.post(`/${chemin}`, requireRole(...ROLES.GESTION), async (req, res) => {
    const data = parse(req.body, schema);
    if (GARDE_PARENT[table]) await verifierNonPublie(GARDE_PARENT[table][0], data[GARDE_PARENT[table][1]]);
    const r = await query(`INSERT INTO ${table} SET ?`, [data]);
    await audit(req.user, 'creation', table, r.insertId, data);
    res.status(201).json({ id: r.insertId, ...data });
  });

  router.put(`/${chemin}/:id`, requireRole(...ROLES.GESTION), async (req, res) => {
    const data = parse(req.body, schema, { partial: true });
    if (Object.keys(data).length === 0) throw new HttpError(400, 'Aucun champ à modifier');
    if (GARDE_ID[table]) await verifierNonPublie(GARDE_ID[table], req.params.id);
    const r = await query(`UPDATE ${table} SET ? WHERE id = ?`, [data, req.params.id]);
    if (!r.affectedRows) throw notFound();
    await audit(req.user, 'modification', table, Number(req.params.id), data);
    res.json({ id: Number(req.params.id), ...data });
  });

  router.delete(`/${chemin}/:id`, requireRole(...ROLES.GESTION), async (req, res) => {
    if (GARDE_ID[table]) await verifierNonPublie(GARDE_ID[table], req.params.id);
    const r = await query(`DELETE FROM ${table} WHERE id = ?`, [req.params.id]);
    if (!r.affectedRows) throw notFound();
    await audit(req.user, 'suppression', table, Number(req.params.id));
    res.status(204).end();
  });
}

crud('filieres', 'filieres', { code: 'str', nom: 'str' });
crud('semestres', 'semestres', {
  filiere_id: 'int', niveau: 'str', numero: 'int', annee: 'str',
  seuil: 'num?', compensation: 'bool?', rattrapage_mode: 'enum:remplace|max?',
}, ['filiere_id']);
crud('ues', 'ues', { semestre_id: 'int', code: 'str', nom: 'str', coefficient: 'num', credits: 'int' }, ['semestre_id']);
crud('modules', 'modules', {
  ue_id: 'int', code: 'str', nom: 'str', coefficient: 'num', credits: 'int',
  poids_cc: 'num?', poids_td: 'num?', poids_tp: 'num?', poids_exam: 'num?', enseignant_id: 'int?',
}, ['ue_id', 'enseignant_id'], {
  from: 'modules LEFT JOIN users ens ON ens.id = modules.enseignant_id',
  colonnes: "modules.*, CONCAT(ens.prenom, ' ', ens.nom) AS enseignant_nom",
});

function lireMotif(body, verrouille) {
  return verrouille ? null : check('motif', 'str', body?.motif); // déverrouiller impose un motif
}

/** Verrouille / déverrouille les notes d'un module (déverrouillage motivé et tracé). */
router.post('/modules/:id/verrou', requireRole(...ROLES.CONSULTATION), async (req, res) => {
  const verrouille = check('verrouille', 'bool', req.body?.verrouille);
  const motif = lireMotif(req.body, verrouille);
  const r = await query('UPDATE modules SET verrouille = ? WHERE id = ?', [verrouille, req.params.id]);
  if (!r.affectedRows) throw notFound('Module introuvable');
  await audit(req.user, verrouille ? 'verrouillage' : 'deverrouillage', 'modules', Number(req.params.id), { motif });
  res.json({ id: Number(req.params.id), verrouille });
});

/** Verrouille / déverrouille tous les modules d'un semestre. */
router.post('/semestres/:id/verrou', requireRole(...ROLES.CONSULTATION), async (req, res) => {
  const verrouille = check('verrouille', 'bool', req.body?.verrouille);
  const motif = lireMotif(req.body, verrouille);
  await query('UPDATE modules m JOIN ues u ON u.id = m.ue_id SET m.verrouille = ? WHERE u.semestre_id = ?', [verrouille, req.params.id]);
  await audit(req.user, verrouille ? 'verrouillage' : 'deverrouillage', 'semestres', Number(req.params.id), { motif });
  res.json({ id: Number(req.params.id), verrouille });
});

/** Publie (ou dépublie) les résultats d'un semestre pour les étudiants. */
router.post('/semestres/:id/publication', requireRole(...ROLES.CONSULTATION), async (req, res) => {
  const publie = check('publie', 'bool', req.body?.publie);
  const [s] = await query('SELECT id FROM semestres WHERE id = ?', [req.params.id]);
  if (!s) throw notFound('Semestre introuvable');
  let motif = null;
  if (publie) {
    const [{ n }] = await query(
      'SELECT COUNT(*) AS n FROM modules m JOIN ues u ON u.id = m.ue_id WHERE u.semestre_id = ? AND m.verrouille = 0',
      [req.params.id]
    );
    if (n > 0) throw new HttpError(409, `Verrouillez d'abord les ${n} module(s) non verrouillé(s) avant de publier`);
  } else {
    motif = check('motif', 'str', req.body?.motif);
  }
  await query('UPDATE semestres SET publie = ? WHERE id = ?', [publie, req.params.id]);
  await audit(req.user, publie ? 'publication' : 'depublication', 'semestres', Number(req.params.id), { motif });
  res.json({ id: Number(req.params.id), publie });
});

module.exports = router;

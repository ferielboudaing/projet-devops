'use strict';
const express = require('express');
const { query } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { parse } = require('../validate');
const { notFound } = require('../errors');
const { audit } = require('../services/audit');
const { lireCsv } = require('../services/csv');

const router = express.Router();
const SCHEMA = { matricule: 'str', nom: 'str', prenom: 'str', email: 'email?', filiere_id: 'int', niveau: 'str', groupe: 'str?' };
const ECRITURE = ['admin', 'scolarite'];

router.get('/etudiants', requireRole(...ROLES.PERSONNEL), async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.filiere_id) { where.push('e.filiere_id = ?'); params.push(req.query.filiere_id); }
  if (req.query.niveau) { where.push('e.niveau = ?'); params.push(req.query.niveau); }
  if (req.query.q) {
    where.push('(e.nom LIKE ? OR e.prenom LIKE ? OR e.matricule LIKE ?)');
    params.push(...Array(3).fill(`%${String(req.query.q).slice(0, 50)}%`));
  }
  res.json(await query(
    `SELECT e.*, f.code AS filiere_code FROM etudiants e JOIN filieres f ON f.id = e.filiere_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.nom, e.prenom LIMIT 1000`, params));
});

router.post('/etudiants', requireRole(...ECRITURE), async (req, res) => {
  const data = parse(req.body, SCHEMA);
  const r = await query('INSERT INTO etudiants SET ?', [data]);
  await audit(req.user, 'creation', 'etudiants', r.insertId, { matricule: data.matricule });
  res.status(201).json({ id: r.insertId, ...data });
});

router.put('/etudiants/:id', requireRole(...ECRITURE), async (req, res) => {
  const data = parse(req.body, SCHEMA, { partial: true });
  const r = await query('UPDATE etudiants SET ? WHERE id = ?', [data, req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'modification', 'etudiants', Number(req.params.id), data);
  res.json({ id: Number(req.params.id), ...data });
});

router.delete('/etudiants/:id', requireRole(...ECRITURE), async (req, res) => {
  const r = await query('DELETE FROM etudiants WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'suppression', 'etudiants', Number(req.params.id));
  res.status(204).end();
});

/** Import CSV : matricule, nom, prenom, email, filiere (code), niveau, groupe. Rapport ligne par ligne. */
router.post('/etudiants/import', requireRole(...ECRITURE), async (req, res) => {
  const rows = lireCsv(req.body, ['matricule', 'nom', 'prenom', 'filiere', 'niveau']);
  const filieres = new Map((await query('SELECT id, code FROM filieres')).map((f) => [f.code.toLowerCase(), f.id]));
  const erreurs = [];
  let importes = 0;
  for (const [i, r] of rows.entries()) {
    try {
      const filiere_id = filieres.get(String(r.filiere).toLowerCase());
      if (!filiere_id) throw new Error(`filière « ${r.filiere} » inconnue`);
      const data = parse({ ...r, filiere_id, groupe: r.groupe || undefined, email: r.email || undefined }, SCHEMA);
      await query(
        `INSERT INTO etudiants SET ? ON DUPLICATE KEY UPDATE nom = VALUES(nom), prenom = VALUES(prenom),
         email = VALUES(email), filiere_id = VALUES(filiere_id), niveau = VALUES(niveau), groupe = VALUES(groupe)`,
        [data]
      );
      importes++;
    } catch (e) {
      erreurs.push({ ligne: i + 2, erreur: e.message });
    }
  }
  await audit(req.user, 'import', 'etudiants', null, { importes, erreurs: erreurs.length });
  res.json({ importes, erreurs });
});

module.exports = router;

'use strict';
const express = require('express');
const { query } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { parse, check } = require('../validate');
const { HttpError, forbidden, notFound, bad } = require('../errors');
const { audit } = require('../services/audit');

const router = express.Router();
const BASE = `SELECT r.*, e.matricule, e.nom, e.prenom, m.code AS module_code, m.nom AS module_nom, m.enseignant_id
              FROM reclamations r JOIN etudiants e ON e.id = r.etudiant_id JOIN modules m ON m.id = r.module_id`;

router.get('/reclamations', async (req, res) => {
  const { role } = req.user;
  const where = [];
  const params = [];
  if (role === 'etudiant') { where.push('r.etudiant_id = ?'); params.push(req.user.etudiantId); }
  else if (role === 'enseignant') { where.push('m.enseignant_id = ?'); params.push(req.user.id); }
  else if (!ROLES.CONSULTATION.includes(role)) throw forbidden();
  if (req.query.statut) { where.push('r.statut = ?'); params.push(req.query.statut); }
  res.json(await query(`${BASE} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.created_at DESC LIMIT 500`, params));
});

/** Dépôt d'une réclamation par l'étudiant (uniquement sur un semestre publié, une seule ouverte par module). */
router.post('/reclamations', requireRole('etudiant'), async (req, res) => {
  const data = parse(req.body, { module_id: 'int' });
  const motif = check('motif', 'text', req.body?.motif);
  if (motif.length < 10) throw bad('Expliquez votre demande en 10 caractères minimum');
  const [m] = await query(
    'SELECT m.id FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id WHERE m.id = ? AND s.publie = 1',
    [data.module_id]
  );
  if (!m) throw new HttpError(409, 'Vous ne pouvez réclamer que sur un module dont les résultats sont publiés');
  const [dejaOuverte] = await query(
    "SELECT id FROM reclamations WHERE etudiant_id = ? AND module_id = ? AND statut IN ('ouverte','en_cours')",
    [req.user.etudiantId, data.module_id]
  );
  if (dejaOuverte) throw new HttpError(409, 'Une réclamation est déjà en cours pour ce module');
  const r = await query('INSERT INTO reclamations SET ?', [{ etudiant_id: req.user.etudiantId, module_id: data.module_id, motif: motif.slice(0, 2000) }]);
  await audit(req.user, 'creation', 'reclamations', r.insertId, { module_id: data.module_id });
  res.status(201).json({ id: r.insertId, statut: 'ouverte' });
});

/** Traitement : l'enseignant du module ou la scolarité/responsable change le statut et répond. */
router.patch('/reclamations/:id', requireRole('admin', 'scolarite', 'responsable', 'enseignant'), async (req, res) => {
  const [r] = await query(`${BASE} WHERE r.id = ?`, [req.params.id]);
  if (!r) throw notFound('Réclamation introuvable');
  if (req.user.role === 'enseignant' && r.enseignant_id !== req.user.id) throw forbidden();
  const statut = check('statut', 'enum:en_cours|acceptee|rejetee', req.body?.statut);
  const reponse = statut === 'en_cours' ? check('reponse', 'text?', req.body?.reponse) : check('reponse', 'text', req.body?.reponse);
  await query('UPDATE reclamations SET statut = ?, reponse = ?, traite_par = ? WHERE id = ?', [statut, reponse, req.user.id, r.id]);
  await audit(req.user, `reclamation_${statut}`, 'reclamations', r.id, { reponse });
  res.json({ id: r.id, statut, reponse });
});

module.exports = router;

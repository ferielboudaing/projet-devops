'use strict';
const express = require('express');
const { query } = require('../db');
const { can } = require('../middleware/auth');
const { parse, check } = require('../validate');
const { HttpError, bad, notFound } = require('../errors');
const { audit } = require('../services/audit');
const { porteeNiveau, chargerModule } = require('../services/perimetre');

const router = express.Router();
const BASE = `SELECT r.*, e.matricule, e.nom, e.prenom, e.groupe, m.code AS module_code, m.nom AS module_nom, m.enseignant_id
  FROM reclamations r JOIN etudiants e ON e.id = r.etudiant_id JOIN modules m ON m.id = r.module_id
  JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id`;

router.get('/reclamations', can('reclamations.voir'), async (req, res) => {
  const p = porteeNiveau(req.user, 's.filiere_id', 's.niveau');
  const where = [p.sql];
  const params = [...p.params];
  if (req.user.role === 'etudiant') { where.push('r.etudiant_id = ?'); params.push(req.user.etudiantId); }
  if (req.user.role === 'enseignant') { where.push('m.enseignant_id = ?'); params.push(req.user.id); }
  for (const [nom, colonne] of [['statut', 'r.statut'], ['module_id', 'r.module_id'], ['groupe', 'e.groupe'], ['niveau', 's.niveau'], ['filiere_id', 's.filiere_id']]) {
    if (req.query[nom]) { where.push(`${colonne} = ?`); params.push(req.query[nom]); }
  }
  res.json(await query(`${BASE} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT 500`, params));
});

/** Enseignant : ouvre ou ferme le dépôt des réclamations de son module. */
router.put('/modules/:id/reclamations', can('reclamations.traiter'), async (req, res) => {
  const m = await chargerModule(req.user, req.params.id);
  const ouvertes = check('ouvertes', 'bool', req.body?.ouvertes);
  await query('UPDATE modules SET reclamations_ouvertes = ? WHERE id = ?', [ouvertes, m.id]);
  await audit(req.user, ouvertes ? 'reclamations_ouvertes' : 'reclamations_fermees', 'modules', m.id);
  res.json({ id: m.id, ouvertes });
});

/** Étudiant : module publié, réclamations ouvertes, une seule demande en cours par module. */
router.post('/reclamations', can('reclamations.deposer'), async (req, res) => {
  const { module_id } = parse(req.body, { module_id: 'int' });
  const motif = check('motif', 'text', req.body?.motif);
  if (motif.length < 10) throw bad('Expliquez votre demande en 10 caractères minimum');
  const [m] = await query(
    `SELECT m.reclamations_ouvertes FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id
     JOIN etudiants e ON e.filiere_id = s.filiere_id AND e.id = ?
       AND (e.niveau = s.niveau OR EXISTS (SELECT 1 FROM notes n WHERE n.etudiant_id = e.id AND n.module_id = m.id))
     WHERE m.id = ? AND s.publie = 1`,
    [req.user.etudiantId, module_id]);
  if (!m) throw new HttpError(409, 'Vous ne pouvez réclamer que sur un de vos modules dont les résultats sont publiés');
  if (!m.reclamations_ouvertes) throw new HttpError(409, 'Les réclamations sont fermées pour ce module');
  const [deja] = await query("SELECT id FROM reclamations WHERE etudiant_id = ? AND module_id = ? AND statut IN ('ouverte','en_cours')", [req.user.etudiantId, module_id]);
  if (deja) throw new HttpError(409, 'Une réclamation est déjà en cours pour ce module');
  const r = await query('INSERT INTO reclamations SET ?', [{ etudiant_id: req.user.etudiantId, module_id, motif }]);
  await audit(req.user, 'creation', 'reclamations', r.insertId, { module_id });
  res.status(201).json({ id: r.insertId, statut: 'ouverte' });
});

router.patch('/reclamations/:id', can('reclamations.traiter'), async (req, res) => {
  const [r] = await query('SELECT id, module_id FROM reclamations WHERE id = ?', [req.params.id]);
  if (!r) throw notFound('Réclamation introuvable');
  await chargerModule(req.user, r.module_id); // 403 si le module n'est pas le sien
  const statut = check('statut', 'enum:en_cours|acceptee|rejetee', req.body?.statut);
  const reponse = check('reponse', statut === 'en_cours' ? 'text?' : 'text', req.body?.reponse);
  await query('UPDATE reclamations SET statut = ?, reponse = ?, traite_par = ? WHERE id = ?', [statut, reponse, req.user.id, r.id]);
  await audit(req.user, `reclamation_${statut}`, 'reclamations', r.id, { reponse });
  res.json({ id: r.id, statut, reponse });
});

module.exports = router;

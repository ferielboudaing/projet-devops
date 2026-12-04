'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { parse } = require('../validate');
const { HttpError, bad, notFound } = require('../errors');
const { audit } = require('../services/audit');

const router = express.Router();
const ROLE_ENUM = 'enum:admin|scolarite|responsable|jury|enseignant|etudiant';
const COLS = 'id, email, nom, prenom, role, etudiant_id, actif, created_at';

function motDePasse(p) {
  if (typeof p !== 'string' || p.length < 8) throw bad('Le mot de passe doit contenir au moins 8 caractères');
  return bcrypt.hash(p, 10);
}

/** Liste complète pour l'administrateur ; la gestion peut seulement lister les enseignants (affectation des modules). */
router.get('/users', requireRole(...ROLES.GESTION), async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.json(await query("SELECT id, nom, prenom FROM users WHERE role = 'enseignant' AND actif = 1 ORDER BY nom"));
  }
  res.json(await query(`SELECT ${COLS} FROM users ORDER BY role, nom`));
});

router.post('/users', requireRole('admin'), async (req, res) => {
  const d = parse(req.body, { email: 'email', nom: 'str', prenom: 'str', role: ROLE_ENUM, etudiant_id: 'int?' });
  if (d.role === 'etudiant' && !d.etudiant_id) throw bad('Un compte étudiant doit être lié à un étudiant (etudiant_id)');
  const password_hash = await motDePasse(req.body?.password);
  const r = await query('INSERT INTO users SET ?', [{ ...d, password_hash }]);
  await audit(req.user, 'creation', 'users', r.insertId, { email: d.email, role: d.role });
  res.status(201).json({ id: r.insertId, ...d });
});

router.put('/users/:id', requireRole('admin'), async (req, res) => {
  const d = parse(req.body, { nom: 'str', prenom: 'str', role: ROLE_ENUM, actif: 'bool' }, { partial: true });
  if (req.body?.password) d.password_hash = await motDePasse(req.body.password);
  if (Object.keys(d).length === 0) throw bad('Aucun champ à modifier');
  if (Number(req.params.id) === req.user.id && (d.actif === 0 || (d.role && d.role !== 'admin'))) {
    throw new HttpError(409, 'Vous ne pouvez pas désactiver ou rétrograder votre propre compte');
  }
  const r = await query('UPDATE users SET ? WHERE id = ?', [d, req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'modification', 'users', Number(req.params.id), { ...d, password_hash: undefined });
  res.json({ id: Number(req.params.id) });
});

router.delete('/users/:id', requireRole('admin'), async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new HttpError(409, 'Vous ne pouvez pas supprimer votre propre compte');
  const r = await query('DELETE FROM users WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req.user, 'suppression', 'users', Number(req.params.id));
  res.status(204).end();
});

module.exports = router;

'use strict';
const express = require('express');
const { query } = require('../db');
const { can } = require('../middleware/auth');
const { ROLES } = require('../permissions');
const { parse } = require('../validate');
const { HttpError, notFound } = require('../errors');
const { audit } = require('../services/audit');
const { nouveauSecret } = require('../services/comptes');

const router = express.Router();
// Les comptes étudiants sont créés par la scolarité avec la fiche : l'admin ne les modifie pas
const ROLE_ENUM = `enum:${ROLES.filter((r) => r !== 'etudiant').join('|')}`;
const SCHEMA = { email: 'email', nom: 'nom', prenom: 'nom', telephone: 'tel?', role: ROLE_ENUM, actif: 'bool?' };
async function compteModifiable(id) {
  const [u] = await query('SELECT email, nom, prenom, telephone, role, actif FROM users WHERE id = ?', [id]);
  if (!u) throw notFound();
  if (u.role === 'etudiant') throw new HttpError(403, 'Compte étudiant : consultation et nouveau mot de passe uniquement');
  return u;
}

router.get('/users', can('users.gerer'), async (req, res) => {
  const where = ['1 = 1'];
  const params = [];
  if (req.query.role) { where.push('role = ?'); params.push(req.query.role); }
  if (req.query.q) {
    where.push('(nom LIKE ? OR prenom LIKE ? OR email LIKE ?)');
    params.push(...Array(3).fill(`%${String(req.query.q).slice(0, 50)}%`));
  }
  res.json(await query(
    `SELECT id, email, nom, prenom, telephone, role, etudiant_id, actif FROM users WHERE ${where.join(' AND ')} ORDER BY role, nom LIMIT 1000`, params));
});

router.post('/users', can('users.gerer'), async (req, res) => {
  const d = parse(req.body, SCHEMA);
  const { motDePasse, password_hash } = await nouveauSecret();
  const r = await query('INSERT INTO users SET ?', [{ ...d, password_hash }]);
  await audit(req.user, 'creation', 'users', r.insertId, { email: d.email, role: d.role });
  res.status(201).json({ id: r.insertId, ...d, motDePasse });
});

/** Mot de passe oublié : l'administrateur en génère un nouveau (tous les comptes, étudiants compris). */
router.post('/users/:id/mot-de-passe', can('users.gerer'), async (req, res) => {
  const [u] = await query('SELECT id, email, nom, prenom FROM users WHERE id = ?', [req.params.id]);
  if (!u) throw notFound();
  const { motDePasse, password_hash } = await nouveauSecret();
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash, u.id]);
  await audit(req.user, 'nouveau_mot_de_passe', 'users', u.id);
  res.json({ ...u, motDePasse });
});

router.put('/users/:id', can('users.gerer'), async (req, res) => {
  const id = Number(req.params.id);
  const d = parse({ ...(await compteModifiable(id)), ...req.body }, SCHEMA);
  if (id === req.user.id && (d.actif === 0 || d.role !== 'admin')) {
    throw new HttpError(409, 'Vous ne pouvez pas désactiver ou rétrograder votre propre compte');
  }
  await query('UPDATE users SET ? WHERE id = ?', [d, id]);
  // Les affectations suivent le rôle
  if (d.role !== 'responsable') await query('DELETE FROM responsables_niveau WHERE user_id = ?', [id]);
  if (d.role !== 'enseignant') await query('UPDATE modules SET enseignant_id = NULL WHERE enseignant_id = ?', [id]);
  await audit(req.user, 'modification', 'users', id, d);
  res.json({ id });
});

router.delete('/users/:id', can('users.gerer'), async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new HttpError(409, 'Vous ne pouvez pas supprimer votre propre compte');
  await compteModifiable(req.params.id);
  await query('DELETE FROM users WHERE id = ?', [req.params.id]);
  await audit(req.user, 'suppression', 'users', Number(req.params.id));
  res.status(204).end();
});

module.exports = router;

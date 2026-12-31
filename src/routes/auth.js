'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { query } = require('../db');
const { auth } = require('../middleware/auth');
const { HttpError, bad } = require('../errors');
const { loginEchecs } = require('../metrics');
const { audit } = require('../services/audit');
const logger = require('../logger');
const { check } = require('../validate');
const { droitsDe } = require('../permissions');

const router = express.Router();
const FAUX_HASH = bcrypt.hashSync('nova-faux-mot-de-passe', 10); // évite de révéler si l'email existe (timing)

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.loginMaxAttempts,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives de connexion, réessayez dans quelques minutes' },
});

router.post('/auth/login', limiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const [u] = await query('SELECT * FROM users WHERE email = ?', [email]);
  const ok = await bcrypt.compare(String(req.body?.password || ''), u?.password_hash || FAUX_HASH);
  if (!u || !u.actif || !ok) {
    loginEchecs.inc();
    logger.warn('connexion refusée', { email });
    throw new HttpError(401, 'Email ou mot de passe incorrect');
  }
  const token = jwt.sign({ sub: u.id, role: u.role }, config.jwtSecret, { expiresIn: config.jwtExpires });
  await audit({ id: u.id }, 'connexion', 'user', u.id);
  res.json({
    token,
    user: { id: u.id, email: u.email, nom: u.nom, prenom: u.prenom, role: u.role, etudiantId: u.etudiant_id, droits: droitsDe(u.role) },
  });
});

router.get('/auth/me', auth, (req, res) => res.json(req.user));

router.post('/auth/password', auth, async (req, res) => {
  const { ancien, nouveau } = req.body || {};
  check('nouveau mot de passe', 'password', nouveau);
  const [u] = await query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(String(ancien || ''), u.password_hash))) throw bad('Ancien mot de passe incorrect');
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(nouveau, 10), req.user.id]);
  await audit(req.user, 'changement_mot_de_passe', 'user', req.user.id);
  res.json({ ok: true });
});

module.exports = router;

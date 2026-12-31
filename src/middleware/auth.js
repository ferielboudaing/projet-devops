'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');
const { query } = require('../db');
const { HttpError, forbidden } = require('../errors');
const { peut, droitsDe } = require('../permissions');

/** Vérifie le jeton JWT et recharge l'utilisateur (un compte désactivé est refusé immédiatement). */
async function auth(req, _res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) throw new HttpError(401, 'Authentification requise');
  let payload;
  try {
    payload = jwt.verify(h.slice(7), config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Session expirée ou invalide');
  }
  const [u] = await query('SELECT id, email, nom, prenom, role, etudiant_id, actif FROM users WHERE id = ?', [payload.sub]);
  if (!u || !u.actif) throw new HttpError(401, 'Compte désactivé ou inexistant');
  req.user = { id: u.id, email: u.email, nom: u.nom, prenom: u.prenom, role: u.role, etudiantId: u.etudiant_id, droits: droitsDe(u.role) };
  next();
}

/** Autorise la route si le rôle possède au moins un des droits. */
const can =
  (...droits) =>
  (req, _res, next) => (droits.some((d) => peut(req.user.role, d)) ? next() : next(forbidden()));

module.exports = { auth, can };

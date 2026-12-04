'use strict';
const { query } = require('../db');
const logger = require('../logger');

/** Trace une action dans la table historique (qui, quoi, quand). */
async function audit(user, action, entite, entiteId = null, details = null) {
  try {
    await query('INSERT INTO historique (user_id, action, entite, entite_id, details) VALUES (?,?,?,?,?)', [
      user?.id ?? null,
      action,
      entite,
      entiteId,
      details ? JSON.stringify(details).slice(0, 60000) : null,
    ]);
  } catch (e) {
    logger.error('audit impossible', { erreur: e.message });
  }
}
module.exports = { audit };

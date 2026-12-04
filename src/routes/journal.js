'use strict';
const express = require('express');
const { query } = require('../db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

/** Journal des actions sensibles (saisies de notes, verrouillages, publications, etc.). */
router.get('/historique', requireRole('admin', 'scolarite'), async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 1000);
  res.json(await query(
    `SELECT h.id, h.action, h.entite, h.entite_id, h.details, h.created_at,
            CONCAT(u.prenom, ' ', u.nom) AS utilisateur, u.role
     FROM historique h LEFT JOIN users u ON u.id = h.user_id ORDER BY h.id DESC LIMIT ?`, [limit]));
});

module.exports = router;

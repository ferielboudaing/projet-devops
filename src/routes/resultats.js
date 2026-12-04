'use strict';
const express = require('express');
const { query } = require('../db');
const { requireRole, ROLES } = require('../middleware/auth');
const { forbidden, notFound } = require('../errors');
const { resultatsSemestre, releveEtudiant } = require('../services/resultats');
const { ecrireReleve } = require('../services/pdf');
const { cellule } = require('../services/csv');

const router = express.Router();

router.get('/resultats/semestre/:id', requireRole(...ROLES.PERSONNEL), async (req, res) => {
  const r = await resultatsSemestre(Number(req.params.id));
  if (req.user.role === 'enseignant') {
    // L'enseignant ne voit que les statistiques de ses modules, pas les résultats nominatifs.
    r.lignes = [];
    r.statsModules = r.statsModules.filter((m) => m.enseignant_id === req.user.id);
  }
  res.json(r);
});

/** Export CSV (séparateur ;, UTF-8 avec BOM pour Excel) des résultats d'un semestre. */
router.get('/resultats/semestre/:id/export', requireRole(...ROLES.CONSULTATION), async (req, res) => {
  const r = await resultatsSemestre(Number(req.params.id));
  const entete = ['Matricule', 'Nom', 'Prénom', 'Groupe', ...r.ues.map((u) => `Moyenne ${u.code}`), 'Moyenne semestre', 'Crédits', 'Décision'];
  const lignes = r.lignes.map((l) => [
    l.etudiant.matricule, l.etudiant.nom, l.etudiant.prenom, l.etudiant.groupe,
    ...l.ues.map((u) => (u.moyenne ?? '').toString().replace('.', ',')),
    (l.moyenne ?? '').toString().replace('.', ','), `${l.creditsAcquis}/${l.creditsTotal}`, l.decision,
  ]);
  const csv = '\ufeff' + [entete, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="resultats-s${r.semestre.numero}-${r.semestre.annee}.csv"`);
  res.send(csv);
});

/** Un étudiant ne lit que son propre relevé, et seulement les semestres publiés. */
async function releveAutorise(req) {
  const id = Number(req.params.id);
  if (req.user.role === 'etudiant') {
    if (req.user.etudiantId !== id) throw forbidden();
    return releveEtudiant(id, { seulementPublie: true });
  }
  if (!ROLES.CONSULTATION.includes(req.user.role)) throw forbidden();
  return releveEtudiant(id);
}

router.get('/releve/:id', async (req, res) => res.json(await releveAutorise(req)));

router.get('/releve/:id/pdf', async (req, res) => {
  const releve = await releveAutorise(req);
  if (releve.semestres.length === 0) throw notFound('Aucun résultat disponible');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="releve-${releve.etudiant.matricule}.pdf"`);
  ecrireReleve(releve, res);
});

router.get('/stats/dashboard', requireRole(...ROLES.PERSONNEL), async (req, res) => {
  const ens = req.user.role === 'enseignant';
  const p = ens ? [req.user.id] : [];
  const [{ n: modules }] = await query(`SELECT COUNT(*) AS n FROM modules ${ens ? 'WHERE enseignant_id = ?' : ''}`, p);
  const [{ n: notes }] = await query(
    `SELECT COUNT(*) AS n FROM notes n ${ens ? 'JOIN modules m ON m.id = n.module_id WHERE m.enseignant_id = ?' : ''}`, p);
  const [{ n: reclamations }] = await query(
    `SELECT COUNT(*) AS n FROM reclamations r ${ens ? 'JOIN modules m ON m.id = r.module_id WHERE m.enseignant_id = ? AND' : 'WHERE'} r.statut IN ('ouverte','en_cours')`, p);
  const [{ n: etudiants }] = await query('SELECT COUNT(*) AS n FROM etudiants');
  const semestres = await query(
    `SELECT s.id, s.niveau, s.numero, s.annee, s.publie, f.code AS filiere_code
     FROM semestres s JOIN filieres f ON f.id = s.filiere_id ORDER BY s.annee DESC, s.niveau, s.numero`);
  res.json({ etudiants, modules, notes, reclamations, semestres });
});

module.exports = router;

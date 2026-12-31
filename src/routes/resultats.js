'use strict';
const express = require('express');
const { query } = require('../db');
const { can } = require('../middleware/auth');
const { peut } = require('../permissions');
const { forbidden, notFound, bad } = require('../errors');
const { resultatsSemestre, resultatsAnnee, releveEtudiant } = require('../services/resultats');
const { ecrireReleves, ecrireListe } = require('../services/pdf');
const { cellule } = require('../services/csv');
const { porteeNiveau, niveauxDe, verifierNiveau, listerModules } = require('../services/perimetre');

const router = express.Router();
const virgule = (x) => (x ?? '').toString().replace('.', ',');

async function resultatsAutorises(req, calcul = resultatsSemestre) {
  const [s] = await query('SELECT filiere_id, niveau FROM semestres WHERE id = ?', [req.params.id]);
  if (!s) throw notFound('Semestre introuvable');
  await verifierNiveau(req.user, s.filiere_id, s.niveau);
  return calcul(Number(req.params.id), { groupe: req.query.groupe });
}

router.get('/resultats/semestre/:id/annee', can('resultats.voir'), async (req, res) => res.json(await resultatsAutorises(req, resultatsAnnee)));
router.get('/resultats/semestre/:id', can('resultats.voir'), async (req, res) => res.json(await resultatsAutorises(req)));

/** Statistiques sans donnée nominative ; l'enseignant ne reçoit que ses modules. */
router.get('/stats/semestre/:id', can('stats.voir'), async (req, res) => {
  let r;
  if (req.user.role === 'enseignant') {
    const miens = new Set((await listerModules(req.user)).map((m) => m.id));
    r = await resultatsSemestre(Number(req.params.id), { groupe: req.query.groupe });
    r = { semestre: r.semestre, stats: null, statsModules: r.statsModules.filter((m) => miens.has(m.id)) };
  } else {
    r = await resultatsAutorises(req);
  }
  res.json({ semestre: r.semestre, stats: r.stats, statsModules: r.statsModules });
});

/** Liste des résultats (par groupe si demandé) : CSV pour Excel ou PDF. */
function tableau(r) {
  return {
    entete: ['Matricule', 'Nom', 'Prénom', 'Groupe', ...r.ues.map((u) => `Moy. ${u.code}`), 'Moyenne', 'Crédits', 'Décision'],
    lignes: r.lignes.map((l) => [
      l.etudiant.matricule, l.etudiant.nom, l.etudiant.prenom, l.etudiant.groupe,
      ...l.ues.map((u) => virgule(u.moyenne)), virgule(l.moyenne), `${l.creditsAcquis}/${l.creditsTotal}`, l.decision,
    ]),
  };
}
router.get('/resultats/semestre/:id/export', can('resultats.voir'), async (req, res) => {
  const r = await resultatsAutorises(req);
  const { entete, lignes } = tableau(r);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="resultats-s${r.semestre.numero}-${r.semestre.annee}.csv"`);
  res.send('\ufeff' + [entete, ...lignes].map((l) => l.map(cellule).join(';')).join('\r\n'));
});
router.get('/resultats/semestre/:id/pdf', can('resultats.voir'), async (req, res) => {
  const r = await resultatsAutorises(req);
  const { entete, lignes } = tableau(r);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="resultats.pdf"');
  ecrireListe({
    titre: `Résultats — ${r.semestre.filiere_code} ${r.semestre.niveau} S${r.semestre.numero}`,
    sousTitre: `${r.semestre.annee} · Groupe : ${req.query.groupe || 'tous'}`,
    colonnes: entete.map((titre, i) => ({ titre, largeur: i === 1 || i === 2 ? 90 : 68 })),
    lignes,
  }, res);
});

/** Étudiant : son relevé publié seulement. Scolarité, responsable (ses filières) : relevé complet. */
async function releveAutorise(req) {
  const id = Number(req.params.id);
  if (peut(req.user.role, 'releve.propre')) {
    if (req.user.etudiantId !== id) throw forbidden();
    return releveEtudiant(id, { seulementPublie: true });
  }
  if (!peut(req.user.role, 'resultats.voir')) throw forbidden();
  const [e] = await query('SELECT filiere_id, niveau FROM etudiants WHERE id = ?', [id]);
  if (!e) throw notFound('Étudiant introuvable');
  await verifierNiveau(req.user, e.filiere_id, e.niveau);
  const releve = await releveEtudiant(id);
  if (req.user.role === 'responsable') { // seulement les niveaux dont il est responsable
    const miens = await niveauxDe(req.user, e.filiere_id);
    releve.semestres = releve.semestres.filter((s) => miens.includes(s.semestre.niveau));
    releve.annees = releve.annees.filter((a) => miens.includes(a.niveau));
  }
  return releve;
}

router.get('/releve/:id', async (req, res) => res.json(await releveAutorise(req)));

router.get('/releve/:id/pdf', async (req, res) => {
  const releve = await releveAutorise(req);
  if (releve.semestres.length === 0) throw notFound('Aucun résultat disponible');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="releve-${releve.etudiant.matricule}.pdf"`);
  ecrireReleves([releve], res);
});

/** Secrétariat : tous les relevés d'une sélection (filière, niveau, groupe) en un seul PDF à imprimer. */
router.get('/releves/pdf', can('etudiants.gerer'), async (req, res) => {
  const where = ['1 = 1'];
  const params = [];
  for (const f of ['filiere_id', 'niveau', 'groupe']) {
    if (req.query[f]) { where.push(`${f} = ?`); params.push(req.query[f]); }
  }
  const etudiants = await query(`SELECT id FROM etudiants WHERE ${where.join(' AND ')} ORDER BY filiere_id, niveau, groupe, nom, prenom LIMIT 301`, params);
  if (etudiants.length > 300) throw bad('Plus de 300 étudiants : filtrez par filière, niveau ou groupe');
  const releves = [];
  for (const { id } of etudiants) {
    const r = await releveEtudiant(id);
    if (r.semestres.length) releves.push(r);
  }
  if (!releves.length) throw notFound('Aucun relevé pour cette sélection');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="releves.pdf"');
  ecrireReleves(releves, res);
});

/** Indicateurs du tableau de bord, limités au périmètre. */
router.get('/stats/dashboard', can('stats.voir'), async (req, res) => {
  const modules = await listerModules(req.user);
  const ids = modules.length ? modules.map((m) => m.id) : [0];
  const p = porteeNiveau(req.user, 'filiere_id', 'niveau');
  const [{ n: notes }] = await query('SELECT COUNT(*) AS n FROM notes WHERE module_id IN (?)', [ids]);
  const [{ n: reclamations }] = await query("SELECT COUNT(*) AS n FROM reclamations WHERE module_id IN (?) AND statut IN ('ouverte','en_cours')", [ids]);
  const [{ n: etudiants }] = req.user.role === 'enseignant'
    ? await query(`SELECT COUNT(DISTINCT e.id) AS n FROM etudiants e JOIN semestres s ON s.filiere_id = e.filiere_id AND s.niveau = e.niveau
                   JOIN ues u ON u.semestre_id = s.id JOIN modules m ON m.ue_id = u.id WHERE m.enseignant_id = ?`, [req.user.id])
    : await query(`SELECT COUNT(*) AS n FROM etudiants WHERE ${p.sql}`, p.params);
  const comptes = peut(req.user.role, 'users.gerer')
    ? await query('SELECT role, COUNT(*) AS n, SUM(actif = 0) AS inactifs FROM users GROUP BY role')
    : undefined;
  res.json({ etudiants, modules: modules.length, valides: modules.filter((m) => m.valide).length, notes, reclamations, comptes });
});

module.exports = router;

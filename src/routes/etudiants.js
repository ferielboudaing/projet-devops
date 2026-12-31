'use strict';
const express = require('express');
const { query, withTx } = require('../db');
const { can } = require('../middleware/auth');
const { peut } = require('../permissions');
const { parse } = require('../validate');
const { bad, notFound } = require('../errors');
const { audit } = require('../services/audit');
const { synchroniserCompte } = require('../services/comptes');
const { lireTableau } = require('../services/csv');
const { porteeNiveau } = require('../services/perimetre');
const { ecrireListe } = require('../services/pdf');

const router = express.Router();
const SCHEMA = {
  matricule: 'matricule', nom: 'nom', prenom: 'nom', email: 'email', telephone: 'tel?',
  filiere_id: 'int', niveau: 'enum:L1|L2|L3|M1|M2', groupe: 'groupe?',
};

/** Liste filtrée et limitée au périmètre (l'enseignant ne voit que les étudiants qu'il enseigne). */
async function lister(user, filtres) {
  const p = porteeNiveau(user, 'e.filiere_id', 'e.niveau');
  const where = [p.sql];
  const params = [...p.params];
  if (user.role === 'enseignant') {
    where.push(`EXISTS (SELECT 1 FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id
                WHERE m.enseignant_id = ? AND s.filiere_id = e.filiere_id AND s.niveau = e.niveau)`);
    params.push(user.id);
  }
  for (const f of ['filiere_id', 'niveau', 'groupe']) {
    if (filtres[f]) { where.push(`e.${f} = ?`); params.push(filtres[f]); }
  }
  if (filtres.q) {
    where.push('(e.nom LIKE ? OR e.prenom LIKE ? OR e.matricule LIKE ?)');
    params.push(...Array(3).fill(`%${String(filtres.q).slice(0, 50)}%`));
  }
  const rows = await query(
    `SELECT e.*, f.code AS filiere_code FROM etudiants e JOIN filieres f ON f.id = e.filiere_id
     WHERE ${where.join(' AND ')} ORDER BY f.code, e.niveau, e.groupe, e.nom, e.prenom LIMIT 2000`, params);
  // Coordonnées personnelles réservées à la scolarité
  return peut(user.role, 'etudiants.gerer') ? rows : rows.map(({ email: _e, telephone: _t, ...r }) => r);
}

router.get('/etudiants', can('etudiants.lister'), async (req, res) => res.json(await lister(req.user, req.query)));

router.get('/etudiants.pdf', can('etudiants.lister'), async (req, res) => {
  const rows = await lister(req.user, req.query);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="liste-etudiants.pdf"');
  ecrireListe({
    titre: 'Liste des étudiants',
    sousTitre: `Niveau : ${req.query.niveau || 'tous'} · Groupe : ${req.query.groupe || 'tous'}`,
    colonnes: [{ titre: 'Matricule', largeur: 100 }, { titre: 'Nom', largeur: 180 }, { titre: 'Prénom', largeur: 180 },
      { titre: 'Filière', largeur: 100 }, { titre: 'Niveau', largeur: 80 }, { titre: 'Groupe', largeur: 80 }],
    lignes: rows.map((e) => [e.matricule, e.nom, e.prenom, e.filiere_code, e.niveau, e.groupe]),
  }, res);
});

router.get('/groupes', can('stats.voir', 'etudiants.lister'), async (_req, res) => {
  res.json((await query('SELECT DISTINCT groupe FROM etudiants WHERE groupe IS NOT NULL ORDER BY groupe')).map((r) => r.groupe));
});

/** La fiche et le compte de connexion sont créés ensemble ; le mot de passe n'est renvoyé qu'une fois. */
router.post('/etudiants', can('etudiants.gerer'), async (req, res) => {
  const data = parse(req.body, SCHEMA);
  const { id, motDePasse } = await withTx(async (c) => {
    const [r] = await c.query('INSERT INTO etudiants SET ?', [data]);
    return { id: r.insertId, motDePasse: await synchroniserCompte(c, r.insertId) };
  });
  await audit(req.user, 'creation', 'etudiants', id, { matricule: data.matricule });
  res.status(201).json({ id, ...data, motDePasse });
});

router.put('/etudiants/:id', can('etudiants.gerer'), async (req, res) => {
  const data = parse(req.body, SCHEMA, { partial: true });
  if (!Object.keys(data).length) throw bad('Aucun champ à modifier');
  const motDePasse = await withTx(async (c) => {
    const [r] = await c.query('UPDATE etudiants SET ? WHERE id = ?', [data, req.params.id]);
    if (!r.affectedRows) throw notFound();
    return synchroniserCompte(c, req.params.id); // crée le compte d'une ancienne fiche qui n'en avait pas
  });
  await audit(req.user, 'modification', 'etudiants', Number(req.params.id), data);
  res.json({ id: Number(req.params.id), ...data, motDePasse });
});

router.delete('/etudiants/:id', can('etudiants.gerer'), async (req, res) => {
  await withTx(async (c) => {
    await c.query('DELETE FROM users WHERE etudiant_id = ?', [req.params.id]); // pas de compte orphelin
    const [r] = await c.query('DELETE FROM etudiants WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) throw notFound();
  });
  await audit(req.user, 'suppression', 'etudiants', Number(req.params.id));
  res.status(204).end();
});

/** Import Excel/CSV : matricule, nom, prenom, email, telephone, filiere (code), niveau, groupe. */
router.post('/etudiants/import', can('etudiants.gerer'), async (req, res) => {
  const rows = await lireTableau(req.body, ['matricule', 'nom', 'prenom', 'filiere', 'niveau']);
  const filieres = new Map((await query('SELECT id, code FROM filieres')).map((f) => [f.code.toLowerCase(), f.id]));
  const erreurs = [];
  const comptes = [];
  let importes = 0;
  for (const r of rows) {
    try {
      const filiere_id = filieres.get(String(r.filiere).toLowerCase());
      if (!filiere_id) throw new Error(`filière « ${r.filiere} » inconnue`);
      const data = parse({ ...r, filiere_id, groupe: r.groupe || undefined, email: r.email, telephone: r.telephone || undefined }, SCHEMA);
      const motDePasse = await withTx(async (c) => {
        await c.query(
          `INSERT INTO etudiants SET ? ON DUPLICATE KEY UPDATE nom = VALUES(nom), prenom = VALUES(prenom),
           filiere_id = VALUES(filiere_id), niveau = VALUES(niveau), groupe = COALESCE(VALUES(groupe), groupe),
           email = VALUES(email), telephone = COALESCE(VALUES(telephone), telephone)`, [data]);
        const [[e]] = await c.query('SELECT id FROM etudiants WHERE matricule = ?', [data.matricule]);
        return synchroniserCompte(c, e.id);
      });
      if (motDePasse) comptes.push({ matricule: data.matricule, nom: data.nom, prenom: data.prenom, email: data.email, motDePasse });
      importes++;
    } catch (e) {
      erreurs.push({ ligne: r.ligne, erreur: e.code === 'ER_DUP_ENTRY' ? `l’e-mail « ${r.email} » est déjà utilisé` : e.message });
    }
  }
  await audit(req.user, 'import', 'etudiants', null, { importes, erreurs: erreurs.length });
  res.json({ importes, erreurs, comptes });
});

module.exports = router;

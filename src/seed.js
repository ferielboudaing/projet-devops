'use strict';
/**
 * Données de démonstration FICTIVES (aucune vraie note, aucun vrai nom) : filière, semestre LMD complet,
 * 12 étudiants, notes générées de façon reproductible, comptes pour chaque rôle.
 * Usage : npm run seed [-- --force]   (--force efface tout avant de recréer)
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query, pool } = require('./db');
const logger = require('./logger');

const PRENOMS_NOMS = [
  ['Amine', 'Benali'], ['Lina', 'Haddad'], ['Yacine', 'Merabet'], ['Sara', 'Boukhalfa'], ['Rayan', 'Cherif'], ['Nour', 'Belkacem'],
  ['Anis', 'Mansouri'], ['Meriem', 'Saadi'], ['Walid', 'Khelifi'], ['Ines', 'Boudiaf'], ['Sofiane', 'Zerrouki'], ['Katia', 'Amrane'],
];

// Générateur pseudo-aléatoire reproductible (mêmes notes à chaque seed)
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

async function seed({ force = false } = {}) {
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM users');
  if (n > 0 && !force) {
    logger.info('seed ignoré : la base contient déjà des données (utilisez --force pour réinitialiser)');
    return { created: false };
  }
  if (force) {
    const conn = await pool.getConnection(); // TRUNCATE remet aussi les identifiants à 1
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const t of ['historique', 'reclamations', 'notes', 'etudiants', 'modules', 'ues', 'semestres', 'filieres', 'users']) {
        await conn.query(`TRUNCATE TABLE ${t}`);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally {
      conn.release();
    }
  }
  const generated = !process.env.SEED_PASSWORD;
  const password = process.env.SEED_PASSWORD || crypto.randomBytes(9).toString('base64url');
  const hash = await bcrypt.hash(password, 10);

  const user = async (email, prenom, nom, role) =>
    (await query('INSERT INTO users SET ?', [{ email, prenom, nom, role, password_hash: hash }])).insertId;
  const admin = await user('admin@nova.test', 'Karim', 'Admin', 'admin');
  await user('scolarite@nova.test', 'Samira', 'Scolarité', 'scolarite');
  await user('responsable@nova.test', 'Djamel', 'Responsable', 'responsable');
  await user('jury@nova.test', 'Farid', 'Jury', 'jury');
  const profAlgo = await user('prof.algo@nova.test', 'Nadia', 'Algo', 'enseignant');
  const profMath = await user('prof.math@nova.test', 'Omar', 'Maths', 'enseignant');
  const profBd = await user('prof.bd@nova.test', 'Leila', 'Données', 'enseignant');

  const filiere = (await query('INSERT INTO filieres SET ?', [{ code: 'INFO', nom: 'Informatique' }])).insertId;
  const semestre = (await query('INSERT INTO semestres SET ?', [{ filiere_id: filiere, niveau: 'L2', numero: 3, annee: '2026-2027' }])).insertId;

  const defs = [
    ['UEF1', 'Fondamentale — Informatique', 9, 18, [
      ['ALG3', 'Algorithmique 3', 4, 6, { cc: 40, exam: 60 }, profAlgo],
      ['BDD1', 'Bases de données', 3, 6, { td: 20, tp: 20, exam: 60 }, profBd],
      ['SYS1', 'Systèmes d\'exploitation', 2, 6, { tp: 40, exam: 60 }, profAlgo]]],
    ['UEM1', 'Méthodologique — Mathématiques', 5, 9, [
      ['ANA3', 'Analyse numérique', 3, 5, { td: 40, exam: 60 }, profMath],
      ['PRB1', 'Probabilités', 2, 4, { td: 30, exam: 70 }, profMath]]],
    ['UET1', 'Transversale', 2, 3, [
      ['ANG2', 'Anglais technique', 2, 3, { cc: 100 }, profAlgo]]],
  ];
  const modules = [];
  for (const [code, nom, coefficient, credits, mods] of defs) {
    const ue = (await query('INSERT INTO ues SET ?', [{ semestre_id: semestre, code, nom, coefficient, credits }])).insertId;
    for (const [mcode, mnom, mcoef, mcred, poids, ens] of mods) {
      const id = (await query('INSERT INTO modules SET ?', [{
        ue_id: ue, code: mcode, nom: mnom, coefficient: mcoef, credits: mcred, enseignant_id: ens,
        poids_cc: poids.cc || 0, poids_td: poids.td || 0, poids_tp: poids.tp || 0, poids_exam: poids.exam || 0,
      }])).insertId;
      modules.push({ id, code: mcode, poids });
    }
  }

  const rand = rng(2026);
  const etudiants = [];
  for (const [i, [prenom, nom]] of PRENOMS_NOMS.entries()) {
    const matricule = `2024${String(1000 + i)}`;
    const id = (await query('INSERT INTO etudiants SET ?', [{
      matricule, nom, prenom, email: `${prenom}.${nom}@etu.nova.test`.toLowerCase(), filiere_id: filiere, niveau: 'L2', groupe: `G${(i % 3) + 1}`,
    }])).insertId;
    etudiants.push(id);
    const niveauEtudiant = 7 + rand() * 9; // 7 à 16
    for (const m of modules) {
      for (const type of ['cc', 'td', 'tp', 'exam']) {
        if (!m.poids[type]) continue;
        const valeur = Math.min(20, Math.max(0, niveauEtudiant + (rand() - 0.5) * 7));
        const arrondi = Math.round(valeur * 4) / 4;
        await query('INSERT INTO notes SET ?', [{ etudiant_id: id, module_id: m.id, type, valeur: arrondi, auteur_id: admin }]);
        if (type === 'exam' && m.code === 'ALG3' && arrondi < 8) {
          await query('INSERT INTO notes SET ?', [{ etudiant_id: id, module_id: m.id, type: 'rattrapage', valeur: 9 + Math.round(rand() * 6), auteur_id: admin }]);
        }
      }
    }
  }
  for (const [i, e] of etudiants.slice(0, 3).entries()) {
    const [{ prenom, nom }] = await query('SELECT prenom, nom FROM etudiants WHERE id = ?', [e]);
    await query('INSERT INTO users SET ?', [{ email: `etudiant${i + 1}@nova.test`, prenom, nom, role: 'etudiant', etudiant_id: e, password_hash: hash }]);
  }

  // Semestre validé par le jury : notes verrouillées puis résultats publiés
  await query('UPDATE modules m JOIN ues u ON u.id = m.ue_id SET m.verrouille = 1 WHERE u.semestre_id = ?', [semestre]);
  await query('UPDATE semestres SET publie = 1 WHERE id = ?', [semestre]);
  const alg = modules.find((m) => m.code === 'ALG3');
  await query('INSERT INTO reclamations SET ?', [{ etudiant_id: etudiants[0], module_id: alg.id, motif: 'Je souhaite une vérification de ma note de contrôle continu.' }]);

  if (generated) logger.warn('SEED_PASSWORD non défini : mot de passe généré pour tous les comptes de démonstration', { password });
  logger.info('données de démonstration créées', { comptes: 'admin@nova.test, scolarite@, responsable@, jury@, prof.algo@, prof.math@, prof.bd@, etudiant1@ (@nova.test)' });
  return { created: true, password: generated ? password : undefined };
}

module.exports = { seed };

if (require.main === module) {
  require('./migrate')
    .migrate()
    .then(() => seed({ force: process.argv.includes('--force') }))
    .then(() => process.exit(0))
    .catch((e) => {
      logger.error('seed impossible', { message: e.message });
      process.exit(1);
    });
}

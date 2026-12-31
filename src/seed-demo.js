'use strict';
/**
 * Jeu d'essai étendu, FICTIF : 3 filières, L1 à M2, 3 groupes de 4 étudiants par niveau, responsables,
 * enseignants et secrétaires. N'efface rien : complète la base et peut être relancé sans créer de doublon.
 */
const bcrypt = require('bcryptjs');
const { query } = require('./db');
const logger = require('./logger');

const ANNEE = '2026-2027';
const NIVEAUX = { L1: [1, 2], L2: [3, 4], L3: [5, 6], M1: [1, 2], M2: [3, 4] };
const FILIERES = {
  INFO: ['Informatique', ['Algorithmique', 'Bases de données', 'Réseaux', 'Anglais technique', 'Programmation', 'Systèmes', 'Génie logiciel', 'Communication']],
  MATH: ['Mathématiques', ['Analyse', 'Algèbre', 'Probabilités', 'Anglais scientifique', 'Topologie', 'Statistiques', 'Optimisation', 'Histoire des sciences']],
  PHYS: ['Physique', ['Mécanique', 'Électromagnétisme', 'Thermodynamique', 'Anglais', 'Optique', 'Physique quantique', 'Électronique', 'Éthique']],
};
// coefficient, crédits (total 30), poids TD, TP, examen
const PROFILS = [[4, 10, 20, 20, 60], [3, 8, 40, 0, 60], [2, 7, 0, 40, 60], [1, 5, 0, 0, 100]];
const PRENOMS = ['Adel', 'Amina', 'Bilal', 'Celia', 'Djamila', 'Fares', 'Hana', 'Ilyes', 'Kenza', 'Lotfi', 'Manel', 'Nassim', 'Ryma', 'Samir', 'Yasmine', 'Zineb'];
const NOMS = ['Abbas', 'Bouras', 'Chaoui', 'Dahmani', 'Ferroukhi', 'Guendouz', 'Hamdi', 'Idir', 'Kebir', 'Lahlou', 'Meddour', 'Nouri', 'Ouahab', 'Rezki', 'Sahli', 'Tebbal', 'Yahi', 'Zaidi', 'Belaid'];

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

async function seedComplet() {
  const motDePasse = process.env.SEED_PASSWORD;
  if (!motDePasse) return logger.warn('jeu d’essai ignoré : SEED_PASSWORD est requis');
  if ((await query("SELECT id FROM users WHERE email = 'secretaire2@nova.test'")).length) return;
  const hash = await bcrypt.hash(motDePasse, 10);
  const rand = rng(77);

  const inserer = async (table, d) => (await query(`INSERT INTO ${table} SET ?`, [d])).insertId;
  const chercher = async (sql, params) => (await query(sql, params))[0]?.id;
  const compte = async (email, prenom, nom, role, extra = {}) =>
    (await chercher('SELECT id FROM users WHERE email = ?', [email]))
    || inserer('users', { email, prenom, nom, role, password_hash: hash, ...extra });

  for (const [fi, [code, [nomFiliere, matieres]]] of Object.entries(FILIERES).entries()) {
    const filiereId = (await chercher('SELECT id FROM filieres WHERE code = ? OR nom = ?', [code, nomFiliere]))
      || await inserer('filieres', { code, nom: nomFiliere });
    const profs = [];
    for (let i = 1; i <= 4; i++) {
      profs.push(await compte(`prof.${code.toLowerCase()}${i}@nova.test`, PRENOMS[fi * 4 + i], NOMS[fi * 4 + i], 'enseignant'));
    }

    for (const [ni, [niveau, numeros]] of Object.entries(NIVEAUX).entries()) {
      const resp = await compte(`resp.${code.toLowerCase()}.${niveau.toLowerCase()}@nova.test`, 'Responsable', `${niveau} ${nomFiliere}`, 'responsable');
      await query('INSERT IGNORE INTO responsables_niveau SET ?', [{ filiere_id: filiereId, niveau, user_id: resp }]);

      // Structure : les semestres déjà présents sont conservés tels quels
      const nouveaux = new Set();
      for (const [s, numero] of numeros.entries()) {
        const cle = [filiereId, niveau, numero, ANNEE];
        if (await chercher('SELECT id FROM semestres WHERE filiere_id = ? AND niveau = ? AND numero = ? AND annee = ?', cle)) continue;
        const semestreId = await inserer('semestres', { filiere_id: filiereId, niveau, numero, annee: ANNEE });
        nouveaux.add(semestreId);
        const ues = [
          await inserer('ues', { semestre_id: semestreId, code: `UEF${numero}`, nom: 'Unité fondamentale' }),
          await inserer('ues', { semestre_id: semestreId, code: `UEM${numero}`, nom: 'Méthodologie et transversale' }),
        ];
        for (const [i, [coefficient, credits, td, tp, exam]] of PROFILS.entries()) {
          await inserer('modules', {
            ue_id: ues[i < 2 ? 0 : 1], code: `${code}-${niveau}-S${numero}-${i + 1}`,
            nom: `${matieres[(ni + s * 4 + i) % matieres.length]} (${niveau})`,
            coefficient, credits, poids_td: td, poids_tp: tp, poids_exam: exam, enseignant_id: profs[(ni + i) % profs.length],
          });
        }
      }

      const etudiants = [];
      for (let g = 1; g <= 3; g++) {
        for (let k = 1; k <= 4; k++) {
          const matricule = `9${fi + 1}${ni + 1}${g}0${k}`;
          if (await chercher('SELECT id FROM etudiants WHERE matricule = ?', [matricule])) continue;
          const n = (fi * 60 + ni * 12 + (g - 1) * 4 + k);
          const fiche = { nom: NOMS[n % NOMS.length], prenom: PRENOMS[(n * 3) % PRENOMS.length], email: `e${matricule}@etu.nova.test` };
          const id = await inserer('etudiants', { ...fiche, matricule, filiere_id: filiereId, niveau, groupe: `G${g}` });
          await compte(fiche.email, fiche.prenom, fiche.nom, 'etudiant', { etudiant_id: id });
          etudiants.push({ id, force: 7 + rand() * 9 });
        }
      }

      // Notes des nouveaux étudiants. Semestre 1 : validé et publié. Semestre 2 : en cours (non validé).
      const semestres = await query('SELECT id, numero FROM semestres WHERE filiere_id = ? AND niveau = ? AND annee = ? ORDER BY numero', [filiereId, niveau, ANNEE]);
      for (const [s, sem] of semestres.entries()) {
        const modules = await query('SELECT m.* FROM modules m JOIN ues u ON u.id = m.ue_id WHERE u.semestre_id = ? ORDER BY m.id', [sem.id]);
        const lignes = [];
        for (const [i, m] of modules.entries()) {
          if (!nouveaux.has(sem.id) && !m.valide) continue;
          if (nouveaux.has(sem.id) && s === 1 && code === 'MATH' && i === modules.length - 1) continue; // à saisir
          for (const e of etudiants) {
            const base = e.force + (s ? (rand() - 0.5) * 4 : 0);
            for (const type of ['td', 'tp', 'exam']) {
              if (!(m[`poids_${type}`] > 0)) continue;
              const valeur = Math.round(Math.min(20, Math.max(0, base + (rand() - 0.5) * 7)) * 4) / 4;
              lignes.push([e.id, m.id, type, valeur, m.enseignant_id || resp]);
            }
          }
        }
        if (lignes.length) await query('INSERT IGNORE INTO notes (etudiant_id, module_id, type, valeur, auteur_id) VALUES ?', [lignes]);
        if (nouveaux.has(sem.id) && s === 0) {
          await query('UPDATE modules m JOIN ues u ON u.id = m.ue_id SET m.verrouille = 1, m.valide = 1 WHERE u.semestre_id = ?', [sem.id]);
          await query('UPDATE semestres SET publie = 1 WHERE id = ?', [sem.id]);
        }
      }
    }
  }
  await compte('secretaire3@nova.test', 'Sabrina', 'Secrétaire', 'scolarite');
  await compte('secretaire2@nova.test', 'Nawel', 'Secrétaire', 'scolarite'); // en dernier : marque la fin
  logger.info('jeu d’essai étendu ajouté (voir DEMO_COMPTES.md)');
}

module.exports = { seedComplet };

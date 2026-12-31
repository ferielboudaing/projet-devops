'use strict';
const { query } = require('../db');
const engine = require('../engine/calcul');
const { notFound } = require('../errors');

/** Charge un semestre avec ses UE et modules. */
async function chargerSemestre(id) {
  const [sem] = await query(
    'SELECT s.*, f.code AS filiere_code, f.nom AS filiere_nom FROM semestres s JOIN filieres f ON f.id = s.filiere_id WHERE s.id = ?',
    [id]
  );
  if (!sem) throw notFound('Semestre introuvable');
  const ues = await query('SELECT * FROM ues WHERE semestre_id = ? ORDER BY id', [id]);
  const modules = await query(
    'SELECT m.* FROM modules m JOIN ues u ON u.id = m.ue_id WHERE u.semestre_id = ? ORDER BY m.id',
    [id]
  );
  for (const u of ues) u.modules = modules.filter((m) => m.ue_id === u.id);
  return { sem, ues, modules };
}

/** Notes du semestre : { [etudiantId]: { [moduleId]: { cc, td, tp, exam, rattrapage } } } */
async function notesParEtudiant(semestreId, etudiantId = null) {
  const params = etudiantId ? [semestreId, etudiantId] : [semestreId];
  const rows = await query(
    `SELECT n.etudiant_id, n.module_id, n.type, n.valeur FROM notes n
     JOIN modules m ON m.id = n.module_id JOIN ues u ON u.id = m.ue_id
     WHERE u.semestre_id = ? ${etudiantId ? 'AND n.etudiant_id = ?' : ''}`,
    params
  );
  const map = {};
  for (const r of rows) {
    map[r.etudiant_id] ||= {};
    map[r.etudiant_id][r.module_id] ||= {};
    map[r.etudiant_id][r.module_id][r.type] = r.valeur;
  }
  return map;
}

/** Résultats de tous les étudiants d'un semestre + statistiques globales et par module. */
async function resultatsSemestre(id, { groupe } = {}) {
  const { sem, ues, modules } = await chargerSemestre(id);
  const etudiants = await query(
    'SELECT id, matricule, nom, prenom, groupe FROM etudiants WHERE filiere_id = ? AND niveau = ? AND (? IS NULL OR groupe = ?) ORDER BY nom, prenom',
    [sem.filiere_id, sem.niveau, groupe || null, groupe || null]
  );
  const notes = await notesParEtudiant(id);
  const lignes = etudiants.map((e) => ({ etudiant: e, ...engine.calculerSemestre(sem, ues, notes[e.id] || {}) }));

  const compte = (d) => lignes.filter((l) => l.decision === d).length;
  const stats = {
    ...engine.statistiques(lignes.map((l) => l.moyenne), sem.seuil),
    total: lignes.length,
    valides: compte('valide'),
    ajournes: compte('ajourne'),
    incomplets: compte('incomplet'),
  };
  const statsModules = modules.map((m) => {
    const moys = lignes.map((l) => {
      for (const u of l.ues) {
        const r = u.modules.find((x) => x.id === m.id);
        if (r) return r.moyenne;
      }
      return null;
    });
    return {
      id: m.id,
      code: m.code,
      nom: m.nom,
      enseignant_id: m.enseignant_id,
      verrouille: m.verrouille,
      ...engine.statistiques(moys, sem.seuil),
    };
  });
  const structure = ues.map((u) => ({
    id: u.id, code: u.code, nom: u.nom,
    modules: u.modules.map((m) => ({ id: m.id, code: m.code, nom: m.nom, coefficient: m.coefficient, credits: m.credits })),
  }));
  return { semestre: sem, ues: structure, lignes, stats, statsModules };
}

/**
 * Étudiants admis par la moyenne ANNUELLE de la session normale : ils n'ont aucun rattrapage à passer.
 * Tant que l'autre semestre est incomplet, personne n'est dispensé à ce titre.
 */
async function dispensesParAnnee(sem) {
  const ids = await query('SELECT id FROM semestres WHERE filiere_id = ? AND niveau = ? AND annee = ?', [sem.filiere_id, sem.niveau, sem.annee]);
  if (ids.length !== 2 || !sem.compensation) return new Set();
  const semestres = [];
  for (const { id } of ids) semestres.push({ ...(await chargerSemestre(id)), notes: await notesParEtudiant(id) });
  const etudiants = Object.keys(semestres[0].notes);
  return new Set(etudiants.filter((e) => {
    const calculs = semestres.map((s) => engine.calculerSemestre(s.sem, s.ues, engine.sansRattrapage(s.notes[e] || {})));
    return engine.calculerAnnee(calculs, sem.seuil).decision === 'admis';
  }).map(Number));
}

/** Moyennes annuelles d'une filière et d'un niveau : les deux semestres de l'année du semestre donné. */
async function resultatsAnnee(semestreId, { groupe } = {}) {
  const { sem } = await chargerSemestre(semestreId);
  const ids = await query('SELECT id FROM semestres WHERE filiere_id = ? AND niveau = ? AND annee = ? ORDER BY numero',
    [sem.filiere_id, sem.niveau, sem.annee]);
  const semestres = [];
  for (const { id } of ids) semestres.push(await resultatsSemestre(id, { groupe }));
  const lignes = (semestres[0]?.lignes || []).map(({ etudiant }) => {
    const parSemestre = semestres.map((r) => r.lignes.find((l) => l.etudiant.id === etudiant.id));
    return {
      etudiant,
      moyennes: parSemestre.map((l) => l.moyenne),
      ...engine.calculerAnnee(parSemestre, semestres[0].semestre.seuil, Boolean(semestres[0].semestre.compensation)),
    };
  });
  return { semestres: semestres.map((r) => r.semestre.numero), annee: sem.annee, niveau: sem.niveau, seuil: sem.seuil, lignes };
}

/** Relevé complet d'un étudiant (tous ses semestres, avec moyenne annuelle). */
async function releveEtudiant(etudiantId, { seulementPublie = false } = {}) {
  const [etu] = await query(
    `SELECT e.*, f.nom AS filiere_nom, f.code AS filiere_code
     FROM etudiants e JOIN filieres f ON f.id = e.filiere_id WHERE e.id = ?`,
    [etudiantId]
  );
  if (!etu) throw notFound('Étudiant introuvable');
  const sems = await query(
    `SELECT id FROM semestres WHERE filiere_id = ?
       AND (niveau = ? OR id IN (SELECT u.semestre_id FROM notes n JOIN modules m ON m.id = n.module_id
                                 JOIN ues u ON u.id = m.ue_id WHERE n.etudiant_id = ?))
       ${seulementPublie ? 'AND publie = 1' : ''} ORDER BY annee, niveau, numero`,
    [etu.filiere_id, etu.niveau, etudiantId]
  );
  const semestres = [];
  for (const { id } of sems) {
    const { sem, ues } = await chargerSemestre(id);
    const notes = (await notesParEtudiant(id, etudiantId))[etudiantId] || {};
    const calc = engine.calculerSemestre(sem, ues, notes);
    for (const u of calc.ues) for (const m of u.modules) m.notes = notes[m.id] || {};
    semestres.push({
      semestre: { id: sem.id, niveau: sem.niveau, numero: sem.numero, annee: sem.annee, seuil: sem.seuil, publie: sem.publie },
      compensation: sem.compensation,
      ...calc,
    });
  }
  const parAnnee = {};
  for (const s of semestres) (parAnnee[`${s.semestre.annee}|${s.semestre.niveau}`] ||= []).push(s);
  const annees = Object.entries(parAnnee).map(([k, list]) => {
    const [annee, niveau] = k.split('|');
    return { annee, niveau, ...engine.calculerAnnee(list, list[0].semestre.seuil, Boolean(list[0].compensation)) };
  });
  return { etudiant: etu, semestres, annees };
}

module.exports = { chargerSemestre, notesParEtudiant, resultatsSemestre, resultatsAnnee, releveEtudiant, dispensesParAnnee };

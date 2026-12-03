'use strict';
/**
 * Moteur de calcul LMD de Nova (fonctions pures, sans accès base de données).
 *
 * Règles (paramétrables par semestre) :
 *  - Moyenne de module = moyenne pondérée des composantes (CC, TD, TP, Examen).
 *    Une composante dont le poids est 0 n'est pas utilisée.
 *  - Rattrapage : remplace la note d'examen ('remplace') ou la meilleure des deux ('max').
 *  - Moyenne d'UE = moyenne des modules pondérée par leurs coefficients.
 *  - Moyenne de semestre = moyenne des UE pondérée par leurs coefficients.
 *  - Chaque niveau est arrondi à 2 décimales ; la validation se fait sur la valeur arrondie.
 *  - UE acquise si moyenne >= seuil, ou par compensation si la moyenne du semestre >= seuil.
 *  - Crédits : une UE acquise donne tous ses crédits ; sinon seuls les modules >= seuil comptent.
 *  - Semestre validé : moyenne >= seuil (avec compensation) ou toutes les UE acquises directement.
 */

const COMPOSANTES = ['cc', 'td', 'tp', 'exam'];
const DEFAUTS = { seuil: 10, compensation: true, rattrapage_mode: 'remplace' };

/** Arrondi à 2 décimales (demi vers le haut, robuste aux erreurs flottantes). */
function arrondi(x) {
  return Math.round(x * 100 + 1e-9) / 100;
}

function moyenneModule(notes, poids, rattrapageMode = 'remplace') {
  let somme = 0;
  let total = 0;
  const manquantes = [];
  for (const c of COMPOSANTES) {
    const p = Number(poids[`poids_${c}`] || 0);
    if (p <= 0) continue;
    let v = notes[c];
    if (c === 'exam' && notes.rattrapage != null) {
      v = rattrapageMode === 'max' && v != null ? Math.max(v, notes.rattrapage) : notes.rattrapage;
    }
    if (v == null) {
      manquantes.push(c);
      continue;
    }
    somme += v * p;
    total += p;
  }
  if (total === 0 || manquantes.length > 0) return { moyenne: null, complet: false, manquantes };
  return { moyenne: arrondi(somme / total), complet: true, manquantes: [] };
}

function moyennePonderee(items) {
  const total = items.reduce((s, i) => s + i.poids, 0);
  if (total <= 0) return null;
  return arrondi(items.reduce((s, i) => s + i.valeur * i.poids, 0) / total);
}

/**
 * @param {object} params   { seuil, compensation, rattrapage_mode }
 * @param {Array}  ues      [{id, code, nom, coefficient, credits, modules:[{id, code, nom, coefficient, credits, poids_*}]}]
 * @param {object} notesParModule  { [moduleId]: { cc, td, tp, exam, rattrapage } }
 */
function calculerSemestre(params, ues, notesParModule) {
  const { seuil, compensation, rattrapage_mode } = { ...DEFAUTS, ...params };
  const seuilN = Number(seuil);

  const uesRes = ues.map((ue) => {
    const modules = ue.modules.map((m) => {
      const r = moyenneModule(notesParModule[m.id] || {}, m, rattrapage_mode);
      return {
        id: m.id,
        code: m.code,
        nom: m.nom,
        coefficient: Number(m.coefficient),
        credits: Number(m.credits),
        ...r,
        valide: r.complet && r.moyenne >= seuilN,
      };
    });
    const complet = modules.length > 0 && modules.every((m) => m.complet);
    const moyenne = complet
      ? moyennePonderee(modules.map((m) => ({ valeur: m.moyenne, poids: m.coefficient })))
      : null;
    return {
      id: ue.id,
      code: ue.code,
      nom: ue.nom,
      coefficient: Number(ue.coefficient),
      credits: Number(ue.credits),
      modules,
      complet,
      moyenne,
    };
  });

  const complet = uesRes.length > 0 && uesRes.every((u) => u.complet);
  const moyenne = complet
    ? moyennePonderee(uesRes.map((u) => ({ valeur: u.moyenne, poids: u.coefficient })))
    : null;
  const semestreOk = moyenne != null && moyenne >= seuilN;

  let creditsAcquis = 0;
  for (const u of uesRes) {
    if (!u.complet) {
      u.acquise = null;
      continue;
    }
    if (u.moyenne >= seuilN) u.acquise = 'directe';
    else if (compensation && semestreOk) u.acquise = 'compensation';
    else u.acquise = 'non';
    creditsAcquis +=
      u.acquise !== 'non'
        ? u.credits
        : u.modules.filter((m) => m.valide).reduce((s, m) => s + m.credits, 0);
  }

  const creditsTotal = uesRes.reduce((s, u) => s + u.credits, 0);
  let decision = 'incomplet';
  if (complet) {
    const toutesDirectes = uesRes.every((u) => u.acquise === 'directe');
    decision = semestreOk && (compensation || toutesDirectes) ? 'valide' : 'ajourne';
  }
  return { ues: uesRes, moyenne, complet, decision, creditsAcquis, creditsTotal };
}

/** Moyenne annuelle pondérée par les crédits des semestres. */
function calculerAnnee(resultatsSemestres, seuil = 10) {
  if (resultatsSemestres.length === 0 || resultatsSemestres.some((s) => !s.complet)) {
    return { moyenne: null, decision: 'incomplet' };
  }
  const moyenne = moyennePonderee(
    resultatsSemestres.map((s) => ({ valeur: s.moyenne, poids: s.creditsTotal || 1 }))
  );
  const tousValides = resultatsSemestres.every((s) => s.decision === 'valide');
  return { moyenne, decision: tousValides || moyenne >= Number(seuil) ? 'admis' : 'ajourne' };
}

/** Statistiques sur une liste de moyennes (les null sont ignorées). */
function statistiques(moyennes, seuil = 10) {
  const v = moyennes.filter((m) => m != null).sort((a, b) => a - b);
  const distribution = Array(10).fill(0); // tranches de 2 points : 0-2, 2-4 ... 18-20
  for (const m of v) distribution[Math.min(9, Math.floor(m / 2))]++;
  if (v.length === 0) {
    return { effectif: 0, moyenne: null, min: null, max: null, mediane: null, tauxReussite: null, distribution };
  }
  const mid = Math.floor(v.length / 2);
  return {
    effectif: v.length,
    moyenne: arrondi(v.reduce((s, x) => s + x, 0) / v.length),
    min: v[0],
    max: v[v.length - 1],
    mediane: v.length % 2 ? v[mid] : arrondi((v[mid - 1] + v[mid]) / 2),
    tauxReussite: arrondi((v.filter((x) => x >= Number(seuil)).length / v.length) * 100),
    distribution,
  };
}

module.exports = { arrondi, moyenneModule, calculerSemestre, calculerAnnee, statistiques, COMPOSANTES };

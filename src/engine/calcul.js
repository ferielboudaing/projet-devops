'use strict';
/**
 * Moteur de calcul LMD de Nova (fonctions pures, sans accès base de données).
 *
 * Règles (paramétrables par semestre) :
 *  - Moyenne de module = moyenne pondérée des composantes (CC, TD, TP, Examen).
 *    Une composante dont le poids est 0 n'est pas utilisée.
 *  - Rattrapage : remplace la note d'examen ('remplace') ou la meilleure des deux ('max').
 *  - Moyenne d'UE = moyenne des modules pondérée par leurs coefficients.
 *  - Coefficient et crédits d'une UE = somme de ceux de ses modules.
 *  - Rattrapage : convocation si module < seuil ET UE non acquise (ni directement, ni par compensation),
 *    d'après les seules notes de la session normale.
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

/** Contrôle continu calculé : (TD + TP) / 2, ou la seule des deux notes que le module prévoit. */
function controleContinu(notes, poids) {
  const prevues = ['td', 'tp'].filter((c) => Number(poids[`poids_${c}`]) > 0);
  if (!prevues.length || prevues.some((c) => notes[c] == null)) return null;
  return arrondi(prevues.reduce((s, c) => s + Number(notes[c]), 0) / prevues.length);
}

/** Session de la note d'examen retenue : « N » (normale), « R » (rattrapage), null si aucune note. */
function sessionExamen({ exam, rattrapage }, mode = 'remplace') {
  if (rattrapage != null && (mode !== 'max' || exam == null || rattrapage > exam)) return 'R';
  return exam != null ? 'N' : null;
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
  notesParModule = retirerRattrapagesInutiles(params, ues, notesParModule);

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
        cc: controleContinu(notesParModule[m.id] || {}, m),
        session: sessionExamen(notesParModule[m.id] || {}, rattrapage_mode),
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
      coefficient: modules.reduce((t, m) => t + m.coefficient, 0),
      credits: modules.reduce((t, m) => t + m.credits, 0),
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

/** Une note de rattrapage devenue sans objet (module acquis après correction) n'est pas prise en compte. */
function retirerRattrapagesInutiles(params, ues, notes) {
  if (!Object.values(notes).some((n) => n.rattrapage != null)) return notes;
  const convoques = new Set(modulesRattrapage(params, ues, notes));
  const poids = new Map(ues.flatMap((u) => u.modules).map((m) => [String(m.id), m]));
  return Object.fromEntries(Object.entries(notes).map(([id, n]) => {
    const sessionNormale = poids.get(id) && moyenneModule({ ...n, rattrapage: null }, poids.get(id));
    return [id, sessionNormale?.complet && !convoques.has(Number(id)) ? { ...n, rattrapage: null } : n];
  }));
}

/** Notes de la session normale uniquement. */
const sansRattrapage = (notes) => Object.fromEntries(Object.entries(notes).map(([id, n]) => [id, { ...n, rattrapage: null }]));

/** Identifiants des modules où l'étudiant est convoqué au rattrapage (calcul sur la session normale). */
function modulesRattrapage(params, ues, notesParModule) {
  return calculerSemestre(params, ues, sansRattrapage(notesParModule))
    .ues.filter((u) => u.acquise === 'non' || u.acquise === null)
    .flatMap((u) => u.modules.filter((m) => m.complet && !m.valide).map((m) => m.id));
}

/**
 * Résultat annuel : il faut les DEUX semestres complets. Année admise si les deux sont validés,
 * ou par compensation annuelle (moyenne >= seuil) lorsque la compensation est activée.
 */
function calculerAnnee(semestres, seuil = 10, compensation = true) {
  if (semestres.length !== 2 || semestres.some((s) => !s.complet)) {
    return { moyenne: null, decision: 'incomplet', creditsAcquis: null };
  }
  const moyenne = arrondi((semestres[0].moyenne + semestres[1].moyenne) / 2);
  const tousValides = semestres.every((s) => s.decision === 'valide');
  const admis = tousValides || (compensation && moyenne >= Number(seuil));
  const creditsAcquis = semestres.reduce((t, s) => t + (admis ? s.creditsTotal : s.creditsAcquis), 0);
  return { moyenne, decision: admis ? 'admis' : 'ajourne', creditsAcquis, parCompensation: admis && !tousValides };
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

module.exports = { arrondi, moyenneModule, calculerSemestre, calculerAnnee, modulesRattrapage, sansRattrapage, statistiques, COMPOSANTES };

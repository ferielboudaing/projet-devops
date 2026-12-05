'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { arrondi, moyenneModule, calculerSemestre, calculerAnnee, statistiques } = require('../src/engine/calcul');

const poids = { poids_cc: 40, poids_td: 0, poids_tp: 0, poids_exam: 60 };

test('arrondi : demi vers le haut et robuste aux flottants', () => {
  assert.equal(arrondi(9.995), 10);
  assert.equal(arrondi(12.344), 12.34);
  assert.equal(arrondi(1.005), 1.01);
});

test('moyenne de module pondérée (40% CC / 60% examen)', () => {
  const r = moyenneModule({ cc: 10, exam: 15 }, poids);
  assert.equal(r.moyenne, 13); // (10*40 + 15*60) / 100
  assert.equal(r.complet, true);
});

test('composante manquante => module incomplet', () => {
  const r = moyenneModule({ cc: 10 }, poids);
  assert.equal(r.moyenne, null);
  assert.deepEqual(r.manquantes, ['exam']);
});

test('composante de poids 0 ignorée', () => {
  assert.equal(moyenneModule({ exam: 8 }, { poids_cc: 0, poids_exam: 60 }).moyenne, 8);
});

test('rattrapage : remplace ou meilleure note', () => {
  assert.equal(moyenneModule({ cc: 10, exam: 4, rattrapage: 12 }, poids, 'remplace').moyenne, 11.2);
  assert.equal(moyenneModule({ cc: 10, exam: 14, rattrapage: 12 }, poids, 'remplace').moyenne, 11.2);
  assert.equal(moyenneModule({ cc: 10, exam: 14, rattrapage: 12 }, poids, 'max').moyenne, 12.4);
});

test('limites : 0 et 20', () => {
  assert.equal(moyenneModule({ cc: 0, exam: 0 }, poids).moyenne, 0);
  assert.equal(moyenneModule({ cc: 20, exam: 20 }, poids).moyenne, 20);
});

// Structure de test : UE1 (coef 2, 6 crédits) = M1 (coef 1) + M2 (coef 1) ; UE2 (coef 1, 3 crédits) = M3
const m = (id, coef, credits) => ({ id, code: `M${id}`, nom: `Module ${id}`, coefficient: coef, credits, poids_exam: 100 });
const ues = [
  { id: 1, code: 'UE1', nom: 'UE1', coefficient: 2, credits: 6, modules: [m(1, 1, 3), m(2, 1, 3)] },
  { id: 2, code: 'UE2', nom: 'UE2', coefficient: 1, credits: 3, modules: [m(3, 1, 3)] },
];
const n = (a, b, c) => ({ 1: { exam: a }, 2: { exam: b }, 3: { exam: c } });

test('semestre validé directement', () => {
  const r = calculerSemestre({}, ues, n(12, 14, 10));
  assert.equal(r.ues[0].moyenne, 13);
  assert.equal(r.moyenne, 12); // (13*2 + 10*1) / 3 = 12
  assert.equal(r.decision, 'valide');
  assert.equal(r.creditsAcquis, 9);
  assert.equal(r.ues.every((u) => u.acquise === 'directe'), true);
});

test('UE acquise par compensation', () => {
  const r = calculerSemestre({}, ues, n(16, 16, 6));
  assert.equal(r.moyenne, 12.67);
  assert.equal(r.ues[1].acquise, 'compensation');
  assert.equal(r.creditsAcquis, 9);
  assert.equal(r.decision, 'valide');
});

test('sans compensation : UE non acquise => ajourné, crédits au module', () => {
  const r = calculerSemestre({ compensation: false }, ues, n(16, 16, 6));
  assert.equal(r.ues[1].acquise, 'non');
  assert.equal(r.creditsAcquis, 6);
  assert.equal(r.decision, 'ajourne');
});

test('semestre ajourné : crédits des seuls modules validés', () => {
  const r = calculerSemestre({}, ues, n(12, 4, 4)); // UE1 = 8, UE2 = 4, semestre = 6.67
  assert.equal(r.decision, 'ajourne');
  assert.equal(r.creditsAcquis, 3); // seul M1 (12) est validé
});

test('seuil limite : 10.00 validé, 9.99 non', () => {
  assert.equal(calculerSemestre({}, ues, n(10, 10, 10)).decision, 'valide');
  const r = calculerSemestre({ compensation: false }, ues, n(9.99, 9.99, 9.99));
  assert.equal(r.moyenne, 9.99);
  assert.equal(r.decision, 'ajourne');
});

test('notes manquantes => incomplet, aucune moyenne', () => {
  const r = calculerSemestre({}, ues, { 1: { exam: 10 }, 2: { exam: 10 } });
  assert.equal(r.moyenne, null);
  assert.equal(r.decision, 'incomplet');
  assert.equal(r.ues[1].acquise, null);
});

test('moyenne annuelle pondérée par les crédits', () => {
  const s1 = { complet: true, moyenne: 12, creditsTotal: 30, decision: 'valide' };
  const s2 = { complet: true, moyenne: 8, creditsTotal: 30, decision: 'ajourne' };
  assert.deepEqual(calculerAnnee([s1, s2]), { moyenne: 10, decision: 'admis' });
  assert.equal(calculerAnnee([s1, { ...s2, complet: false }]).decision, 'incomplet');
});

test('statistiques : distribution, taux de réussite, médiane', () => {
  const s = statistiques([4, 8, 10, 12, 20, null]);
  assert.equal(s.effectif, 5);
  assert.equal(s.moyenne, 10.8);
  assert.equal(s.mediane, 10);
  assert.equal(s.tauxReussite, 60);
  assert.equal(s.distribution[9], 1); // 20 dans la dernière tranche
  assert.equal(statistiques([]).moyenne, null);
});

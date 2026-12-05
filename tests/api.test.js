'use strict';
// Tests d'intégration : nécessitent une base MySQL/MariaDB accessible (variables DB_*).
// Ils sont ignorés (skip) si la base n'est pas joignable. Base utilisée : nova_test (jamais « nova »).
const crypto = require('crypto');
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'nova_test';
process.env.SEED_PASSWORD = crypto.randomBytes(8).toString('hex');
process.env.LOGIN_MAX_ATTEMPTS = '1000';

const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../src/migrate');
const { seed } = require('../src/seed');
const { createApp } = require('../src/app');
const { pool } = require('../src/db');

const PWD = process.env.SEED_PASSWORD;
const ctx = { ok: false, base: '', tokens: {} };

async function api(method, path, { token, body, csv } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  if (csv) headers['Content-Type'] = 'text/csv';
  const r = await fetch(ctx.base + path, { method, headers, body: csv ?? (body ? JSON.stringify(body) : undefined) });
  const type = r.headers.get('content-type') || '';
  const data = type.includes('json') ? await r.json() : type.includes('pdf') ? Buffer.from(await r.arrayBuffer()) : await r.text();
  return { status: r.status, data };
}
const login = async (email) => (await api('POST', '/api/auth/login', { body: { email, password: PWD } })).data.token;
const it = (nom, fn) => test(nom, async (t) => (ctx.ok ? fn(t) : t.skip('base de données indisponible')));

test.before(async () => {
  try {
    await migrate();
    await seed({ force: true });
    const server = createApp().listen(0);
    ctx.server = server;
    ctx.base = `http://127.0.0.1:${server.address().port}`;
    ctx.ok = true;
    for (const [k, e] of Object.entries({ admin: 'admin@nova.test', scol: 'scolarite@nova.test', jury: 'jury@nova.test',
      algo: 'prof.algo@nova.test', math: 'prof.math@nova.test', etu1: 'etudiant1@nova.test', etu2: 'etudiant2@nova.test' })) {
      ctx.tokens[k] = await login(e);
    }
  } catch (e) {
    console.warn('Base indisponible, tests d\'intégration ignorés :', e.message);
  }
});
test.after(async () => {
  ctx.server?.close();
  await pool.end();
});

it('health : application et base opérationnelles', async () => {
  const r = await api('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.db, 'up');
});

it('authentification : refus sans jeton et avec mauvais mot de passe', async () => {
  assert.equal((await api('GET', '/api/etudiants')).status, 401);
  const r = await api('POST', '/api/auth/login', { body: { email: 'admin@nova.test', password: 'faux' } });
  assert.equal(r.status, 401);
});

it('rôles : l\'enseignant ne peut pas modifier la structure, l\'étudiant ne voit pas la liste des étudiants', async () => {
  assert.equal((await api('POST', '/api/filieres', { token: ctx.tokens.algo, body: { code: 'X', nom: 'X' } })).status, 403);
  assert.equal((await api('GET', '/api/etudiants', { token: ctx.tokens.etu1 })).status, 403);
  assert.equal((await api('GET', '/api/users', { token: ctx.tokens.scol })).status, 200); // liste réduite aux enseignants
  assert.equal((await api('POST', '/api/users', { token: ctx.tokens.scol, body: {} })).status, 403);
});

it('validation : filière sans nom refusée, injection SQL traitée comme du texte', async () => {
  assert.equal((await api('POST', '/api/filieres', { token: ctx.tokens.admin, body: { code: 'X' } })).status, 400);
  const r = await api('GET', '/api/etudiants?q=' + encodeURIComponent("' OR 1=1 --"), { token: ctx.tokens.admin });
  assert.equal(r.status, 200);
  assert.equal(r.data.length, 0);
});

it('résultats du semestre : 12 étudiants, statistiques cohérentes', async () => {
  const r = await api('GET', '/api/resultats/semestre/1', { token: ctx.tokens.scol });
  assert.equal(r.status, 200);
  assert.equal(r.data.lignes.length, 12);
  assert.equal(r.data.stats.total, 12);
  assert.equal(r.data.stats.valides + r.data.stats.ajournes + r.data.stats.incomplets, 12);
  assert.equal(r.data.statsModules.length, 6);
  assert.equal(r.data.lignes[0].creditsTotal, 30);
});

it('l\'enseignant ne voit pas les résultats nominatifs, seulement les stats de ses modules', async () => {
  const r = await api('GET', '/api/resultats/semestre/1', { token: ctx.tokens.math });
  assert.equal(r.data.lignes.length, 0);
  assert.equal(r.data.statsModules.length, 2);
});

it('verrouillage : saisie refusée sur module verrouillé, déverrouillage motivé puis saisie et recalcul', async () => {
  const saisie = (token, valeur, module_id = 1) =>
    api('PUT', '/api/notes', { token, body: { module_id, notes: [{ etudiant_id: 1, type: 'exam', valeur }] } });
  let r = await saisie(ctx.tokens.algo, 12);
  assert.equal(r.status, 422);
  assert.match(r.data.erreurs[0].erreur, /verrouillé/);

  assert.equal((await api('POST', '/api/modules/1/verrou', { token: ctx.tokens.jury, body: { verrouille: false } })).status, 400); // motif requis
  r = await api('POST', '/api/modules/1/verrou', { token: ctx.tokens.jury, body: { verrouille: false, motif: 'Erreur de saisie signalée' } });
  assert.equal(r.status, 200);

  assert.equal((await saisie(ctx.tokens.math, 12)).status, 403); // module d'une autre enseignante
  r = await saisie(ctx.tokens.algo, 25);
  assert.equal(r.status, 422);
  assert.match(r.data.erreurs[0].erreur, /entre 0 et 20/);

  r = await saisie(ctx.tokens.algo, '14,5');
  assert.equal(r.status, 200);
  assert.equal(r.data.enregistrees, 1);
  const grille = await api('GET', '/api/notes?module_id=1', { token: ctx.tokens.algo });
  assert.equal(grille.data.etudiants.find((e) => e.id === 1).notes.exam, 14.5);
  assert.deepEqual(grille.data.composantes, ['cc', 'exam', 'rattrapage']);
});

it('import CSV de notes : aperçu avec rapport d\'erreurs ligne par ligne', async () => {
  const csv = 'matricule;module;type;valeur\n20241000;ALG3;cc;13,5\n99999;ALG3;cc;10\n20241001;ALG3;tp;10\n20241001;ALG3;cc;42\n';
  const r = await api('POST', '/api/notes/import?apercu=1', { token: ctx.tokens.algo, csv });
  assert.equal(r.status, 200);
  assert.equal(r.data.apercu, true);
  assert.equal(r.data.valides, 1);
  assert.deepEqual(r.data.erreurs.map((e) => e.ligne), [3, 4, 5]);
  const vrai = await api('POST', '/api/notes/import', { token: ctx.tokens.algo, csv });
  assert.equal(vrai.data.enregistrees, 1);
  assert.equal((await api('POST', '/api/notes/import', { token: ctx.tokens.algo, csv: 'a,b\n1,2' })).status, 400);
});

it('publication : refusée tant qu\'un module est déverrouillé, puis relevé PDF réservé à l\'étudiant concerné', async () => {
  const pub = await api('POST', '/api/semestres/1/publication', { token: ctx.tokens.jury, body: { publie: true } });
  assert.equal(pub.status, 409);
  await api('POST', '/api/modules/1/verrou', { token: ctx.tokens.jury, body: { verrouille: true } });
  assert.equal((await api('POST', '/api/semestres/1/publication', { token: ctx.tokens.jury, body: { publie: true } })).status, 200);

  const r = await api('GET', '/api/releve/1', { token: ctx.tokens.etu1 });
  assert.equal(r.status, 200);
  assert.equal(r.data.semestres.length, 1);
  assert.equal((await api('GET', '/api/releve/2', { token: ctx.tokens.etu1 })).status, 403);
  const pdf = await api('GET', '/api/releve/1/pdf', { token: ctx.tokens.etu1 });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
});

it('structure : modification refusée sur un semestre publié', async () => {
  const r = await api('PUT', '/api/modules/1', { token: ctx.tokens.admin, body: { coefficient: 9 } });
  assert.equal(r.status, 409);
});

it('dépublication motivée : l\'étudiant ne voit plus rien', async () => {
  assert.equal((await api('POST', '/api/semestres/1/publication', { token: ctx.tokens.jury, body: { publie: false } })).status, 400);
  await api('POST', '/api/semestres/1/publication', { token: ctx.tokens.jury, body: { publie: false, motif: 'Vérification' } });
  assert.equal((await api('GET', '/api/releve/1', { token: ctx.tokens.etu1 })).data.semestres.length, 0);
  assert.equal((await api('GET', '/api/releve/1/pdf', { token: ctx.tokens.etu1 })).status, 404);
  await api('POST', '/api/semestres/1/publication', { token: ctx.tokens.jury, body: { publie: true } });
});

it('réclamations : une seule ouverte par module, traitement par l\'enseignant du module', async () => {
  const dep = (token) => api('POST', '/api/reclamations', { token, body: { module_id: 1, motif: 'Ma note me semble erronée.' } });
  assert.equal((await dep(ctx.tokens.etu1)).status, 409); // déjà une réclamation (seed)
  const r = await dep(ctx.tokens.etu2);
  assert.equal(r.status, 201);
  assert.equal((await api('PATCH', `/api/reclamations/${r.data.id}`, { token: ctx.tokens.math, body: { statut: 'rejetee', reponse: 'x' } })).status, 403);
  assert.equal((await api('PATCH', `/api/reclamations/${r.data.id}`, { token: ctx.tokens.algo, body: { statut: 'rejetee' } })).status, 400); // réponse requise
  const t = await api('PATCH', `/api/reclamations/${r.data.id}`, { token: ctx.tokens.algo, body: { statut: 'acceptee', reponse: 'Note corrigée.' } });
  assert.equal(t.status, 200);
  const liste = await api('GET', '/api/reclamations', { token: ctx.tokens.etu2 });
  assert.equal(liste.data.length, 1);
  assert.equal(liste.data[0].statut, 'acceptee');
});

it('import CSV d\'étudiants et export CSV des résultats', async () => {
  const csv = 'matricule,nom,prenom,filiere,niveau\n20249999,Test,Import,INFO,L2\n20249998,Test,Mauvais,ZZZ,L2\n';
  const r = await api('POST', '/api/etudiants/import', { token: ctx.tokens.scol, csv });
  assert.equal(r.data.importes, 1);
  assert.equal(r.data.erreurs[0].ligne, 3);
  const exp = await api('GET', '/api/resultats/semestre/1/export', { token: ctx.tokens.jury });
  assert.equal(exp.status, 200);
  assert.match(exp.data, /Matricule;Nom;Prénom/);
});

it('journal : les déverrouillages et saisies sont tracés ; métriques exposées', async () => {
  const h = await api('GET', '/api/historique', { token: ctx.tokens.admin });
  const actions = h.data.map((x) => x.action);
  assert.ok(actions.includes('deverrouillage'));
  assert.ok(actions.includes('saisie_notes'));
  assert.equal((await api('GET', '/api/historique', { token: ctx.tokens.algo })).status, 403);
  const m = await api('GET', '/metrics');
  assert.match(m.data, /nova_notes_enregistrees_total/);
});

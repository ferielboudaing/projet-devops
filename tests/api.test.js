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
const ExcelJS = require('exceljs');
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
    for (const [k, e] of Object.entries({ admin: 'admin@nova.test', scol: 'scolarite@nova.test',
      resp: 'responsable@nova.test', respM: 'responsable.math@nova.test', bd: 'prof.bd@nova.test',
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

const appel = (qui, method, path, body) => api(method, path, { token: ctx.tokens[qui], body });
const statut = async (...a) => (await appel(...a)).status;

it('séparation des rôles : chacun est limité à ses actions', async () => {
  const notes = { module_id: 7, notes: [{ etudiant_id: 1, type: 'tp', valeur: 10 }] };
  for (const qui of ['admin', 'scol', 'resp']) assert.equal(await statut(qui, 'PUT', '/api/notes', notes), 403, qui);
  for (const qui of ['scol', 'resp', 'algo', 'etu1']) assert.equal(await statut(qui, 'GET', '/api/users'), 403, qui);
  assert.equal(await statut('algo', 'POST', '/api/filieres', { code: 'XX', nom: 'X' }), 403);
  assert.equal(await statut('admin', 'POST', '/api/etudiants', {}), 403); // la scolarité gère les étudiants
  assert.equal(await statut('admin', 'POST', '/api/modules/7/verrou', { verrouille: true }), 403);
  assert.equal(await statut('etu1', 'GET', '/api/etudiants'), 403);
  assert.equal(await statut('algo', 'GET', '/api/resultats/semestre/1'), 403);
  assert.equal(await statut('algo', 'GET', '/api/stats/semestre/1'), 200);
});

it('périmètre : un responsable n’agit que sur ses filières, un enseignant sur ses modules', async () => {
  assert.equal((await appel('respM', 'GET', '/api/etudiants')).data.length, 0);
  assert.equal(await statut('respM', 'GET', '/api/releve/1'), 403);
  assert.equal(await statut('respM', 'GET', '/api/resultats/semestre/1'), 403);
  assert.equal(await statut('respM', 'POST', '/api/ues', { semestre_id: 2, code: 'UEX', nom: 'X' }), 403);
  assert.equal(await statut('math', 'GET', '/api/notes?module_id=1'), 403);
  assert.equal((await appel('resp', 'GET', '/api/etudiants?groupe=G1')).data.length, 4);
  const liste = (await appel('algo', 'GET', '/api/etudiants')).data;
  assert.equal(liste[0].email, undefined); // coordonnées réservées à la scolarité
  const pdf = await appel('admin', 'GET', '/api/etudiants.pdf?niveau=L2');
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
});

it('champs contrôlés : e-mail, mot de passe, téléphone', async () => {
  const compte = { role: 'enseignant', nom: 'Test', prenom: 'Prof', email: 'test@nova.test' };
  for (const faux of [{ email: 'sans-arobase' }, { role: 'etudiant' }, { telephone: '123' }, { nom: 'X9' }]) {
    assert.equal(await statut('admin', 'POST', '/api/users', { ...compte, ...faux }), 400, JSON.stringify(faux));
  }
  assert.equal(await statut('admin', 'POST', '/api/users', { ...compte, telephone: '0551 23 45 67' }), 201);
});

it('aucune redondance : filière, niveau/année et module ne peuvent pas être créés deux fois', async () => {
  assert.equal(await statut('admin', 'POST', '/api/filieres', { code: 'INFO', nom: 'Autre' }), 409);
  assert.equal(await statut('admin', 'POST', '/api/filieres/1/niveaux', { niveau: 'L2', annee: '2026-2027' }), 409);
  assert.equal(await statut('admin', 'POST', '/api/filieres/1/niveaux', { niveau: 'L3', annee: '2026-2028' }), 400);
  const r = await appel('admin', 'POST', '/api/filieres/1/niveaux', { niveau: 'L3', annee: '2026-2027' });
  assert.deepEqual(r.data.semestres, [5, 6]);
  assert.equal(await statut('resp', 'POST', '/api/ues', { semestre_id: 2, code: 'UEF2', nom: 'Doublon' }), 409);
  const module = { ue_id: 4, code: 'WEB1', nom: 'Doublon', coefficient: 1, credits: 2, poids_exam: 100 };
  assert.equal(await statut('resp', 'POST', '/api/modules', module), 409);
  assert.equal(await statut('resp', 'POST', '/api/modules', { ...module, code: 'WEB2', poids_td: 40 }), 400); // somme ≠ 100
  assert.equal(await statut('resp', 'POST', '/api/modules', { ...module, code: 'WEB2' }), 201);
});

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function importXlsx(qui, lignes, query = '') {
  const classeur = new ExcelJS.Workbook();
  classeur.addWorksheet('Notes').addRows(lignes);
  const r = await fetch(`${ctx.base}/api/notes/import?module_id=7${query}`, {
    method: 'POST', headers: { Authorization: `Bearer ${ctx.tokens[qui]}`, 'Content-Type': XLSX }, body: await classeur.xlsx.writeBuffer(),
  });
  return { status: r.status, data: await r.json() };
}

it('import Excel : une seule erreur bloque tout le fichier', async () => {
  const entete = ['matricule', 'tp', 'exam'];
  const mauvais = [entete, ['20241000', 12, 14], ['20241001', -1, 25], ['20241002', '', 10], ['99999999', 1, 1]];
  const r = await importXlsx('algo', mauvais);
  assert.equal(r.status, 422);
  assert.equal(r.data.enregistrees, 0);
  assert.deepEqual(r.data.erreurs.map((e) => e.ligne), [3, 3, 4, 5]);
  const bon = await importXlsx('algo', [entete, ['20241000', '12,5', 14]]);
  assert.equal(bon.data.enregistrees, 2);
});

it('cycle de vie : validation complète, verrou, rattrapage, publication', async () => {
  assert.equal(await statut('resp', 'POST', '/api/modules/7/validation', {}), 409); // notes manquantes
  const g = (await appel('algo', 'GET', '/api/notes?module_id=7')).data;
  const notes = g.etudiants.flatMap((e) => ['tp', 'exam'].map((type) => ({ etudiant_id: e.id, type, valeur: 8 })));
  assert.equal(await statut('algo', 'PUT', '/api/notes', { module_id: 7, notes }), 200);
  assert.equal(await statut('resp', 'POST', '/api/modules/7/validation', {}), 200);
  assert.equal(await statut('algo', 'PUT', '/api/notes', { module_id: 7, notes }), 409); // verrouillé
  assert.equal(await statut('scol', 'POST', '/api/modules/7/verrou', { verrouille: false }), 400); // motif requis
  assert.equal(await statut('scol', 'POST', '/api/modules/7/verrou', { verrouille: false, motif: 'Rattrapage' }), 200);
});

it('rattrapage : seuls les étudiants convoqués sont listés et notés', async () => {
  // WEB2 (créé plus haut, sans notes) laisserait le semestre incomplet : aucune compensation annuelle possible
  const web2 = (await appel('resp', 'GET', '/api/modules')).data.find((m) => m.code === 'WEB2');
  assert.equal(await statut('resp', 'DELETE', `/api/modules/${web2.id}`), 204);
  const g = (await appel('algo', 'GET', '/api/notes?module_id=7&session=normale')).data;
  assert.equal(g.stats.moyenne, 8);
  const ratt = (await appel('algo', 'GET', '/api/notes?module_id=7&session=rattrapage')).data;
  assert.deepEqual(ratt.composantes, ['rattrapage']);
  assert.equal(ratt.etudiants.length, g.etudiants.filter((e) => e.convoque).length);
  // Module à 8 pour tous : ceux que la moyenne annuelle compense ne sont pas convoqués
  assert.ok(ratt.etudiants.length < g.etudiants.length);
  const annee = (await appel('resp', 'GET', '/api/resultats/semestre/2/annee')).data;
  const compenses = annee.lignes.filter((l) => l.parCompensation).map((l) => l.etudiant.id);
  assert.ok(compenses.length > 0);
});

it('publication par le responsable puis relevé réservé à l’étudiant concerné', async () => {
  assert.equal(await statut('resp', 'POST', '/api/semestres/1/publication', { publie: false }), 400);
  assert.equal(await statut('resp', 'POST', '/api/semestres/1/publication', { publie: false, motif: 'Vérification' }), 200);
  assert.equal((await appel('etu1', 'GET', '/api/releve/1')).data.semestres.length, 0);
  for (const qui of ['admin', 'scol', 'respM']) assert.equal(await statut(qui, 'POST', '/api/semestres/1/publication', { publie: true }), 403, qui);
  assert.equal(await statut('resp', 'POST', '/api/semestres/1/publication', { publie: true }), 200);
  assert.equal((await appel('etu1', 'GET', '/api/releve/1')).data.semestres.length, 1);
  assert.equal(await statut('etu1', 'GET', '/api/releve/2'), 403);
  const pdf = await appel('etu1', 'GET', '/api/releve/1/pdf');
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
});

it('publication possible avec des notes manquantes', async () => {
  const l3 = (await appel('admin', 'GET', '/api/semestres')).data.find((s) => s.niveau === 'L3');
  assert.equal(await statut('resp', 'POST', `/api/semestres/${l3.id}/publication`, { publie: true }), 403); // pas son niveau
  const g = (await appel('algo', 'GET', '/api/notes?module_id=7')).data;
  const premier = g.etudiants.find((e) => e.matricule === '20241000');
  await appel('algo', 'PUT', '/api/notes', { module_id: 7, notes: [{ etudiant_id: premier.id, type: 'exam', valeur: '' }] });
  assert.equal(await statut('resp', 'POST', '/api/semestres/2/publication', { publie: true }), 200);
  const releve = (await appel('etu1', 'GET', '/api/releve/1')).data;
  assert.equal(releve.semestres.length, 2);
  assert.equal(releve.semestres[1].decision, 'incomplet');
  assert.equal((await appel('etu1', 'GET', '/api/releve/1/pdf')).data.subarray(0, 4).toString(), '%PDF');
});

it('réclamations : l’enseignant du module les ferme, les ouvre et les traite', async () => {
  const dep = () => appel('etu2', 'POST', '/api/reclamations', { module_id: 1, motif: 'Ma note me semble erronée.' });
  assert.equal(await statut('math', 'PUT', '/api/modules/1/reclamations', { ouvertes: false }), 403);
  assert.equal(await statut('algo', 'PUT', '/api/modules/1/reclamations', { ouvertes: false }), 200);
  assert.equal((await dep()).status, 409);
  await appel('algo', 'PUT', '/api/modules/1/reclamations', { ouvertes: true });
  const r = await dep();
  assert.equal(r.status, 201);
  const traiter = (qui, body) => statut(qui, 'PATCH', `/api/reclamations/${r.data.id}`, body);
  assert.equal(await traiter('scol', { statut: 'rejetee', reponse: 'x' }), 403);
  assert.equal(await traiter('bd', { statut: 'rejetee', reponse: 'x' }), 403);
  assert.equal(await traiter('algo', { statut: 'rejetee' }), 400);
  assert.equal(await traiter('algo', { statut: 'acceptee', reponse: 'Note corrigée.' }), 200);
});

const connexion = (email, password) => api('POST', '/api/auth/login', { body: { email, password } });

it('étudiant ajouté par la scolarité : compte créé avec un mot de passe généré qui fonctionne', async () => {
  const fiche = { matricule: '20259001', nom: 'Test', prenom: 'Compte', email: 'compte@etu.nova.test', filiere_id: 1, niveau: 'L2' };
  assert.equal(await statut('scol', 'POST', '/api/etudiants', { ...fiche, email: undefined }), 400);
  const r = await appel('scol', 'POST', '/api/etudiants', fiche);
  assert.equal(r.status, 201);
  assert.match(r.data.motDePasse, /^[A-Z][a-z]{3}\d{4}$/);
  assert.equal((await connexion(fiche.email, r.data.motDePasse)).status, 200);
  const csv = 'matricule;nom;prenom;email;filiere;niveau\n20259002;Test;Import;import@etu.nova.test;INFO;L2\n20259003;Test;Double;import@etu.nova.test;INFO;L2\n';
  const imp = (await api('POST', '/api/etudiants/import', { token: ctx.tokens.scol, csv })).data;
  assert.equal(imp.comptes.length, 1);
  assert.equal(imp.erreurs[0].ligne, 3);
  assert.equal((await connexion(imp.comptes[0].email, imp.comptes[0].motDePasse)).status, 200);
});

it('admin : comptes étudiants en consultation, nouveau mot de passe seulement', async () => {
  const [e] = (await appel('admin', 'GET', '/api/users?q=compte@etu')).data;
  assert.equal(await statut('admin', 'PUT', `/api/users/${e.id}`, { nom: 'Autre' }), 403);
  assert.equal(await statut('admin', 'DELETE', `/api/users/${e.id}`), 403);
  assert.equal(await statut('scol', 'POST', `/api/users/${e.id}/mot-de-passe`, {}), 403);
  const r = await appel('admin', 'POST', `/api/users/${e.id}/mot-de-passe`, {});
  assert.equal((await connexion(e.email, r.data.motDePasse)).status, 200);
});

it('responsable par niveau : aucun accès aux autres niveaux de la filière', async () => {
  const semestres = (await appel('resp', 'GET', '/api/semestres')).data;
  assert.deepEqual([...new Set(semestres.map((s) => s.niveau))], ['L2']);
  const l3 = (await appel('admin', 'GET', '/api/semestres')).data.find((s) => s.niveau === 'L3');
  assert.equal(await statut('resp', 'POST', '/api/ues', { semestre_id: l3.id, code: 'UE9', nom: 'X' }), 403);
  assert.equal(await statut('resp', 'GET', `/api/resultats/semestre/${l3.id}`), 403);
});

it('journal réservé à l’administrateur ; métriques exposées', async () => {
  const actions = (await appel('admin', 'GET', '/api/historique')).data.map((x) => x.action);
  for (const a of ['deverrouillage', 'saisie_notes', 'validation', 'publication']) assert.ok(actions.includes(a), a);
  assert.equal(await statut('scol', 'GET', '/api/historique'), 403);
  assert.match((await api('GET', '/metrics')).data, /nova_notes_enregistrees_total/);
});

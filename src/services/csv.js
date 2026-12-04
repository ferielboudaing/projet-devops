'use strict';
const { parse } = require('csv-parse/sync');
const { bad } = require('../errors');

/** Lit un CSV (séparateur , ou ; — Excel FR) et vérifie la présence des colonnes attendues. */
function lireCsv(texte, colonnes) {
  if (typeof texte !== 'string' || texte.trim() === '') throw bad('Corps CSV attendu (Content-Type: text/csv)');
  // Séparateur détecté depuis l'en-tête : « ; » (Excel FR, décimales avec virgule) sinon « , »
  const delimiter = texte.replace(/^\ufeff/, '').split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  let rows;
  try {
    rows = parse(texte, {
      columns: (h) => h.map((x) => x.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
      bom: true,
      delimiter,
    });
  } catch (e) {
    throw bad(`CSV illisible : ${e.message}`);
  }
  if (rows.length === 0) throw bad('Le fichier CSV ne contient aucune ligne de données');
  if (rows.length > 5000) throw bad('Fichier trop volumineux (5000 lignes maximum)');
  const manquantes = colonnes.filter((c) => !(c in rows[0]));
  if (manquantes.length) throw bad(`Colonnes manquantes : ${manquantes.join(', ')} (attendu : ${colonnes.join(', ')})`);
  return rows; // la ligne n° i du tableau correspond à la ligne i + 2 du fichier (en-tête = ligne 1)
}

/** Protège une cellule d'export contre l'injection de formules Excel. */
const cellule = (v) => {
  if (v == null) return '';
  const s = String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

module.exports = { lireCsv, cellule };

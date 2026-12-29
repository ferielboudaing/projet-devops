'use strict';
const { parse } = require('csv-parse/sync');
const ExcelJS = require('exceljs');
const { bad } = require('../errors');

function lireCsv(texte) {
  // Séparateur détecté depuis l'en-tête : « ; » (Excel FR, décimales avec virgule) sinon « , »
  const delimiter = texte.replace(/^\ufeff/, '').split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  try {
    return parse(texte, { columns: (h) => h.map((x) => x.trim().toLowerCase()), skip_empty_lines: true, trim: true, bom: true, delimiter })
      .map((r, i) => ({ ...r, ligne: i + 2 }));
  } catch (e) {
    throw bad(`CSV illisible : ${e.message}`);
  }
}

async function lireXlsx(tampon) {
  const classeur = new ExcelJS.Workbook();
  try {
    await classeur.xlsx.load(tampon);
  } catch {
    throw bad('Fichier Excel illisible (format .xlsx attendu)');
  }
  const feuille = classeur.worksheets[0];
  if (!feuille) throw bad('Le classeur est vide');
  if (feuille.rowCount > 5001) throw bad('Fichier trop volumineux (5000 lignes maximum)');
  const entetes = [];
  feuille.getRow(1).eachCell((c, i) => { entetes[i] = c.text.trim().toLowerCase(); });
  const lignes = [];
  feuille.eachRow((row, numero) => {
    if (numero === 1) return;
    const r = { ligne: numero };
    entetes.forEach((nom, i) => {
      const c = row.getCell(i);
      r[nom] = String((typeof c.value === 'object' && c.value?.result !== undefined ? c.value.result : c.text) ?? '').trim();
    });
    lignes.push(r);
  });
  return lignes;
}

/** Lit un import (.xlsx en binaire, ou CSV en texte) et vérifie la présence des colonnes attendues. */
async function lireTableau(corps, colonnes) {
  let rows;
  if (Buffer.isBuffer(corps) && corps.length) rows = await lireXlsx(corps);
  else if (typeof corps === 'string' && corps.trim()) rows = lireCsv(corps);
  else throw bad('Fichier Excel (.xlsx) ou CSV attendu');
  if (rows.length === 0) throw bad('Le fichier ne contient aucune ligne de données');
  if (rows.length > 5000) throw bad('Fichier trop volumineux (5000 lignes maximum)');
  const manquantes = colonnes.filter((c) => !(c in rows[0]));
  if (manquantes.length) throw bad(`Colonnes manquantes : ${manquantes.join(', ')} (attendu : ${colonnes.join(', ')})`);
  return rows;
}

/** Protège une cellule d'export contre l'injection de formules Excel. */
const cellule = (v) => {
  if (v == null) return '';
  const s = String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

module.exports = { lireTableau, cellule };

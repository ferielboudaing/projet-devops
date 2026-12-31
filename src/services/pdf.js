'use strict';
const PDFDocument = require('pdfkit');

const fmt = (x) => (x == null ? '—' : Number(x).toFixed(2).replace('.', ','));
const DECISION = { valide: 'Semestre validé', ajourne: 'Semestre ajourné', incomplet: 'Notes incomplètes' };
const TYPES = { cc: 'CC', td: 'TD', tp: 'TP', exam: 'Examen', rattrapage: 'Rattrapage' };
const ACQUISE = { directe: 'Acquise', compensation: 'Compensée', non: 'Non acquise' };

/** Écrit le relevé de notes d'un étudiant en PDF dans le flux fourni (réponse HTTP ou fichier). */
function ecrireReleves(releves, stream) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: 'Relevés de notes', Author: 'Nova' } });
  doc.pipe(stream);
  releves.forEach((r, i) => {
    if (i) doc.addPage();
    dessinerReleve(doc, r);
  });
  doc.end();
}

/** Dessine le relevé d'un étudiant à partir de la page courante. */
function dessinerReleve(doc, { etudiant: e, semestres, annees }) {
  const L = 48;
  const col = { nom: L, coef: 308, cred: 345, moy: 392, ses: 440, res: 482 };

  doc.fontSize(20).font('Helvetica-Bold').text('Relevé de notes', L, 48);
  doc.fontSize(9).font('Helvetica').fillColor('#555').text('Université — Département d\'informatique', L, doc.y + 2);
  doc.moveDown(1).fillColor('#000').fontSize(11).font('Helvetica-Bold').text(`${e.prenom} ${e.nom}`);
  doc.font('Helvetica').fontSize(10)
    .text(`Matricule : ${e.matricule}   ·   Filière : ${e.filiere_nom}   ·   Niveau : ${e.niveau}${e.groupe ? `   ·   Groupe : ${e.groupe}` : ''}`);

  for (const s of semestres) {
    if (doc.y > 640) doc.addPage();
    doc.moveDown(1.2).font('Helvetica-Bold').fontSize(12)
      .text(`Semestre ${s.semestre.numero} — ${s.semestre.niveau} — ${s.semestre.annee}`);
    let y = doc.y + 4;
    doc.rect(L, y, 500, 16).fill('#E8ECF4');
    doc.fillColor('#000').fontSize(9).font('Helvetica-Bold');
    doc.text('Unité d\'enseignement / Module', col.nom + 4, y + 4);
    doc.text('Coef.', col.coef, y + 4).text('Crédits', col.cred, y + 4).text('Moyenne', col.moy, y + 4).text('Session', col.ses, y + 4).text('Résultat', col.res, y + 4);
    y += 20;
    for (const u of s.ues) {
      if (y > 740) { doc.addPage(); y = 60; }
      doc.font('Helvetica-Bold').text(`${u.code} — ${u.nom}`, col.nom + 4, y, { width: 250, lineBreak: false, height: 11, ellipsis: true });
      doc.text(String(u.coefficient), col.coef, y).text(String(u.credits), col.cred, y).text(fmt(u.moyenne), col.moy, y);
      doc.text(u.acquise ? ACQUISE[u.acquise] : '—', col.res, y, { width: 60, lineBreak: false });
      y += 14;
      doc.font('Helvetica');
      for (const m of u.modules) {
        if (y > 750) { doc.addPage(); y = 60; }
        doc.text(`${m.code} — ${m.nom}`, col.nom + 16, y, { width: 238, lineBreak: false, height: 11, ellipsis: true });
        doc.text(String(m.coefficient), col.coef, y).text(String(m.credits), col.cred, y).text(fmt(m.moyenne), col.moy, y).text(m.session || '—', col.ses + 14, y);
        doc.text(m.complet ? (m.valide ? 'Acquis' : 'Non acquis') : '—', col.res, y);
        y += 13;
        // Notes déjà saisies, visibles même si la moyenne du module n'est pas encore calculable
        const detail = [...Object.entries(m.notes || {}).map(([t, v]) => `${TYPES[t]} ${fmt(v)}`), ...(m.cc == null ? [] : [`CC ${fmt(m.cc)}`])];
        if (detail.length) {
          doc.fontSize(8).fillColor('#555').text(detail.join('   ·   '), col.nom + 28, y - 2, { lineBreak: false });
          doc.fontSize(9).fillColor('#000');
          y += 11;
        }
      }
    }
    doc.y = y + 4;
    doc.font('Helvetica-Bold').fontSize(10)
      .text(`Moyenne du semestre : ${fmt(s.moyenne)} / 20   ·   Crédits : ${s.creditsAcquis} / ${s.creditsTotal}   ·   ${DECISION[s.decision]}`, L, doc.y);
  }
  for (const a of annees) {
    doc.moveDown(1).font('Helvetica-Bold').fontSize(10)
      .text(`Année ${a.annee} (${a.niveau}) : ${a.moyenne == null ? 'moyenne annuelle en attente des deux semestres' : `moyenne annuelle ${fmt(a.moyenne)} / 20 — ${a.decision === 'admis' ? 'Admis(e)' : 'Ajourné(e)'}${a.parCompensation ? ' par compensation entre semestres' : ''}`}`, L);
  }
  doc.moveDown(1).font('Helvetica').fontSize(8).fillColor('#000').text('Session de la note d’examen : N = session normale, R = rattrapage.', L);
  doc.font('Helvetica').fontSize(8).fillColor('#777')
    .text(`Document généré par Nova le ${new Date().toLocaleDateString('fr-FR')}. Non valable sans cachet de l'administration.`, L, 780, { width: 500 });
}

/** Liste tabulaire (étudiants, résultats d'un groupe) au format PDF paysage. */
function ecrireListe({ titre, sousTitre, colonnes, lignes }, stream) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, info: { Title: titre, Author: 'Nova' } });
  doc.pipe(stream);
  const total = colonnes.reduce((s, c) => s + c.largeur, 0);
  const echelle = Math.min(1, 760 / total);
  const rangee = (valeurs, y) => {
    let x = 40;
    colonnes.forEach((c, i) => {
      const w = c.largeur * echelle;
      doc.text(String(valeurs[i] ?? '—'), x + 3, y, { width: w - 6, height: 11, ellipsis: true });
      x += w;
    });
  };
  const entete = (y) => {
    doc.rect(40, y - 4, total * echelle, 17).fill('#E8ECF4');
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(9);
    rangee(colonnes.map((c) => c.titre), y);
    doc.font('Helvetica');
  };
  doc.font('Helvetica-Bold').fontSize(16).text(titre, 40, 40);
  doc.font('Helvetica').fontSize(9).text(`${sousTitre} · ${lignes.length} étudiant(s) · édité le ${new Date().toLocaleDateString('fr-FR')}`);
  let y = 85;
  entete(y);
  for (const l of lignes) {
    y += 17;
    if (y > 540) { doc.addPage(); y = 50; entete(y); y += 17; }
    rangee(l, y);
  }
  doc.end();
}

module.exports = { ecrireReleves, ecrireListe };

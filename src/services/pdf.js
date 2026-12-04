'use strict';
const PDFDocument = require('pdfkit');

const fmt = (x) => (x == null ? '—' : Number(x).toFixed(2).replace('.', ','));
const DECISION = { valide: 'Semestre validé', ajourne: 'Semestre ajourné', incomplet: 'Notes incomplètes' };
const ACQUISE = { directe: 'Acquise', compensation: 'Acquise par compensation', non: 'Non acquise' };

/** Écrit le relevé de notes d'un étudiant en PDF dans le flux fourni (réponse HTTP ou fichier). */
function ecrireReleve(releve, stream) {
  const { etudiant: e, semestres, annees } = releve;
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Relevé de notes ${e.matricule}`, Author: 'Nova' } });
  doc.pipe(stream);
  const L = 48;
  const col = { nom: L, coef: 330, cred: 385, moy: 440, res: 490 };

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
    doc.text('Coef.', col.coef, y + 4).text('Crédits', col.cred, y + 4).text('Moyenne', col.moy, y + 4).text('Résultat', col.res, y + 4);
    y += 20;
    for (const u of s.ues) {
      if (y > 740) { doc.addPage(); y = 60; }
      doc.font('Helvetica-Bold').text(`${u.code} — ${u.nom}`, col.nom + 4, y, { width: 270, lineBreak: false });
      doc.text(String(u.coefficient), col.coef, y).text(String(u.credits), col.cred, y).text(fmt(u.moyenne), col.moy, y);
      doc.text(u.acquise ? ACQUISE[u.acquise] : '—', col.res, y, { width: 60, lineBreak: false });
      y += 14;
      doc.font('Helvetica');
      for (const m of u.modules) {
        if (y > 750) { doc.addPage(); y = 60; }
        doc.text(`${m.code} — ${m.nom}`, col.nom + 16, y, { width: 260, lineBreak: false });
        doc.text(String(m.coefficient), col.coef, y).text(String(m.credits), col.cred, y).text(fmt(m.moyenne), col.moy, y);
        doc.text(m.complet ? (m.valide ? 'Acquis' : 'Non acquis') : '—', col.res, y);
        y += 13;
      }
    }
    doc.y = y + 4;
    doc.font('Helvetica-Bold').fontSize(10)
      .text(`Moyenne du semestre : ${fmt(s.moyenne)} / 20   ·   Crédits : ${s.creditsAcquis} / ${s.creditsTotal}   ·   ${DECISION[s.decision]}`, L, doc.y);
  }
  for (const a of annees.filter((x) => x.moyenne != null)) {
    doc.moveDown(1).font('Helvetica-Bold').fontSize(10)
      .text(`Année ${a.annee} (${a.niveau}) : moyenne annuelle ${fmt(a.moyenne)} / 20 — ${a.decision === 'admis' ? 'Admis(e)' : 'Ajourné(e)'}`, L);
  }
  doc.font('Helvetica').fontSize(8).fillColor('#777')
    .text(`Document généré par Nova le ${new Date().toLocaleDateString('fr-FR')}. Non valable sans cachet de l'administration.`, L, 780, { width: 500 });
  doc.end();
}

module.exports = { ecrireReleve };

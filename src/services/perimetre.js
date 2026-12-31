'use strict';
/** Périmètre : un responsable n'agit que sur ses filières, un enseignant que sur ses modules. */
const { query } = require('../db');
const { forbidden, notFound } = require('../errors');

/** Filtre SQL : un responsable ne voit que les couples (filière, niveau) qui lui sont attribués. */
function porteeNiveau(user, colFiliere, colNiveau) {
  if (user.role === 'responsable') {
    return { sql: `(${colFiliere}, ${colNiveau}) IN (SELECT filiere_id, niveau FROM responsables_niveau WHERE user_id = ?)`, params: [user.id] };
  }
  return { sql: '1 = 1', params: [] };
}

/** Niveaux d'une filière dont l'utilisateur est responsable. */
async function niveauxDe(user, filiereId) {
  return (await query('SELECT niveau FROM responsables_niveau WHERE filiere_id = ? AND user_id = ?', [filiereId, user.id])).map((r) => r.niveau);
}

async function verifierNiveau(user, filiereId, niveau) {
  if (user.role === 'responsable' && !(await niveauxDe(user, filiereId)).includes(niveau)) {
    throw forbidden('Ce niveau n’est pas sous votre responsabilité');
  }
}

const MODULES = `FROM modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id
  JOIN filieres f ON f.id = s.filiere_id LEFT JOIN users ens ON ens.id = m.enseignant_id`;
const COLONNES = `m.*, u.code AS ue_code, s.id AS semestre_id, s.filiere_id, s.niveau, s.numero, s.annee, s.publie,
  s.seuil, s.compensation, s.rattrapage_mode, f.code AS filiere_code,
  CONCAT(ens.prenom, ' ', ens.nom) AS enseignant_nom`;

/** Charge un module et vérifie que l'utilisateur a le droit d'y accéder. */
async function chargerModule(user, id) {
  const [m] = await query(`SELECT ${COLONNES} ${MODULES} WHERE m.id = ?`, [id]);
  if (!m) throw notFound('Module introuvable');
  if (user.role === 'enseignant' && m.enseignant_id !== user.id) throw forbidden('Ce module ne vous est pas attribué');
  await verifierNiveau(user, m.filiere_id, m.niveau);
  return m;
}

/** Modules visibles par l'utilisateur. */
async function listerModules(user) {
  const where = [];
  const params = [];
  if (user.role === 'enseignant') { where.push('m.enseignant_id = ?'); params.push(user.id); }
  const p = porteeNiveau(user, 's.filiere_id', 's.niveau');
  where.push(p.sql);
  params.push(...p.params);
  return query(`SELECT ${COLONNES} ${MODULES} WHERE ${where.join(' AND ')} ORDER BY s.annee DESC, f.code, s.niveau, s.numero, m.code`, params);
}

module.exports = { porteeNiveau, niveauxDe, verifierNiveau, chargerModule, listerModules };

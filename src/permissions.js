'use strict';
/** Unique source de vérité des rôles. L'interface reçoit la liste des droits : elle ne la recopie pas. */
const ROLES = ['admin', 'scolarite', 'responsable', 'enseignant', 'etudiant'];

const DROITS = {
  'users.gerer': ['admin'],
  'journal.voir': ['admin'],
  'filieres.gerer': ['admin'], // filières, niveaux et semestres
  'affectations.gerer': ['admin'], // responsables de filière et enseignants des modules
  'modules.gerer': ['admin', 'responsable'], // UE et modules
  'structure.voir': ['admin', 'responsable', 'scolarite'],
  'etudiants.lister': ['admin', 'scolarite', 'responsable', 'enseignant'],
  'etudiants.gerer': ['scolarite'],
  'notes.voir': ['enseignant', 'responsable'],
  'notes.saisir': ['enseignant'],
  'notes.valider': ['responsable'],
  'notes.verrouiller': ['scolarite'],
  'resultats.voir': ['scolarite', 'responsable'], // résultats nominatifs et relevés
  'resultats.publier': ['responsable'],
  'stats.voir': ['admin', 'scolarite', 'responsable', 'enseignant'],
  'releve.propre': ['etudiant'],
  'reclamations.voir': ['etudiant', 'enseignant', 'responsable'],
  'reclamations.deposer': ['etudiant'],
  'reclamations.traiter': ['enseignant'],
};

const peut = (role, droit) => Boolean(DROITS[droit]?.includes(role));
const droitsDe = (role) => Object.keys(DROITS).filter((d) => peut(role, d));

module.exports = { ROLES, DROITS, peut, droitsDe };

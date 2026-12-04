'use strict';
// Documentation OpenAPI générée à partir de ce tableau compact : [méthode, chemin, résumé, tag, accès]
const ROUTES = [
  ['post', '/auth/login', 'Connexion (retourne un jeton JWT)', 'Authentification', 'public'],
  ['get', '/auth/me', 'Utilisateur connecté', 'Authentification', 'tous'],
  ['post', '/auth/password', 'Changer son mot de passe', 'Authentification', 'tous'],
  ['get', '/filieres', 'Lister les filières', 'Structure', 'personnel'],
  ['post', '/filieres', 'Créer une filière', 'Structure', 'gestion'],
  ['put', '/filieres/{id}', 'Modifier une filière', 'Structure', 'gestion'],
  ['delete', '/filieres/{id}', 'Supprimer une filière', 'Structure', 'gestion'],
  ['get', '/semestres', 'Lister les semestres', 'Structure', 'personnel'],
  ['post', '/semestres', 'Créer un semestre (seuil, compensation, mode de rattrapage)', 'Structure', 'gestion'],
  ['put', '/semestres/{id}', 'Modifier un semestre', 'Structure', 'gestion'],
  ['delete', '/semestres/{id}', 'Supprimer un semestre', 'Structure', 'gestion'],
  ['post', '/semestres/{id}/verrou', 'Verrouiller / déverrouiller tous les modules (motif obligatoire pour déverrouiller)', 'Structure', 'jury+'],
  ['post', '/semestres/{id}/publication', 'Publier / dépublier les résultats aux étudiants', 'Structure', 'jury+'],
  ['get', '/ues', 'Lister les unités d\'enseignement', 'Structure', 'personnel'],
  ['post', '/ues', 'Créer une UE (coefficient, crédits)', 'Structure', 'gestion'],
  ['put', '/ues/{id}', 'Modifier une UE', 'Structure', 'gestion'],
  ['delete', '/ues/{id}', 'Supprimer une UE', 'Structure', 'gestion'],
  ['get', '/modules', 'Lister les modules', 'Structure', 'personnel'],
  ['post', '/modules', 'Créer un module (coefficient, crédits, poids CC/TD/TP/examen)', 'Structure', 'gestion'],
  ['put', '/modules/{id}', 'Modifier un module', 'Structure', 'gestion'],
  ['delete', '/modules/{id}', 'Supprimer un module', 'Structure', 'gestion'],
  ['post', '/modules/{id}/verrou', 'Verrouiller / déverrouiller les notes d\'un module', 'Structure', 'jury+'],
  ['get', '/etudiants', 'Lister / rechercher les étudiants', 'Étudiants', 'personnel'],
  ['post', '/etudiants', 'Créer un étudiant', 'Étudiants', 'scolarité'],
  ['put', '/etudiants/{id}', 'Modifier un étudiant', 'Étudiants', 'scolarité'],
  ['delete', '/etudiants/{id}', 'Supprimer un étudiant', 'Étudiants', 'scolarité'],
  ['post', '/etudiants/import', 'Importer des étudiants (CSV)', 'Étudiants', 'scolarité'],
  ['get', '/mes-modules', 'Modules accessibles pour la saisie', 'Notes', 'personnel'],
  ['get', '/notes', 'Grille de saisie d\'un module (?module_id=)', 'Notes', 'personnel'],
  ['put', '/notes', 'Enregistrer des notes (valeur vide = suppression)', 'Notes', 'enseignant / scolarité'],
  ['post', '/notes/import', 'Importer des notes (CSV, ?apercu=1 pour contrôler sans écrire)', 'Notes', 'enseignant / scolarité'],
  ['get', '/resultats/semestre/{id}', 'Résultats et statistiques d\'un semestre', 'Résultats', 'personnel'],
  ['get', '/resultats/semestre/{id}/export', 'Export CSV des résultats', 'Résultats', 'jury+'],
  ['get', '/releve/{id}', 'Relevé de notes (JSON)', 'Résultats', 'jury+ / l\'étudiant lui-même'],
  ['get', '/releve/{id}/pdf', 'Relevé de notes (PDF)', 'Résultats', 'jury+ / l\'étudiant lui-même'],
  ['get', '/stats/dashboard', 'Indicateurs du tableau de bord', 'Résultats', 'personnel'],
  ['get', '/reclamations', 'Lister les réclamations', 'Réclamations', 'selon le rôle'],
  ['post', '/reclamations', 'Déposer une réclamation', 'Réclamations', 'étudiant'],
  ['patch', '/reclamations/{id}', 'Traiter une réclamation', 'Réclamations', 'enseignant / gestion'],
  ['get', '/users', 'Lister les utilisateurs', 'Administration', 'admin'],
  ['post', '/users', 'Créer un utilisateur', 'Administration', 'admin'],
  ['put', '/users/{id}', 'Modifier / désactiver un utilisateur', 'Administration', 'admin'],
  ['delete', '/users/{id}', 'Supprimer un utilisateur', 'Administration', 'admin'],
  ['get', '/historique', 'Journal des actions', 'Administration', 'admin / scolarité'],
  ['get', '/health', 'Contrôle de santé (application + base de données)', 'Exploitation', 'public'],
];

const paths = {};
for (const [method, path, summary, tag, acces] of ROUTES) {
  const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'integer' } }));
  paths[path] ||= {};
  paths[path][method] = {
    summary,
    description: `Accès : ${acces}`,
    tags: [tag],
    parameters: params,
    security: acces === 'public' ? [] : [{ bearerAuth: [] }],
    ...(method === 'post' || method === 'put' || method === 'patch'
      ? { requestBody: { content: { 'application/json': { schema: { type: 'object' } }, 'text/csv': { schema: { type: 'string' } } } } }
      : {}),
    responses: { 200: { description: 'Succès' }, 400: { description: 'Données invalides' }, 401: { description: 'Non authentifié' }, 403: { description: 'Accès refusé' } },
  };
}

module.exports = {
  openapi: '3.0.3',
  info: { title: 'API Nova — Gestion des notes', version: '1.0.0', description: 'Saisie, calcul LMD, relevés et réclamations.' },
  servers: [{ url: '/api' }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths,
};

'use strict';
// Documentation OpenAPI générée à partir de ce tableau compact : [méthode, chemin, résumé, tag, accès]
const ROUTES = [
  ['post', '/auth/login', 'Connexion (retourne un jeton JWT)', 'Authentification', 'public'],
  ['get', '/auth/me', 'Utilisateur connecté', 'Authentification', 'tous'],
  ['post', '/auth/password', 'Changer son mot de passe', 'Authentification', 'tous'],
  ['get', '/filieres', 'Lister les filières (selon le périmètre)', 'Structure', 'personnel'],
  ['post', '/filieres', 'Créer une filière', 'Structure', 'admin'],
  ['put', '/filieres/{id}', 'Modifier une filière', 'Structure', 'admin'],
  ['delete', '/filieres/{id}', 'Supprimer une filière', 'Structure', 'admin'],
  ['put', '/filieres/{id}/niveaux/{niveau}/responsable', 'Responsable d’un niveau', 'Structure', 'admin'],
  ['post', '/filieres/{id}/niveaux', 'Ouvrir un niveau et ses deux semestres', 'Structure', 'admin'],
  ['get', '/semestres', 'Lister les semestres', 'Structure', 'personnel'],
  ['put', '/semestres/{id}', 'Règles de calcul', 'Structure', 'admin'],
  ['delete', '/semestres/{id}', 'Supprimer un semestre', 'Structure', 'admin'],
  ['get', '/structure', 'Arbre semestres / UE / modules (?filiere_id=)', 'Structure', 'admin, responsable, scolarité'],
  ['post', '/ues', 'Créer une UE', 'Structure', 'admin, responsable'],
  ['put', '/ues/{id}', 'Modifier une UE', 'Structure', 'admin, responsable'],
  ['delete', '/ues/{id}', 'Supprimer une UE', 'Structure', 'admin, responsable'],
  ['get', '/modules', 'Lister les modules', 'Structure', 'personnel'],
  ['post', '/modules', 'Créer un module', 'Structure', 'admin, responsable'],
  ['put', '/modules/{id}', 'Modifier un module', 'Structure', 'admin, responsable'],
  ['delete', '/modules/{id}', 'Supprimer un module', 'Structure', 'admin, responsable'],
  ['get', '/affectables', 'Comptes à affecter', 'Structure', 'admin'],
  ['put', '/modules/{id}/enseignant', 'Attribuer un enseignant', 'Structure', 'admin'],
  ['post', '/modules/{id}/verrou', 'Verrouiller / déverrouiller', 'Cycle de vie', 'scolarité'],
  ['post', '/semestres/{id}/verrou', 'Verrouiller / déverrouiller le semestre', 'Cycle de vie', 'scolarité'],
  ['post', '/modules/{id}/validation', 'Valider les notes', 'Cycle de vie', 'responsable'],
  ['post', '/semestres/{id}/publication', 'Publier / dépublier', 'Cycle de vie', 'responsable'],
  ['get', '/etudiants', 'Liste filtrée', 'Étudiants', 'personnel'],
  ['get', '/etudiants.pdf', 'Liste en PDF', 'Étudiants', 'personnel'],
  ['get', '/groupes', 'Groupes existants', 'Étudiants', 'personnel'],
  ['post', '/etudiants', 'Créer', 'Étudiants', 'scolarité'],
  ['put', '/etudiants/{id}', 'Modifier', 'Étudiants', 'scolarité'],
  ['delete', '/etudiants/{id}', 'Supprimer', 'Étudiants', 'scolarité'],
  ['post', '/etudiants/import', 'Importer (Excel / CSV)', 'Étudiants', 'scolarité'],
  ['get', '/notes', 'Grille (?module_id=&groupe=&session=)', 'Notes', 'enseignant, responsable'],
  ['put', '/notes', 'Saisir des notes', 'Notes', 'enseignant'],
  ['get', '/notes/modele', 'Modèle Excel', 'Notes', 'enseignant'],
  ['post', '/notes/import', 'Importer (Excel / CSV, ?apercu=1)', 'Notes', 'enseignant'],
  ['get', '/resultats/semestre/{id}', 'Résultats nominatifs', 'Résultats', 'scolarité, responsable'],
  ['get', '/resultats/semestre/{id}/annee', 'Moyennes annuelles et compensation', 'Résultats', 'scolarité, responsable'],
  ['get', '/resultats/semestre/{id}/export', 'Export CSV', 'Résultats', 'scolarité, responsable'],
  ['get', '/resultats/semestre/{id}/pdf', 'Liste des résultats PDF', 'Résultats', 'scolarité, responsable'],
  ['get', '/stats/semestre/{id}', 'Statistiques', 'Résultats', 'personnel'],
  ['get', '/stats/dashboard', 'Tableau de bord', 'Résultats', 'personnel'],
  ['get', '/releves/pdf', 'Tous les relevés d’une sélection', 'Résultats', 'scolarité'],
  ['get', '/releve/{id}', 'Relevé (JSON)', 'Résultats', 'scolarité, responsable, étudiant concerné'],
  ['get', '/releve/{id}/pdf', 'Relevé PDF', 'Résultats', 'scolarité, responsable, étudiant concerné'],
  ['get', '/reclamations', 'Lister', 'Réclamations', 'étudiant, enseignant, responsable'],
  ['post', '/reclamations', 'Déposer', 'Réclamations', 'étudiant'],
  ['patch', '/reclamations/{id}', 'Traiter', 'Réclamations', 'enseignant'],
  ['put', '/modules/{id}/reclamations', 'Ouvrir / fermer le dépôt', 'Réclamations', 'enseignant'],
  ['get', '/users', 'Lister', 'Administration', 'admin'],
  ['post', '/users', 'Créer', 'Administration', 'admin'],
  ['put', '/users/{id}', 'Modifier', 'Administration', 'admin'],
  ['delete', '/users/{id}', 'Supprimer', 'Administration', 'admin'],
  ['post', '/users/{id}/mot-de-passe', 'Générer un nouveau mot de passe', 'Administration', 'admin'],
  ['get', '/historique', 'Journal', 'Administration', 'admin'],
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

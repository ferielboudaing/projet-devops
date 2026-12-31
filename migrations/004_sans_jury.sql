-- Le rôle Jury est supprimé : la publication revient au responsable du niveau
DELETE FROM users WHERE role = 'jury';
ALTER TABLE users MODIFY role ENUM('admin','scolarite','responsable','enseignant','etudiant') NOT NULL;

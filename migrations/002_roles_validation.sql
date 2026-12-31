-- Nova : séparation des rôles, validation des modules, suppression des redondances
ALTER TABLE users
  ADD COLUMN telephone VARCHAR(20) NULL,
  ADD UNIQUE KEY uq_user_etudiant (etudiant_id);

ALTER TABLE etudiants ADD COLUMN telephone VARCHAR(20) NULL;

ALTER TABLE filieres
  ADD COLUMN responsable_id INT NULL,
  ADD UNIQUE KEY uq_filiere_nom (nom),
  ADD CONSTRAINT fk_filiere_resp FOREIGN KEY (responsable_id) REFERENCES users(id) ON DELETE SET NULL;

-- Un seul semestre d'un numéro donné par filière, niveau et année
ALTER TABLE semestres ADD UNIQUE KEY uq_semestre (filiere_id, niveau, numero, annee);

-- Coefficient et crédits d'une UE = somme de ceux de ses modules : plus de double saisie
ALTER TABLE ues
  DROP COLUMN coefficient,
  DROP COLUMN credits,
  ADD UNIQUE KEY uq_ue (semestre_id, code);

-- Le code d'un module est unique dans son UE (il peut revenir l'année suivante)
ALTER TABLE modules
  DROP INDEX code,
  ADD UNIQUE KEY uq_module (ue_id, code),
  ADD COLUMN valide TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN reclamations_ouvertes TINYINT(1) NOT NULL DEFAULT 1;

UPDATE modules m JOIN ues u ON u.id = m.ue_id JOIN semestres s ON s.id = u.semestre_id
  SET m.valide = 1 WHERE s.publie = 1;

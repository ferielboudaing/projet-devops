-- Un responsable par niveau d'une filière (et non plus pour tout le parcours)
CREATE TABLE responsables_niveau (
  filiere_id INT NOT NULL,
  niveau VARCHAR(10) NOT NULL,
  user_id INT NOT NULL,
  PRIMARY KEY (filiere_id, niveau),
  FOREIGN KEY (filiere_id) REFERENCES filieres(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO responsables_niveau (filiere_id, niveau, user_id)
  SELECT DISTINCT f.id, s.niveau, f.responsable_id FROM filieres f JOIN semestres s ON s.filiere_id = f.id
  WHERE f.responsable_id IS NOT NULL;

ALTER TABLE filieres DROP FOREIGN KEY fk_filiere_resp;
ALTER TABLE filieres DROP COLUMN responsable_id;

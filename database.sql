CREATE DATABASE IF NOT EXISTS nova_db CHARACTER SET utf8 COLLATE utf8_general_ci;
USE nova_db;
CREATE TABLE IF NOT EXISTS classes (
 id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL, level VARCHAR(50) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
CREATE TABLE IF NOT EXISTS users (
 id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, email VARCHAR(150) NOT NULL UNIQUE,
 password VARCHAR(255) NOT NULL, role ENUM('admin','enseignant','etudiant') NOT NULL,
 active TINYINT(1) NOT NULL DEFAULT 1, class_id INT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_user_class(class_id),
 FOREIGN KEY(class_id) REFERENCES classes(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
CREATE TABLE IF NOT EXISTS subjects (
 id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL, code VARCHAR(30) NOT NULL UNIQUE,
 coefficient DECIMAL(4,1) NOT NULL DEFAULT 1, semester VARCHAR(10) NOT NULL,
 td_weight DECIMAL(5,4) NOT NULL DEFAULT 0.2000,
 tp_weight DECIMAL(5,4) NOT NULL DEFAULT 0.2000,
 exam_weight DECIMAL(5,4) NOT NULL DEFAULT 0.6000
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
CREATE TABLE IF NOT EXISTS grades (
 id INT AUTO_INCREMENT PRIMARY KEY, student_id INT NOT NULL, subject_id INT NOT NULL,
 evaluation ENUM('TD','TP','Examen') NOT NULL, score DECIMAL(4,2) NOT NULL,
 created_by INT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY unique_student_subject_eval(student_id,subject_id,evaluation),
 FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
 FOREIGN KEY(created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;

-- Données de test NOVA
-- Mot de passe de chaque compte : voir LISEZ-MOI.txt (un mot de passe différent par compte)
-- INSERT IGNORE : peut être réimporté sans créer de doublons.

INSERT IGNORE INTO classes (id,name,level) VALUES
 (1,'2ème année GL - G1','L2'),
 (2,'3ème année GL - G1','L3'),
 (3,'1ère année Master RSD','M1');

INSERT INTO users (id,name,email,password,role,active,class_id) VALUES
 (1,'Administrateur NOVA','admin@nova.edu','$2y$10$DaWBSziHfHezte99/YOyvecqd4z6uk7Q/MF3ohgjg98os/32MVXx6','admin',1,NULL),
 (2,'Karim Benali','k.benali@nova.edu','$2y$10$Mb0w/o6wHa3r3U58/sJM2uho3eI6ENNgzl8MewqRVvAuFcM3aZJoi','enseignant',1,NULL),
 (3,'Samira Haddad','s.haddad@nova.edu','$2y$10$wYpUtXsMgoc2YkE0/kDtROoJT157ZK3gOXD3GSJ7rarSMgxTs.wse','enseignant',1,NULL),
 (4,'Yacine Mebarki','y.mebarki@nova.edu','$2y$10$RsbhxxDIB0tvw4.rshhXJe5QIFP/SvtIQk6Gj9fQzmqkHbMVPjxeu','enseignant',1,NULL),
 (5,'Amine Cherif','amine.cherif@nova.edu','$2y$10$mR49mTommDso1AguJEB5x.9./Q4A8l3DF8XrLbY1G5X9OoL8YK7QG','etudiant',1,1),
 (6,'Lina Boudiaf','lina.boudiaf@nova.edu','$2y$10$6N3a4LtDCGkepxtwO70IlOAFcV.1HB7VCkLpyIWOcMrrWK4FUa0vK','etudiant',1,1),
 (7,'Rayan Mansouri','rayan.mansouri@nova.edu','$2y$10$MFJ7jz/zBLCUtO09IjlqAu2mMys2kRvsHY6OgENE9o3g7G7HF1QGy','etudiant',1,1),
 (8,'Sara Belkacem','sara.belkacem@nova.edu','$2y$10$wEx34SAJOX1tYOZO9XGkO.SiOgOtlkYA/oykIfknPLCvLXEpP3kjS','etudiant',1,2),
 (9,'Nassim Ouali','nassim.ouali@nova.edu','$2y$10$S1ht4cYTAvXEHXxJzOkyzOPezW6juCdfRbH7ncS0Lx71AJTv5QjAe','etudiant',1,2),
 (10,'Imane Hamdi','imane.hamdi@nova.edu','$2y$10$lv.JIzsTDyhVtAjmVk560OS0Tokgp/H1j9HeR7Td78NkDYOrNnlDy','etudiant',1,2),
 (11,'Walid Saadi','walid.saadi@nova.edu','$2y$10$SkynQuASAnJRuphOGycACOUXXSscCDQWBYZSAWb1V0QWz6H/Mjxo2','etudiant',1,3),
 (12,'Meriem Khelifi','meriem.khelifi@nova.edu','$2y$10$VmuCAhCCYfAwzEoxcST5B.wbuJIyoVtKBdflXl/yGR/gqZlGg169S','etudiant',1,3),
 (13,'Adel Toumi','adel.toumi@nova.edu','$2y$10$UbKxMkZSxSsCm7aRg4baE.mDBC6ge4T8Svyfsn0D5GtsRmyOXm0uO','etudiant',1,3)
ON DUPLICATE KEY UPDATE name=VALUES(name), password=VALUES(password), role=VALUES(role), active=1;

INSERT IGNORE INTO subjects (id,name,code,coefficient,semester,td_weight,tp_weight,exam_weight) VALUES
 (1,'Algorithmique et structures de données','ALGO',3,'S1',0.2000,0.2000,0.6000),
 (2,'Bases de données','BDD',3,'S1',0.2000,0.3000,0.5000),
 (3,'Réseaux informatiques','RES',2,'S1',0.2000,0.2000,0.6000),
 (4,'Développement Web','WEB',2,'S2',0.3000,0.3000,0.4000),
 (5,'Génie logiciel','GL',3,'S2',0.2000,0.2000,0.6000),
 (6,'Administration système','ADMSYS',2,'S2',0.2000,0.3000,0.5000);

INSERT IGNORE INTO grades (student_id,subject_id,evaluation,score,created_by) VALUES
 (5,1,'TD',6.75,2),
 (5,1,'TP',9.75,2),
 (5,1,'Examen',10.50,2),
 (5,2,'TD',9.00,3),
 (5,2,'TP',10.50,3),
 (5,2,'Examen',13.25,3),
 (5,3,'TD',5.75,4),
 (5,3,'TP',8.25,4),
 (5,3,'Examen',6.00,4),
 (6,1,'TD',13.25,2),
 (6,1,'TP',14.50,2),
 (6,1,'Examen',11.00,2),
 (6,2,'TD',14.50,3),
 (6,2,'TP',17.75,3),
 (6,2,'Examen',18.00,3),
 (6,3,'TD',17.25,4),
 (6,3,'TP',10.00,4),
 (6,3,'Examen',15.75,4),
 (7,1,'TD',13.00,2),
 (7,1,'TP',12.25,2),
 (7,1,'Examen',13.75,2),
 (7,2,'TD',20.00,3),
 (7,2,'TP',18.00,3),
 (7,2,'Examen',11.75,3),
 (7,3,'TD',16.75,4),
 (7,3,'TP',13.75,4),
 (7,3,'Examen',15.75,4),
 (8,2,'TD',14.00,3),
 (8,2,'TP',12.25,3),
 (8,2,'Examen',15.50,3),
 (8,4,'TD',15.75,3),
 (8,4,'TP',10.25,3),
 (8,4,'Examen',12.50,3),
 (8,5,'TD',12.75,2),
 (8,5,'TP',12.25,2),
 (8,5,'Examen',10.50,2),
 (9,2,'TD',9.25,3),
 (9,2,'TP',14.00,3),
 (9,2,'Examen',10.75,3),
 (9,4,'TD',12.00,3),
 (9,4,'TP',7.75,3),
 (9,4,'Examen',11.75,3),
 (9,5,'TD',9.50,2),
 (9,5,'TP',10.25,2),
 (9,5,'Examen',13.75,2),
 (10,2,'TD',11.00,3),
 (10,2,'TP',14.50,3),
 (10,2,'Examen',10.75,3),
 (10,4,'TD',11.50,3),
 (10,4,'TP',12.00,3),
 (10,4,'Examen',12.25,3),
 (10,5,'TD',13.25,2),
 (10,5,'TP',15.75,2),
 (10,5,'Examen',13.00,2),
 (11,3,'TD',18.00,4),
 (11,3,'TP',17.25,4),
 (11,3,'Examen',12.50,4),
 (11,5,'TD',15.75,2),
 (11,5,'TP',16.00,2),
 (11,5,'Examen',20.00,2),
 (11,6,'TD',13.25,4),
 (11,6,'TP',13.25,4),
 (11,6,'Examen',9.50,4),
 (12,3,'TD',17.00,4),
 (12,3,'TP',12.75,4),
 (12,3,'Examen',15.00,4),
 (12,5,'TD',14.75,2),
 (12,5,'TP',14.00,2),
 (12,5,'Examen',16.75,2),
 (12,6,'TD',13.00,4),
 (12,6,'TP',10.75,4),
 (12,6,'Examen',16.50,4),
 (13,3,'TD',11.50,4),
 (13,3,'TP',14.00,4),
 (13,3,'Examen',15.50,4),
 (13,5,'TD',12.75,2),
 (13,5,'TP',9.75,2),
 (13,5,'Examen',10.50,2),
 (13,6,'TD',9.25,4),
 (13,6,'TP',11.50,4);

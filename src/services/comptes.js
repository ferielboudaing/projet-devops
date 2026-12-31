'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

/**
 * Mot de passe facile à dicter : deux syllabes puis quatre chiffres (ex. Bako4827).
 * Majuscule, minuscule et chiffre garantis ; ni l, o, i, 0 ni 1, faciles à confondre.
 */
function genererMotDePasse() {
  const tirer = (s) => s[crypto.randomInt(s.length)];
  const syllabe = () => tirer('bdfgkmnprstvz') + tirer('aeu');
  const mot = syllabe() + syllabe();
  const chiffres = Array.from({ length: 4 }, () => tirer('23456789')).join('');
  return mot[0].toUpperCase() + mot.slice(1) + chiffres;
}

/** Renvoie le mot de passe en clair (affiché une seule fois) et son empreinte (seule conservée). */
async function nouveauSecret() {
  const motDePasse = genererMotDePasse();
  return { motDePasse, password_hash: await bcrypt.hash(motDePasse, 10) };
}

/**
 * Aligne le compte d'un étudiant sur sa fiche, dans la transaction fournie.
 * S'il n'existe pas, il est créé et le mot de passe généré est renvoyé ; sinon null.
 */
async function synchroniserCompte(conn, etudiantId) {
  const [[e]] = await conn.query('SELECT nom, prenom, email FROM etudiants WHERE id = ?', [etudiantId]);
  const [[compte]] = await conn.query('SELECT id FROM users WHERE etudiant_id = ?', [etudiantId]);
  if (compte) {
    await conn.query('UPDATE users SET nom = ?, prenom = ?, email = COALESCE(?, email) WHERE id = ?', [e.nom, e.prenom, e.email, compte.id]);
    return null;
  }
  if (!e.email) return null;
  const { motDePasse, password_hash } = await nouveauSecret();
  await conn.query('INSERT INTO users SET ?', [{ ...e, role: 'etudiant', etudiant_id: etudiantId, password_hash }]);
  return motDePasse;
}

module.exports = { genererMotDePasse, nouveauSecret, synchroniserCompte };

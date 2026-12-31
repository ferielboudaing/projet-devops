'use strict';
const { bad } = require('./errors');

const meme = (s) => s;
// type : [forme attendue, message, normalisation]
const MOTIFS = {
  email: [/^(?=.{6,150}$)[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'doit être une adresse e-mail valide (ex. nom@univ.dz)', (s) => s.toLowerCase()],
  tel: [/^(0|\+213)[5-7]\d{8}$/, 'doit être un mobile algérien (ex. 0551234567 ou +213551234567)', (s) => s.replace(/[\s.-]/g, '')],
  nom: [/^\p{L}[\p{L}\p{M} '’-]{1,79}$/u, 'doit contenir au moins 2 lettres, sans chiffres', meme],
  matricule: [/^[A-Za-z0-9]{4,20}$/, 'doit contenir 4 à 20 lettres ou chiffres', meme],
  code: [/^[A-Z0-9-]{2,20}$/, 'doit contenir 2 à 20 lettres, chiffres ou tirets', (s) => s.toUpperCase()],
  groupe: [/^G\d{1,2}$/, 'doit avoir la forme G1, G2…', (s) => s.toUpperCase()],
  annee: [/^\d{4}-\d{4}$/, 'doit avoir la forme 2026-2027 (années consécutives)', meme],
  password: [/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/, 'doit contenir au moins 8 caractères, avec une majuscule, une minuscule et un chiffre', meme],
};

/**
 * Valide une valeur selon un type : 'str', 'int', 'num', 'bool', 'text', 'enum:a|b' ou un motif ci-dessus.
 * Un '?' final rend la valeur optionnelle (null accepté).
 */
function check(name, type, value) {
  const optional = type.endsWith('?');
  const t = optional ? type.slice(0, -1) : type;
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    throw bad(`Le champ « ${name} » est obligatoire`);
  }
  if (t === 'str') {
    const s = String(value).trim();
    if (s.length === 0 || s.length > 200) throw bad(`Le champ « ${name} » est invalide (1 à 200 caractères)`);
    return s;
  }
  if (t === 'text') {
    const s = String(value).trim();
    if (s.length === 0 || s.length > 2000) throw bad(`Le champ « ${name} » est invalide (1 à 2000 caractères)`);
    return s;
  }
  if (MOTIFS[t]) {
    const [regex, aide, normaliser] = MOTIFS[t];
    const s = normaliser(String(value).trim());
    if (!regex.test(s)) throw bad(`Le champ « ${name} » ${aide}`);
    if (t === 'annee' && Number(s.slice(5)) !== Number(s.slice(0, 4)) + 1) throw bad(`Le champ « ${name} » ${aide}`);
    return s;
  }
  if (t === 'int' || t === 'num') {
    const x = Number(String(value).replace(',', '.'));
    if (!Number.isFinite(x) || (t === 'int' && !Number.isInteger(x)) || x < 0 || x > 100000) {
      throw bad(`Le champ « ${name} » doit être un nombre positif`);
    }
    return x;
  }
  if (t === 'bool') return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
  if (t.startsWith('enum:')) {
    const allowed = t.slice(5).split('|');
    if (!allowed.includes(String(value))) throw bad(`Le champ « ${name} » doit valoir : ${allowed.join(', ')}`);
    return String(value);
  }
  throw new Error(`type de validation inconnu : ${type}`);
}

/** Valide un objet selon un schéma { champ: type }. partial=true : seuls les champs présents sont validés. */
function parse(body, schema, { partial = false } = {}) {
  const out = {};
  for (const [name, type] of Object.entries(schema)) {
    if ((partial || type.endsWith('?')) && body?.[name] === undefined) continue;
    out[name] = check(name, type, body?.[name]);
  }
  return out;
}

module.exports = { check, parse };

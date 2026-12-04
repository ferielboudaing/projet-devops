'use strict';
const { bad } = require('./errors');

/**
 * Valide une valeur selon un type : 'str', 'int', 'num', 'bool', 'text', 'email', 'enum:a|b'.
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
  if (t === 'email') {
    const s = String(value).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || s.length > 150) throw bad(`Le champ « ${name} » doit être un email valide`);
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

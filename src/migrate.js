'use strict';
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('./config');
const logger = require('./logger');

/** Applique les migrations SQL (migrations/NNN_nom.sql) pas encore exécutées, dans l'ordre. */
async function migrate() {
  const { database, ...conn } = config.db;
  const c = await mysql.createConnection({ ...conn, multipleStatements: true });
  try {
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
    await c.query(`USE \`${database}\``);
    await c.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)'
    );
    const [done] = await c.query('SELECT name FROM schema_migrations');
    const appliquees = new Set(done.map((r) => r.name));
    const dir = path.join(__dirname, '..', 'migrations');
    const fichiers = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of fichiers) {
      if (appliquees.has(f)) continue;
      await c.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await c.query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
      logger.info('migration appliquée', { fichier: f });
    }
  } finally {
    await c.end();
  }
}

module.exports = { migrate };

'use strict';
const config = require('./config');
const logger = require('./logger');
const { migrate } = require('./migrate');
const { pool } = require('./db');
const { createApp } = require('./app');

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

async function migrerAvecReprise() {
  for (let i = 1; i <= 15; i++) {
    try {
      return await migrate();
    } catch (e) {
      logger.warn('base de données indisponible, nouvelle tentative', { essai: i, erreur: e.message });
      await attendre(3000);
    }
  }
  throw new Error('Impossible de joindre la base de données');
}

(async () => {
  await migrerAvecReprise();
  if (process.env.AUTO_SEED === 'true') await require('./seed').seed();
  if (process.env.SEED_COMPLET === 'true') await require('./seed-demo').seedComplet();
  const server = createApp().listen(config.port, () => logger.info('Nova démarré', { port: config.port }));
  const arret = () => {
    logger.info('arrêt en cours');
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };
  process.on('SIGTERM', arret);
  process.on('SIGINT', arret);
})().catch((e) => {
  logger.error('échec au démarrage', { message: e.message });
  process.exit(1);
});

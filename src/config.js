'use strict';
const crypto = require('crypto');
const env = process.env;

const config = {
  isProd: env.NODE_ENV === 'production',
  port: Number(env.PORT) || 3000,
  // En production JWT_SECRET est obligatoire ; en dev on génère un secret aléatoire à chaque démarrage.
  jwtSecret: env.JWT_SECRET || (env.NODE_ENV === 'production' ? '' : crypto.randomBytes(32).toString('hex')),
  jwtExpires: env.JWT_EXPIRES || '8h',
  metricsToken: env.METRICS_TOKEN || '',
  loginMaxAttempts: Number(env.LOGIN_MAX_ATTEMPTS) || 10,
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT) || 3306,
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'nova',
  },
};

if (!config.jwtSecret) {
  throw new Error('JWT_SECRET est obligatoire en production (voir .env.example)');
}
module.exports = config;

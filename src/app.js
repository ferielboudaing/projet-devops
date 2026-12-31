'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const logger = require('./logger');
const { query } = require('./db');
const { register, httpDuration } = require('./metrics');
const { auth } = require('./middleware/auth');
const openapi = require('./openapi');
const pkg = require('../package.json');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'upgrade-insecure-requests': null },
      },
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '2mb' }));
  app.use(express.raw({ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', limit: '4mb' }));

  // Journal des requêtes API + métriques de durée
  app.use((req, res, next) => {
    const debut = process.hrtime.bigint();
    res.on('finish', () => {
      const s = Number(process.hrtime.bigint() - debut) / 1e9;
      const route = req.route ? (req.baseUrl || '') + req.route.path : 'non_routee';
      httpDuration.labels(req.method, route, String(res.statusCode)).observe(s);
      if (req.originalUrl.startsWith('/api') && !req.originalUrl.startsWith('/api/health')) {
        logger.info('requete', { method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(s * 1000), user: req.user?.id });
      }
    });
    next();
  });

  // Routes publiques
  app.get('/api/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ status: 'ok', db: 'up', uptime: Math.round(process.uptime()), version: pkg.version });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });
  app.get('/metrics', async (req, res) => {
    if (config.metricsToken && req.headers.authorization !== `Bearer ${config.metricsToken}`) return res.status(401).end();
    res.type(register.contentType).send(await register.metrics());
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { customSiteTitle: 'Nova — API' }));
  app.use('/api', require('./routes/auth'));

  // Tout le reste de l'API exige un utilisateur authentifié.
  // Chaque fichier de src/routes/ (hors auth.js) est monté automatiquement sous /api.
  app.use('/api', auth);
  const dossier = path.join(__dirname, 'routes');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.js') && x !== 'auth.js').sort()) {
    app.use('/api', require(path.join(dossier, f)));
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue' }));

  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Gestion d'erreurs centralisée : jamais de détail technique renvoyé au client
  app.use((err, _req, res, _next) => {
    let status = err.status || 500;
    let message = err.message;
    if (err.code === 'ER_DUP_ENTRY') [status, message] = [409, 'Cet élément existe déjà'];
    else if (err.code === 'ER_NO_REFERENCED_ROW_2') [status, message] = [400, 'Référence invalide : élément parent inexistant'];
    else if (err.code === 'ER_ROW_IS_REFERENCED_2') [status, message] = [409, 'Suppression impossible : élément utilisé ailleurs'];
    else if (err.type === 'entity.parse.failed') [status, message] = [400, 'JSON invalide'];
    else if (err.type === 'entity.too.large') [status, message] = [413, 'Corps de requête trop volumineux'];
    if (status >= 500) {
      logger.error('erreur serveur', { message: err.message, stack: config.isProd ? undefined : err.stack });
      message = 'Erreur interne du serveur';
    }
    res.status(status).json({ error: message });
  });
  return app;
}

module.exports = { createApp };

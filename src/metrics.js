'use strict';
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Durée des requêtes HTTP',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.3, 1, 3],
  registers: [register],
});
const notesEnregistrees = new client.Counter({
  name: 'nova_notes_enregistrees_total',
  help: 'Nombre de notes enregistrées',
  registers: [register],
});
const loginEchecs = new client.Counter({
  name: 'nova_login_echecs_total',
  help: 'Nombre de connexions échouées',
  registers: [register],
});

module.exports = { register, httpDuration, notesEnregistrees, loginEchecs };

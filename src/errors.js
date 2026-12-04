'use strict';
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);
const forbidden = (msg = 'Accès refusé') => new HttpError(403, msg);
const notFound = (msg = 'Introuvable') => new HttpError(404, msg);
module.exports = { HttpError, bad, forbidden, notFound };

import http from 'http';
import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { reply } from './reply.js';
import { catalog } from '../api/catalog.js';
import { chat } from '../api/chat.js';

export const createServer = () => {
  const pathOf = (url) => {
    const path = String(url ?? '/').split('?')[0].replace(/\/+$/, '');
    return path === '' ? '/' : path;
  };

  const authorized = (req) => {
    if (config.apiKey === '') return true;
    const raw = String(req.headers.authorization ?? req.headers['x-api-key'] ?? '').trim();
    const token = raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : raw;
    return token === config.apiKey;
  };

  const route = (req, res, path, method) => {
    if (method === 'OPTIONS') return reply.preflight(res);
    if (path === constants.paths.health && method === 'GET') return catalog.health(res);
    if (!authorized(req)) throw errors.create(constants.codes.invalidKey, 'missing or invalid API key');
    if (constants.paths.models.includes(path)) {
      if (method !== 'GET') throw errors.create(constants.codes.methodNotAllowed, `${method} not allowed on ${path}`);
      return catalog.models(res);
    }
    if (constants.paths.chat.includes(path)) {
      if (method !== 'POST') throw errors.create(constants.codes.methodNotAllowed, `${method} not allowed on ${path}`);
      return chat(req, res);
    }
    throw errors.create(constants.codes.notFound, `unknown endpoint: ${method} ${path}`);
  };

  const server = http.createServer((req, res) => {
    const path = pathOf(req.url);
    const method = req.method ?? 'GET';
    Promise.resolve()
      .then(() => route(req, res, path, method))
      .catch((error) => {
        if (res.headersSent) {
          res.end();
          return;
        }
        reply.reject(res, error);
        if (error.code === constants.codes.tooLarge) res.on('finish', () => req.destroy());
      });
  });

  server.headersTimeout = constants.headersTimeoutMs;
  server.keepAliveTimeout = constants.keepAliveTimeoutMs;
  server.requestTimeout = constants.requestTimeoutMs;
  server.timeout = 0;

  return server;
};

import { constants } from '../constants.js';
import { errors } from '../errors.js';

export const reply = {
  cors: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Api-Key'
  },

  send: (res, status, body, headers = {}) => {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      ...reply.cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload),
      ...headers
    });
    res.end(payload);
  },

  reject: (res, error) => {
    const outcome = errors.describe(error);
    const headers = {};
    if (outcome.code === constants.codes.cooldown) headers['Retry-After'] = String(error.retryAfterSeconds);
    if (outcome.code === constants.codes.tooLarge) headers.Connection = 'close';
    reply.send(res, outcome.status, { error: { message: outcome.message, type: outcome.type, code: outcome.code, param: null } }, headers);
    return outcome;
  },

  preflight: (res) => {
    res.writeHead(204, { ...reply.cors, 'Access-Control-Max-Age': '86400' });
    res.end();
  }
};

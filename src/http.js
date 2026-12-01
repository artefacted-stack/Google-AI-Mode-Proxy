const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Api-Key'
};

export const json = (res, status, body, headers = {}) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...CORS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...headers
  });
  res.end(payload);
};

export const fail = (res, status, message, type = 'invalid_request_error', code = null, headers = {}) =>
  json(res, status, { error: { message, type, code, param: null } }, headers);

export const preflight = (res) => {
  res.writeHead(204, { ...CORS, 'Access-Control-Max-Age': '86400' });
  res.end();
};

export const readBody = (req, limit) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > limit) {
        rejected = true;
        req.pause();
        reject(Object.assign(new Error(`request body exceeds ${limit} bytes`), { status: 413, code: 'payload_too_large' }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', (e) => reject(Object.assign(e, { status: 400, code: 'body_read_failed' })));
  });

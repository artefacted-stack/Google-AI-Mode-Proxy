import http from 'http';
import { config, authorize, describe } from './config.js';
import { json, fail, preflight, readBody } from './http.js';
import { askGoogle } from './browser.js';
import { buildPrompt, str } from './prompt.js';
import { parseTools } from './parser.js';

const MODEL = 'google-ai-mode';
const TITLE_RE = /"title"\s*:.*"category"|generate a (?:short )?title/i;
const TITLE_STUB = '{"title":"OpenMinis Session","category":"code"}';
const STARTED = Date.now();

let blockedUntil = 0;

const cooldownLeft = () => Math.max(0, blockedUntil - Date.now());

const classify = (e) => {
  const code = e?.code || '';
  const message = String(e?.message || e);
  if (code === 'cli_missing') return { status: 503, type: 'api_error', code, message, cooldown: false };
  if (code === 'cli_failed') return { status: 502, type: 'api_error', code, message, cooldown: false };
  if (code === 'form_not_ready') return { status: 503, type: 'api_error', code, message, cooldown: false };
  if (code === 'google_captcha' || /captcha|unusual traffic/i.test(message))
    return { status: 429, type: 'rate_limit_error', code: 'google_captcha', message, cooldown: true };
  if (code === 'ai_mode_limit' || /AI Mode limit/i.test(message))
    return { status: 429, type: 'rate_limit_error', code: 'ai_mode_limit', message, cooldown: true };
  if (code === 'upstream_timeout' || /timeout/i.test(message))
    return { status: 504, type: 'api_error', code: 'upstream_timeout', message, cooldown: false };
  return { status: 500, type: 'api_error', code: 'proxy_error', message, cooldown: false };
};

const openStream = (res, id, created, model) => {
  res.writeHead(200, {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  const send = (delta, finishReason = null) =>
    res.write(
      `data: ${JSON.stringify({
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta, finish_reason: finishReason }]
      })}\n\n`
    );

  const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), config.keepAliveMs);
  let sent = '';

  send({ role: 'assistant' });

  return {
    push(full) {
      if (!full.startsWith(sent)) return;
      const delta = full.slice(sent.length);
      if (!delta) return;
      sent = full;
      send({ content: delta });
    },
    finish(reply, toolCalls) {
      clearInterval(keepAlive);
      if (toolCalls) {
        send({ tool_calls: toolCalls });
        send({}, 'tool_calls');
      } else {
        if (reply.startsWith(sent)) {
          const delta = reply.slice(sent.length);
          if (delta) send({ content: delta });
        } else {
          send({ content: (sent ? '\n\n' : '') + reply });
        }
        send({}, 'stop');
      }
      res.end('data: [DONE]\n\n');
    },
    fail(c) {
      clearInterval(keepAlive);
      res.write(`data: ${JSON.stringify({ error: { message: c.message, type: c.type, code: c.code } })}\n\n`);
      res.end('data: [DONE]\n\n');
    }
  };
};

const completion = (id, created, model, promptChars, reply, toolCalls) => {
  const promptTokens = Math.ceil(promptChars / 4);
  const completionTokens = Math.ceil(String(reply || '').length / 4);
  return {
    id,
    object: 'chat.completion',
    created,
    model,
    choices: [
      {
        index: 0,
        message: toolCalls
          ? { role: 'assistant', content: null, tool_calls: toolCalls }
          : { role: 'assistant', content: reply },
        finish_reason: toolCalls ? 'tool_calls' : 'stop'
      }
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens
    }
  };
};

const chat = async (req, res) => {
  const wait = cooldownLeft();
  if (wait > 0) {
    const secs = Math.ceil(wait / 1000);
    return fail(
      res,
      429,
      `proxy cooling down after a Google block (${secs}s left)`,
      'rate_limit_error',
      'cooldown',
      { 'Retry-After': String(secs) }
    );
  }

  let raw;
  try {
    raw = await readBody(req, config.maxBodyBytes);
  } catch (e) {
    const status = e.status || 400;
    fail(res, status, e.message, 'invalid_request_error', e.code || null, status === 413 ? { Connection: 'close' } : {});
    if (status === 413) res.on('finish', () => req.destroy());
    return;
  }

  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return fail(res, 400, 'request body is not valid JSON', 'invalid_request_error', 'invalid_json');
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) {
    return fail(res, 400, "'messages' must be a non-empty array", 'invalid_request_error', 'missing_messages');
  }

  const tools = Array.isArray(body.tools)
    ? body.tools
    : Array.isArray(body.functions)
      ? body.functions.map((fn) => ({ type: 'function', function: fn }))
      : null;

  const model = body.model || MODEL;
  const id = `chatcmpl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const created = Math.floor(Date.now() / 1000);

  let stream = null;
  if (body.stream) stream = openStream(res, id, created, model);

  const settle = (e) => {
    const c = classify(e);
    if (c.cooldown) blockedUntil = Date.now() + config.cooldownMs;
    console.error('[G_AI][error]', c.code, '::', c.message);
    if (stream) stream.fail(c);
    else fail(res, c.status, c.message, c.type, c.code);
  };

  try {
    const allTxt = messages.map((m) => str(m.content)).join('\n');
    if (!tools?.length && TITLE_RE.test(allTxt)) {
      if (stream) stream.finish(TITLE_STUB, null);
      else json(res, 200, completion(id, created, model, 0, TITLE_STUB, null));
      return;
    }

    const { prompt, doneKeys } = buildPrompt(messages, tools);
    const onPartial = stream && !tools?.length ? (t) => stream.push(t) : null;

    let reply = await askGoogle(prompt, { onPartial });

    if (/Here are (?:top |some )?web results|\b10 sites\b/i.test(reply)) {
      reply = await askGoogle(`${prompt}\nIMPORTANT: Do NOT output web search results or links. Follow the adapter rules above.`);
    }

    if (config.logReply) console.log('[G_AI]', reply.slice(0, 200));

    let toolCalls = tools?.length ? parseTools(reply, doneKeys) : null;

    if (tools?.length && !toolCalls && /"tool_calls"\s*:/.test(reply)) {
      reply = await askGoogle(
        `${prompt}\nSYSTEM: Your last tool call was blocked because it was already executed. Do NOT repeat it. Either call a tool with NEW arguments or answer in plain text.`
      );
      toolCalls = parseTools(reply, doneKeys);
    }

    if (stream) stream.finish(reply, toolCalls);
    else json(res, 200, completion(id, created, model, prompt.length, reply, toolCalls));
  } catch (e) {
    settle(e);
  }
};

const health = (res) =>
  json(res, 200, {
    status: blockedUntil > Date.now() ? 'cooldown' : 'ok',
    model: MODEL,
    uptime_s: Math.round((Date.now() - STARTED) / 1000),
    cooldown_remaining_ms: cooldownLeft(),
    auth_required: Boolean(config.apiKey),
    cli: config.cliBin
  });

const pathOf = (url) => {
  const p = String(url || '/').split('?')[0].replace(/\/+$/, '');
  return p || '/';
};

const server = http.createServer((req, res) => {
  const path = pathOf(req.url);
  const method = req.method || 'GET';

  if (method === 'OPTIONS') return preflight(res);
  if (path === '/health' && method === 'GET') return health(res);

  if (!authorize(req.headers.authorization || req.headers['x-api-key'])) {
    return fail(res, 401, 'missing or invalid API key', 'authentication_error', 'invalid_api_key');
  }

  if (path === '/v1/models' || path === '/models') {
    if (method !== 'GET') return fail(res, 405, `${method} not allowed on ${path}`, 'invalid_request_error', 'method_not_allowed');
    return json(res, 200, {
      object: 'list',
      data: [{ id: MODEL, object: 'model', created: Math.floor(STARTED / 1000), owned_by: 'google' }]
    });
  }

  if (path === '/v1/chat/completions' || path === '/chat/completions') {
    if (method !== 'POST') return fail(res, 405, `${method} not allowed on ${path}`, 'invalid_request_error', 'method_not_allowed');
    return chat(req, res);
  }

  return fail(res, 404, `unknown endpoint: ${method} ${path}`, 'invalid_request_error', 'not_found');
});

server.headersTimeout = 30000;
server.keepAliveTimeout = 65000;
server.requestTimeout = config.requestTimeoutMs;
server.timeout = 0;

server.listen(config.port, config.host, () => {
  console.log(`Google AI Proxy on http://${config.host}:${config.port}`);
  console.log(`[config] ${describe()}`);
});

const shutdown = () => {
  console.log('[shutdown] closing');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

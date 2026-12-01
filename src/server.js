import http from 'http';
import { askGoogle } from './browser.js';
import { buildPrompt, str } from './prompt.js';
import { parseTools } from './parser.js';

const PORT = Number(process.env.PORT) || 3265;

http.createServer(async (req, res) => {
  if (req.url.endsWith('/models')) {
    return res.end(JSON.stringify({
      object: 'list',
      data: [{ id: 'google-ai-mode', object: 'model' }]
    }));
  }

  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', async () => {
    try {
      const { messages = [], tools, functions, stream, model = 'google-ai-mode' } = JSON.parse(raw || '{}');
      const comb = tools || (functions ? functions.map(fn => ({ type: 'function', function: fn })) : null);
      const id = 'chatcmpl-' + Date.now();
      const cr = Math.floor(Date.now() / 1000);

      const sendResp = (reply, tc = null) => {
        if (stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          const send = (delta, finish_reason = null) => {
            res.write(`data: ${JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created: cr,
              model,
              choices: [{ index: 0, delta, finish_reason }]
            })}\n\n`);
          };
          send({ role: 'assistant' });
          if (tc) {
            send({ tool_calls: tc });
            send({}, 'tool_calls');
          } else {
            send({ content: reply });
            send({}, 'stop');
          }
          return res.end('data: [DONE]\n\n');
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id,
          object: 'chat.completion',
          created: cr,
          model,
          choices: [{
            index: 0,
            message: tc
              ? { role: 'assistant', content: null, tool_calls: tc }
              : { role: 'assistant', content: reply },
            finish_reason: tc ? 'tool_calls' : 'stop'
          }]
        }));
      };

      const allTxt = messages.map(m => str(m.content)).join('\n');
      if (!comb?.length && /"title"\s*:.*"category"|generate a (?:short )?title/i.test(allTxt)) {
        return sendResp('{"title":"OpenMinis Session","category":"code"}');
      }

      const { prompt, doneKeys } = buildPrompt(messages, comb);
      let reply = await askGoogle(prompt);

      if (/Here are (?:top |some )?web results|\b10 sites\b/i.test(reply)) {
        reply = await askGoogle(prompt + '\nIMPORTANT: Do NOT output web search results or links. Follow the adapter rules above.');
      }

      console.log('[G_AI]', reply.slice(0, 200));
      let tc = comb?.length ? parseTools(reply, doneKeys) : null;

      if (comb?.length && !tc && /"tool_calls"\s*:/.test(reply)) {
        reply = await askGoogle(prompt + '\nSYSTEM: Your last tool call was blocked because it was already executed. Do NOT repeat it. Either call a tool with NEW arguments or answer in plain text.');
        tc = parseTools(reply, doneKeys);
      }

      sendResp(reply, tc);
    } catch (e) {
      res.writeHead(500);
      res.end(JSON.stringify({ error: e.message }));
    }
  });
}).listen(PORT, '0.0.0.0', () => console.log(`Google AI Proxy on ${PORT}`));
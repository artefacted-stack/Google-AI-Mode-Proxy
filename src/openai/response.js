import { constants } from '../constants.js';

export const response = {
  completion: ({ id, created, model, promptChars, content, toolCalls }) => {
    const promptTokens = Math.ceil(promptChars / constants.charsPerToken);
    const completionTokens = Math.ceil(String(content).length / constants.charsPerToken);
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
            : { role: 'assistant', content },
          finish_reason: toolCalls ? 'tool_calls' : 'stop'
        }
      ],
      usage: {
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: promptTokens + completionTokens
      }
    };
  },

  stream: (res, { id, created, model }) => {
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

    const ticker = setInterval(() => res.write(': keep-alive\n\n'), constants.keepAliveMs);
    let emitted = '';

    res.writeHead(200, {
      ...response.cors,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    send({ role: 'assistant' });

    return {
      push: (full) => {
        if (!full.startsWith(emitted)) return;
        const delta = full.slice(emitted.length);
        if (delta === '') return;
        emitted = full;
        send({ content: delta });
      },

      finish: (content, toolCalls) => {
        clearInterval(ticker);
        if (toolCalls) {
          send({ tool_calls: toolCalls });
          send({}, 'tool_calls');
        } else {
          const tail = content.startsWith(emitted) ? content.slice(emitted.length) : `${emitted === '' ? '' : '\n\n'}${content}`;
          if (tail !== '') send({ content: tail });
          send({}, 'stop');
        }
        res.end('data: [DONE]\n\n');
      },

      fail: (outcome) => {
        clearInterval(ticker);
        res.write(`data: ${JSON.stringify({ error: { message: outcome.message, type: outcome.type, code: outcome.code } })}\n\n`);
        res.end('data: [DONE]\n\n');
      }
    };
  },

  cors: {
    'Access-Control-Allow-Origin': '*'
  }
};

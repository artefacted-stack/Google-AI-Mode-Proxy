import { constants } from '../constants.js';

export const response = {
  usage: (promptChars, content) => {
    const promptTokens = Math.ceil(promptChars / constants.charsPerToken);
    const completionTokens = Math.ceil(String(content).length / constants.charsPerToken);
    return {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens
    };
  },

  completion: ({ id, created, model, promptChars, content, toolCalls }) => ({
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
    usage: response.usage(promptChars, content)
  }),

  stream: (res, { id, created, model, includeUsage }) => {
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

    const close = (promptChars, content) => {
      clearInterval(ticker);
      if (includeUsage) {
        res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage: response.usage(promptChars, content) })}\n\n`);
      }
      res.end('data: [DONE]\n\n');
    };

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

      finish: (content, toolCalls, promptChars) => {
        if (toolCalls) {
          send({ tool_calls: toolCalls });
          send({}, 'tool_calls');
        } else {
          const tail = content.startsWith(emitted) ? content.slice(emitted.length) : `${emitted === '' ? '' : '\n\n'}${content}`;
          if (tail !== '') send({ content: tail });
          send({}, 'stop');
        }
        close(promptChars, content);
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

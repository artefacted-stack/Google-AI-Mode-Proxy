import crypto from 'crypto';
import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { state } from '../state.js';
import { readBody } from '../http/body.js';
import { reply } from '../http/reply.js';
import { ask } from '../google/ask.js';
import { tab } from '../google/tab.js';
import { buildPrompt } from '../openai/prompt.js';
import { tools } from '../openai/tools.js';
import { response } from '../openai/response.js';
import { text } from '../openai/text.js';

export const chat = async (req, res) => {
  const now = Date.now();
  if (state.blockedUntil > now) {
    const left = state.blockedUntil - now;
    const error = errors.create(
      constants.codes.cooldown,
      `cooling down after a Google block (${Math.ceil(left / constants.msPerSecond)}s left)`
    );
    error.retryAfterSeconds = Math.ceil(left / constants.msPerSecond);
    throw error;
  }

  const raw = await readBody(req, config.bodyLimit);
  let payload;
  try {
    payload = raw.trim() === '' ? {} : JSON.parse(raw);
  } catch {
    throw errors.create(constants.codes.invalidJson, 'request body is not valid JSON');
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (messages.length === 0) throw errors.create(constants.codes.missingMessages, "'messages' must be a non-empty array");

  const schemas = Array.isArray(payload.tools)
    ? payload.tools
    : Array.isArray(payload.functions)
      ? payload.functions.map((fn) => ({ type: 'function', function: fn }))
      : null;

  const model = payload.model ?? constants.modelId;
  const id = `chatcmpl-${crypto.randomBytes(8).toString('hex')}`;
  const created = Math.floor(Date.now() / constants.msPerSecond);
  const includeUsage = payload.stream_options?.include_usage === true;
  const stream = payload.stream === true ? response.stream(res, { id, created, model, includeUsage }) : null;

  try {
    const transcript = messages.map((message) => text.flatten(message?.content)).join('\n');

    if (schemas === null && new RegExp(constants.titleStubSource, 'i').test(transcript)) {
      if (stream === null) {
        reply.send(res, 200, response.completion({ id, created, model, promptChars: 0, content: constants.titleStub, toolCalls: null }));
      } else {
        stream.finish(constants.titleStub, null, 0);
      }
      return;
    }

    const tabId = await tab.resolve();
    const { prompt } = buildPrompt(messages, schemas, state.threadFresh);
    const onPartial = stream !== null && schemas === null ? (partial) => stream.push(partial) : null;
    let answer = await ask(tabId, prompt, onPartial);
    state.primed = true;
    let toolCalls = schemas === null ? null : tools.parse(answer);

    if (schemas !== null && toolCalls === null && tools.strip(answer) !== answer) {
      answer = await ask(tabId, constants.retryHint);
      toolCalls = tools.parse(answer);
    }

    let content = answer;

    if (schemas !== null) {
      if (toolCalls === null) {
        const stripped = tools.strip(answer);
        content = stripped === '' ? constants.invalidCallNote : stripped;
      } else {
        const call = toolCalls[0].function;
        const signature = `${call.name}:${call.arguments}`;
        state.repeatCount = signature === state.lastCall ? state.repeatCount + 1 : 0;
        state.lastCall = signature;
        if (state.repeatCount >= constants.repeatLimit) {
          toolCalls = null;
          const lastResult = [...messages].reverse().find((message) => message?.role === 'tool');
          const shown = lastResult === undefined ? '' : text.flatten(lastResult.content).slice(0, constants.repeatExcerptChars);
          content = `${constants.repeatNote} ${shown}`.trim();
        }
      }
    }

    if (stream === null) {
      reply.send(res, 200, response.completion({ id, created, model, promptChars: prompt.length, content, toolCalls }));
    } else {
      stream.finish(content, toolCalls, prompt.length);
    }
  } catch (error) {
    const outcome = errors.describe(error);
    if (outcome.cooldown) state.blockedUntil = Date.now() + config.cooldownMs;
    if (stream === null) reply.reject(res, error);
    else stream.fail(outcome);
  }
};

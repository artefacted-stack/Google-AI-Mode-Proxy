import { config } from '../config.js';
import { constants } from '../constants.js';
import { args } from './args.js';
import { text } from './text.js';

export const buildPrompt = (messages, tools, fresh) => {
  const sampleValue = (spec) => {
    const type = spec?.type ?? 'string';
    if (type === 'number' || type === 'integer') return '0';
    if (type === 'boolean') return 'false';
    if (type === 'array') return '[]';
    if (type === 'object') return '{}';
    return '"text"';
  };

  const sample = (() => {
    const first = tools?.[0];
    if (first === undefined) return '{"tool_calls":[{"name":"NAME","arguments":{}}]}';
    const fn = first.function ?? first;
    const properties = fn.parameters?.properties ?? {};
    const required = fn.parameters?.required ?? [];
    const keys = (required.length > 0 ? required : Object.keys(properties)).slice(0, constants.sampleArgumentKeys);
    const filled = keys.filter((key) => properties[key] !== undefined).map((key) => `"${key}":${sampleValue(properties[key])}`);
    return `{"tool_calls":[{"name":"${fn.name}","arguments":{${filled.join(',')}}}]}`;
  })();

  const contract = [
    'ROLE: reasoning core behind an OpenAI-compatible endpoint. Senior engineer: exact, terse, technically correct. No preamble, no restating the question, no apologies, no meta commentary, no emojis. Reply in the language of the latest message.',
    '',
    'ANSWER: GitHub-flavored Markdown, code in fenced blocks with a language tag. Result first, then only the context needed to trust it. Never invent paths, APIs, numbers or outputs.',
    '',
    'CALL: at most ONE per turn, raw JSON on a single line and nothing else, exactly this shape:',
    sample,
    'arguments is always a JSON object, never a string, never prose. Real absolute values, no placeholders, no extra keys. Never repeat a call already made. When the latest message is a tool result, call the next tool or answer.',
    '',
    'FORBIDDEN: search results or link lists, asking permission, describing a call instead of emitting it, hedging when the task is doable.'
  ].join('\n');

  const toolLine = (entry) => {
    const fn = entry.function ?? entry;
    const properties = fn.parameters?.properties ?? {};
    const required = new Set(fn.parameters?.required ?? []);
    const signature = Object.entries(properties)
      .map(([key, spec]) => `${key}${required.has(key) ? '' : '?'}:${spec?.type ?? 'string'}`)
      .join(', ');
    const purpose = String(fn.description ?? '').replace(/\s+/g, ' ').trim().slice(0, constants.toolDescriptionChars);
    return `- ${fn.name}(${signature})${purpose === '' ? '' : ` ${purpose}`}`;
  };

  const excerpt = (value, limit) => {
    if (value.length <= limit) return value;
    const side = Math.floor(limit / 2);
    return `${value.slice(0, side)}\n..[${value.length} chars truncated]..\n${value.slice(-side)}`;
  };

  const toolsBlock = (() => {
    if (tools === null || tools === undefined || tools.length === 0) return 'TOOLS\n- none';
    const lines = ['TOOLS'];
    const ceiling = Math.floor(config.promptBudget * constants.toolsBudgetShare);
    for (const entry of tools) {
      const line = toolLine(entry);
      if (lines.join('\n').length + line.length + 1 > ceiling) break;
      lines.push(line);
    }
    return lines.join('\n');
  })();

  const callNames = new Map();
  for (const message of messages) {
    for (const call of message?.tool_calls ?? []) {
      if (call?.id !== undefined && call?.function?.name !== undefined) callNames.set(call.id, call.function.name);
    }
  }

  const toolLabel = (message) => message.name ?? callNames.get(message.tool_call_id) ?? constants.unknownTool;

  const last = messages[messages.length - 1];

  if (fresh === false && last !== undefined) {
    const delta =
      last.role === 'tool'
        ? `TOOL RESULT (${toolLabel(last)}): ${excerpt(text.flatten(last.content) || '(empty)', constants.toolTruncateAt)}`
        : text.flatten(last.content).trim().slice(0, constants.messageExcerptChars);
    return { prompt: delta };
  }

  const head = [contract, toolsBlock].join('\n\n');

  const lines = [];
  for (const message of messages) {
    if (message?.role === 'system') {
      const value = text.flatten(message.content).trim();
      if (value !== '') lines.push(`SYSTEM: ${value.slice(0, constants.systemExcerptChars)}`);
      continue;
    }
    if (message?.role === 'assistant') {
      const value = text.flatten(message.content).trim();
      if (value !== '') lines.push(`ASSISTANT: ${value.slice(0, constants.messageExcerptChars)}`);
      const calls = (message.tool_calls ?? [])
        .map((call) => `${call.function?.name}(${args.normalize(call.function.arguments)})`)
        .join(', ');
      if (calls !== '') lines.push(`ASSISTANT CALLED: ${calls}`);
      continue;
    }
    if (message?.role === 'tool') {
      const value = text.flatten(message.content) || '(empty)';
      lines.push(`TOOL RESULT (${toolLabel(message)}): ${excerpt(value, constants.toolTruncateAt)}`);
      continue;
    }
    const value = text.flatten(message.content).trim();
    if (value !== '') lines.push(`USER: ${value.slice(0, constants.messageExcerptChars)}`);
  }

  const systemBlock = lines
    .filter((line) => line.startsWith('SYSTEM: '))
    .join('\n\n')
    .slice(0, constants.systemExcerptChars);
  const turns = lines.filter((line) => !line.startsWith('SYSTEM: '));
  const room = Math.max(config.promptBudget - head.length - 2 - (systemBlock === '' ? 0 : systemBlock.length + 2), 0);

  let turnBlock = turns.join('\n\n');
  while (turnBlock.length > room && turns.length > 1) {
    turns.shift();
    turnBlock = turns.join('\n\n');
  }
  if (turnBlock.length > room) turnBlock = turnBlock.slice(turnBlock.length - room);

  const prompt = [head, systemBlock, turnBlock].filter((part) => part !== '').join('\n\n');
  return { prompt };
};

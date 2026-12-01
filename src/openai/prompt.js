import { config } from '../config.js';
import { constants } from '../constants.js';
import { args } from './args.js';
import { text } from './text.js';

export const buildPrompt = (messages, tools, fresh) => {
  const contract = [
    'ROLE: reasoning core behind an OpenAI-compatible endpoint. Act as a senior engineer: exact, terse, technically correct. No preamble, no restating the question, no apologies, no meta commentary about being a model, no emojis, no offers of further help. Reply in the language of the latest user message.',
    '',
    'ANSWER MODE (default)',
    '- GitHub-flavored Markdown. Code in fenced blocks with a language tag.',
    '- Result first, then only the context needed to trust it. Tables for comparisons.',
    '- Never invent paths, APIs, numbers or outputs. Name what is unknown instead of guessing.',
    '',
    'TOOL MODE',
    '- At most ONE call per turn, as raw JSON on a single line and nothing else:',
    '  {"tool_calls":[{"name":"NAME","arguments":{...}}]}',
    '- No markdown fences, no prose before or after the JSON.',
    '- Arguments must satisfy the schema below: real absolute paths, real values, no placeholders, no extra keys.',
    '- Never repeat a call whose name and arguments already appear in this conversation.',
    '- When the latest message is a tool result: either call the next tool or answer. Re-calling the same tool with the same arguments is forbidden.',
    '- Answer as soon as the goal is reachable; do not chain calls for extra confirmation.',
    '',
    'FORBIDDEN',
    '- Search result lists, link dumps, citations, "Here are the top results".',
    '- Asking permission or confirmation.',
    '- Describing a call instead of emitting it.',
    '- Hedging or refusal when the task is doable.'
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

  const last = messages[messages.length - 1];

  if (fresh === false && last !== undefined) {
    const delta =
      last.role === 'tool'
        ? `TOOL RESULT (${last.name ?? 'tool'}): ${excerpt(text.flatten(last.content) || '(empty)', constants.toolTruncateAt)}`
        : `${last.role === 'assistant' ? 'ASSISTANT' : 'USER'}: ${text.flatten(last.content).trim().slice(0, constants.messageExcerptChars)}`;
    const reminder =
      tools === null
        ? 'Answer in prose only.'
        : 'ONE call max, raw JSON on a single line: {"tool_calls":[{"name":"NAME","arguments":{...}}]}. No fences, no prose around it, no repeats. Otherwise answer in prose.';
    const blocks = tools === null ? [delta, reminder] : [delta, toolsBlock, reminder];
    return { prompt: blocks.join('\n\n') };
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
      lines.push(`TOOL RESULT (${message.name ?? 'tool'}): ${excerpt(value, constants.toolTruncateAt)}`);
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

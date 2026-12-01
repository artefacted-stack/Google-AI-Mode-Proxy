import crypto from 'crypto';
import { constants } from '../constants.js';
import { args } from './args.js';

export const tools = (() => {
  const scan = (text) => {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{' || char === '[') depth += 1;
      else if (char === '}' || char === ']') {
        depth -= 1;
        if (depth === 0) return text.slice(0, index + 1);
      }
    }
    return text;
  };

  const repair = (value) => {
    let text = value.replace(/,\s*([}\]])/g, '$1');
    const stack = [];
    let inString = false;
    let escaped = false;
    for (const char of text) {
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{' || char === '[') stack.push(char === '{' ? '}' : ']');
      else if (char === '}' || char === ']') stack.pop();
    }
    if (inString) text += '"';
    while (stack.length > 0) text += stack.pop();
    return text;
  };

  const read = (body) => {
    try {
      return JSON.parse(body);
    } catch {
      try {
        return JSON.parse(repair(body));
      } catch {
        return null;
      }
    }
  };

  const locate = (content) => {
    if (typeof content !== 'string') return null;
    const start = content.search(/\{\s*"(?:tool_calls|function_call|tool_call|name|tool)"\s*:/);
    if (start === -1) return null;
    const body = scan(content.slice(start).trim());
    return { start, end: start + body.length, body };
  };

  return {
    parse: (content) => {
      const located = locate(content);
      if (located === null) return null;

      const parsed = read(located.body);
      if (parsed === null) return null;
      const candidates = Array.isArray(parsed.tool_calls)
        ? parsed.tool_calls
        : parsed.function_call !== undefined || parsed.tool_call !== undefined
          ? [parsed.function_call ?? parsed.tool_call]
          : [parsed];

      for (const candidate of candidates) {
        const name = candidate.name ?? candidate.tool ?? candidate.function?.name;
        if (!name) continue;
        const normalized = args.normalize(candidate.arguments ?? candidate.args ?? {});
        return [
          {
            id: `call_${crypto.randomBytes(6).toString('hex')}`,
            type: 'function',
            index: 0,
            function: { name, arguments: normalized }
          }
        ];
      }

      return null;
    },

    strip: (content) => {
      const located = locate(content);
      if (located === null) return content;
      return `${content.slice(0, located.start)}${content.slice(located.end)}`.trim();
    }
  };
})();

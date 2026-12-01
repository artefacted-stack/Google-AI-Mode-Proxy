import crypto from 'crypto';
import { constants } from '../constants.js';
import { args } from './args.js';

const QUOTE_OPEN = /[\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb]/g;

export const tools = (() => {
  const align = (text) => text.replace(QUOTE_OPEN, '"').replace(/[\u2018\u2019\u201a\u201b]/g, "'");

  const clean = (text) => text
    .replace(/```[A-Za-z]*/g, '')
    .replace(/&quot;|&#0*34;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[\u200b-\u200d\ufeff]/g, '');

  const repair = (input) => {
    let out = '';
    let inString = false;
    let escaped = false;
    const stack = [];

    for (let index = 0; index < input.length; index += 1) {
      const char = input[index];

      if (inString) {
        if (escaped) {
          out += char;
          escaped = false;
          continue;
        }
        if (char === '\\') {
          out += char;
          escaped = true;
          continue;
        }
        if (char === '"') {
          inString = false;
          out += char;
          continue;
        }
        if (char === '\n') {
          out += '\\n';
          continue;
        }
        if (char === '\r') {
          out += '\\r';
          continue;
        }
        if (char === '\t') {
          out += '\\t';
          continue;
        }
        out += char;
        continue;
      }

      if (char === '"') {
        inString = true;
        out += char;
        continue;
      }
      if (char === '{' || char === '[') {
        stack.push(char === '{' ? '}' : ']');
        out += char;
        continue;
      }
      if (char === '}' || char === ']') {
        stack.pop();
        out += char;
        continue;
      }
      if (char === ',') {
        let next = index + 1;
        while (next < input.length && /\s/.test(input[next])) next += 1;
        if (input[next] === '}' || input[next] === ']') continue;
        out += char;
        continue;
      }
      if (/[A-Za-z_$]/.test(char)) {
        let end = index;
        let word = '';
        while (end < input.length && /[A-Za-z0-9_$]/.test(input[end])) {
          word += input[end];
          end += 1;
        }
        let after = end;
        while (after < input.length && /\s/.test(input[after])) after += 1;
        out += input[after] === ':' ? `"${word}"` : word;
        index = end - 1;
        continue;
      }
      out += char;
    }

    if (inString) out += '"';
    while (stack.length > 0) out += stack.pop();
    return out;
  };

  const read = (source) => {
    const attempts = [source, clean(source), clean(source).replace(/\\"/g, '"')];
    for (const attempt of attempts) {
      for (const variant of [attempt, repair(attempt)]) {
        let value;
        try {
          value = JSON.parse(variant);
        } catch {
          continue;
        }
        if (typeof value === 'string' && value !== source && value.trim().startsWith('{')) {
          const inner = read(value);
          if (inner !== null) return inner;
        }
        return value;
      }
    }
    return null;
  };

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

  const startSource = /\{\s*\\?["']?(?:tool_calls|tool_call|function_call|name|tool|tool_name)["']?\s*:/;

  const locate = (text) => {
    if (typeof text !== 'string') return null;
    const al = align(text);
    const found = startSource.exec(al);
    if (found === null) return null;
    const start = found.index;
    const body = scan(al.slice(start).trim());
    return { start, end: start + body.length, body };
  };

  const deepClean = (value) => {
    if (typeof value === 'string') return clean(value);
    if (Array.isArray(value)) return value.map(deepClean);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, deepClean(item)]));
    }
    return value;
  };

  const argumentJson = (value) => {
    if (value === undefined || value === null) return '{}';
    const source = typeof value === 'string' ? read(value) : value;
    if (source === null || typeof source !== 'object' || Array.isArray(source)) return null;
    return args.normalize(deepClean(source));
  };

  const build = (name, rawArguments) => {
    const normalized = argumentJson(rawArguments);
    if (normalized === null) return null;
    return [
      {
        id: `call_${crypto.randomBytes(6).toString('hex')}`,
        type: 'function',
        index: 0,
        function: { name, arguments: normalized }
      }
    ];
  };

  const candidatesOf = (parsed) => {
    const raw = parsed.tool_calls ?? parsed.tool_call ?? parsed.function_call ?? parsed;
    if (typeof raw === 'string') {
      const nested = read(raw);
      return nested === null ? [] : Array.isArray(nested) ? nested : [nested];
    }
    return Array.isArray(raw) ? raw : [raw];
  };

  const fromObject = (parsed) => {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    for (const candidate of candidatesOf(parsed)) {
      if (candidate === null || typeof candidate !== 'object') continue;
      const fn = candidate.function ?? candidate;
      const name = fn.name ?? candidate.tool ?? candidate.tool_name;
      if (!name) continue;
      const call = build(name, fn.arguments ?? fn.args ?? fn.parameters ?? fn.input);
      if (call !== null) return call;
    }
    return null;
  };

  const unwrap = (content) => {
    const trimmed = content.trim();
    if (!trimmed.startsWith('"')) return null;
    const value = read(trimmed);
    return value === null || typeof value !== 'object' || Array.isArray(value) ? null : value;
  };

  const salvage = (text) => {
    const al = align(text);
    const named = /\\?["']?name\\?["']?\s*:\s*\\?["']?([A-Za-z0-9_.-]{1,64})/.exec(al);
    if (named === null) return null;
    const at = al.search(/\\?["']?(?:arguments|args|parameters|input)\\?["']?\s*:/);
    if (at === -1) return null;
    const open = al.indexOf('{', at);
    if (open === -1) return null;
    const parsed = read(scan(al.slice(open)));
    return parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) ? null : build(named[1], parsed);
  };

  return {
    parse: (content) => {
      const located = locate(content);
      const direct = located === null ? null : fromObject(read(located.body));
      if (direct !== null) return direct;
      const whole = unwrap(content);
      const nested = whole === null ? null : fromObject(whole);
      if (nested !== null) return nested;
      return salvage(content);
    },

    strip: (content) => {
      const located = locate(content);
      if (located === null) return unwrap(content) === null ? content : '';
      return `${content.slice(0, located.start)}${content.slice(located.end)}`.trim();
    }
  };
})();

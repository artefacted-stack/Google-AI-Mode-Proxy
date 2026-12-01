import crypto from 'crypto';
import { args } from './args.js';
import { json } from './json.js';

export const tools = (() => {
  const candidates = (node) => {
    const raw = node.tool_calls ?? node.tool_call ?? node.function_call ?? node;
    if (Array.isArray(raw)) return raw;
    if (raw !== null && typeof raw === 'object') return [raw];
    return [];
  };

  const argumentJson = (value) => {
    if (value === undefined || value === null) return '{}';
    const source = typeof value === 'string' ? json.value(value) : value;
    if (source === null || typeof source !== 'object' || Array.isArray(source)) return null;
    return args.normalize(source);
  };

  const call = (name, value) => {
    const normalized = argumentJson(value);
    if (normalized === null) return null;
    return {
      id: `call_${crypto.randomBytes(6).toString('hex')}`,
      type: 'function',
      index: 0,
      function: { name, arguments: normalized }
    };
  };

  const from = (node) => {
    for (const entry of candidates(node)) {
      if (entry === null || typeof entry !== 'object') continue;
      const fn = entry.function ?? entry;
      const name = fn.name ?? entry.tool ?? entry.tool_name;
      if (typeof name !== 'string' || name === '') continue;
      const built = call(name, fn.arguments ?? fn.args ?? fn.parameters ?? fn.input);
      if (built !== null) return built;
    }
    return null;
  };

  const locate = (content) => {
    let blocked = null;
    for (const entry of json.scan(content)) {
      const built = from(entry.value);
      if (built !== null) return { calls: [built], start: entry.start, end: entry.end };
      if (blocked === null) blocked = { calls: [], start: entry.start, end: entry.end };
    }

    const whole = json.value(content);
    if (typeof whole === 'string') {
      for (const entry of json.scan(whole)) {
        const built = from(entry.value);
        if (built !== null) return { calls: [built], start: 0, end: content.length };
      }
    }

    return blocked;
  };

  return {
    parse: (content) => {
      if (typeof content !== 'string') return null;
      const found = locate(content);
      if (found === null) return null;
      return { calls: found.calls, text: `${content.slice(0, found.start)}${content.slice(found.end)}`.trim() };
    }
  };
})();

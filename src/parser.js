import crypto from 'crypto';
import { normArgs } from './prompt.js';

export function parseTools(content, doneKeys = new Set()) {
  if (typeof content !== 'string') return null;
  let text = content.trim().replace(/^```(?:json)?|```$/gi, '').trim();
  const start = text.search(/\{\s*"(?:tool_calls|function_call|tool_call|name|tool)"\s*:/);
  if (start < 0) return null;

  text = text.slice(start);
  let d = 0, s = false, e = false, end = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (s) {
      if (e) e = false;
      else if (c === '\\') e = true;
      else if (c === '"') s = false;
      continue;
    }
    if (c === '"') s = true;
    else if (c === '{' || c === '[') d++;
    else if ((c === '}' || c === ']') && --d === 0) {
      end = i;
      break;
    }
  }

  try {
    const p = JSON.parse(end > 0 ? text.slice(0, end + 1) : text);
    const arr = Array.isArray(p.tool_calls)
      ? p.tool_calls
      : (p.function_call || p.tool_call ? [p.function_call || p.tool_call] : [p]);

    const seen = new Set();
    const res = [];
    for (const x of arr) {
      const name = x.name || x.tool || x.function?.name;
      if (!name) continue;
      const args = normArgs(x.arguments ?? x.args ?? {});
      const key = name + ':' + args;

      let pKey = '';
      try {
        if (name === 'file_read') pKey = 'file_read_path:' + JSON.parse(args).path;
      } catch {}

      if (seen.has(key) || doneKeys.has(key) || (pKey && doneKeys.has(pKey))) continue;
      seen.add(key);

      res.push({
        id: 'call_' + crypto.randomBytes(6).toString('hex'),
        type: 'function',
        index: 0,
        function: { name, arguments: args }
      });
      break;
    }
    return res.length ? res : null;
  } catch {
    return null;
  }
}

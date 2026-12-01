import { config } from './config.js';

export const str = (c) => typeof c === 'string'
  ? c
  : Array.isArray(c)
    ? c.map(i => i?.text || i || '').join('\n')
    : JSON.stringify(c || '');

export const normArgs = (a) => {
  const s = typeof a === 'string' ? a.trim() : JSON.stringify(a ?? {});
  try {
    const p = JSON.parse(s || '{}');
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      const o = {};
      for (const k of Object.keys(p).sort()) {
        if (k !== 'tool_title') o[k] = p[k];
      }
      return JSON.stringify(o);
    }
    return JSON.stringify(p);
  } catch {
    return s || '{}';
  }
};

export function buildPrompt(msgs, tools) {
  const nonSys = (msgs || []).filter(m => m && m.role !== 'system');
  const doneKeys = new Set();
  const readCnt = {};

  for (const m of nonSys) {
    if (m.role === 'assistant') {
      for (const tc of (m.tool_calls || [])) {
        const name = tc.function?.name;
        if (!name) continue;
        const args = normArgs(tc.function?.arguments);
        doneKeys.add(name + ':' + args);
        try {
          const p = JSON.parse(args).path;
          if (name === 'file_read' && p && (readCnt[p] = (readCnt[p] || 0) + 1) >= 6) {
            doneKeys.add('file_read_path:' + p);
          }
        } catch {}
      }
    }
  }

  const last = nonSys.at(-1);
  let body = '';
  if (last?.role === 'tool') {
    let rawOut = str(last.content) || '(empty)';
    if (rawOut.length > 1600) {
      rawOut = rawOut.slice(0, 750) +
        '\n...[MIDDLE TRUNCATED (' + rawOut.length + ' chars): use grep or sed -n for specific lines]...\n' +
        rawOut.slice(-750);
    }
    body = 'Tool output (' + (last.name || 'tool') + '): ' + rawOut;
  } else if (last) {
    body = str(last.content).slice(0, 2800);
  }

  if (!tools?.length) return { prompt: body.slice(0, config.promptBudget), doneKeys };

  const tList = tools.slice(0, config.maxTools).map(t => {
    const fn = t.function || t;
    const props = Object.keys(fn.parameters?.properties || {}).join(',');
    return `${fn.name}(${props})`;
  }).join(', ');

  const adapter =
    'OPENAI-COMPATIBLE TOOL CALLING ADAPTER ACTIVE.\n' +
    'Available tools: ' + tList + '\n' +
    'RULES: Output AT MOST ONE tool call per turn. NEVER repeat a previously executed tool call. ' +
    'Never output web search results or links. If no tool is needed or the task is done, reply in plain text. ' +
    'Tool JSON format ONLY (no markdown): {"tool_calls":[{"name":"tool_name","arguments":{}}]}';

  return {
    prompt: (body + '\n\n' + adapter).slice(0, config.promptBudget),
    doneKeys
  };
}
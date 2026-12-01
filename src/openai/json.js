export const json = (() => {
  const escapeMap = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v' };
  const callKeys = ['tool_calls', 'tool_call', 'function_call', 'name', 'tool', 'tool_name'];
  const spaceChars = ' \t\n\r\u00a0\ufeff';
  const digits = '0123456789';
  const wordChars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_$.-';

  const quoteOf = (char) => {
    if (char === '"' || char === '\u201c' || char === '\u201d' || char === '\u201e' || char === '\u201f') return '"';
    if (char === "'" || char === '\u2018' || char === '\u2019' || char === '\u201a' || char === '\u201b') return "'";
    return '';
  };

  const parse = (text, start) => {
    let index = start;

    const skip = () => {
      while (index < text.length) {
        const char = text[index];
        if (spaceChars.includes(char)) {
          index += 1;
          continue;
        }
        if (char === '/' && text[index + 1] === '/') {
          const end = text.indexOf('\n', index + 2);
          index = end === -1 ? text.length : end + 1;
          continue;
        }
        if (char === '/' && text[index + 1] === '*') {
          const end = text.indexOf('*/', index + 2);
          index = end === -1 ? text.length : end + 2;
          continue;
        }
        break;
      }
    };

    const string = (quote) => {
      index += 1;
      let out = '';
      while (index < text.length) {
        const char = text[index];
        if (char === '\\') {
          const next = text[index + 1];
          index += 2;
          if (next === 'u') {
            const hex = text.slice(index, index + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              index += 4;
            } else out += 'u';
            continue;
          }
          out += escapeMap[next] ?? next;
          continue;
        }
        if (quoteOf(char) === quote) {
          index += 1;
          return out;
        }
        out += char;
        index += 1;
      }
      return out;
    };

    const word = () => {
      const begin = index;
      while (index < text.length && wordChars.includes(text[index])) index += 1;
      if (index === begin) return '';
      return text.slice(begin, index);
    };

    const object = () => {
      index += 1;
      const out = {};
      for (;;) {
        skip();
        if (index >= text.length) return out;
        const char = text[index];
        if (char === '}') {
          index += 1;
          return out;
        }
        if (char === ',') {
          index += 1;
          continue;
        }
        const quote = quoteOf(char);
        const key = quote === '' ? word() : string(quote);
        if (key === '') {
          index += 1;
          continue;
        }
        skip();
        if (text[index] !== ':') {
          out[key] = null;
          continue;
        }
        index += 1;
        out[key] = value();
      }
    };

    const array = () => {
      index += 1;
      const out = [];
      for (;;) {
        skip();
        if (index >= text.length) return out;
        const char = text[index];
        if (char === ']') {
          index += 1;
          return out;
        }
        if (char === ',') {
          index += 1;
          continue;
        }
        out.push(value());
      }
    };

    const number = () => {
      const begin = index;
      while (index < text.length && '0123456789eE+-.'.includes(text[index])) index += 1;
      const raw = text.slice(begin, index);
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : raw;
    };

    const value = () => {
      skip();
      const char = text[index];
      if (char === undefined) return null;
      if (char === '{') return object();
      if (char === '[') return array();
      const quote = quoteOf(char);
      if (quote !== '') return string(quote);
      if (digits.includes(char) || char === '-' || char === '+' || char === '.') return number();
      const raw = word();
      if (raw === '') {
        index += 1;
        return null;
      }
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      if (raw === 'null' || raw === 'undefined' || raw === 'NaN') return null;
      return raw;
    };

    const parsed = value();
    return { value: parsed, end: index };
  };

  const callable = (node) => {
    if (Array.isArray(node)) return node.some(callable);
    if (node === null || typeof node !== 'object') return false;
    return callKeys.some((key) => node[key] !== undefined);
  };

  const scan = (text) => {
    const found = [];
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char !== '{' && char !== '[') continue;
      const result = parse(text, index);
      if (!callable(result.value)) continue;
      found.push({ value: result.value, start: index, end: result.end });
      index = result.end - 1;
    }
    return found;
  };

  return {
    scan,
    value: (text) => parse(text, 0).value
  };
})();

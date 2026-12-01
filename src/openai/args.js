import { constants } from '../constants.js';

export const args = {
  normalize: (value) => {
    const source = typeof value === 'string' ? value.trim() : JSON.stringify(value ?? {});
    const parsed = JSON.parse(source === '' ? '{}' : source);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return JSON.stringify(parsed);
    const sorted = {};
    for (const key of Object.keys(parsed).sort()) {
      if (key !== constants.hiddenArgument) sorted[key] = parsed[key];
    }
    return JSON.stringify(sorted);
  }
};

import { constants } from './constants.js';

export const config = (() => {
  const integer = (name, fallback) => {
    const raw = process.env[name];
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive integer`);
    return value;
  };

  const text = (name, fallback) => {
    const raw = process.env[name];
    return raw === undefined || raw === '' ? fallback : raw;
  };

  return Object.freeze({
    host: text('HOST', constants.defaultHost),
    port: integer('PORT', constants.defaultPort),
    apiKey: text('PROXY_KEY', ''),
    bodyLimit: integer('BODY_LIMIT', constants.defaultBodyLimit),
    promptBudget: integer('PROMPT_BUDGET', constants.defaultPromptBudget),
    answerBudgetMs: integer('ANSWER_BUDGET_MS', constants.defaultAnswerBudgetMs),
    cooldownMs: integer('COOLDOWN_MS', constants.defaultCooldownMs),
    cliBin: text('MINIS_CLI', constants.defaultCliBin),
    tabUserAgent: text('TAB_USER_AGENT', constants.defaultTabUserAgent)
  });
})();

import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { extract } from './extract.js';
import { tab } from './tab.js';

export const ask = async (tabId, prompt, onPartial = null) => {
  const before = await tab.read(tabId);
  await tab.submit(tabId, prompt);

  const deadline = Date.now() + config.answerBudgetMs;
  let interval = constants.pollFirstMs;
  let previous = '';
  let stable = 0;

  while (Date.now() < deadline) {
    await tab.delay(interval);
    const body = await tab.read(tabId);

    if (body.includes(constants.captchaMark)) throw errors.create(constants.codes.captcha, `Google captcha on tab ${tabId}`);
    if (body.includes(constants.limitMark)) throw errors.create(constants.codes.limit, `AI Mode limit reached on tab ${tabId}`);

    const answer = extract(body, prompt);
    const usable =
      answer !== '' && body !== before && !answer.includes(constants.thinkingMark) && answer !== constants.skipMark;

    if (usable) {
      if (onPartial !== null && answer !== previous) onPartial(answer);
      if (body.includes(constants.readyMark)) return answer;
      if (answer === previous) {
        stable += 1;
        if (stable >= constants.stableReads) return answer;
      } else {
        stable = 0;
        previous = answer;
      }
    }

    interval = Math.min(interval * constants.pollGrowth, constants.pollMaxMs);
  }

  throw errors.create(
    constants.codes.timeout,
    `AI Mode did not answer within ${Math.round(config.answerBudgetMs / constants.msPerSecond)}s`
  );
};

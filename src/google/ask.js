import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { extract } from './extract.js';
import { tab } from './tab.js';

export const ask = async (prompt, onPartial = null) => {
  const tabId = await tab.resolve();
  await tab.submit(tabId, prompt);

  const sliceMs = onPartial ? constants.streamSliceMs : constants.answerSliceMs;
  let waited = 0;
  let previous = '';
  let stable = 0;

  while (waited < config.answerBudgetMs) {
    const { status, body } = await tab.wait(tabId, sliceMs);
    waited += sliceMs;

    if (status === constants.statusCaptcha) throw errors.create(constants.codes.captcha, `Google captcha on tab ${tabId}`);
    if (status === constants.statusLimit) throw errors.create(constants.codes.limit, `AI Mode limit reached on tab ${tabId}`);

    const answer = extract(body);
    const usable = answer !== '' && !answer.includes(constants.thinkingMark) && answer !== constants.skipMark;

    if (usable) {
      if (onPartial !== null && answer !== previous) onPartial(answer);
      if (status === constants.statusReady) return answer;
      if (answer === previous) {
        stable += 1;
        if (stable >= constants.stableReads) return answer;
      } else {
        stable = 0;
        previous = answer;
      }
    }
  }

  throw errors.create(
    constants.codes.timeout,
    `AI Mode did not answer within ${Math.round(config.answerBudgetMs / constants.msPerSecond)}s`
  );
};

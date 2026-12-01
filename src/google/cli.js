import { execFile } from 'child_process';
import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';

export const cli = (() => {
  let pending = Promise.resolve();

  const exec = (payload) =>
    new Promise((resolve, reject) => {
      execFile(
        config.cliBin,
        ['--json', JSON.stringify(payload)],
        { maxBuffer: constants.cliMaxBufferBytes, timeout: constants.cliTimeoutMs },
        (error, stdout, stderr) => {
          if (error?.code === 'ENOENT') {
            reject(errors.create(constants.codes.cliMissing, `${config.cliBin} is not in PATH`));
            return;
          }
          if (error) {
            const detail = String(stderr ?? '').trim().slice(0, constants.messageExcerptChars);
            reject(errors.create(constants.codes.cliFailed, `${payload.action} failed: ${error.message}${detail === '' ? '' : ` :: ${detail}`}`));
            return;
          }
          resolve(JSON.parse(stdout));
        }
      );
    });

  const run = (payload) => {
    const next = pending.then(() => exec(payload));
    pending = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  return { run };
})();

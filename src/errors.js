import { constants } from './constants.js';

export const errors = {
  create: (code, message) => Object.assign(new Error(message), { code }),

  describe: (error) => {
    const code = error.code ?? constants.codes.proxy;
    const message = error.message;
    const outcome = (status, type, cooldown = false) => ({ status, type, code, message, cooldown });

    if (code === constants.codes.invalidKey) return outcome(401, 'authentication_error');
    if (code === constants.codes.notFound) return outcome(404, 'invalid_request_error');
    if (code === constants.codes.methodNotAllowed) return outcome(405, 'invalid_request_error');
    if (code === constants.codes.tooLarge) return outcome(413, 'invalid_request_error');
    if (code === constants.codes.invalidJson) return outcome(400, 'invalid_request_error');
    if (code === constants.codes.missingMessages) return outcome(400, 'invalid_request_error');
    if (code === constants.codes.cooldown) return outcome(429, 'rate_limit_error');
    if (code === constants.codes.captcha) return outcome(429, 'rate_limit_error', true);
    if (code === constants.codes.limit) return outcome(429, 'rate_limit_error', true);
    if (code === constants.codes.cliFailed) return outcome(502, 'api_error');
    if (code === constants.codes.cliMissing) return outcome(503, 'api_error');
    if (code === constants.codes.formNotReady) return outcome(503, 'api_error');
    if (code === constants.codes.timeout) return outcome(504, 'api_error');
    return outcome(500, 'api_error');
  }
};

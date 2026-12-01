import { config } from '../config.js';
import { constants } from '../constants.js';
import { reply } from '../http/reply.js';
import { state } from '../state.js';

export const catalog = {
  models: (res) =>
    reply.send(res, 200, {
      object: 'list',
      data: [
        {
          id: constants.modelId,
          object: 'model',
          created: Math.floor(state.startedAt / constants.msPerSecond),
          owned_by: constants.ownedBy
        }
      ]
    }),

  health: (res) =>
    reply.send(res, 200, {
      status: state.blockedUntil > Date.now() ? 'cooldown' : 'ok',
      model: constants.modelId,
      uptime_s: Math.round((Date.now() - state.startedAt) / constants.msPerSecond),
      cooldown_remaining_ms: Math.max(0, state.blockedUntil - Date.now()),
      auth_required: config.apiKey !== ''
    })
};

import { constants } from '../constants.js';
import { errors } from '../errors.js';

export const readBody = (req, limit) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let stopped = false;

    req.on('data', (chunk) => {
      if (stopped) return;
      size += chunk.length;
      if (size > limit) {
        stopped = true;
        req.pause();
        reject(errors.create(constants.codes.tooLarge, `request body exceeds ${limit} bytes`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (stopped) return;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });

    req.on('error', reject);
  });

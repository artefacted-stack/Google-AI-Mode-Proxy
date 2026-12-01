import { config } from './config.js';
import { constants } from './constants.js';
import { createServer } from './http/server.js';

const server = createServer();

server.listen(config.port, config.host);

const stop = () => {
  server.close();
  setTimeout(() => process.exit(0), constants.shutdownGraceMs).unref();
};

process.on('SIGTERM', stop);
process.on('SIGINT', stop);

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

const bool = (v, d) => (v === undefined ? d : /^(1|true|yes|on)$/i.test(String(v)));

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: num(process.env.PORT, 3265),
  apiKey: process.env.PROXY_KEY || '',
  maxBodyBytes: num(process.env.MAX_BODY_BYTES, 1048576),
  requestTimeoutMs: num(process.env.REQUEST_TIMEOUT_MS, 240000),
  keepAliveMs: num(process.env.KEEPALIVE_MS, 5000),
  cooldownMs: num(process.env.COOLDOWN_MS, 600000),
  promptBudget: num(process.env.PROMPT_BUDGET, 4150),
  maxTools: num(process.env.MAX_TOOLS, 20),
  pollIntervalMs: num(process.env.POLL_INTERVAL_MS, 400),
  pollAttempts: num(process.env.POLL_ATTEMPTS, 160),
  cliTimeoutMs: num(process.env.CLI_TIMEOUT_MS, 15000),
  tabSettleMs: num(process.env.TAB_SETTLE_MS, 2500),
  tabUserAgent: process.env.TAB_USER_AGENT || 'desktop_safari',
  cliBin: process.env.MINIS_CLI || 'minis-browser-use',
  logReply: bool(process.env.LOG_REPLY, false)
};

export const authorize = (header) => {
  if (!config.apiKey) return true;
  const raw = String(header || '').trim();
  const token = raw.toLowerCase().startsWith('bearer ') ? raw.slice(7).trim() : raw;
  return token === config.apiKey;
};

export const describe = () => [
  `host=${config.host}`,
  `port=${config.port}`,
  `auth=${config.apiKey ? 'on' : 'off'}`,
  `budget=${config.promptBudget}`,
  `cooldown=${Math.round(config.cooldownMs / 1000)}s`
].join(' ');

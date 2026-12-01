import { execFile } from 'child_process';
import { config } from './config.js';

const UDM_URL = 'https://www.google.com/search?udm=50';
const TAB_LINE = /Tab\s+(\d+):([^\n]*)/g;
const REPLY_MARK = 'AI Mode reply for ';
const CUTS = ['\nSkip to previous prompt', '\nAI Mode response is ready', '\nAI can make mistakes'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const fail = (code, message) => Object.assign(new Error(message), { code });

const literal = (s) => JSON.stringify(s).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const text = (r) => String(r?.data?.text ?? '');

let queue = Promise.resolve();

export const run = (p) => {
  const next = queue.then(
    () =>
      new Promise((resolve, reject) => {
        execFile(
          config.cliBin,
          ['--json', JSON.stringify(p)],
          { maxBuffer: 4194304, timeout: config.cliTimeoutMs },
          (err, stdout, stderr) => {
            if (err) {
              if (err.code === 'ENOENT') {
                reject(fail('cli_missing', `${config.cliBin} is not in PATH`));
                return;
              }
              const tail = String(stderr || '').trim().slice(0, 300);
              reject(fail('cli_failed', `${p.action} via ${config.cliBin} failed: ${err.message}${tail ? ` :: ${tail}` : ''}`));
              return;
            }
            try {
              resolve(JSON.parse(stdout));
            } catch {
              resolve({});
            }
          }
        );
      })
  );
  queue = next.catch(() => {});
  return next;
};

const parseTabs = (listing) => {
  const tabs = [];
  let m;
  TAB_LINE.lastIndex = 0;
  while ((m = TAB_LINE.exec(listing)) !== null) tabs.push({ id: Number(m[1]), url: m[2].trim() });
  return tabs;
};

const lookup = async () => parseTabs(text(await run({ action: 'list_tabs' })));

const ensureTab = async () => {
  const tabs = await lookup();
  const ready = tabs.find((t) => /google\.[a-z.]+\/search\?.*udm=50/i.test(t.url));
  if (ready) return ready.id;

  const target = tabs.find((t) => /google\.[a-z.]+\//i.test(t.url));
  if (target) {
    await run({ action: 'navigate', tab_id: target.id, url: UDM_URL });
    await run({ action: 'set_user_agent', tab_id: target.id, user_agent: config.tabUserAgent });
    await sleep(config.tabSettleMs);
    return target.id;
  }

  if (!tabs.length) await run({ action: 'new_tab', url: 'about:blank' });
  await run({ action: 'new_tab', url: UDM_URL });
  const opened = (await lookup()).find((t) => /google\./i.test(t.url));
  const id = opened ? opened.id : 1;
  await run({ action: 'set_user_agent', tab_id: id, user_agent: config.tabUserAgent });
  await sleep(config.tabSettleMs);
  return id;
};

const submitScript = (prompt) =>
  'return (async()=>{' +
  'for(let i=0;i<25;i++){' +
  'const ta=[...document.querySelectorAll("textarea")].find(e=>e.offsetHeight>0);' +
  'if(ta){' +
  'ta.focus();ta.value="";' +
  `document.execCommand("insertText",false,${literal(prompt)});` +
  'await new Promise(r=>setTimeout(r,150));' +
  'const b=document.querySelector("button[aria-label*=Ask],button[type=submit]");' +
  'if(b&&!b.disabled)b.click();' +
  'else ta.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,bubbles:true}));' +
  'return "OK";' +
  '}' +
  'await new Promise(r=>setTimeout(r,200));' +
  '}' +
  'return "NO_TA";' +
  '})()';

const cleanReply = (body) => {
  const idx = body.lastIndexOf(REPLY_MARK);
  if (idx === -1) return '';
  let a = body.slice(idx + REPLY_MARK.length);
  const nl = a.indexOf('\n');
  if (nl === -1) return '';
  a = a.slice(nl + 1);
  for (const st of CUTS) {
    const c = a.indexOf(st);
    if (c !== -1) a = a.slice(0, c);
  }
  return a.trim();
};

export async function askGoogle(prompt, { onPartial = null } = {}) {
  const tabId = await ensureTab();

  const sent = text(await run({ action: 'execute_js', tab_id: tabId, script: submitScript(prompt) }));
  if (!sent.includes('OK')) {
    throw fail('form_not_ready', `AI Mode input not found on tab ${tabId} (captcha or page not loaded)`);
  }

  let last = '';
  let same = 0;

  for (let i = 0; i < config.pollAttempts; i++) {
    await sleep(config.pollIntervalMs);
    const body = text(
      await run({ action: 'execute_js', tab_id: tabId, script: 'return document.body?.innerText||""' })
    ).replace(/\s*tab_id:\s*\d+\s*$/, '');

    if (body.includes('unusual traffic')) throw fail('google_captcha', `Google captcha on tab ${tabId}`);
    if (body.includes('hit your AI Mode limit')) throw fail('ai_mode_limit', `AI Mode limit reached on tab ${tabId}`);

    const clean = cleanReply(body);
    if (!clean || clean.includes('is thinking about your query') || clean === 'Skip to previous prompt') continue;

    if (body.includes('AI Mode response is ready')) {
      if (onPartial) onPartial(clean);
      return clean;
    }
    if (clean === last) {
      same += 1;
      if (same >= 2) {
        if (onPartial) onPartial(clean);
        return clean;
      }
    } else {
      same = 0;
      last = clean;
      if (onPartial) onPartial(clean);
    }
  }

  throw fail('upstream_timeout', `AI Mode did not finish within ${Math.round((config.pollAttempts * config.pollIntervalMs) / 1000)}s`);
}

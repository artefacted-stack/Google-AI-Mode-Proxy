import { execFile } from 'child_process';

let q = Promise.resolve();

export const run = (p) => {
  const n = q.then(() => new Promise(r => execFile(
    'minis-browser-use',
    ['--json', JSON.stringify(p)],
    { maxBuffer: 4194304, timeout: 15000 },
    (_, o) => {
      try { r(JSON.parse(o)); } catch { r({}); }
    }
  )));
  q = n.catch(() => {});
  return n;
};

export async function askGoogle(prompt) {
  let tabs = await run({ action: 'list_tabs' });
  let txt = String(tabs?.data?.text || '');
  const udmUrl = ['https:', '', ['www', 'google', 'com'].join('.'), 'search?udm=50'].join('/');

  if (txt.includes('No tabs open')) {
    await run({ action: 'new_tab', url: 'about:blank' });
    await run({ action: 'new_tab', url: udmUrl });
    await run({ action: 'set_user_agent', tab_id: 1, user_agent: 'desktop_safari' });
    await new Promise(r => setTimeout(r, 2500));
  } else if (!/Tab\s+1:[^\n]*google\.com/i.test(txt)) {
    if (!/Tab\s+1:/i.test(txt)) {
      await run({ action: 'new_tab', url: udmUrl });
    } else {
      await run({ action: 'navigate', tab_id: 1, url: udmUrl });
    }
    await run({ action: 'set_user_agent', tab_id: 1, user_agent: 'desktop_safari' });
    await new Promise(r => setTimeout(r, 2500));
  }

  const tabId = 1;
  const sendJs = "return (async()=>{for(let i=0;i<25;i++){const ta=[...document.querySelectorAll(\"textarea\")].find(e=>e.offsetHeight>0);if(ta){ta.focus();ta.value=\"\";document.execCommand(\"insertText\",false," + JSON.stringify(prompt) + ");await new Promise(r=>setTimeout(r,150));const b=document.querySelector(\"button[aria-label*=Ask],button[type=submit]\");if(b&&!b.disabled)b.click();else ta.dispatchEvent(new KeyboardEvent(\"keydown\",{key:\"Enter\",code:\"Enter\",keyCode:13,bubbles:true}));return \"OK\";}await new Promise(r=>setTimeout(r,200));}return \"NO_TA\";})()";

  const sent = await run({ action: 'execute_js', tab_id: tabId, script: sendJs });
  if (!String(sent?.data?.text || '').includes('OK')) {
    throw new Error('Form not ready (check captcha on Tab 1): ' + JSON.stringify(sent));
  }

  let last = '';
  let same = 0;
  for (let i = 0; i < 130; i++) {
    await new Promise(r => setTimeout(r, 500));
    const r = await run({
      action: 'execute_js',
      tab_id: tabId,
      script: 'return document.body?.innerText||""'
    });
    const body = String(r?.data?.text || '').replace(/\s*tab_id:\s*\d+\s*$/, '');

    if (body.includes('unusual traffic')) {
      throw new Error('Google captcha on Tab 1');
    }
    if (body.includes('hit your AI Mode limit')) {
      const m = body.match(/You.?ve hit your AI Mode limit[^\n]*/i);
      return m ? m[0] : 'Google AI Mode rate limit reached. Try again later.';
    }

    const idx = body.lastIndexOf('AI Mode reply for ');
    if (idx === -1) continue;

    let a = body.slice(idx + 18);
    a = a.slice(a.indexOf('\n') + 1);
    for (const st of ['\nSkip to previous prompt', '\nAI Mode response is ready', '\nAI can make mistakes']) {
      const c = a.indexOf(st);
      if (c !== -1) a = a.slice(0, c);
    }

    const clean = a.trim();
    if (!clean || clean.includes('is thinking about your query') || clean === 'Skip to previous prompt') {
      continue;
    }
    if (body.includes('AI Mode response is ready') || (clean === last && ++same >= 2)) {
      return clean;
    }
    if (clean !== last) {
      same = 0;
      last = clean;
    }
  }
  return 'Timeout';
}
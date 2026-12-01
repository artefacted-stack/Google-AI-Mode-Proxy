import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { cli } from './cli.js';

export const tab = {
  pageText: (result) => String(result?.data?.text ?? ''),

  delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

  literal: (value) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'),

  parse: (listing) => {
    const pattern = new RegExp(constants.tabLineSource, 'g');
    const tabs = [];
    let match;
    while ((match = pattern.exec(listing)) !== null) tabs.push({ id: Number(match[1]), url: match[2].trim() });
    return tabs;
  },

  submitScript: (prompt) =>
    'return (async()=>{' +
    `for(let i=0;i<${constants.inputPollAttempts};i++){` +
    'const field=[...document.querySelectorAll("textarea")].find(e=>e.offsetHeight>0);' +
    'if(field){' +
    'field.focus();field.value="";' +
    `document.execCommand("insertText",false,${tab.literal(prompt)});` +
    `await new Promise(r=>setTimeout(r,${constants.insertDelayMs}));` +
    'const button=document.querySelector("button[aria-label*=Ask],button[type=submit]");' +
    'if(button&&!button.disabled)button.click();' +
    'else field.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,bubbles:true}));' +
    `return ${tab.literal(constants.inputReady)};` +
    '}' +
    `await new Promise(r=>setTimeout(r,${constants.inputPollDelayMs}));` +
    '}' +
    `return ${tab.literal(constants.inputMissing)};` +
    '})()',

  waitScript: (sliceMs) =>
    'return (async()=>{' +
    `const until=Date.now()+${sliceMs};` +
    'const read=()=>document.body?document.body.innerText:"";' +
    'while(Date.now()<until){' +
    `await new Promise(r=>setTimeout(r,${constants.pageTickMs}));` +
    'const body=read();' +
    `if(body.indexOf(${tab.literal(constants.captchaMark)})>=0)return ${tab.literal(constants.statusCaptcha)}+"\\n";` +
    `if(body.indexOf(${tab.literal(constants.limitMark)})>=0)return ${tab.literal(constants.statusLimit)}+"\\n";` +
    `if(body.indexOf(${tab.literal(constants.readyMark)})>=0)return ${tab.literal(constants.statusReady)}+"\\n"+body;` +
    '}' +
    `return ${tab.literal(constants.statusPending)}+"\\n"+read();` +
    '})()',

  resolve: async () => {
    const tabs = tab.parse(tab.pageText(await cli.run({ action: 'list_tabs' })));
    const ready = tabs.find((entry) => new RegExp(constants.udmTabSource, 'i').test(entry.url));
    if (ready) return ready.id;

    const googleTab = tabs.find((entry) => new RegExp(constants.googleTabSource, 'i').test(entry.url));
    if (googleTab) {
      await cli.run({ action: 'navigate', tab_id: googleTab.id, url: constants.searchUrl });
      await cli.run({ action: 'set_user_agent', tab_id: googleTab.id, user_agent: config.tabUserAgent });
      await tab.delay(constants.tabSettleMs);
      return googleTab.id;
    }

    if (tabs.length === 0) await cli.run({ action: 'new_tab', url: constants.thinkingUrl });
    await cli.run({ action: 'new_tab', url: constants.searchUrl });
    const created = tab
      .parse(tab.pageText(await cli.run({ action: 'list_tabs' })))
      .find((entry) => new RegExp(constants.googleTabSource, 'i').test(entry.url));
    await cli.run({ action: 'set_user_agent', tab_id: created.id, user_agent: config.tabUserAgent });
    await tab.delay(constants.tabSettleMs);
    return created.id;
  },

  submit: async (tabId, prompt) => {
    const outcome = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.submitScript(prompt) }));
    if (!outcome.includes(constants.inputReady)) {
      throw errors.create(constants.codes.formNotReady, `AI Mode input not found on tab ${tabId}`);
    }
  },

  wait: async (tabId, sliceMs) => {
    const raw = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.waitScript(sliceMs) }));
    const breakAt = raw.indexOf('\n');
    return { status: breakAt === -1 ? raw : raw.slice(0, breakAt), body: breakAt === -1 ? '' : raw.slice(breakAt + 1) };
  }
};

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

  insertScript: (prompt) =>
    `return (()=>{const field=[...document.querySelectorAll("textarea")].find(e=>e.offsetHeight>0);` +
    'if(!field)return ' +
    tab.literal(constants.inputMissing) +
    ';field.focus();field.value="";' +
    `document.execCommand("insertText",false,${tab.literal(prompt)});` +
    `return ${tab.literal(constants.inputReady)};})()`,

  clickScript: () =>
    'return (()=>{const button=document.querySelector("button[aria-label*=Ask],button[type=submit]");' +
    'if(button&&!button.disabled){button.click();' +
    `return ${tab.literal(constants.clickReady)};}` +
    'const field=[...document.querySelectorAll("textarea")].find(e=>e.offsetHeight>0);' +
    'if(!field)return ' +
    tab.literal(constants.inputMissing) +
    ';' +
    'field.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,bubbles:true}));' +
    `return ${tab.literal(constants.clickReady)};})()`,

  readScript: () => 'return document.body?document.body.innerText:""',

  resolve: async () => {
    const first = tab.pageText(await cli.run({ action: 'list_tabs' }));
    const tabs = tab.parse(first);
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
    const second = tab.pageText(await cli.run({ action: 'list_tabs' }));
    const created = tab.parse(second).find((entry) => new RegExp(constants.googleTabSource, 'i').test(entry.url));
    if (created === undefined) {
      throw errors.create(
        constants.codes.formNotReady,
        `google tab not found after new_tab, list_tabs returned: ${second.slice(0, 300)}`
      );
    }
    await cli.run({ action: 'set_user_agent', tab_id: created.id, user_agent: config.tabUserAgent });
    await tab.delay(constants.tabSettleMs);
    return created.id;
  },

  submit: async (tabId, prompt) => {
    const inserted = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.insertScript(prompt) }));
    if (!inserted.includes(constants.inputReady)) {
      throw errors.create(constants.codes.formNotReady, `AI Mode input not found on tab ${tabId}`);
    }
    const clicked = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.clickScript() }));
    if (!clicked.includes(constants.clickReady)) {
      throw errors.create(constants.codes.formNotReady, `AI Mode submit button not reachable on tab ${tabId}`);
    }
  },

  read: async (tabId) => tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.readScript() }))
};

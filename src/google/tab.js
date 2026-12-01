import { config } from '../config.js';
import { constants } from '../constants.js';
import { errors } from '../errors.js';
import { state } from '../state.js';
import { cli } from './cli.js';

export const tab = {
  pageText: (result) =>
    String(result?.data?.text ?? '').replace(new RegExp(constants.tabSuffixSource, 'i'), ''),

  delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

  literal: (value) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'),

  parse: (listing) => {
    const pattern = new RegExp(constants.tabLineSource, 'g');
    const tabs = [];
    let match;
    while ((match = pattern.exec(listing)) !== null) {
      const url = match[2].match(new RegExp(constants.tabUrlSource, 'i'));
      tabs.push({ id: Number(match[1]), url: url === null ? '' : url[0] });
    }
    return tabs;
  },

  parseOpened: (message) => {
    const match = message.match(new RegExp(constants.openedTabSource, 'i'));
    if (match === null) {
      throw errors.create(constants.codes.formNotReady, `new_tab did not report a tab id: ${message.slice(0, 200)}`);
    }
    return Number(match[1]);
  },

  insertScript: (prompt) =>
    `return (()=>{const field=[...document.querySelectorAll("textarea")].find(e=>e.offsetHeight>0);` +
    'if(!field)return ' +
    tab.literal(constants.inputMissing) +
    `;const p=${tab.literal(prompt)};const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set;` +
    'setter.call(field,"");field.dispatchEvent(new Event("input",{bubbles:true}));' +
    'field.focus();field.select();document.execCommand("delete",false,null);' +
    'document.execCommand("insertText",false,p);' +
    `return field.value===p?${tab.literal(constants.inputReady)}:${tab.literal(constants.inputMismatch)};})()`,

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

  open: async (tabId) => {
    await cli.run({ action: 'navigate', tab_id: tabId, url: constants.searchUrl });
    await cli.run({ action: 'set_user_agent', tab_id: tabId, user_agent: config.tabUserAgent });
    await tab.delay(constants.tabSettleMs);
    state.tabId = tabId;
    state.threadFresh = true;
    state.lastCall = '';
    state.repeatCount = 0;
    return tabId;
  },

  create: async () => {
    const opened = tab.pageText(await cli.run({ action: 'new_tab', url: constants.searchUrl }));
    const tabId = tab.parseOpened(opened);
    await cli.run({ action: 'set_user_agent', tab_id: tabId, user_agent: config.tabUserAgent });
    await tab.delay(constants.tabSettleMs);
    state.tabId = tabId;
    state.threadFresh = true;
    state.lastCall = '';
    state.repeatCount = 0;
    return tabId;
  },

  resolve: async () => {
    const tabs = tab.parse(tab.pageText(await cli.run({ action: 'list_tabs' })));

    const searching = tabs.find((entry) => new RegExp(constants.udmTabSource, 'i').test(entry.url));
    if (searching !== undefined) {
      state.tabId = searching.id;
      state.threadFresh = !state.primed;
      return searching.id;
    }

    const owned = tabs.find((entry) => entry.id === state.tabId);
    if (owned !== undefined) {
      const stillSearching = owned.url === '' || new RegExp(constants.searchTabSource, 'i').test(owned.url);
      if (stillSearching) {
        state.threadFresh = !state.primed;
        return owned.id;
      }
      return tab.open(owned.id);
    }

    const googleTab = tabs.find((entry) => new RegExp(constants.googleTabSource, 'i').test(entry.url));
    if (googleTab !== undefined) return tab.open(googleTab.id);

    if (tabs.length > 0) return tab.open(tabs[0].id);

    return tab.create();
  },

  submit: async (tabId, prompt) => {
    for (let attempt = 0; attempt < constants.inputAttempts; attempt += 1) {
      const inserted = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.insertScript(prompt) }));
      if (inserted.includes(constants.inputReady)) {
        const clicked = tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.clickScript() }));
        if (!clicked.includes(constants.clickReady)) {
          throw errors.create(constants.codes.formNotReady, `AI Mode submit button not reachable on tab ${tabId}`);
        }
        return;
      }
      await tab.delay(constants.inputRetryMs);
    }
    throw errors.create(constants.codes.formNotReady, `AI Mode input not found on tab ${tabId} after ${constants.inputAttempts} attempts`);
  },

  read: async (tabId) => tab.pageText(await cli.run({ action: 'execute_js', tab_id: tabId, script: tab.readScript() }))
};

'use strict';
// Rules derived from the official htmx 2 -> 4 guide:
// https://four.htmx.org/migration-guide-htmx-4/
// Source: bigskysoftware/htmx, branch four-dev, www/src/content/docs/whats-new-in-htmx-4.md
//
// severity:
//   error   - breaks or silently stops working in htmx 4
//   warning - probably needs a change; review it
//   info    - behaviour changed; check it by hand
// compat: true when the official htmx-2-compat extension restores the htmx 2 behaviour.

const GUIDE = 'https://four.htmx.org/migration-guide-htmx-4/';

// ---------- attributes ----------
const ATTRIBUTES = [
  { name: 'hx-disable', to: 'hx-ignore', severity: 'error',
    msg: 'hx-disable is now hx-ignore. Rename it BEFORE renaming hx-disabled-elt, because hx-disable means something else in htmx 4.' },
  { name: 'hx-disabled-elt', to: 'hx-disable', severity: 'error',
    msg: 'hx-disabled-elt is now hx-disable. Rename hx-disable to hx-ignore first.' },
  { name: 'hx-vars', to: 'hx-vals', severity: 'error', msg: 'hx-vars was removed. Use hx-vals with the js: prefix.' },
  { name: 'hx-params', to: null, severity: 'error', msg: 'hx-params was removed. Filter parameters in an htmx:config:request listener.' },
  { name: 'hx-prompt', to: null, severity: 'info', msg: 'hx-prompt only works in htmx 4 if you load the hx-prompt extension (or use a one-line hx-on handler).' },
  { name: 'hx-ext', to: null, severity: 'error', compat: true, msg: 'hx-ext was removed. Include the extension <script> directly (optionally restrict them with the htmx-config meta tag).' },
  { name: 'hx-disinherit', to: null, severity: 'warning', msg: 'hx-disinherit was removed. It is not needed: inheritance is explicit in htmx 4.' },
  { name: 'hx-inherit', to: null, severity: 'warning', msg: 'hx-inherit was removed. Use the :inherited suffix on the attribute instead.' },
  { name: 'hx-request', to: 'hx-config', severity: 'error', msg: 'hx-request was removed. Use hx-config.' },
  { name: 'hx-history', to: null, severity: 'warning', msg: 'hx-history was removed (there is no localStorage history cache any more).' },
];

// Attributes that htmx 2 inherited implicitly. In htmx 4 they only inherit with :inherited.
const INHERITABLE = [
  'hx-boost', 'hx-confirm', 'hx-target', 'hx-swap', 'hx-select', 'hx-select-oob', 'hx-include',
  'hx-indicator', 'hx-headers', 'hx-vals', 'hx-push-url', 'hx-replace-url', 'hx-sync',
  'hx-encoding', 'hx-validate', 'hx-sse', 'hx-ws',
];
const REQUEST_ATTRS = ['hx-get', 'hx-post', 'hx-put', 'hx-patch', 'hx-delete'];

// ---------- events ----------
// htmx 2 name (camelCase) -> htmx 4 name (null = removed)
const EVENTS = {
  afterOnLoad: 'htmx:after:request',
  afterProcessNode: 'htmx:after:init',
  afterRequest: 'htmx:after:request',
  afterSettle: 'htmx:after:settle',
  afterSwap: 'htmx:after:swap',
  beforeCleanupElement: 'htmx:before:cleanup',
  beforeHistorySave: 'htmx:before:history:update',
  beforeOnLoad: 'htmx:before:response',
  beforeProcessNode: 'htmx:before:init',
  beforeRequest: 'htmx:before:request',
  beforeSwap: 'htmx:before:swap',
  configRequest: 'htmx:config:request',
  historyCacheMiss: 'htmx:before:history:restore',
  historyRestore: 'htmx:before:history:restore',
  load: 'htmx:after:process',
  oobAfterSwap: 'htmx:after:swap',
  oobBeforeSwap: 'htmx:before:swap',
  pushedIntoHistory: 'htmx:after:history:push',
  replacedInHistory: 'htmx:after:history:replace',
  responseError: 'htmx:response:error',
  sendError: 'htmx:error',
  swapError: 'htmx:error',
  targetError: 'htmx:error',
  timeout: 'htmx:error',
  'validation:validate': null,
  'validation:failed': null,
  'validation:halted': null,
  'xhr:loadstart': null,
  'xhr:loadend': 'htmx:finally:request',
  'xhr:progress': null,
  'xhr:abort': 'htmx:error',
};

// ---------- config ----------
const CONFIG = {
  defaultSwapStyle: { to: 'defaultSwap', severity: 'error' },
  globalViewTransitions: { to: 'transitions', severity: 'error' },
  historyEnabled: { to: 'history', severity: 'error' },
  includeIndicatorStyles: { to: 'includeIndicatorCSS', severity: 'error' },
  timeout: { to: 'defaultTimeout', severity: 'error' },
  addedClass: { to: null, severity: 'warning' },
  allowEval: { to: null, severity: 'warning' },
  allowNestedOobSwaps: { to: null, severity: 'warning' },
  allowScriptTags: { to: null, severity: 'warning' },
  attributesToSettle: { to: null, severity: 'warning' },
  defaultSwapDelay: { to: null, severity: 'warning' },
  disableSelector: { to: 'hx-ignore', severity: 'warning' },
  getCacheBusterParam: { to: null, severity: 'warning' },
  historyCacheSize: { to: null, severity: 'warning' },
  ignoreTitle: { to: 'hx-swap="... ignoreTitle:true"', severity: 'warning' },
  inlineStyleNonce: { to: null, severity: 'warning' },
  methodsThatUseUrlParams: { to: null, severity: 'warning' },
  refreshOnHistoryMiss: { to: null, severity: 'warning' },
  responseHandling: { to: 'hx-status / htmx.config.noSwap', severity: 'error' },
  scrollBehavior: { to: null, severity: 'warning' },
  scrollIntoViewOnBoost: { to: null, severity: 'warning' },
  selfRequestsOnly: { to: 'htmx.config.mode', severity: 'error' },
  settlingClass: { to: null, severity: 'warning' },
  swappingClass: { to: null, severity: 'warning' },
  triggerSpecsCache: { to: null, severity: 'warning' },
  useTemplateFragments: { to: null, severity: 'warning' },
  withCredentials: { to: 'hx-config', severity: 'error' },
  wsBinaryType: { to: null, severity: 'warning' },
  wsReconnectDelay: { to: null, severity: 'warning' },
};
// Config keys whose default changed (reported only when the code sets them).
const CONFIG_DEFAULTS = {
  defaultTimeout: 'defaultTimeout now defaults to 60000 ms (it was 0, no timeout).',
  defaultSettleDelay: 'defaultSettleDelay now defaults to 1 (it was 20).',
};

// ---------- JS API ----------
const JS_API = {
  addClass: { to: 'element.classList.add()', severity: 'error' },
  removeClass: { to: 'element.classList.remove()', severity: 'error' },
  toggleClass: { to: 'element.classList.toggle()', severity: 'error' },
  closest: { to: 'element.closest()', severity: 'error' },
  remove: { to: 'element.remove()', severity: 'error' },
  off: { to: 'removeEventListener() (htmx.on() returns the callback)', severity: 'error' },
  location: { to: 'htmx.ajax()', severity: 'error' },
  defineExtension: { to: 'htmx.registerExtension()', severity: 'error' },
  logAll: { to: 'htmx.config.logAll = true', severity: 'error' },
  logNone: { to: null, severity: 'error' },
  logger: { to: 'console.*', severity: 'error' },
};

// ---------- headers ----------
const HEADERS = {
  'HX-Trigger-Name': { severity: 'warning', msg: 'The HX-Trigger-Name request header was removed. Read HX-Source (format tagName#id) instead.' },
  'HX-Trigger-After-Swap': { severity: 'error', msg: 'The HX-Trigger-After-Swap response header was removed. Use HX-Trigger or JavaScript.' },
  'HX-Trigger-After-Settle': { severity: 'error', msg: 'The HX-Trigger-After-Settle response header was removed. Use HX-Trigger or JavaScript.' },
  'HX-Prompt': { severity: 'info', ci: false, msg: 'The HX-Prompt request header is only sent if you load the hx-prompt extension.' },
};

// Changes that cannot be found line by line. Printed once per run when htmx is in use.
const BEHAVIOUR = [
  'All requests use fetch() instead of XMLHttpRequest (cannot be reverted).',
  'Every response swaps except 204 and 304: 4xx/5xx HTML now lands in the target. Use hx-status or htmx.config.noSwap.',
  'Back navigation re-fetches the page: there is no localStorage history cache.',
  'Out-of-band swaps run after the main swap, in document order.',
  'Requests time out after 60 s by default (htmx 2 had no timeout).',
  'The HX-Trigger request header is replaced by HX-Source, and HX-Target now uses the format tagName#id.',
];

module.exports = {
  GUIDE, ATTRIBUTES, INHERITABLE, REQUEST_ATTRS, EVENTS, CONFIG, CONFIG_DEFAULTS, JS_API, HEADERS, BEHAVIOUR,
};

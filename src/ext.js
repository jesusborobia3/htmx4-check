'use strict';
// Classify the source of one htmx extension package: does it register with the
// htmx 2 API (htmx.defineExtension), the htmx 4 API (htmx.registerExtension) or both,
// which old callbacks it relies on and which htmx 2 names it still uses.
const fs = require('fs');
const path = require('path');
const { scanText } = require('./scan');
const { satisfies } = require('./semver');

// Official htmx 2 extensions that htmx 4 replaces with a core extension.
// Only the clear one-to-one cases from https://four.htmx.org/extensions.
const CORE_REPLACEMENT = {
  'htmx-ext-sse': { ext: 'hx-sse', url: 'https://four.htmx.org/extensions/hx-sse' },
  'htmx-ext-ws': { ext: 'hx-ws', url: 'https://four.htmx.org/extensions/hx-ws' },
  'htmx-ext-preload': { ext: 'hx-preload', url: 'https://four.htmx.org/extensions/hx-preload' },
  'htmx-ext-head-support': { ext: 'hx-head', url: 'https://four.htmx.org/extensions/hx-head' },
};

// htmx 2 extension callbacks (the method map of defineExtension). htmx 4 uses
// event hooks named htmx_before_request etc. and handle_swap.
const V2_HOOKS = ['onEvent', 'transformResponse', 'isInlineSwap', 'handleSwap', 'encodeParameters', 'getSelectors'];
const V2_HOOK_RE = new RegExp(`(?<![\\w$.])(${V2_HOOKS.join('|')})\\s*(?::|\\(|=\\s*function)`, 'g');
const V4_HOOK_RE = /(?<![\w$])(htmx_[a-z]+(?:_[a-z]+)*|handle_swap)\s*(?::|\()/g;
const DEFINE_RE = /(?<![\w$])defineExtension\s*\(\s*(?:(['"`])([^'"`]{1,80})\1)?/g;
const REGISTER_RE = /(?<![\w$])registerExtension\s*\(\s*(?:(['"`])([^'"`]{1,80})\1)?/g;
// A copy of htmx itself (it defines the functions instead of calling them).
const CORE_COPY = /function\s+(?:defineExtension|registerExtension)\s*\(|(?:defineExtension|registerExtension)\s*:\s*function\s*\(\s*name\b/;

const CODE_EXT = /\.(m?js|cjs|ts|mts|cts|jsx|tsx)$/i;
const SKIP_PATH = /(^|\/)(node_modules|test|tests|__tests__|spec|specs|examples?|demo|docs?|coverage|\.github)(\/|$)|\.d\.[mc]?ts$|\.map$|(^|\/)(htmx|_?hyperscript)(\.org)?(-v?\d[\w.-]*)?(\.esm|\.amd|\.cjs|\.module)?(\.min)?\.js$/i;
const MINIFIED = /\.min\.[mc]?js$/i;
const MAX_BYTES = 1024 * 1024;

function listCode(root) {
  const out = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_PATH.test(rel + '/')) walk(full); continue; }
      if (!e.isFile() || !CODE_EXT.test(e.name) || SKIP_PATH.test(rel)) continue;
      try { if (fs.statSync(full).size > MAX_BYTES) continue; } catch { continue; }
      out.push(rel);
    }
  };
  walk(root);
  return out.sort();
}

function collect(re, text, into) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text))) into.push(m);
}

// files: [{ path, text }]
function analyzeFiles(files) {
  const define = [];
  const register = [];
  const names = new Set();
  const v2Hooks = new Set();
  const v4Hooks = new Set();
  const rules = new Map();
  let errors = 0;
  let warnings = 0;
  let scanned = 0;
  const readable = files.filter((f) => !MINIFIED.test(f.path));
  // Only fall back to minified files when the package ships nothing else.
  const pool = readable.some((f) => /registerExtension|defineExtension/.test(f.text)) ? readable : files;
  for (const f of pool) {
    if (CORE_COPY.test(f.text)) continue;
    scanned++;
    const d = []; const r = [];
    collect(DEFINE_RE, f.text, d);
    collect(REGISTER_RE, f.text, r);
    for (const m of d) { define.push(f.path); if (m[2]) names.add(m[2]); }
    for (const m of r) { register.push(f.path); if (m[2]) names.add(m[2]); }
    if (!d.length && !r.length) continue;
    if (d.length) { const h = []; collect(V2_HOOK_RE, f.text, h); h.forEach((m) => v2Hooks.add(m[1])); }
    if (r.length) { const h = []; collect(V4_HOOK_RE, f.text, h); h.forEach((m) => v4Hooks.add(m[1])); }
    if (MINIFIED.test(f.path)) continue;
    for (const x of scanText(f.text, f.path)) {
      if (x.id === 'api/defineExtension' || x.severity === 'info') continue;
      if (x.severity === 'error') errors++; else warnings++;
      const k = rules.get(x.id) || { id: x.id, severity: x.severity, count: 0, file: x.file, line: x.line };
      k.count++;
      rules.set(x.id, k);
    }
  }
  let api = null;
  if (define.length && register.length) api = 'both';
  else if (register.length) api = 'v4';
  else if (define.length) api = 'v2';
  return {
    api,
    names: [...names].sort(),
    files: scanned,
    v2Hooks: V2_HOOKS.filter((h) => v2Hooks.has(h)),
    v4Hooks: [...v4Hooks].sort(),
    errors,
    warnings,
    rules: [...rules.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 8),
  };
}

function analyzeDir(root) {
  const files = listCode(root).map((p) => ({ path: p, text: fs.readFileSync(path.join(root, p), 'utf8') }));
  return analyzeFiles(files);
}

// Verdict for the table:
//  ready   - registers with htmx.registerExtension only
//  dual    - registers with both APIs (works on 2 and 4)
//  core    - official htmx 2 extension replaced by a core extension in htmx 4
//  breaks  - htmx.defineExtension only: htmx 4 has no such function
function verdict(name, a) {
  if (CORE_REPLACEMENT[name] && a.api === 'v2') return 'core';
  if (a.api === 'v4') return 'ready';
  if (a.api === 'both') return 'dual';
  if (a.api === 'v2') return 'breaks';
  return null;
}

function peerInfo(pkg, target) {
  const range = (pkg.peerDependencies && pkg.peerDependencies['htmx.org']) || null;
  if (!range) return { peerRange: null, peerAdmits4: null };
  let ok = null;
  try { ok = satisfies(target, range); } catch { ok = null; }
  return { peerRange: range, peerAdmits4: ok };
}

// Hook names that htmx 4 can call: every 'htmx:…' event string in htmx.js and the
// core extensions (htmx-2-compat is left out: it fires the old htmx 2 names).
// 'htmx:process:' + type is built at run time, so htmx_process_* counts as known.
const EVENT_STR = /["'`](htmx:[a-z]+(?::[a-z]+)*)["'`]/g;
function hooksFromSource(texts) {
  const set = new Set(['handle_swap']);
  for (const t of texts) {
    EVENT_STR.lastIndex = 0;
    let m;
    while ((m = EVENT_STR.exec(t))) set.add(m[1].replace(/:/g, '_'));
  }
  return set;
}
function unknownHooks(hooks, known) {
  if (!known || !known.size) return [];
  return hooks.filter((h) => !known.has(h) && !h.startsWith('htmx_process_'));
}

module.exports = { hooksFromSource, unknownHooks, analyzeFiles, analyzeDir, listCode, verdict, peerInfo, CORE_REPLACEMENT, V2_HOOKS };

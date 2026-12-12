'use strict';
// Reads the "Renames and Removals" tables of the official migration guide and lists
// the htmx 2 names that this tool has no rule for. Used by the tests and by the weekly watcher.
const crypto = require('crypto');
const R = require('./rules');

const GUIDE_RAW = 'https://raw.githubusercontent.com/bigskysoftware/htmx/four-dev/www/src/content/docs/whats-new-in-htmx-4.md';

function extractNames(md) {
  const start = md.indexOf('## Renames and Removals');
  if (start < 0) throw new Error('guide: "Renames and Removals" section not found');
  const end = md.indexOf('\n## ', start + 5);
  const body = md.slice(start, end < 0 ? undefined : end);
  const out = { attributes: [], events: [], config: [], requestHeaders: [], responseHeaders: [], api: [] };
  const map = { Attributes: 'attributes', Events: 'events', Config: 'config', 'Request headers': 'requestHeaders', 'Response headers': 'responseHeaders', 'JavaScript API': 'api' };
  let section = null;
  for (const line of body.split('\n')) {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) { section = map[h[1]] || null; continue; }
    if (!section || !line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 3 || /^-+$/.test(cells[0].replace(/[:\s]/g, '')) || /htmx 2/i.test(cells[0])) continue;
    const type = (cells[2] || '').toLowerCase();
    if (type === 'unchanged' || type === 'new') continue;
    const m = /`([^`]+)`/.exec(cells[0]);
    if (!m) continue;
    out[section].push({ name: m[1], type });
  }
  return out;
}

function missingRules(names) {
  const miss = [];
  const attrs = new Set(R.ATTRIBUTES.map((a) => a.name));
  for (const { name } of names.attributes) if (!attrs.has(name)) miss.push('attribute ' + name);
  for (const { name } of names.events) {
    const k = name.replace(/^htmx:/, '');
    if (!(k in R.EVENTS)) miss.push('event ' + name);
  }
  for (const { name, type } of names.config) {
    if (type === 'default changed') { if (!(name in R.CONFIG_DEFAULTS)) miss.push('config default ' + name); continue; }
    if (!(name in R.CONFIG)) miss.push('config ' + name);
  }
  for (const { name } of [...names.requestHeaders, ...names.responseHeaders]) {
    if (name === 'HX-Trigger' || name === 'HX-Target') continue; // format change, covered by BEHAVIOUR + HX-Trigger-request rule
    if (!(name in R.HEADERS)) miss.push('header ' + name);
  }
  for (const { name, type } of names.api) {
    if (type === 'changed') continue; // htmx.onLoad() keeps its name
    const fn = name.replace(/^htmx\./, '').replace(/\(\)$/, '');
    if (!(fn in R.JS_API)) miss.push('api ' + name);
  }
  return miss;
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

module.exports = { GUIDE_RAW, extractNames, missingRules, sha256 };

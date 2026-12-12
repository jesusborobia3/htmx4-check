#!/usr/bin/env node
'use strict';
// Verdict changes between two index runs, prepended to data/events.json (feeds the RSS).
// Usage: node index/events.js <old extensions.json> <new extensions.json> [--out data/events.json]
// With no old file (first run) it records nothing, so the feed does not start with 96 "new" items.
const fs = require('fs');
const path = require('path');

// Worst to best for someone moving to htmx 4.
const ORDER = ['breaks', 'core', 'dual', 'ready'];

function changes(oldIdx, newIdx, when) {
  if (!oldIdx || !Array.isArray(oldIdx.extensions) || !oldIdx.extensions.length) return [];
  const before = new Map(oldIdx.extensions.map((e) => [e.name, e]));
  const date = when || newIdx.generated || new Date().toISOString();
  const out = [];
  for (const e of newIdx.extensions || []) {
    const o = before.get(e.name);
    if (!o) {
      // New in the index. Worth a feed item only if it already works with htmx 4.
      if (e.verdict === 'ready' || e.verdict === 'dual') out.push({ date, name: e.name, from: null, to: e.verdict, version: e.version, kind: 'added' });
    } else if (o.verdict !== e.verdict) {
      const kind = o.version === e.version ? 'rules' : 'release';
      out.push({ date, name: e.name, from: o.verdict, to: e.verdict, version: e.version, prevVersion: o.version, kind });
    } else if (e.preview && (!o.preview || o.preview.verdict !== e.preview.verdict) && (e.preview.verdict === 'ready' || e.preview.verdict === 'dual')) {
      // A pre-release (next/beta) now speaks htmx 4 while latest still does not.
      out.push({ date, name: e.name, from: o.preview ? o.preview.verdict : e.verdict, to: e.preview.verdict, version: e.preview.version, prevVersion: o.preview ? o.preview.version : o.version, kind: 'preview' });
    }
  }
  return out;
}

function direction(from, to) {
  if (from === null) return 'added';
  const a = ORDER.indexOf(from);
  const b = ORDER.indexOf(to);
  return b > a ? 'better' : b < a ? 'worse' : 'same';
}

function append(file, items, keep = 300) {
  let all = [];
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  all = [...items, ...all].slice(0, keep);
  fs.writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
  return all;
}

function readJson(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
}

if (require.main === module) {
  const [oldF, newF] = process.argv.slice(2);
  const outI = process.argv.indexOf('--out');
  const out = outI > 0 ? process.argv[outI + 1] : path.join(__dirname, '..', 'data', 'events.json');
  const items = changes(readJson(oldF), readJson(newF));
  append(out, items);
  console.log(`${items.length} change(s)`);
}

module.exports = { changes, direction, append, ORDER };

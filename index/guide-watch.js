#!/usr/bin/env node
'use strict';
// Weekly watcher of the official migration guide.
// Downloads the guide, compares its sha256 with data/guide-names.json and lists the htmx 2
// names that the guide now mentions and this tool has no rule for.
// Usage: node index/guide-watch.js [--body issue.md]
// Exit 0 always (a network error is reported, not fatal); prints a JSON line with
// { changed, sha256, missing, added, removed }. With --body, writes the issue text when changed.
const fs = require('fs');
const path = require('path');
const { GUIDE_RAW, extractNames, missingRules, sha256 } = require('../src/guide');

const SAVED = path.join(__dirname, '..', 'data', 'guide-names.json');

function flat(names) {
  const out = new Set();
  for (const [section, list] of Object.entries(names || {})) for (const n of list) out.add(`${section}: ${n.name} (${n.type})`);
  return out;
}

function compare(saved, md) {
  const sha = sha256(md);
  if (saved && saved.sha256 === sha) return { changed: false, sha256: sha, missing: [], added: [], removed: [] };
  let names = null;
  let parseError = null;
  try { names = extractNames(md); } catch (e) { parseError = e.message; }
  const before = flat(saved && saved.names);
  const after = names ? flat(names) : new Set();
  return {
    changed: true,
    sha256: sha,
    parseError,
    missing: names ? missingRules(names) : [],
    added: names ? [...after].filter((x) => !before.has(x)) : [],
    removed: names ? [...before].filter((x) => !after.has(x)) : [],
  };
}

function issueBody(r, saved) {
  const lines = [
    `The htmx 4 migration guide changed: sha256 \`${(saved && saved.sha256 || '?').slice(0, 12)}\` → \`${r.sha256.slice(0, 12)}\`.`,
    '',
    `Source: ${GUIDE_RAW}`,
    '',
  ];
  if (r.parseError) lines.push(`**The "Renames and Removals" tables could not be read:** ${r.parseError}`, '');
  if (r.missing.length) lines.push('**Names in the guide with no rule in `src/rules.js`:**', '', ...r.missing.map((m) => `- ${m}`), '');
  if (r.added.length) lines.push('Rows added to the tables:', '', ...r.added.map((m) => `- ${m}`), '');
  if (r.removed.length) lines.push('Rows removed from the tables:', '', ...r.removed.map((m) => `- ${m}`), '');
  if (!r.parseError && !r.missing.length && !r.added.length && !r.removed.length) lines.push('The rename tables are the same; the change is in the prose. Worth a read for new behaviour changes.', '');
  lines.push('To close: update the rules if needed and refresh `data/guide-names.json` (`node index/guide-watch.js --save`).');
  return lines.join('\n');
}

async function main(argv) {
  const saved = JSON.parse(fs.readFileSync(SAVED, 'utf8'));
  let md;
  try {
    const res = await fetch(GUIDE_RAW);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    md = await res.text();
  } catch (e) {
    console.log(JSON.stringify({ changed: false, error: e.message }));
    return 0;
  }
  const r = compare(saved, md);
  if (argv.includes('--save') && !r.parseError) {
    fs.writeFileSync(SAVED, JSON.stringify({ source: GUIDE_RAW, checked: new Date().toISOString().slice(0, 10), sha256: r.sha256, names: extractNames(md) }, null, 1) + '\n');
  }
  const bi = argv.indexOf('--body');
  if (bi >= 0 && r.changed) fs.writeFileSync(argv[bi + 1], issueBody(r, saved));
  console.log(JSON.stringify({ changed: r.changed, sha256: r.sha256, missing: r.missing.length, added: r.added.length, removed: r.removed.length }));
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });

module.exports = { compare, issueBody, flat };

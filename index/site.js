#!/usr/bin/env node
'use strict';
// Builds the static site from data/extensions.json, data/events.json and data/guide-names.json:
//   site/index.html       - table of the htmx extensions on npm, filters, search, #<name> anchors
//   site/feed.xml         - RSS of verdict changes between weekly runs
//   site/extensions.json, site/events.json - the raw data
// Usage: node index/site.js [dataDir] [outDir]
const fs = require('fs');
const path = require('path');
const { direction, ORDER } = require('./events');
const { SITE, anchor } = require('../src/anchor');

const REPO = 'https://github.com/jesusborobia3/htmx4-check';
const GUIDE = 'https://four.htmx.org/migration-guide-htmx-4/';

const LABEL = { breaks: 'Breaks', core: 'Replaced by core', dual: 'Works with 2 and 4', ready: 'Ready for 4' };
const HELP = {
  breaks: 'registers only with htmx.defineExtension, which htmx 4 does not have, and uses the htmx 2 callbacks (onEvent, transformResponse, handleSwap...)',
  core: 'htmx 2 extension, but htmx 4 ships its own rewrite: drop the package and use the core extension',
  dual: 'registers with both defineExtension (htmx 2) and registerExtension (htmx 4)',
  ready: 'registers with htmx.registerExtension and htmx 4 event hooks',
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function fmt(n) {
  n = Number(n) || 0;
  return n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e4 ? Math.round(n / 1e3) + ' k' : n >= 1e3 ? (n / 1e3).toFixed(1) + ' k' : String(n);
}

// Breaks with htmx 4, yet its peerDependencies let npm install it next to htmx 4 without a warning.
function silent(e) {
  return e.verdict === 'breaks' && e.peerAdmits4 === true;
}

function hooksCell(e) {
  const parts = [];
  if (e.v2Hooks && e.v2Hooks.length) parts.push(`<span class="e" title="htmx 2 callbacks: htmx 4 does not call them">2: ${e.v2Hooks.map((h) => `<code>${esc(h)}</code>`).join(' ')}</span>`);
  if (e.v4Hooks && e.v4Hooks.length) parts.push(`<span class="g">4: ${e.v4Hooks.length} hook${e.v4Hooks.length > 1 ? 's' : ''}</span>`);
  if (e.unknownHooks && e.unknownHooks.length) parts.push(`<span class="w" title="htmx 4 never fires these events">never fired: ${e.unknownHooks.map((h) => `<code>${esc(h)}</code>`).join(' ')}</span>`);
  return parts.join('<br>') || '<span class="muted">—</span>';
}

function rulesCell(e) {
  if (!e.rules || !e.rules.length) return '<span class="muted">none</span>';
  return e.rules.map((r) => `<span class="${r.severity === 'error' ? 'e' : 'w'}">${r.severity === 'error' ? '✗' : '!'} <code>${esc(r.id)}</code> <small>${esc(r.file)}:${esc(r.line)}${r.count > 1 ? ` (×${esc(r.count)})` : ''}</small></span>`).join('<br>');
}

function row(e) {
  const id = anchor(e.name);
  const flags = [];
  if (silent(e)) flags.push(`<span class="flag" title="peerDependencies htmx.org ${esc(e.peerRange)} admits 4, so npm installs it with htmx 4 without a warning">peer admits 4</span>`);
  if (e.core) flags.push(`use <a href="${esc(e.core.url)}"><code>${esc(e.core.ext)}</code></a>`);
  if (e.preview) flags.push(`<span class="nx" title="newest pre-release, ahead of latest">${esc(e.preview.tag)} ${esc(e.preview.version)}: ${esc(LABEL[e.preview.verdict] || e.preview.verdict || '?')}</span>`);
  const repo = e.repository ? ` · <a href="${esc(e.repository)}">repo</a>` : '';
  const names = e.extNames && e.extNames.length ? ` · <code>${e.extNames.map(esc).join(', ')}</code>` : '';
  return `<tr id="${esc(id)}" data-v="${esc(e.verdict)}" data-s="${silent(e) ? 1 : 0}" data-name="${esc(e.name.toLowerCase())}">
<td><a href="#${esc(id)}">#</a> <a href="https://www.npmjs.com/package/${esc(e.name)}">${esc(e.name)}</a><br><small>${esc(e.version)} · ${esc((e.published || '').slice(0, 10))}${names}${repo}</small></td>
<td class="n">${esc(fmt(e.weekly))}</td>
<td><span class="st ${esc(e.verdict)}" title="${esc(HELP[e.verdict] || '')}">${esc(LABEL[e.verdict] || e.verdict)}</span>${flags.length ? '<br>' + flags.join(' ') : ''}</td>
<td><code>${esc(e.peerRange || '—')}</code></td>
<td>${hooksCell(e)}</td>
<td>${rulesCell(e)}</td>
</tr>`;
}

function html(idx, events, guide) {
  const exts = [...(idx.extensions || [])].sort((a, b) => (b.weekly || 0) - (a.weekly || 0) || a.name.localeCompare(b.name));
  const s = (idx.summary && idx.summary.byVerdict) || {};
  const by = (v) => s[v] || { count: exts.filter((e) => e.verdict === v).length, weekly: 0 };
  const silentN = exts.filter(silent).length;
  const previewReady = exts.filter((e) => e.preview && (e.preview.verdict === 'ready' || e.preview.verdict === 'dual') && e.verdict !== 'ready' && e.verdict !== 'dual').length;
  const vbtn = ['all', ...ORDER].map((v) => `<button data-f="${v}">${v === 'all' ? 'All' : esc(LABEL[v])} (${v === 'all' ? exts.length : exts.filter((e) => e.verdict === v).length})</button>`).join(' ');
  const recent = (events || []).slice(0, 10).map((e) => `<li>${esc(e.date.slice(0, 10))} <a href="#${esc(anchor(e.name))}">${esc(e.name)}</a>: ${esc(e.from ? LABEL[e.from] || e.from : 'new')} → ${esc(LABEL[e.to] || e.to)}${e.kind === 'preview' ? ` (pre-release ${esc(e.version)})` : ''}</li>`).join('');
  const guideLine = guide && guide.sha256 ? `Rules checked against the guide on ${esc(guide.checked)} (sha256 <code>${esc(guide.sha256.slice(0, 12))}</code>); a weekly job opens an issue when the guide changes.` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>htmx 4 extension check: which htmx extensions on npm work with htmx 4</title>
<meta name="description" content="${exts.length} htmx extensions published on npm, scanned for the htmx 2 extension API (defineExtension, onEvent...) that htmx 4 no longer calls.">
<link rel="alternate" type="application/rss+xml" title="htmx 4 extension verdict changes" href="feed.xml">
<style>
body{font:15px/1.45 system-ui,sans-serif;max-width:1200px;margin:2em auto;padding:0 1em;color:#222}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:.4em;vertical-align:top;text-align:left}td.n{text-align:right;white-space:nowrap}
.st{padding:.1em .4em;border-radius:3px;white-space:nowrap}.ready{background:#d9f2d9}.dual{background:#eef3c8}.core{background:#d6e6fb}.breaks{background:#f7c6c6}
.flag{color:#b00;font-size:85%}.nx{color:#06c;font-size:85%}.muted{color:#777}.e{color:#900}.w{color:#7a5a00}.g{color:#2a6a2a}
button{margin:.1em;cursor:pointer}button.on{font-weight:bold}tr:target{outline:2px solid #36c}input{padding:.3em}code{font-size:90%}
/* phones: one card per row instead of a table wider than the screen */
@media (max-width:700px){thead{display:none}table,tbody,tr,td{display:block}tr[hidden]{display:none}tr{border-bottom:1px solid #8886;padding:.6em 0}td,td.n,td.num{border:0;padding:.1em 0;text-align:left;overflow-wrap:anywhere}td:empty{display:none}td:nth-child(2):not(:empty)::before{content:"Weekly downloads: ";font-size:85%;opacity:.7}td:nth-child(4):not(:empty)::before{content:"Peer htmx.org: ";font-size:85%;opacity:.7}td:nth-child(5):not(:empty)::before{content:"Hooks: ";font-size:85%;opacity:.7}td:nth-child(6):not(:empty)::before{content:"htmx 2 names: ";font-size:85%;opacity:.7}}
</style></head><body>
<h1>htmx 4 extension check</h1>
<p>htmx 4 replaced the extension API: extensions now register with <code>htmx.registerExtension</code> and event hooks such as
<code>htmx_before_request</code>, and the htmx 2 callbacks (<code>onEvent</code>, <code>transformResponse</code>, <code>handleSwap</code>…)
are gone (<a href="${GUIDE}">migration guide</a>). An extension written only for htmx 2 calls <code>htmx.defineExtension</code>, which htmx 4 does not have, so it never runs.
This page scans the latest npm release of ${exts.length} htmx extensions (and the newest pre-release when it is ahead).
Updated every Thursday; last run ${esc((idx.generated || '').slice(0, 10))}, against htmx ${esc(idx.target || '4')}.</p>
<p><b>${by('breaks').count}</b> extensions (${esc(fmt(by('breaks').weekly))} downloads a week) only speak the htmx 2 API,
and <b>${silentN}</b> of them declare a peer range that lets npm install them next to htmx 4 without a warning.
<b>${by('core').count}</b> (${esc(fmt(by('core').weekly))}) have a rewrite inside htmx 4 itself, so the fix is to drop the package.
<b>${by('dual').count}</b> work with both versions and <b>${by('ready').count}</b> are ready for 4${previewReady ? `; ${previewReady} more have a pre-release that is` : ''}.</p>
<p><small>It is a static scan of the published files: "Breaks" means no htmx 4 registration was found, not that it was seen failing.
Check your own app: <code>npx github:jesusborobia3/htmx4-check</code> or the <a href="${REPO}#github-action">GitHub Action</a>.
Wrong row? <a href="${REPO}/issues">Open an issue</a>. · <a href="feed.xml">RSS of changes</a> · <a href="extensions.json">JSON</a>
${guideLine ? '<br>' + guideLine : ''}</small></p>
${recent ? `<h2>Recent changes</h2><ul>${recent}</ul>` : ''}
<p>${vbtn} <label><input id="sil" type="checkbox"> only "peer admits 4"</label>
<input id="q" type="search" placeholder="Filter by name" aria-label="Filter by name"></p>
<table><thead><tr><th>Extension</th><th>Weekly</th><th>Verdict</th><th>Peer htmx.org</th><th>Hooks</th><th>htmx 2 names in the code</th></tr></thead>
<tbody>
${exts.map(row).join('\n')}
</tbody></table>
<script>
(function(){var f='all',q=document.getElementById('q'),sil=document.getElementById('sil'),rows=[].slice.call(document.querySelectorAll('tbody tr')),bs=[].slice.call(document.querySelectorAll('button[data-f]'));
function apply(){var t=q.value.trim().toLowerCase();rows.forEach(function(r){r.hidden=!((f==='all'||r.dataset.v===f)&&(!sil.checked||r.dataset.s==='1')&&(!t||r.dataset.name.indexOf(t)>=0));});bs.forEach(function(b){b.className=b.dataset.f===f?'on':'';});}
bs.forEach(function(b){b.onclick=function(){f=b.dataset.f;apply();};});q.oninput=apply;sil.onchange=apply;apply();})();
</script>
</body></html>
`;
}

function rss(events, idx) {
  const items = (events || []).slice(0, 50).map((e) => {
    const what = e.kind === 'added'
      ? `new in the index (${LABEL[e.to] || e.to})`
      : e.kind === 'preview'
        ? `pre-release ${e.version}: ${LABEL[e.to] || e.to}`
        : `${LABEL[e.from] || e.from} → ${LABEL[e.to] || e.to}${e.kind === 'release' ? ` (${e.prevVersion} → ${e.version})` : ' (rules changed)'}`;
    return `<item><title>${esc(`${e.name}: ${what}`)}</title><link>${esc(`${SITE}#${anchor(e.name)}`)}</link><guid isPermaLink="false">${esc(`${e.name}@${e.version}:${e.to}:${e.date}`)}</guid><pubDate>${new Date(e.date).toUTCString()}</pubDate><category>${esc(direction(e.from, e.to))}</category></item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel>
<title>htmx 4 extension check: verdict changes</title>
<link>${SITE}</link>
<description>An htmx extension on npm changed verdict for htmx 4 (new release, pre-release or rule change). Last run ${esc((idx.generated || '').slice(0, 10))}.</description>
${items}
</channel></rss>
`;
}

function readJson(f, fallback) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; }
}

function build(dataDir, outDir) {
  const idx = JSON.parse(fs.readFileSync(path.join(dataDir, 'extensions.json'), 'utf8'));
  const events = readJson(path.join(dataDir, 'events.json'), []);
  const guide = readJson(path.join(dataDir, 'guide-names.json'), null);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html(idx, events, guide));
  fs.writeFileSync(path.join(outDir, 'feed.xml'), rss(events, idx));
  fs.writeFileSync(path.join(outDir, 'extensions.json'), JSON.stringify(idx));
  fs.writeFileSync(path.join(outDir, 'events.json'), JSON.stringify(events));
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  return { extensions: (idx.extensions || []).length, events: events.length };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const [dataDir = path.join(root, 'data'), outDir = path.join(root, 'site')] = process.argv.slice(2);
  console.log(build(dataDir, outDir));
}

module.exports = { build, html, rss, esc, silent, LABEL };

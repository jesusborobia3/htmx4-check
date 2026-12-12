'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { changes, direction, append } = require('../index/events');
const { html, rss, build, silent } = require('../index/site');
const { compare, issueBody } = require('../index/guide-watch');
const { anchor, indexUrl } = require('../src/anchor');
const { scanText } = require('../src/scan');
const { sha256 } = require('../src/guide');

const ext = (name, verdict, extra = {}) => ({ name, version: '1.0.0', weekly: 100, verdict, api: 'v2', peerRange: null, peerAdmits4: null, extNames: [name], v2Hooks: ['onEvent'], v4Hooks: [], unknownHooks: [], errors: 0, warnings: 0, rules: [], ...extra });
const idx = (extensions, generated = '2026-12-12T00:00:00Z') => ({ generated, target: '4.0.2', extensions });

test('changes: nothing on the first run', () => {
  assert.deepStrictEqual(changes(null, idx([ext('a', 'breaks')])), []);
  assert.deepStrictEqual(changes(idx([]), idx([ext('a', 'ready')])), []);
});

test('changes: release, rules, preview and added (only newcomers that work with 4)', () => {
  const old = idx([ext('a', 'breaks'), ext('b', 'ready'), ext('c', 'breaks'), ext('p', 'breaks')]);
  const now = idx([
    ext('a', 'dual', { version: '2.0.0' }), ext('b', 'breaks'), ext('c', 'breaks'),
    ext('p', 'breaks', { preview: { tag: 'next', version: '2.0.0-beta.1', api: 'v4', verdict: 'ready' } }),
    ext('d', 'ready'), ext('e', 'breaks'),
  ], '2026-12-17T06:23:00Z');
  const ev = changes(old, now);
  assert.deepStrictEqual(ev.map((e) => [e.name, e.kind, e.from, e.to]), [
    ['a', 'release', 'breaks', 'dual'], ['b', 'rules', 'ready', 'breaks'], ['p', 'preview', 'breaks', 'ready'], ['d', 'added', null, 'ready'],
  ]);
  assert.strictEqual(ev[0].prevVersion, '1.0.0');
  assert.strictEqual(ev[0].date, '2026-12-17T06:23:00Z');
  // the same preview a week later is not reported again
  assert.deepStrictEqual(changes(now, now), []);
});

test('direction: breaks < core < dual < ready', () => {
  assert.strictEqual(direction('breaks', 'ready'), 'better');
  assert.strictEqual(direction('ready', 'dual'), 'worse');
  assert.strictEqual(direction(null, 'ready'), 'added');
});

test('append keeps newest first and caps the list', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'h4-')), 'events.json');
  append(f, [{ n: 1 }]);
  assert.deepStrictEqual(append(f, [{ n: 2 }, { n: 3 }], 2), [{ n: 2 }, { n: 3 }]);
});

test('anchor keeps scoped and unscoped names apart', () => {
  assert.strictEqual(anchor('htmx-ext-sse'), 'htmx-ext-sse');
  assert.strictEqual(anchor('@acme/htmx-ext-x'), 'acme/htmx-ext-x');
  assert.notStrictEqual(anchor('@acme/x'), anchor('acme-x'));
  assert.strictEqual(indexUrl('htmx-ext-sse'), 'https://jesusborobia3.github.io/htmx4-check/#htmx-ext-sse');
});

test('CLI: htmx-ext-* in package.json links to its row in the index', () => {
  const f = scanText('{\n  "dependencies": { "htmx-ext-json-enc": "^2.0.1" }\n}\n', '/x/package.json');
  const e = f.find((x) => x.id === 'ext/package');
  assert.ok(e);
  assert.match(e.message, /Status of htmx-ext-json-enc: https:\/\/jesusborobia3\.github\.io\/htmx4-check\/#htmx-ext-json-enc$/);
});

test('silent: breaks and the peer lets npm install it with htmx 4', () => {
  assert.strictEqual(silent(ext('a', 'breaks', { peerAdmits4: true })), true);
  assert.strictEqual(silent(ext('a', 'breaks', { peerAdmits4: false })), false);
  assert.strictEqual(silent(ext('a', 'ready', { peerAdmits4: true })), false);
});

test('html: one row per extension with its anchor, escaped, sorted by downloads', () => {
  const page = html(idx([
    ext('small', 'ready', { weekly: 5 }),
    ext('@x/big', 'core', { weekly: 9000, core: { ext: 'hx-sse', url: 'https://four.htmx.org/extensions/hx-sse' } }),
    ext('evil<script>', 'breaks', { peerRange: '>=2', peerAdmits4: true }),
  ]), [], { checked: '2026-12-12', sha256: 'abcdef0123456789' });
  assert.ok(page.includes('id="x/big"'));
  assert.ok(page.indexOf('id="x/big"') < page.indexOf('id="small"'));
  assert.ok(!page.includes('evil<script>'));
  assert.ok(page.includes('peer admits 4'));
  assert.ok(page.includes('hx-sse'));
  assert.ok(page.includes('abcdef012345'));
  assert.strictEqual((page.match(/<tr id=/g) || []).length, 3);
});

test('rss: valid items with links to the anchors', () => {
  const x = rss([{ date: '2026-12-17T06:23:00Z', name: '@a/b', from: 'breaks', to: 'ready', version: '2.0.0', prevVersion: '1.0.0', kind: 'release' }], idx([]));
  assert.match(x, /<item><title>@a\/b: Breaks → Ready for 4 \(1\.0\.0 → 2\.0\.0\)<\/title><link>https:\/\/jesusborobia3\.github\.io\/htmx4-check\/#a\/b<\/link>/);
  assert.match(x, /<category>better<\/category>/);
});

test('build writes the site from the real data', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'h4site-'));
  const r = build(path.join(__dirname, '..', 'data'), out);
  assert.ok(r.extensions >= 50);
  for (const f of ['index.html', 'feed.xml', 'extensions.json', 'events.json', '.nojekyll']) assert.ok(fs.existsSync(path.join(out, f)), f);
  const page = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok(page.includes('id="htmx-ext-sse"'));
  assert.ok(!/\/home\/|\/tmp\/|runner/.test(page), 'no local paths in the page');
});

test('guide watcher: same hash means no change', () => {
  const md = '## Renames and Removals\n\n### Attributes\n\n| htmx 2 | htmx 4 | Type |\n|---|---|---|\n| `hx-vars` | `hx-vals` | removed |\n\n## Next\n';
  const saved = { sha256: sha256(md), names: {} };
  assert.strictEqual(compare(saved, md).changed, false);
});

test('guide watcher: new row without a rule shows up in the issue', () => {
  const md = '## Renames and Removals\n\n### Attributes\n\n| htmx 2 | htmx 4 | Type |\n|---|---|---|\n| `hx-made-up-attr` | — | removed |\n\n## Next\n';
  const saved = { sha256: 'old', names: { attributes: [] } };
  const r = compare(saved, md);
  assert.strictEqual(r.changed, true);
  assert.deepStrictEqual(r.missing, ['attribute hx-made-up-attr']);
  assert.deepStrictEqual(r.added, ['attributes: hx-made-up-attr (removed)']);
  const body = issueBody(r, saved);
  assert.match(body, /no rule in `src\/rules\.js`/);
  assert.match(body, /- attribute hx-made-up-attr/);
});

test('guide watcher: unreadable tables are reported, not thrown', () => {
  const r = compare({ sha256: 'old', names: {} }, '# something else');
  assert.strictEqual(r.changed, true);
  assert.match(r.parseError, /not found/);
  assert.match(issueBody(r, { sha256: 'old' }), /could not be read/);
});

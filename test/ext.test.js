'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyzeFiles, analyzeDir, verdict, peerInfo, hooksFromSource, unknownHooks } = require('../src/ext');
const { looksLikeHtmx, previewTag, repoUrl, summarize } = require('../index/build');
const { sarif, markdown, mdCell } = require('../bin/htmx4-check');

const V2 = `htmx.defineExtension('json-enc', {
  onEvent: function (name, evt) { if (name === 'htmx:configRequest') {} },
  encodeParameters: function (xhr, parameters, elt) { return JSON.stringify(parameters); }
});`;
const V4 = `htmx.registerExtension('json-enc', {
  init: (api) => {},
  htmx_config_request: (elt, detail) => {},
  htmx_before_process_node: (elt) => {}
});`;

test('htmx 2 extension: defineExtension with its callbacks and old event names', () => {
  const a = analyzeFiles([{ path: 'index.js', text: V2 }]);
  assert.strictEqual(a.api, 'v2');
  assert.deepStrictEqual(a.names, ['json-enc']);
  assert.deepStrictEqual(a.v2Hooks, ['onEvent', 'encodeParameters']);
  assert.ok(a.rules.some((r) => r.id === 'event/configRequest'));
  assert.ok(!a.rules.some((r) => r.id === 'api/defineExtension'), 'defineExtension is the verdict, not a finding');
  assert.strictEqual(verdict('htmx-ext-json-enc', a), 'breaks');
});

test('htmx 4 extension and dual extension', () => {
  const a = analyzeFiles([{ path: 'index.js', text: V4 }]);
  assert.strictEqual(a.api, 'v4');
  assert.deepStrictEqual(a.v4Hooks, ['htmx_before_process_node', 'htmx_config_request']);
  assert.strictEqual(verdict('x', a), 'ready');
  const b = analyzeFiles([{ path: 'a.js', text: V2 }, { path: 'b.js', text: V4 }]);
  assert.strictEqual(b.api, 'both');
  assert.strictEqual(verdict('x', b), 'dual');
});

test('official extensions replaced by a core one in htmx 4', () => {
  const a = analyzeFiles([{ path: 'sse.js', text: "htmx.defineExtension('sse', { onEvent: function(){} })" }]);
  assert.strictEqual(verdict('htmx-ext-sse', a), 'core');
  assert.strictEqual(verdict('htmx-ext-json-enc', a), 'breaks');
});

test('not an extension, and copies of htmx itself are ignored', () => {
  assert.strictEqual(verdict('x', analyzeFiles([{ path: 'a.js', text: 'export const x = 1' }])), null);
  const core = 'var htmx = { defineExtension: function (name, extension) {} }; function registerExtension(name, ext) {}';
  assert.strictEqual(analyzeFiles([{ path: 'vendor.js', text: core }]).api, null);
});

test('minified files only count when the package has nothing else', () => {
  const both = analyzeFiles([{ path: 'dist/x.js', text: V4 }, { path: 'dist/x.min.js', text: V2 }]);
  assert.strictEqual(both.api, 'v4');
  const onlyMin = analyzeFiles([{ path: 'dist/x.min.js', text: V2 }]);
  assert.strictEqual(onlyMin.api, 'v2');
  assert.strictEqual(onlyMin.errors, 0, 'no line findings on minified code');
});

test('analyzeDir skips tests, examples, type declarations and bundled htmx', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h4ext-'));
  const w = (p, t) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), t); };
  w('src/index.js', V4);
  w('test/old.test.js', V2);
  w('examples/demo.js', V2);
  w('index.d.ts', 'export function defineExtension(n: string): void');
  w('vendor/htmx.min.js', V2);
  const a = analyzeDir(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.strictEqual(a.api, 'v4');
  assert.strictEqual(a.files, 1);
});

test('peer range against the htmx 4 target', () => {
  assert.deepStrictEqual(peerInfo({ peerDependencies: { 'htmx.org': '^2.0.0 || ^4.0.0' } }, '4.0.2'), { peerRange: '^2.0.0 || ^4.0.0', peerAdmits4: true });
  assert.strictEqual(peerInfo({ peerDependencies: { 'htmx.org': '^2.0.4' } }, '4.0.2').peerAdmits4, false);
  assert.strictEqual(peerInfo({}, '4.0.2').peerRange, null);
});

test('hooks that htmx 4 never fires', () => {
  const known = hooksFromSource(["this.trigger(elt, 'htmx:before:process'); t('htmx:config:request')", '"htmx:sse:after:message"']);
  assert.ok(known.has('htmx_before_process') && known.has('htmx_sse_after_message') && known.has('handle_swap'));
  assert.deepStrictEqual(unknownHooks(['htmx_before_process', 'htmx_before_process_node', 'htmx_process_hx_get'], known), ['htmx_before_process_node']);
  assert.deepStrictEqual(unknownHooks(['anything'], new Set()), []);
});

test('candidate filter, preview tag and repository URL', () => {
  assert.ok(looksLikeHtmx({ name: 'htmx-ext-foo' }));
  assert.ok(looksLikeHtmx({ name: 'hx-router' }));
  assert.ok(looksLikeHtmx({ name: '@a/b', keywords: ['HTMX'] }));
  assert.ok(!looksLikeHtmx({ name: 'htmx.org' }));
  assert.ok(!looksLikeHtmx({ name: 'es5-ext', keywords: ['ext'] }));
  assert.deepStrictEqual(previewTag({ latest: '2.0.4', next: '4.0.0-beta.2', old: '1.0.0' }), { tag: 'next', version: '4.0.0-beta.2' });
  assert.strictEqual(previewTag({ latest: '2.0.4', next: '2.0.0' }), null);
  assert.strictEqual(repoUrl({ url: 'git+https://github.com/a/b.git' }), 'https://github.com/a/b');
  assert.strictEqual(repoUrl('git@github.com:a/b.git'), 'https://github.com/a/b');
  assert.strictEqual(repoUrl('a/b'), 'https://github.com/a/b');
  assert.strictEqual(repoUrl('git+ssh://user@host.example/x.git'), null);
  const s = summarize([{ verdict: 'ready', weekly: 3 }, { verdict: 'breaks', weekly: 5 }, { verdict: 'breaks', weekly: 1 }]);
  assert.deepStrictEqual(s.byVerdict.breaks, { count: 2, weekly: 6 });
});

test('the committed index has the expected shape', () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'extensions.json'), 'utf8'));
  assert.match(d.target, /^4\./);
  assert.ok(d.extensions.length >= 50, 'at least 50 extensions');
  const names = new Set();
  for (const e of d.extensions) {
    assert.ok(['ready', 'dual', 'core', 'breaks'].includes(e.verdict), e.name);
    assert.ok(!names.has(e.name), 'duplicate ' + e.name);
    names.add(e.name);
  }
  for (const n of ['htmx-ext-sse', 'htmx-ext-ws', 'htmx-ext-preload', 'htmx-ext-head-support']) {
    const e = d.extensions.find((x) => x.name === n);
    if (e && e.api === 'v2') assert.strictEqual(e.verdict, 'core', n);
  }
  assert.ok(!/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(JSON.stringify(d.extensions.map((e) => ({ ...e, name: '' })))), 'no e-mail addresses');
});

test('SARIF and Markdown output', () => {
  const f = [{ file: 'a|b.html', line: 3, col: 5, id: 'attr/hx-disable', severity: 'error', message: 'Use hx-ignore | now' }];
  const s = sarif(f, (x) => x);
  assert.strictEqual(s.version, '2.1.0');
  assert.strictEqual(s.runs[0].results[0].locations[0].physicalLocation.region.startLine, 3);
  assert.strictEqual(s.runs[0].tool.driver.rules[0].id, 'attr/hx-disable');
  const md = markdown(f, 1, { error: 1, warning: 0, info: 0 }, (x) => x, {});
  assert.match(md, /\| `a\\\|b\.html` \| 3 \| error \|/);
  assert.match(md, /Use hx-ignore \\\| now/);
  assert.strictEqual(mdCell('a\\b\nc'), 'a\\\\b c');
});

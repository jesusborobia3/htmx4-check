'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { scanText, scanPaths } = require('../src/scan');
const { main, parseArgs } = require('../bin/htmx4-check');
const guide = require('../src/guide');

const ids = (text, file = 'x.html') => scanText(text, file).map((f) => f.id);
const FIX = path.join(__dirname, 'fixtures', 'app');

test('scanPaths respects the root .gitignore when walking a directory', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'htmx4-ignore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.copyFileSync(path.join(__dirname, 'fixtures', 'gitignore-patterns.txt'), path.join(root, '.gitignore'));
  const add = (file) => {
    const destination = path.join(root, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, '<div hx-disable></div>');
  };
  const scanned = ['keep.tmp.html', 'other/private.html', 'templates/root-only.html'];
  for (const file of [
    ...scanned,
    'generated/a.html', 'templates/generated/b.html', 'root-only.html', 'discard.tmp.html',
    'templates/private.html', 'cache/index.html', 'cache/sub/index.html',
  ]) add(file);

  const found = scanPaths([root]);
  assert.strictEqual(found.files, scanned.length);
  assert.deepStrictEqual(found.findings.map(({ file }) => path.relative(root, file)).sort(),
    scanned.map((file) => path.normalize(file)).sort());
  assert.strictEqual(scanPaths([path.join(root, 'root-only.html')]).files, 1);
});

test('hx-disable and hx-disabled-elt are told apart', () => {
  assert.deepStrictEqual(ids('<div hx-disable></div>'), ['attr/hx-disable']);
  assert.deepStrictEqual(ids('<button hx-post="/a" hx-disabled-elt="this">'), ['attr/hx-disabled-elt']);
  assert.deepStrictEqual(ids('<div data-hx-disable="true">'), ['attr/hx-disable']);
});

test('htmx 4 attributes are not flagged', () => {
  assert.deepStrictEqual(ids('<div hx-get="/a" hx-ignore hx-config=\'{"timeout":1}\' hx-status:4xx="none"></div>'), []);
  assert.deepStrictEqual(ids('<div hx-target:inherited="#x" hx-boost:inherited="true"><a hx-get="/b">b</a></div>'), []);
});

test('removed attributes', () => {
  for (const a of ['hx-vars', 'hx-params', 'hx-ext', 'hx-request', 'hx-history', 'hx-disinherit', 'hx-inherit', 'hx-prompt']) {
    assert.ok(ids(`<div hx-get="/a" ${a}="x"></div>`).includes('attr/' + a), a);
  }
});

test('python keyword forms (FastHTML, htpy) are found', () => {
  assert.deepStrictEqual(ids('Button("x", hx_post="/a", hx_vars="a: 1")', 'v.py'), ['attr/hx-vars']);
});

test('the lower-case HX-Request header is not mistaken for hx-request', () => {
  assert.deepStrictEqual(ids('if request.headers.get("hx-request"):', 'v.py'), []);
});

test('events: camelCase, kebab-case and hx-on shorthands', () => {
  assert.deepStrictEqual(ids("el.addEventListener('htmx:afterSwap', f)", 'a.js'), ['event/afterSwap']);
  assert.deepStrictEqual(ids("el.addEventListener('htmx:after-swap', f)", 'a.js'), ['event/afterSwap']);
  assert.deepStrictEqual(ids('<form hx-post="/a" hx-on::after-request="x()">'), ['event/afterRequest']);
  assert.deepStrictEqual(ids('<form hx-post="/a" hx-on--before-request="x()">'), ['event/beforeRequest']);
  assert.deepStrictEqual(ids('<form hx-post="/a" hx-on:htmx:config-request="x()">'), ['event/configRequest']);
  assert.deepStrictEqual(ids('<div hx-get="/a" hx-on::load="x()">'), ['event/load']);
});

test('htmx 4 event names are not flagged', () => {
  assert.deepStrictEqual(ids("on('htmx:after:swap'); on('htmx:before:request'); on('htmx:error')", 'a.js'), []);
  assert.deepStrictEqual(ids('<form hx-post="/a" hx-on::after:request="x()" hx-on:load="y()">'), []);
});

test('htmx:load does not match htmx:xhr:loadstart twice', () => {
  assert.deepStrictEqual(ids("on('htmx:xhr:loadstart')", 'a.js'), ['event/xhr:loadstart']);
});

test('removed events are warnings, renamed ones errors', () => {
  const [f] = scanText("on('htmx:validation:halted')", 'a.js');
  assert.strictEqual(f.severity, 'warning');
  const [g] = scanText("on('htmx:responseError')", 'a.js');
  assert.strictEqual(g.severity, 'error');
  assert.match(g.message, /htmx:response:error/);
});

test('config keys in JS and in the htmx-config meta tag', () => {
  assert.deepStrictEqual(ids('htmx.config.historyEnabled = false', 'a.js'), ['config/historyEnabled']);
  assert.deepStrictEqual(ids('htmx.config.history = false', 'a.js'), []);
  assert.deepStrictEqual(ids(`<meta name="htmx-config" content='{"globalViewTransitions":true}'>`), ['config/globalViewTransitions']);
  assert.deepStrictEqual(ids('htmx.config.defaultTimeout = 0', 'a.js'), ['config-default/defaultTimeout']);
});

test('JS API', () => {
  assert.deepStrictEqual(ids('htmx.defineExtension("x", {})', 'a.js'), ['api/defineExtension']);
  assert.deepStrictEqual(ids('htmx.removeClass(el, "a")', 'a.js'), ['api/removeClass']);
  assert.deepStrictEqual(ids('htmx.remove(el)', 'a.js'), ['api/remove']);
  assert.deepStrictEqual(ids('htmx.registerExtension("x", {}); htmx.find("#a"); myhtmx.off()', 'a.js'), []);
});

test('implicit inheritance', () => {
  const f = scanText('<div hx-target="#r"><button hx-get="/a">a</button></div>', 'x.html');
  assert.deepStrictEqual(f.map((x) => x.id), ['inherit/hx-target']);
  assert.strictEqual(f[0].line, 1);
  assert.deepStrictEqual(ids('<button hx-get="/a" hx-target="#r">'), []);
  assert.deepStrictEqual(ids('<a hx-boost="true" href="/x">'), []);
  assert.deepStrictEqual(ids('<body hx-boost="true">'), ['inherit/hx-boost']);
});

test('multi-line tags report the attribute line', () => {
  const f = scanText('<div\n  class="a"\n  hx-confirm="Sure?">\n</div>', 'x.html');
  assert.deepStrictEqual(f.map((x) => [x.id, x.line]), [['inherit/hx-confirm', 3]]);
});

test('hx-trigger: queue and parenthesised selectors', () => {
  assert.deepStrictEqual(ids('<div hx-get="/a" hx-trigger="click queue:last">'), ['trigger/queue']);
  assert.deepStrictEqual(ids('<input hx-get="/a" hx-trigger="keyup from:(closest form)">'), ['trigger/selector-parens']);
  assert.deepStrictEqual(ids(`<input hx-get="/a" hx-trigger="keyup from:'closest form'">`), []);
});

test('headers', () => {
  assert.deepStrictEqual(ids('n = request.headers.get("HX-Trigger-Name")', 'v.py'), ['header/HX-Trigger-Name']);
  assert.deepStrictEqual(ids("n = request.META['HTTP_HX_TRIGGER_NAME']", 'v.py'), ['header/HX-Trigger-Name']);
  assert.deepStrictEqual(ids('w.Header().Set("HX-Trigger-After-Swap", "x")', 'h.go'), ['header/HX-Trigger-After-Swap']);
  assert.deepStrictEqual(ids('t = r.Header.Get("HX-Trigger")', 'h.go'), ['header/HX-Trigger-request']);
  assert.deepStrictEqual(ids('resp.headers["HX-Trigger"] = "x"', 'v.py'), []);
  assert.deepStrictEqual(ids('if request.htmx.trigger_name == "q":', 'v.py'), ['header/trigger_name-django-htmx']);
});

test('ignore comments', () => {
  assert.deepStrictEqual(ids('<div hx-vars="a"></div> <!-- htmx4-check-ignore -->'), []);
  assert.deepStrictEqual(ids('<!-- htmx4-check-ignore-next-line -->\n<div hx-vars="a"></div>\n<div hx-vars="b"></div>').length, 1);
  assert.deepStrictEqual(ids('<!-- htmx4-check-disable-file -->\n<div hx-vars="a"></div>'), []);
});

test('package.json: only htmx.org range and extension packages', () => {
  const f = scanText('{\n "dependencies": {\n  "htmx.org": "^2.0.4",\n  "htmx-ext-sse": "^2.2.2"\n }\n}', 'package.json');
  assert.deepStrictEqual(f.map((x) => x.id), ['package/htmx.org', 'ext/package']);
  assert.deepStrictEqual(scanText('{"dependencies": {"htmx.org": "^4.0.2"}}', 'package.json'), []);
});

test('CDN script with htmx 2', () => {
  assert.deepStrictEqual(ids('<script src="https://unpkg.com/htmx.org@2.0.4"></script>'), ['cdn/htmx.org']);
  assert.deepStrictEqual(ids('<script src="https://cdn.jsdelivr.net/npm/htmx.org@4.0.2/dist/htmx.min.js"></script>'), []);
});

test('scanPaths skips vendored htmx and node_modules', () => {
  const res = scanPaths([FIX]);
  assert.ok(!res.findings.some((f) => f.file.endsWith('htmx.min.js')));
  assert.strictEqual(res.files, 4);
});

test('every row of the official guide has a rule', () => {
  const data = require('../data/guide-names.json');
  assert.deepStrictEqual(guide.missingRules(data.names), []);
  const total = Object.values(data.names).reduce((n, l) => n + l.length, 0);
  assert.ok(total >= 90, `only ${total} rows`);
});

test('guide parser reads a table', () => {
  const md = '## Renames and Removals\n### Attributes\n| htmx 2.x | htmx 4.x | Type | Notes |\n|---|---|---|---|\n| [`hx-foo`](x) | — | removed | — |\n## What\'s New\n';
  const n = guide.extractNames(md);
  assert.deepStrictEqual(n.attributes, [{ name: 'hx-foo', type: 'removed' }]);
  assert.deepStrictEqual(guide.missingRules(n), ['attribute hx-foo']);
});

test('CLI: exit codes and formats', () => {
  const bin = path.join(__dirname, '..', 'bin', 'htmx4-check.js');
  let code = 0, out = '';
  try { out = execFileSync('node', [bin, FIX, '--format', 'github'], { encoding: 'utf8' }); } catch (e) { code = e.status; out = e.stdout; }
  assert.strictEqual(code, 1);
  assert.match(out, /^::error file=.*index\.html,line=\d+,col=\d+,title=htmx 4 \(attr\/hx-disable\)::/m);
  const json = JSON.parse(execFileSync('node', [bin, path.join(FIX, 'package.json'), '--format', 'json'], { encoding: 'utf8' }));
  assert.strictEqual(json.count.error, 0);
  assert.strictEqual(json.count.warning, 1);
  assert.throws(() => parseArgs(['--format', 'xml']));
});

test('CLI: --compat turns covered findings into info', () => {
  const bin = path.join(__dirname, '..', 'bin', 'htmx4-check.js');
  let out;
  try { out = execFileSync('node', [bin, path.join(FIX, 'static', 'app.js'), '--format', 'json', '--compat'], { encoding: 'utf8' }); } catch (e) { out = e.stdout; }
  const j = JSON.parse(out);
  const ev = j.findings.find((f) => f.id === 'event/afterSwap');
  assert.strictEqual(ev.severity, 'info');
  assert.strictEqual(typeof main, 'function');
});

test('CLI: rule selection and skipping control reports and exit codes', () => {
  const bin = path.join(__dirname, '..', 'bin', 'htmx4-check.js');
  const run = (...options) => spawnSync(process.execPath, [bin, FIX, '--format', 'json', ...options], {
    encoding: 'utf8',
  });

  const filtered = run('--rule', 'attr/hx-disable', '--rule=event/afterSwap', '--skip-rule=event/afterSwap');
  assert.strictEqual(filtered.status, 1, filtered.stderr);
  assert.deepStrictEqual([...new Set(JSON.parse(filtered.stdout).findings.map((finding) => finding.id))], ['attr/hx-disable']);

  const suppressed = run('--rule=attr/hx-disable', '--skip-rule', 'attr/hx-disable', '--strict');
  assert.strictEqual(suppressed.status, 0, suppressed.stderr);
  assert.deepStrictEqual(JSON.parse(suppressed.stdout).findings, []);

  assert.strictEqual(run('--skip-rule', '--strict').status, 2);
});

test('CLI: config defaults can be overridden and bad config is reported', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'htmx4-config-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const bin = path.join(__dirname, '..', 'bin', 'htmx4-check.js');
  const run = (...options) => spawnSync(process.execPath, [bin, '--format=json', ...options], { cwd, encoding: 'utf8' });
  const config = path.join(cwd, '.htmx4-check.json');
  fs.writeFileSync(path.join(cwd, 'generated.html'), '<div hx-disable></div>');
  fs.writeFileSync(path.join(cwd, 'source.html'), '<div hx-get="/"></div><div hx-target="#out"></div>');
  fs.writeFileSync(config, JSON.stringify({ exclude: ['generated.html'], compat: false, strict: true, quiet: true }));

  const strict = run();
  assert.strictEqual(strict.status, 1, strict.stderr);
  assert.deepStrictEqual(JSON.parse(strict.stdout).findings.map(({ file, id }) => [file, id]), [
    ['source.html', 'inherit/hx-target'],
  ]);

  const compat = run('--compat');
  assert.strictEqual(compat.status, 0, compat.stderr);
  assert.deepStrictEqual(JSON.parse(compat.stdout).findings, []);

  const excluded = run('--exclude', 'source.html');
  assert.strictEqual(excluded.status, 1, excluded.stderr);
  assert.deepStrictEqual(JSON.parse(excluded.stdout).findings.map(({ file, id }) => [file, id]), [
    ['generated.html', 'attr/hx-disable'],
  ]);

  fs.writeFileSync(config, '{"strict":"true"}');
  const invalid = run();
  assert.strictEqual(invalid.status, 2);
  assert.match(invalid.stderr, /\.htmx4-check\.json: strict must be a boolean/);
});

test('vendored htmx copies are skipped, user files named htmx-* are not', () => {
  const { walk } = require('../src/scan');
  const fs = require('fs');
  const os = require('os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'h4-'));
  for (const f of ['htmx-1.8.0.js', '_hyperscript-0.9.7.js', 'htmx-2-compat.js', 'htmx.esm.js', 'htmx-setup.js', 'app.js']) fs.writeFileSync(path.join(d, f), '');
  const got = [...walk(d)].map((p) => path.basename(p)).sort();
  assert.deepStrictEqual(got, ['app.js', 'htmx-setup.js']);
});

test('hx-disable in a file that already uses htmx 4 syntax is only a warning', () => {
  const f = scanText('<div hx-ignore></div>\n<button hx-post="/a" hx-disable="this">', 'x.html');
  const d = f.find((x) => x.id === 'attr/hx-disable');
  assert.strictEqual(d.severity, 'warning');
  assert.strictEqual(scanText('<div hx-disable></div>', 'x.html')[0].severity, 'error');
});

test('hx-disable stays an error when the file still has htmx 2 markers', () => {
  const a = scanText('<div hx-target:inherited="#x"></div>\n<div hx-disable></div>\n<b hx-post="/a" hx-disabled-elt="this">', 'x.html');
  assert.strictEqual(a.find((x) => x.id === 'attr/hx-disable').severity, 'error');
  const b = scanText('<script src="https://unpkg.com/htmx.org@2.0.4"></script>\n<div hx-ignore></div>\n<div hx-disable></div>', 'x.html');
  assert.strictEqual(b.find((x) => x.id === 'attr/hx-disable').severity, 'error');
  const c = scanText('<script src="https://unpkg.com/htmx.org@4.0.2"></script>\n<div hx-disable></div>', 'x.html');
  assert.strictEqual(c.find((x) => x.id === 'attr/hx-disable').severity, 'warning');
});

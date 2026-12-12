#!/usr/bin/env node
'use strict';
// Weekly index of htmx extensions on npm: does each one register with the
// htmx 2 API (defineExtension), the htmx 4 API (registerExtension) or both?
//
//   node index/build.js [--max 300] [--out data/extensions.json]
//
// Only package names, versions, peer ranges, weekly downloads and findings are
// stored. The npm search API also returns maintainer e-mails: they are dropped.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { analyzeDir, verdict, peerInfo, hooksFromSource, unknownHooks, CORE_REPLACEMENT } = require('../src/ext');
const { parseVersion, cmp } = require('../src/semver');

const REGISTRY = 'https://registry.npmjs.org';
const SKIP_NAMES = new Set(['htmx.org', 'htmx-ext']);
const QUERIES = [
  { text: 'htmx-ext', limit: 500 },
  { text: 'keywords:htmx', limit: 500 },
  { text: 'keywords:htmx-extension', limit: 250 },
  { text: 'keywords:htmx-ext', limit: 250 },
  { text: 'htmx extension', limit: 500 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url, { accept = 'application/json', tries = 5 } = {}) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { headers: { accept, 'user-agent': 'htmx4-check-index' } });
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    await sleep(res.status === 429 ? 15000 * (i + 1) : 2000 * (i + 1));
  }
  throw new Error('GET failed ' + url);
}

async function getBuffer(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    await sleep(3000 * (i + 1));
  }
  throw new Error('download failed ' + url);
}

// A search hit is a candidate if htmx appears in its name or keywords.
function looksLikeHtmx(pkg) {
  if (SKIP_NAMES.has(pkg.name)) return false;
  if (/htmx|(^|[/-])hx-/i.test(pkg.name)) return true;
  return (pkg.keywords || []).some((k) => /^htmx/i.test(String(k)));
}

async function candidates() {
  const byName = new Map();
  for (const q of QUERIES) {
    for (let from = 0; from < q.limit; from += 250) {
      const d = await getJson(`${REGISTRY}/-/v1/search?text=${encodeURIComponent(q.text)}&size=250&from=${from}`);
      const objs = (d && d.objects) || [];
      for (const o of objs) {
        if (!looksLikeHtmx(o.package)) continue;
        const name = o.package.name;
        const weekly = (o.downloads && o.downloads.weekly) || 0;
        const prev = byName.get(name);
        if (!prev || weekly > prev.weekly) byName.set(name, { name, weekly });
      }
      if (objs.length < 250 || from + 250 >= d.total) break;
      await sleep(3000);
    }
    await sleep(3000);
  }
  return [...byName.values()].sort((a, b) => b.weekly - a.weekly || a.name.localeCompare(b.name));
}

function extract(tgz, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, '..', path.basename(dir) + '.tgz');
  fs.writeFileSync(file, tgz);
  // The tarball is untrusted data: we only read text from it.
  execFileSync('tar', ['-xzf', file, '-C', dir, '--no-same-owner', '--no-same-permissions'], { stdio: 'ignore' });
  fs.rmSync(file);
  const tops = fs.readdirSync(dir);
  return tops.length === 1 && fs.statSync(path.join(dir, tops[0])).isDirectory() ? path.join(dir, tops[0]) : dir;
}

// The newest pre-release tag (next, beta, alpha…) that is ahead of latest, if any.
function previewTag(tags) {
  const latest = parseVersion(tags.latest || '');
  let best = null;
  for (const [tag, v] of Object.entries(tags)) {
    if (tag === 'latest') continue;
    const pv = parseVersion(v);
    if (!pv || !latest || cmp(pv, latest) <= 0) continue;
    if (!best || cmp(pv, parseVersion(best.version)) > 0) best = { tag, version: v };
  }
  return best;
}

async function analyzeVersion(meta, work, label) {
  const dir = path.join(work, label);
  fs.rmSync(dir, { recursive: true, force: true });
  const root = extract(await getBuffer(meta.dist.tarball), dir);
  const a = analyzeDir(root);
  fs.rmSync(dir, { recursive: true, force: true });
  return a;
}

async function scanFromNpm(name, work, target, known) {
  const doc = await getJson(`${REGISTRY}/${name.replace('/', '%2F')}`);
  if (!doc || !doc['dist-tags'] || !doc['dist-tags'].latest) return { skip: 'not found' };
  const tags = doc['dist-tags'];
  const meta = doc.versions && doc.versions[tags.latest];
  if (!meta || !meta.dist) return { skip: 'no dist' };
  const label = name.replace('/', '__');
  const a = await analyzeVersion(meta, work, label);
  const v = verdict(name, a);
  if (!v) return { skip: 'not an extension' };
  const result = {
    name,
    version: tags.latest,
    published: (doc.time && doc.time[tags.latest]) || null,
    deprecated: meta.deprecated ? true : undefined,
    repository: repoUrl(meta.repository),
    ...peerInfo(meta, target),
    verdict: v,
    api: a.api,
    extNames: a.names,
    v2Hooks: a.v2Hooks,
    v4Hooks: a.v4Hooks,
    unknownHooks: unknownHooks(a.v4Hooks, known),
    errors: a.errors,
    warnings: a.warnings,
    rules: a.rules,
  };
  if (CORE_REPLACEMENT[name]) result.core = CORE_REPLACEMENT[name];
  const pv = previewTag(tags);
  if (pv && doc.versions[pv.version] && doc.versions[pv.version].dist) {
    try {
      const b = await analyzeVersion(doc.versions[pv.version], work, label + '__pre');
      result.preview = { tag: pv.tag, version: pv.version, api: b.api, verdict: verdict(name, b) };
    } catch { /* preview is optional */ }
  }
  return { result };
}

// Keep only public https repository URLs (no git+ssh, no user data).
function repoUrl(repo) {
  const u = typeof repo === 'string' ? repo : repo && repo.url;
  if (!u) return null;
  let s = String(u).replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@github\.com\//, 'https://github.com/').replace(/^git@github\.com:/, 'https://github.com/');
  if (/^github:/.test(s)) s = 'https://github.com/' + s.slice(7);
  else if (/^[\w.-]+\/[\w.-]+$/.test(s)) s = 'https://github.com/' + s;
  return /^https:\/\/[^\s@]+$/.test(s) ? s : null;
}

function summarize(exts) {
  const s = { extensions: exts.length, weekly: 0, byVerdict: {} };
  for (const e of exts) {
    s.weekly += e.weekly;
    const v = s.byVerdict[e.verdict] || (s.byVerdict[e.verdict] = { count: 0, weekly: 0 });
    v.count++;
    v.weekly += e.weekly;
  }
  return s;
}

function parseArgs(argv) {
  const o = { max: 300, out: 'data/extensions.json' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--max') o.max = Number(argv[++i]);
    else if (argv[i] === '--out') o.out = argv[++i];
  }
  return o;
}

// Hooks htmx 4 really fires, read from the htmx.org tarball of the target version.
async function knownHooks(target, work) {
  const meta = await getJson(`${REGISTRY}/htmx.org/${target}`);
  const root = extract(await getBuffer(meta.dist.tarball), path.join(work, 'htmx.org'));
  const dist = path.join(root, 'dist');
  const files = [path.join(dist, 'htmx.js')];
  const extDir = path.join(dist, 'ext');
  if (fs.existsSync(extDir)) {
    for (const f of fs.readdirSync(extDir)) {
      if (/\.js$/.test(f) && !/\.min\.js$/.test(f) && !/2-compat/.test(f)) files.push(path.join(extDir, f));
    }
  }
  const set = hooksFromSource(files.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8')));
  fs.rmSync(path.join(work, 'htmx.org'), { recursive: true, force: true });
  return set;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const htmx = await getJson(`${REGISTRY}/htmx.org`, { accept: 'application/vnd.npm.install-v1+json' });
  const t = htmx['dist-tags'];
  const target = [t.latest, t.next].filter(Boolean).sort((a, b) => cmp(parseVersion(b), parseVersion(a)))[0];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'htmx4-index-'));
  const known = await knownHooks(target, work);
  const list = await candidates();
  console.error(`candidates: ${list.length}, target htmx ${target}`);
  const exts = [];
  const skipped = {};
  for (const c of list) {
    if (exts.length >= o.max) break;
    let r;
    try { r = await scanFromNpm(c.name, work, target, known); } catch (e) { r = { skip: 'error: ' + e.message.slice(0, 80) }; }
    if (r.skip) { skipped[r.skip] = (skipped[r.skip] || 0) + 1; continue; }
    exts.push({ weekly: c.weekly, ...r.result });
    if (exts.length % 25 === 0) console.error(`scanned ${exts.length}`);
    await sleep(250);
  }
  fs.rmSync(work, { recursive: true, force: true });
  const out = {
    generated: new Date().toISOString(),
    target,
    htmxLatest: t.latest,
    knownHooks: [...known].sort(),
    source: 'npm search (htmx-ext, keywords htmx / htmx-extension / htmx-ext, "htmx extension"), packages that call defineExtension or registerExtension, sorted by weekly downloads; latest version, plus the newest pre-release if it is ahead',
    summary: summarize(exts),
    skipped,
    extensions: exts,
  };
  fs.mkdirSync(path.dirname(o.out), { recursive: true });
  fs.writeFileSync(o.out, JSON.stringify(out, null, 1) + '\n');
  console.error(JSON.stringify(out.summary), JSON.stringify(skipped));
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });

module.exports = { looksLikeHtmx, previewTag, repoUrl, summarize, parseArgs, extract };

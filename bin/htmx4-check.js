#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { scanPaths } = require('../src/scan');
const R = require('../src/rules');

const HELP = `htmx4-check: find what breaks when you move from htmx 2 to htmx 4.

Usage: htmx4-check [paths...] [options]

Options:
  --format <fmt>               text (default), json, github (workflow annotations),
                               sarif (code scanning) or markdown (PR comment / job summary)
  --compat                     You load the htmx-2-compat extension: findings it covers become info
  --strict                     Exit with 1 on warnings too (default: only on errors)
  --exclude <substring>        Skip paths containing this text (repeatable)
  --rule <id>                   Only report this rule (repeatable)
  --skip-rule <id>              Suppress this rule (repeatable)
  --quiet                      Hide info findings
  -h, --help                   Show this help

Silence a line with a comment containing "htmx4-check-ignore", the next line with
"htmx4-check-ignore-next-line", or a whole file with "htmx4-check-disable-file".
Guide: ${R.GUIDE}`;

function readConfig() {
  let text;
  try {
    text = fs.readFileSync('.htmx4-check.json', 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const config = JSON.parse(text);
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('expected an object');
  }
  if ('exclude' in config && (!Array.isArray(config.exclude) || config.exclude.some((entry) => typeof entry !== 'string'))) {
    throw new Error('exclude must be an array of strings');
  }
  for (const option of ['compat', 'strict', 'quiet']) {
    if (option in config && typeof config[option] !== 'boolean') {
      throw new Error(`${option} must be a boolean`);
    }
  }
  return config;
}

function parseArgs(argv) {
  const o = { paths: [], format: 'text', compat: false, strict: false, exclude: [], rules: [], skipRules: [], quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--format') o.format = argv[++i];
    else if (a.startsWith('--format=')) o.format = a.slice(9);
    else if (a === '--compat') o.compat = true;
    else if (a === '--strict') o.strict = true;
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--exclude') o.exclude.push(argv[++i]);
    else if (a.startsWith('--exclude=')) o.exclude.push(a.slice(10));
    else if (a === '--rule' || a.startsWith('--rule=') || a === '--skip-rule' || a.startsWith('--skip-rule=')) {
      const equals = a.indexOf('=');
      const option = equals === -1 ? a : a.slice(0, equals);
      const id = equals === -1 ? argv[++i] : a.slice(equals + 1);
      if (!id || id.startsWith('-')) throw new Error(`${option} requires a rule ID`);
      (option === '--rule' ? o.rules : o.skipRules).push(id);
    }
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`);
    else o.paths.push(a);
  }
  if (!['text', 'json', 'github', 'sarif', 'markdown'].includes(o.format)) throw new Error(`Unknown format ${o.format}`);
  if (!o.paths.length) o.paths.push('.');
  return o;
}

const ORDER = { error: 0, warning: 1, info: 2 };
const pkg = require('../package.json');

// SARIF 2.1.0 for GitHub code scanning (upload with github/codeql-action/upload-sarif).
function sarif(findings, rel) {
  const level = { error: 'error', warning: 'warning', info: 'note' };
  const rules = new Map();
  for (const f of findings) if (!rules.has(f.id)) rules.set(f.id, { id: f.id, shortDescription: { text: f.message.slice(0, 120) }, helpUri: R.GUIDE });
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'htmx4-check', version: pkg.version, informationUri: 'https://github.com/jesusborobia3/htmx4-check', rules: [...rules.values()] } },
      results: findings.map((f) => ({
        ruleId: f.id,
        level: level[f.severity],
        message: { text: f.message },
        locations: [{ physicalLocation: { artifactLocation: { uri: rel(f.file).split(path.sep).join('/') }, region: { startLine: f.line, startColumn: f.col } } }],
      })),
    }],
  };
}

function mdCell(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function markdown(findings, files, count, rel, o) {
  const out = ['## htmx4-check', '', `${files} files scanned: **${count.error} errors**, ${count.warning} warnings, ${count.info} info.`, ''];
  if (findings.length) {
    out.push('| File | Line | Severity | Rule | Message |', '|---|---|---|---|---|');
    const sorted = [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
    for (const f of sorted) out.push(`| \`${mdCell(rel(f.file))}\` | ${f.line} | ${f.severity} | \`${mdCell(f.id)}\` | ${mdCell(f.message)} |`);
    out.push('', '<details><summary>Also check by hand</summary>', '');
    for (const b of R.BEHAVIOUR) out.push(`- ${b}`);
    out.push('', '</details>');
    if (!o.compat && findings.some((f) => f.compat)) out.push('', 'Tip: the official htmx-2-compat extension restores old event names, hx-ext and implicit inheritance; run with `--compat` if you load it.');
  }
  out.push('', `Guide: ${R.GUIDE}`);
  return out.join('\n');
}

function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.error(e.message); console.error(HELP); return 2; }
  if (o.help) { console.log(HELP); return 0; }
  let config;
  try { config = readConfig(); } catch (e) { console.error(`htmx4-check: .htmx4-check.json: ${e.message}`); return 2; }
  if (!o.exclude.length) o.exclude = config.exclude ?? [];
  for (const option of ['compat', 'strict', 'quiet']) {
    o[option] ||= config[option] ?? false;
  }
  let res;
  try { res = scanPaths(o.paths, { exclude: o.exclude, rules: o.rules, skipRules: o.skipRules }); } catch (e) { console.error(`htmx4-check: ${e.message}`); return 2; }
  let findings = res.findings.map((f) => (o.compat && f.compat ? { ...f, severity: 'info', message: f.message + ' (covered by htmx-2-compat)' } : f));
  if (o.quiet) findings = findings.filter((f) => f.severity !== 'info');
  const count = { error: 0, warning: 0, info: 0 };
  for (const f of findings) count[f.severity]++;
  const rel = (f) => path.relative(process.cwd(), f) || f;

  if (o.format === 'sarif') {
    console.log(JSON.stringify(sarif(findings, rel), null, 2));
  } else if (o.format === 'markdown') {
    console.log(markdown(findings, res.files, count, rel, o));
  } else if (o.format === 'json') {
    console.log(JSON.stringify({ guide: R.GUIDE, files: res.files, count, findings: findings.map((f) => ({ ...f, file: rel(f.file) })), behaviour: R.BEHAVIOUR }, null, 2));
  } else if (o.format === 'github') {
    const lvl = { error: 'error', warning: 'warning', info: 'notice' };
    const clean = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    for (const f of findings) {
      console.log(`::${lvl[f.severity]} file=${rel(f.file)},line=${f.line},col=${f.col},title=htmx 4 (${f.id})::${clean(f.message)}`);
    }
    console.log(`htmx4-check: ${res.files} files, ${count.error} errors, ${count.warning} warnings, ${count.info} info. Guide: ${R.GUIDE}`);
  } else {
    const byFile = new Map();
    for (const f of findings) {
      if (!byFile.has(f.file)) byFile.set(f.file, []);
      byFile.get(f.file).push(f);
    }
    for (const [file, list] of byFile) {
      console.log(rel(file));
      list.sort((a, b) => a.line - b.line || ORDER[a.severity] - ORDER[b.severity]);
      for (const f of list) console.log(`  ${f.line}:${f.col}  ${f.severity.padEnd(7)}  ${f.message}  [${f.id}]`);
      console.log('');
    }
    console.log(`${res.files} files scanned: ${count.error} errors, ${count.warning} warnings, ${count.info} info.`);
    if (findings.length) {
      console.log('\nAlso check by hand (these cannot be found line by line):');
      for (const b of R.BEHAVIOUR) console.log(`  - ${b}`);
      console.log(`\nGuide: ${R.GUIDE}`);
      if (!o.compat && findings.some((f) => f.compat)) {
        console.log('Tip: the official htmx-2-compat extension restores old event names, hx-ext and implicit inheritance; run with --compat if you load it.');
      }
    }
  }
  if (count.error || (o.strict && count.warning)) return 1;
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main, parseArgs, sarif, markdown, mdCell };

#!/usr/bin/env node
'use strict';
const path = require('path');
const { scanPaths } = require('../src/scan');
const R = require('../src/rules');

const HELP = `htmx4-check: find what breaks when you move from htmx 2 to htmx 4.

Usage: htmx4-check [paths...] [options]

Options:
  --format <text|json|github>  Output format (default: text; github = workflow annotations)
  --compat                     You load the htmx-2-compat extension: findings it covers become info
  --strict                     Exit with 1 on warnings too (default: only on errors)
  --exclude <substring>        Skip paths containing this text (repeatable)
  --quiet                      Hide info findings
  -h, --help                   Show this help

Silence a line with a comment containing "htmx4-check-ignore", the next line with
"htmx4-check-ignore-next-line", or a whole file with "htmx4-check-disable-file".
Guide: ${R.GUIDE}`;

function parseArgs(argv) {
  const o = { paths: [], format: 'text', compat: false, strict: false, exclude: [], quiet: false };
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
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}`);
    else o.paths.push(a);
  }
  if (!['text', 'json', 'github'].includes(o.format)) throw new Error(`Unknown format ${o.format}`);
  if (!o.paths.length) o.paths.push('.');
  return o;
}

const ORDER = { error: 0, warning: 1, info: 2 };

function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { console.error(e.message); console.error(HELP); return 2; }
  if (o.help) { console.log(HELP); return 0; }
  let res;
  try { res = scanPaths(o.paths, { exclude: o.exclude }); } catch (e) { console.error(`htmx4-check: ${e.message}`); return 2; }
  let findings = res.findings.map((f) => (o.compat && f.compat ? { ...f, severity: 'info', message: f.message + ' (covered by htmx-2-compat)' } : f));
  if (o.quiet) findings = findings.filter((f) => f.severity !== 'info');
  const count = { error: 0, warning: 0, info: 0 };
  for (const f of findings) count[f.severity]++;
  const rel = (f) => path.relative(process.cwd(), f) || f;

  if (o.format === 'json') {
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
module.exports = { main, parseArgs };

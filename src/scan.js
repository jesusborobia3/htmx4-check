'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./rules');
const { indexUrl } = require('./anchor');

const EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.jinja', '.jinja2', '.j2', '.njk', '.nunjucks', '.hbs', '.handlebars',
  '.mustache', '.liquid', '.twig', '.erb', '.haml', '.slim', '.ejs', '.pug', '.jade', '.php',
  '.cshtml', '.razor', '.vbhtml', '.templ', '.go', '.gohtml', '.tmpl', '.tpl', '.gotmpl', '.py',
  '.rb', '.ex', '.exs', '.heex', '.eex', '.leex', '.java', '.jte', '.kt', '.kts', '.cs', '.fs',
  '.rs', '.clj', '.cljs', '.cljc', '.scala', '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx',
  '.tsx', '.vue', '.svelte', '.astro', '.marko', '.cfm', '.lua', '.nim', '.zig', '.swift', '.dart',
  '.ml', '.hs', '.jl', '.r', '.pl', '.cr', '.v', '.gleam', '.mdx',
]);
const SPECIAL_FILES = new Set(['package.json']);
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'vendor', 'venv', '.venv', 'env',
  '__pycache__', 'target', '.next', '.nuxt', '.svelte-kit', 'coverage', 'bower_components',
  '.tox', '.mypy_cache', '.pytest_cache', 'site-packages', '_build', 'deps', '.cache',
]);
// The htmx library itself (and other vendored copies) must not be scanned.
// Also catches versioned copies (htmx-1.8.0.js, _hyperscript-0.9.7.js) and the official
// htmx-2-compat extension, which necessarily contains every old name.
const SKIP_FILE = /(^|[\\/])(htmx|_?hyperscript)(-v?\d[\w.-]*)?(\.esm|\.amd|\.cjs|\.module)?(\.min)?\.(js|mjs|cjs)$|2-compat[\w.-]*\.js$|\.min\.(js|css)$|\.map$/i;
const MAX_BYTES = 1024 * 1024;
const IGNORE_LINE = 'htmx4-check-ignore';
const IGNORE_NEXT = 'htmx4-check-ignore-next-line';
const IGNORE_FILE = 'htmx4-check-disable-file';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "hx-disabled-elt" also matches the hx_disabled_elt keyword form used by FastHTML, htpy, etc.
const attrPattern = (name) => esc(name).replace(/-/g, '[-_]');
const kebab = (camel) => camel.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

function buildLineRules() {
  const rules = [];
  for (const a of R.ATTRIBUTES) {
    rules.push({
      id: 'attr/' + a.name, kind: 'attribute', severity: a.severity, compat: !!a.compat,
      re: new RegExp(`(?<![\\w-])(?:data-)?${attrPattern(a.name)}(?![\\w-])`, 'g'),
      message: a.msg,
      // "hx-request" is also the HX-Request header that servers read in lower case.
      skipLine: a.name === 'hx-request' ? /header|HTTP_|META/i : null,
    });
  }
  for (const [old, neu] of Object.entries(R.EVENTS)) {
    const k = kebab(old);
    const forms = new Set([`htmx:${old}`, `htmx:${k}`]);
    const alts = [...forms].map((f) => esc(f) + '(?![\\w:-])');
    // hx-on shorthands from htmx 2: hx-on::after-swap, hx-on--after-swap, hx-on:htmx:after-swap
    const kd = esc(k.replace(/:/g, '-'));
    alts.push(`hx-on::${esc(k)}(?![\\w:-])`, `hx-on--${kd}(?![\\w:-])`, `hx-on:htmx:${esc(k)}(?![\\w:-])`);
    rules.push({
      id: 'event/' + old, kind: 'event', severity: neu ? 'error' : 'warning', compat: true,
      re: new RegExp(`(?<![\\w-])(?:data-)?(?:${alts.join('|')})`, 'g'),
      message: neu
        ? `The htmx 2 event htmx:${old} is now ${neu}.`
        : `The htmx 2 event htmx:${old} was removed in htmx 4${old.startsWith('validation') ? ' (use native form validation)' : ' (htmx uses fetch() now)'}.`,
    });
  }
  for (const [key, c] of Object.entries(R.CONFIG)) {
    rules.push({
      id: 'config/' + key, kind: 'config', severity: c.severity,
      re: new RegExp(`htmx\\.config\\.${esc(key)}(?![\\w$])`, 'g'),
      message: c.to ? `htmx.config.${key} is now ${c.to}.` : `htmx.config.${key} was removed in htmx 4.`,
    });
  }
  for (const [key, msg] of Object.entries(R.CONFIG_DEFAULTS)) {
    rules.push({
      id: 'config-default/' + key, kind: 'config', severity: 'info',
      re: new RegExp(`htmx\\.config\\.${esc(key)}(?![\\w$])`, 'g'), message: msg,
    });
  }
  for (const [fn, c] of Object.entries(R.JS_API)) {
    rules.push({
      id: 'api/' + fn, kind: 'api', severity: c.severity,
      re: new RegExp(`(?<![\\w$.])htmx\\.${esc(fn)}(?![\\w$])`, 'g'),
      message: c.to ? `htmx.${fn} was removed or renamed. Use ${c.to}.` : `htmx.${fn} was removed in htmx 4.`,
    });
  }
  for (const [h, c] of Object.entries(R.HEADERS)) {
    const env = 'HTTP_' + h.toUpperCase().replace(/-/g, '_');
    rules.push({
      id: 'header/' + h, kind: 'header', severity: c.severity,
      re: new RegExp(`(?<![\\w-])(?:${esc(h)}|${esc(env)})(?![\\w-])`, c.ci === false ? 'g' : 'gi'), message: c.msg,
    });
  }
  // Reading the old HX-Trigger request header on the server (not setting the response header).
  rules.push({
    id: 'header/HX-Trigger-request', kind: 'header', severity: 'info',
    re: /(?:(?:get|header|getHeader|Get|Header|GetHeader|headers?\.get)\s*\(\s*["']HX-Trigger["']|\[\s*["']HX-Trigger["']\s*\](?!\s*=[^=])|HTTP_HX_TRIGGER(?![\w])|\.htmx\.trigger(?![\w]))/gi,
    message: 'If this reads the HX-Trigger request header: htmx 4 sends HX-Source (format tagName#id) instead.',
  });
  rules.push({
    id: 'header/trigger_name-django-htmx', kind: 'header', severity: 'warning',
    re: /\.htmx\.trigger_name(?![\w])/g,
    message: 'request.htmx.trigger_name reads HX-Trigger-Name, which htmx 4 no longer sends. Use HX-Source.',
  });
  // htmx loaded from a CDN with an old major (unpkg, jsdelivr, cdnjs...)
  rules.push({
    id: 'cdn/htmx.org', kind: 'package', severity: 'info',
    re: /(?<![\w-])htmx\.org@[0-3](?:\.[\w.-]*)?|cdnjs\.cloudflare\.com\/ajax\/libs\/htmx\/[0-3]\.[\w.-]*/g,
    message: 'This loads htmx 1 or 2 from a CDN. htmx 4 lives under htmx.org@4 (dist/htmx.min.js, extensions in dist/ext/).',
  });
  // htmx 2 extension packages (htmx-ext-sse, htmx-ext-ws, ...)
  rules.push({
    id: 'ext/package', kind: 'extension', severity: 'warning',
    re: /(?<![\w-])htmx-ext-[a-z0-9-]+(?:@[\w.^~-]+)?/g,
    message: 'htmx-ext-* packages are htmx 2 extensions. htmx 4 ships its extensions in htmx.org/dist/ext/ (SSE and WebSocket were rewritten); check the htmx 4 extension list.',
  });
  return rules;
}

const LINE_RULES = buildLineRules();
const V4_SIGNAL = /(?<![\w-])hx-ignore(?![\w-])|hx-[a-z-]+:inherited|htmx:(?:before|after|config|finally):|registerExtension|htmx\.org@4/;
// hx-disabled-elt does not exist in htmx 4, and a CDN tag for htmx 1/2 means the page runs htmx 2:
// in both cases hx-disable is the old attribute, whatever else the file contains.
const V2_SIGNAL = /(?<![\w-])(?:data-)?hx[-_]disabled[-_]elt(?![\w-])|htmx\.org@[12](?![\d])/;
const TAG_RE = /<([a-zA-Z][\w.:-]*)((?:[^<>"'{]|"[^"]*"|'[^']*'|\{[^{}]*\})*)\/?>/g;

function hasAttr(attrs, name) {
  return new RegExp(`(?:^|[\\s"'}])(?:data-)?${attrPattern(name)}(?=[\\s=>/:]|$)`).test(attrs);
}
function attrValue(attrs, name) {
  const m = new RegExp(`(?:^|[\\s"'}])(?:data-)?${attrPattern(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{["'\`]([^"'\`]*)["'\`]\\})`).exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

function lineOf(starts, offset) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
  }
  return lo;
}

function tagFindings(text, starts) {
  const out = [];
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(text))) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    if (!/hx[-_]/.test(attrs) && tag !== 'meta') continue;
    const at = (needle) => {
      const i = m[0].search(needle);
      const off = m.index + (i < 0 ? 0 : i);
      const ln = lineOf(starts, off);
      return { line: ln + 1, col: off - starts[ln] + 1 };
    };
    const isRequester = R.REQUEST_ATTRS.some((a) => hasAttr(attrs, a));
    // Implicit inheritance: an inheritable attribute on an element that makes no request itself.
    if (!isRequester) {
      for (const a of R.INHERITABLE) {
        if (!hasAttr(attrs, a)) continue;
        if (new RegExp(`${attrPattern(a)}:inherited`).test(attrs)) continue;
        if (a === 'hx-boost' && (tag === 'a' || tag === 'form')) continue;
        out.push({
          ...at(new RegExp(`(?<![\\w-])(?:data-)?${attrPattern(a)}`)), id: 'inherit/' + a, kind: 'inheritance',
          severity: 'warning', compat: true,
          message: `${a} on <${tag}> without a request attribute: htmx 2 passed it down to child elements, htmx 4 only does with ${a}:inherited (or htmx.config.implicitInheritance = true).`,
        });
      }
    }
    if (hasAttr(attrs, 'hx-delete') && !hasAttr(attrs, 'hx-include')) {
      out.push({
        ...at(/hx[-_]delete/), id: 'behaviour/hx-delete-form', kind: 'behaviour', severity: 'info',
        message: 'hx-delete no longer sends the inputs of the enclosing form. Add hx-include="closest form" if it relied on that.',
      });
    }
    const trig = attrValue(attrs, 'hx-trigger');
    if (trig != null) {
      if (/(^|[\s,])queue:/.test(trig)) {
        out.push({
          ...at(/hx[-_]trigger/), id: 'trigger/queue', kind: 'trigger', severity: 'error',
          message: 'The queue: modifier of hx-trigger was removed. Use hx-sync="this:queue all" (or first/last).',
        });
      }
      if (/\b(from|target):\(/.test(trig)) {
        out.push({
          ...at(/hx[-_]trigger/), id: 'trigger/selector-parens', kind: 'trigger', severity: 'error',
          message: "Selectors in from:/target: are no longer wrapped in parentheses. Use single quotes: from:'closest form'.",
        });
      }
    }
    if (tag === 'meta' && /name\s*=\s*["']htmx-config["']/.test(attrs)) {
      const content = attrValue(attrs, 'content') || '';
      for (const [key, c] of Object.entries(R.CONFIG)) {
        if (new RegExp(`["']${esc(key)}["']\\s*:`).test(content)) {
          out.push({
            ...at(/content/), id: 'config/' + key, kind: 'config', severity: c.severity,
            message: c.to ? `The htmx-config key ${key} is now ${c.to}.` : `The htmx-config key ${key} was removed in htmx 4.`,
          });
        }
      }
    }
  }
  return out;
}

// hx-trigger / htmx-config can appear inside tags; tags are only parsed where markup is likely.
const MARKUP_EXT = /\.(html?|xhtml|jinja2?|j2|njk|nunjucks|hbs|handlebars|mustache|liquid|twig|erb|ejs|php|cshtml|razor|vbhtml|templ|gohtml|tmpl|tpl|gotmpl|heex|eex|leex|jte|jsx|tsx|vue|svelte|astro|marko|cfm|mdx)$/i;

function packageJsonFindings(text, starts) {
  const out = [];
  const re = /"htmx\.org"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(text))) {
    const range = m[1];
    const majors = (range.match(/\d+/) || ['?'])[0];
    if (majors !== '4') {
      const ln = lineOf(starts, m.index);
      out.push({
        line: ln + 1, col: m.index - starts[ln] + 1, id: 'package/htmx.org', kind: 'package', severity: 'info',
        message: `htmx.org is pinned to "${range}". htmx 4 is published under the "next" dist-tag (npm i htmx.org@next).`,
      });
    }
  }
  return out;
}

function scanText(text, file = '<text>') {
  if (text.includes(IGNORE_FILE)) return [];
  const lines = text.split(/\r?\n/);
  const starts = [];
  { let o = 0; const parts = text.split('\n'); for (const p of parts) { starts.push(o); o += p.length + 1; } }
  let findings = [];
  lines.forEach((line, i) => {
    for (const r of LINE_RULES) {
      if (r.skipLine && r.skipLine.test(line)) continue;
      r.re.lastIndex = 0;
      let m;
      while ((m = r.re.exec(line))) {
        findings.push({ line: i + 1, col: m.index + 1, id: r.id, kind: r.kind, severity: r.severity, compat: !!r.compat, message: r.message, match: m[0] });
        if (!r.re.global) break;
      }
    }
  });
  // A file that already uses htmx 4 syntax: hx-disable may be the new htmx 4 attribute.
  if (V4_SIGNAL.test(text) && !V2_SIGNAL.test(text)) {
    findings = findings.map((f) => (f.id === 'attr/hx-disable'
      ? { ...f, severity: 'warning', message: 'hx-disable: this file already uses htmx 4 syntax, so this may be the new hx-disable (old hx-disabled-elt). If it is htmx 2 code, rename it to hx-ignore.' }
      : f));
  }
  const base = path.basename(file);
  if (MARKUP_EXT.test(file) || file === '<text>') findings.push(...tagFindings(text, starts));
  if (base === 'package.json') findings = findings.filter((f) => f.kind === 'extension').concat(packageJsonFindings(text, starts));
  // ignore comments
  findings = findings.filter((f) => {
    const cur = lines[f.line - 1] || '';
    const prev = lines[f.line - 2] || '';
    return !(cur.includes(IGNORE_LINE) && !cur.includes(IGNORE_NEXT)) && !prev.includes(IGNORE_NEXT);
  });
  // de-duplicate (same rule on the same line and column)
  const seen = new Set();
  findings = findings.filter((f) => {
    const k = `${f.line}:${f.col}:${f.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Point each htmx-ext-* package at its row in the extension index.
  findings = findings.map((f) => (f.id === 'ext/package' && f.match
    ? { ...f, message: `${f.message} Status of ${f.match.replace(/@.*$/, '')}: ${indexUrl(f.match.replace(/@.*$/, ''))}` }
    : f));
  findings.sort((a, b) => a.line - b.line || a.col - b.col);
  return findings.map((f) => ({ file, ...f }));
}

function gitignoreRules(root) {
  let text;
  try { text = fs.readFileSync(path.join(root, '.gitignore'), 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    let pattern = line.trimEnd();
    if (!pattern || pattern.startsWith('#')) continue;
    const negated = pattern.startsWith('!');
    if (negated) pattern = pattern.slice(1);
    if (pattern.startsWith('\\#') || pattern.startsWith('\\!')) pattern = pattern.slice(1);
    const directory = pattern.endsWith('/');
    if (directory) pattern = pattern.slice(0, -1);
    if (!pattern) continue;
    const anchored = pattern.includes('/');
    if (pattern.startsWith('/')) pattern = pattern.slice(1);

    const parts = pattern.split(/(\*\*\/|\*\*|\*|\?)/);
    const glob = parts.map((part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      if (part === '?') return '[^/]';
      return esc(part);
    }).join('');
    const regex = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${glob}$`);
    rules.push({ regex, directory, negated });
  }
  return rules.reverse();
}

function* walk(root, opts = {}) {
  const stat = fs.statSync(root);
  if (stat.isFile()) { yield root; return; }

  const rules = gitignoreRules(root);
  function* walkDirectory(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if ((opts.exclude || []).some((x) => p.includes(x))) continue;
      const relative = path.relative(root, p).split(path.sep).join('/');
      const rule = rules.find(({ regex, directory }) => (!directory || e.isDirectory()) && regex.test(relative));
      if (rule && !rule.negated) continue;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) yield* walkDirectory(p);
      } else if (e.isFile() && !SKIP_FILE.test(p)) {
        const ext = path.extname(e.name).toLowerCase();
        if (EXTENSIONS.has(ext) || SPECIAL_FILES.has(e.name) || e.name.endsWith('.blade.php')) yield p;
      }
    }
  }
  yield* walkDirectory(root);
}

function scanPaths(paths, opts = {}) {
  const all = [];
  const rules = new Set(opts.rules);
  const skipRules = new Set(opts.skipRules);
  let files = 0;
  for (const root of paths) {
    for (const file of walk(root, opts)) {
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      if (st.size > MAX_BYTES) continue;
      const text = fs.readFileSync(file, 'utf8');
      files++;
      const findings = scanText(text, file);
      all.push(...findings.filter(({ id }) => (!rules.size || rules.has(id)) && !skipRules.has(id)));
    }
  }
  return { files, findings: all };
}

module.exports = { scanText, scanPaths, walk, LINE_RULES, kebab };

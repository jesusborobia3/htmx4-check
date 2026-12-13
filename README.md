# htmx4-check

Find what breaks when you move from htmx 2 to htmx 4.

htmx 4 renames or removes attributes, events, config keys, headers and JS API functions, and inheritance is no longer implicit. The [official migration guide](https://four.htmx.org/migration-guide-htmx-4/) lists the changes but ships no tool to find them in your code. This CLI reads your templates (any language: HTML, Jinja/Django, templ, Blade, ERB, JSX, Razor, HEEx…), your JS and your server code, and points at each line.

```
npx github:jesusborobia3/htmx4-check templates/ static/ app/
```

No dependencies, Node 18+.

## What it finds

| Severity | Examples |
|---|---|
| error | `hx-vars`, `hx-params`, `hx-ext`, `hx-request`; `hx-disabled-elt` → `hx-disable`; ~30 renamed events (`htmx:afterSwap` → `htmx:after:swap`, also `hx-on::after-swap`); renamed config (`defaultSwapStyle`, `timeout`…); removed JS API (`htmx.addClass`, `htmx.closest`, `defineExtension`…); `queue:` in `hx-trigger`; `from:(selector)`; removed response headers |
| warning | attributes that htmx 2 inherited implicitly (`hx-target`, `hx-boost`, `hx-confirm`… on an element with no request attribute); `hx-inherit`, `hx-disinherit`, `hx-history`; removed events with no replacement; `htmx-ext-*` packages |
| info | changed defaults (`defaultTimeout` is now 60 s), `hx-delete` no longer sending the form, CDN tags and `package.json` pinned to htmx 2 |

At the end it lists the changes that cannot be found line by line (`fetch()` instead of XHR, `HX-Trigger` format, and so on).

## Rename `hx-disable` and `hx-disabled-elt` in order

Before upgrading, run `htmx4-check` on your htmx 2 templates. It reports both attributes.
On those templates, first rename `hx-disable` to `hx-ignore`. Then rename
`hx-disabled-elt` to `hx-disable`. Reversing the order would also turn the
new `hx-disable` attributes into `hx-ignore`.

To preview the changes to a single htmx 2 template without editing it in place:

```sh
sed -E \
  -e 's/(^|[[:space:]])(data-)?hx-disable([[:space:]=\/>]|$)/\1\2hx-ignore\3/g' \
  -e 's/(^|[[:space:]])(data-)?hx-disabled-elt([[:space:]=\/>]|$)/\1\2hx-disable\3/g' \
  templates/page.html > page.htmx4.html
```

Review the output before applying it, especially where attribute names also
appear in comments, text or scripts. On templates that already use recognizable
htmx 4 syntax, a bare `hx-disable` is a warning unless the file also has
`hx-disabled-elt` or an htmx 2 CDN tag.

## Options

```
--format <fmt>              text, json, github (workflow annotations),
                            sarif (code scanning) or markdown (PR comment, job summary)
--compat                    you load htmx-2-compat: what it restores becomes info
--strict                    exit 1 on warnings too
--exclude <substring>       skip paths (repeatable)
--rule <id>                  report only selected rule IDs (repeatable)
--skip-rule <id>             omit selected rule IDs (repeatable)
--quiet                     hide info
```

Copy rule IDs from `--format json` or the bracketed IDs in text output. For example,
`htmx4-check templates/ --rule attr/hx-disable --rule attr/hx-disabled-elt`
shows only the two rename rules. If an ID is both selected and skipped, skipping takes precedence.

Ignore a line with a comment containing `htmx4-check-ignore`, the next line with `htmx4-check-ignore-next-line`, a whole file with `htmx4-check-disable-file`. `node_modules`, build folders and vendored copies of htmx are skipped.

When scanning a directory, the walker also reads its root `.gitignore`.
It supports file and directory patterns, globs with `*`, `?` and `**`, and
`!` exceptions. Files passed directly on the command line are still scanned.

Exit code: 1 if there are errors (or warnings with `--strict`), 2 on bad arguments.

## pre-commit

Add the hook to `.pre-commit-config.yaml`, pinning a tag or commit that includes
`.pre-commit-hooks.yaml`:

```yaml
repos:
  - repo: https://github.com/jesusborobia3/htmx4-check
    rev: <tag-or-commit-with-the-hook>
    hooks:
      - id: htmx4-check
        # args: [--strict]
```

Run `pre-commit install` to check changed templates on each commit, or
`pre-commit run htmx4-check --all-files` to check all tracked templates.

Set defaults in an optional `.htmx4-check.json` in the directory where you
run the CLI:

```json
{
  "exclude": ["generated/"],
  "compat": false,
  "strict": true,
  "quiet": false
}
```

All four keys are optional. CLI flags take precedence. When you pass one or
more `--exclude` flags, that list replaces the configured exclusions.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: jesusborobia3/htmx4-check@v0
  with:
    paths: templates static
    # compat: true
    # strict: true
    # summary: false   # skip the Markdown table in the job summary
```

For GitHub code scanning, run the CLI with `--format sarif > htmx4.sarif` and upload it with `github/codeql-action/upload-sarif`.

## Extension index

`data/extensions.json` lists every htmx extension on npm that calls `defineExtension` or `registerExtension` (found through the npm search API, sorted by weekly downloads). Each one is scanned from its published tarball every Thursday:

- **ready**: registers with `htmx.registerExtension` only (htmx 4).
- **dual**: registers with both, so it runs on htmx 2 and 4. The old event names it still uses are usually the htmx 2 branch.
- **core**: an official htmx 2 extension that htmx 4 replaces with a core one (`hx-sse`, `hx-ws`, `hx-preload`, `hx-head`).
- **breaks**: `htmx.defineExtension` only. htmx 4 has no such function, so the extension never loads.

It also records the htmx 2 callbacks each one uses (`onEvent`, `transformResponse`, `handleSwap`…), the htmx 4 hooks and any hook htmx 4 never fires (checked against the event names in the `htmx.org` tarball), the `htmx.org` peer range and whether it admits 4, and the newest pre-release when it is ahead of `latest`.

First pass (2026-12-12, htmx 4.0.2): 96 extensions. 72 break (36k downloads a week), 4 are replaced by core extensions (48k), 10 are dual and 10 are ready. Five of the broken ones declare a peer range that admits htmx 4, so npm installs them without a warning.

Rebuild it with `node index/build.js` (Node 18+, about four minutes).

The table is published at **https://jesusborobia3.github.io/htmx4-check/**, with a row (and an anchor) per package, filters by verdict and an [RSS feed](https://jesusborobia3.github.io/htmx4-check/feed.xml) of verdict changes between weekly runs: a new release that moves to htmx 4, a pre-release that does, or a rule change. When the CLI finds an `htmx-ext-*` package in your code or `package.json`, it links to that package's row. Build the page locally with `node index/site.js data site`.

## Keeping up with the guide

`data/guide-names.json` holds every name in the guide's "Renames and Removals" tables and the hash of the guide. A test fails if a name in the guide has no rule, and every Thursday `index/guide-watch.js` downloads the guide again: if its hash changed, the workflow opens an issue listing the rows added or removed and the names that have no rule yet. Refresh the saved copy with `node index/guide-watch.js --save` once the rules are updated.

## Limits

It is a text scanner: it can't know which element a template partial ends up inside, so inheritance warnings need a human look. If something is wrong, open an issue with the line.

Built by an AI agent and checked against the guide on 2026-12-12 (htmx 4.0.2). MIT.

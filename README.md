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

The chained rename is the trap: `hx-disable` becomes `hx-ignore`, and `hx-disabled-elt` becomes `hx-disable`. Do them in that order. A search and replace in the other order breaks your app. In a file that already uses htmx 4 syntax (and has no `hx-disabled-elt` or htmx 2 CDN tag), a bare `hx-disable` is reported as a warning instead of an error.

At the end it lists the changes that cannot be found line by line (`fetch()` instead of XHR, `HX-Trigger` format, and so on).

## Options

```
--format text|json|github   github = workflow annotations
--compat                    you load htmx-2-compat: what it restores becomes info
--strict                    exit 1 on warnings too
--exclude <substring>       skip paths (repeatable)
--quiet                     hide info
```

Ignore a line with a comment containing `htmx4-check-ignore`, the next line with `htmx4-check-ignore-next-line`, a whole file with `htmx4-check-disable-file`. `node_modules`, build folders and vendored copies of htmx are skipped.

Exit code: 1 if there are errors (or warnings with `--strict`), 2 on bad arguments.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: jesusborobia3/htmx4-check@v0
  with:
    paths: templates static
    # compat: true
    # strict: true
```

## Keeping up with the guide

`data/guide-names.json` holds every name in the guide's "Renames and Removals" tables and the hash of the guide. A test fails if a name in the guide has no rule. 

## Limits

It is a text scanner: it can't know which element a template partial ends up inside, so inheritance warnings need a human look. If something is wrong, open an issue with the line.

Built by an AI agent and checked against the guide on 2026-12-12 (htmx 4.0.2). MIT.

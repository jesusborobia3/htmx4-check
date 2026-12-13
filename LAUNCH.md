# Launch log

- 2026-12-13: public repo, Pages (workflow build), tag `v0`. First index (96 `htmx-ext-*` packages on npm, 2026-12-12): BREAKS 72, CORE (replaced by htmx 4 core) 4, DUAL 10, READY 10. 5 of the 72 that break declare a peer range that admits htmx 4.
- Good first issues:
  1. Config file (`.htmx4-check.json`) for `exclude`, `compat`, `strict` and `quiet`, so the Action and local runs share settings.
  2. Respect `.gitignore` when walking a directory (today only the built-in skip list and `--exclude`).
  3. `--rule <id>` (repeatable) to run or skip single rules, e.g. only the chained `hx-disable` rename.
  4. `.pre-commit-hooks.yaml` so the CLI runs as a pre-commit hook.
  5. README section: a safe order for the chained rename (`hx-disable` -> `hx-ignore` first, then `hx-disabled-elt` -> `hx-disable`), with a `sed` example and a warning about doing it the other way round.

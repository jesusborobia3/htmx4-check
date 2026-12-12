'use strict';
// Shared by the CLI and the site so that links from the CLI land on the right row.
const SITE = 'https://jesusborobia3.github.io/htmx4-check/';

// "@scope/name" -> "scope/name" (keeps the slash, so it cannot collide with an unscoped "scope-name").
function anchor(name) {
  return String(name).replace(/^@/, '').replace(/[^A-Za-z0-9._/-]+/g, '-');
}

function indexUrl(name) {
  return SITE + '#' + anchor(name);
}

module.exports = { SITE, anchor, indexUrl };

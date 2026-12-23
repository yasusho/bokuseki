import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { I18N } from '../i18n.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const langs = Object.keys(I18N);
const baseLang = 'ja';
const baseKeys = new Set(Object.keys(I18N[baseLang]));

test('all languages in I18N share the exact same key set as ja', () => {
  assert.ok(langs.includes(baseLang));
  assert.ok(langs.length >= 2);

  const diffs = [];
  for (const lang of langs) {
    if (lang === baseLang) continue;
    const keys = new Set(Object.keys(I18N[lang]));
    const missing = [...baseKeys].filter((k) => !keys.has(k));
    const extra = [...keys].filter((k) => !baseKeys.has(k));
    if (missing.length || extra.length) {
      diffs.push({ lang, missing, extra });
    }
  }
  assert.deepEqual(diffs, [], `I18N key mismatch: ${JSON.stringify(diffs, null, 2)}`);
});

test('all data-i18n keys referenced in index.html exist in I18N.ja', () => {
  const matches = [...html.matchAll(/data-i18n(?:-title|-aria-label|-placeholder)?="([^"]+)"/g)];
  const missing = [...new Set(matches.map((m) => m[1]).filter((k) => !baseKeys.has(k)))];
  assert.deepEqual(missing, [], `Missing data-i18n keys in I18N.ja: ${missing.join(', ')}`);
});

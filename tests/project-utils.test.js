import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_PROJECT_LS_KEY,
  loadActiveProjectMeta,
  saveActiveProjectMeta,
  formatProjectDate,
  makeDefaultProjectTitle,
} from '../js/project-utils.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('loadActiveProjectMeta / saveActiveProjectMeta persist and clear metadata', () => {
  const storage = createMemoryStorage();
  assert.equal(loadActiveProjectMeta(storage), null);

  const saved = saveActiveProjectMeta('proj-1', '  テスト作品  ', storage);
  assert.deepEqual(saved, { id: 'proj-1', title: 'テスト作品' });
  assert.deepEqual(loadActiveProjectMeta(storage), { id: 'proj-1', title: 'テスト作品' });

  saveActiveProjectMeta(null, '', storage);
  assert.equal(storage.getItem(ACTIVE_PROJECT_LS_KEY), null);
  assert.equal(loadActiveProjectMeta(storage), null);
});

test('formatProjectDate handles valid and invalid timestamps', () => {
  assert.equal(formatProjectDate(NaN), '');
  assert.equal(formatProjectDate(null), '');
  assert.equal(formatProjectDate(1e20), '');
  assert.equal(formatProjectDate(8.64e15 + 1), '');
  const formatted = formatProjectDate(Date.UTC(2026, 0, 5, 3, 4));
  assert.match(formatted, /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
});

test('loadActiveProjectMeta / saveActiveProjectMeta tolerate throwing localStorage getter', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('SecurityError'); },
  });
  try {
    assert.equal(loadActiveProjectMeta(), null);
    assert.deepEqual(saveActiveProjectMeta('proj-x', ' title '), { id: 'proj-x', title: 'title' });
    assert.equal(saveActiveProjectMeta(null), null);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
    else delete globalThis.localStorage;
  }
});

test('makeDefaultProjectTitle uses translator fallback', () => {
  const ts = new Date(2026, 11, 23, 9, 5).getTime();
  assert.equal(makeDefaultProjectTitle(() => 'Untitled', ts), 'Untitled 12/23 09:05');
  assert.equal(makeDefaultProjectTitle(() => '', ts), '無題 12/23 09:05');
});

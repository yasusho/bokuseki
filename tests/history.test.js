import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistoryController } from '../js/history.js';

function makeController(maxHistory = 3) {
  const history = [];
  const redoStack = [];
  const released = [];
  const events = [];
  let seq = 0;

  const ctrl = createHistoryController({
    getHistory: () => history,
    getRedoStack: () => redoStack,
    getMaxHistory: () => maxHistory,
    releaseEntry: (e) => released.push(e),
    captureLayerSnapshot: () => ({ kind: 'layer', id: ++seq }),
    captureFullSnapshot: () => ({ kind: 'full', id: ++seq }),
    applyEntry: (entry) => ({ kind: 'inv', from: entry.id }),
    beforeRestore: () => events.push('beforeRestore'),
    onChange: (kind) => events.push(kind),
  });

  return { ctrl, history, redoStack, released, events };
}

test('pushHistory captures layer/full snapshots, enforces maxHistory, and clears redoStack', () => {
  const { ctrl, history, redoStack, released, events } = makeController(2);

  ctrl.pushHistory(false);
  ctrl.pushHistory(true);
  assert.equal(history.length, 2);
  assert.equal(history[0].kind, 'layer');
  assert.equal(history[1].kind, 'full');

  ctrl.pushHistory(false);
  assert.equal(history.length, 2);
  assert.deepEqual(released.map((e) => e.id), [1]);

  redoStack.push({ kind: 'stale', id: 99 });
  ctrl.pushHistory(false);
  assert.equal(redoStack.length, 0);
  assert.ok(released.some((e) => e.id === 99));
  assert.equal(events[events.length - 1], 'push');
});

test('undo and redo handle empty stacks and swap inverses properly', () => {
  const { ctrl, history, redoStack, events } = makeController(5);

  assert.equal(ctrl.undo(), false);
  assert.equal(ctrl.redo(), false);
  assert.deepEqual(events, ['beforeRestore', 'beforeRestore']);

  ctrl.pushHistory(false);
  events.length = 0;

  assert.equal(ctrl.undo(), true);
  assert.equal(history.length, 0);
  assert.equal(redoStack.length, 1);
  assert.equal(redoStack[0].from, 1);
  assert.deepEqual(events, ['beforeRestore', 'undo']);

  events.length = 0;
  assert.equal(ctrl.redo(), true);
  assert.equal(history.length, 1);
  assert.equal(redoStack.length, 0);
  assert.deepEqual(events, ['beforeRestore', 'redo']);
});

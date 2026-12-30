import test from 'node:test';
import assert from 'node:assert/strict';
import { isAutoLayerName, isLayerEmpty, createLayerDragReorder } from '../js/layers.js';

test('isAutoLayerName recognizes built-in and palette names but preserves custom names', () => {
  const colors = [{ name: '黒墨' }, { name: '朱墨' }];
  const defaults = [{ name: '青墨' }];

  assert.equal(isAutoLayerName('', colors, defaults), true);
  assert.equal(isAutoLayerName('墨層 1', colors, defaults), true);
  assert.equal(isAutoLayerName('レイヤー 2', colors, defaults), true);
  assert.equal(isAutoLayerName('紙層 3', colors, defaults), true);
  assert.equal(isAutoLayerName('自由色', colors, defaults), true);
  assert.equal(isAutoLayerName('自由色 2', colors, defaults), true);
  assert.equal(isAutoLayerName('黒墨', colors, defaults), true);
  assert.equal(isAutoLayerName('朱墨 2', colors, defaults), true);
  assert.equal(isAutoLayerName('青墨 3', colors, defaults), true);
  assert.equal(isAutoLayerName('タイトル用', colors, defaults), false);
});

test('isLayerEmpty distinguishes empty paint layers from inked, vector, or seal layers', () => {
  assert.equal(isLayerEmpty(null), false);
  assert.equal(isLayerEmpty({ isSeal: true, hasInk: false, vectorStrokes: [] }), false);
  assert.equal(isLayerEmpty({ isSeal: false, hasInk: true, vectorStrokes: [] }), false);
  assert.equal(isLayerEmpty({ isSeal: false, hasInk: false, vectorStrokes: [{}] }), false);
  assert.equal(isLayerEmpty({ isSeal: false, hasInk: false, vectorStrokes: [] }), true);
});

function createMockElement(layerId, rect = { top: 0, height: 40 }) {
  const classes = new Set();
  const el = {
    dataset: { layerId },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
      has: (c) => classes.has(c),
    },
    closest: () => el,
    getBoundingClientRect: () => rect,
    onpointerdown: null,
  };
  return el;
}

test('createLayerDragReorder handles click and midpoint drag reordering', () => {
  const listeners = new Map();
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;

  const layers = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  let targetHit = null;
  const calls = { history: 0, render: 0, composite: 0, autosave: 0, clicks: 0 };

  globalThis.window = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
  };
  globalThis.document = {
    elementFromPoint: () => targetHit,
  };

  try {
    const emit = (type, ev) => {
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
    };

    const bind = createLayerDragReorder({
      getLayers: () => layers,
      pushHistory: () => { calls.history++; },
      renderLayerList: () => { calls.render++; },
      compositeDisplay: () => { calls.composite++; },
      scheduleAutosave: () => { calls.autosave++; },
    });

    const elA = createMockElement('a');
    const elC = createMockElement('c', { top: 100, height: 40 });

    bind({
      elTarget: elA,
      layer: layers[0],
      hitSelector: '.layer',
      onClick: () => { calls.clicks++; },
    });

    // Click without dragging
    elA.onpointerdown({ button: 0, pointerType: 'mouse', clientX: 10, clientY: 10, target: elA });
    emit('pointerup', { type: 'pointerup' });
    assert.equal(calls.clicks, 1);
    assert.equal(calls.history, 0);

    // Drag layer 'a' onto top half of 'c' (dropAbove = true -> insert above 'c' -> end of array)
    targetHit = elC;
    elA.onpointerdown({ button: 0, pointerType: 'mouse', clientX: 10, clientY: 10, target: elA });
    emit('pointermove', { clientX: 10, clientY: 105 });
    emit('pointerup', { type: 'pointerup' });

    assert.deepEqual(layers.map((l) => l.id), ['b', 'c', 'a']);
    assert.equal(calls.history, 1);
    assert.equal(calls.render, 1);
    assert.equal(calls.composite, 1);
    assert.equal(calls.autosave, 1);
    assert.equal(elA.classList.has('dragging'), false);
    assert.equal(elC.classList.has('drag-over-top'), false);
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
  }
});

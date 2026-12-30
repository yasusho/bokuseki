import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RACK_SLOTS, isBrushMatchingSlot } from '../js/brush-rack.js';

const slotToState = (slot) => ({
  brushSize: slot.size,
  hairSoftness: slot.hair,
  tipLengthRatio: slot.tip,
  splitStrength: slot.split,
  sheenStrength: slot.sheen,
  inkCapacity: slot.inkCap,
  dryStrength: slot.dry,
  splatterStrength: slot.splatter,
  dunbiStrength: slot.dunbi,
});

test('isBrushMatchingSlot returns true when all preset parameters match', () => {
  const slot = DEFAULT_RACK_SLOTS[0];
  assert.equal(isBrushMatchingSlot(slotToState(slot), slot), true);
});

test('isBrushMatchingSlot tolerates tiny floating-point drift', () => {
  const slot = DEFAULT_RACK_SLOTS[0];
  const state = slotToState(slot);
  state.hairSoftness += 0.0004;
  state.dryStrength -= 0.0005;
  assert.equal(isBrushMatchingSlot(state, slot), true);
});

test('isBrushMatchingSlot returns false when any parameter diverges', () => {
  const slot = DEFAULT_RACK_SLOTS[0];
  const changes = [
    ['brushSize', slot.size + 1],
    ['hairSoftness', slot.hair + 0.05],
    ['tipLengthRatio', slot.tip + 0.05],
    ['splitStrength', slot.split + 0.05],
    ['sheenStrength', slot.sheen + 0.05],
    ['inkCapacity', slot.inkCap + 0.1],
    ['dryStrength', slot.dry + 0.05],
    ['splatterStrength', slot.splatter + 0.05],
    ['dunbiStrength', slot.dunbi + 0.05],
  ];
  for (const [key, val] of changes) {
    const state = slotToState(slot);
    state[key] = val;
    assert.equal(isBrushMatchingSlot(state, slot), false, `${key} change should diverge`);
  }
});

test('isBrushMatchingSlot returns false for missing inputs', () => {
  assert.equal(isBrushMatchingSlot(null, DEFAULT_RACK_SLOTS[0]), false);
  assert.equal(isBrushMatchingSlot(slotToState(DEFAULT_RACK_SLOTS[0]), null), false);
});

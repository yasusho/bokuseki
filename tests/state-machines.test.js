import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_SPECS, normalizeTool, transitionTool } from '../js/state-machines.js';

test('normalizeTool maps aliases and falls back to brush for unknown values', () => {
  assert.equal(normalizeTool('brush'), 'brush');
  assert.equal(normalizeTool('waterBrush'), 'waterBrush');
  assert.equal(normalizeTool('water'), 'waterBrush');
  assert.equal(normalizeTool('seal'), 'seal');
  assert.equal(normalizeTool('eraser'), 'eraser');
  assert.equal(normalizeTool('unknown'), 'brush');
  assert.equal(normalizeTool(null), 'brush');
});

test('transitionTool enters seal mode saving previous context and switching black/blue ink to vermilion', () => {
  const tr = transitionTool({
    tool: 'brush',
    activeLayerId: 'layer_1',
    activePaletteIdx: 0,
    layerIds: ['layer_1', 'layer_2'],
  }, 'seal');

  assert.equal(tr.tool, 'seal');
  assert.equal(tr.prevTool, 'brush');
  assert.equal(tr.changed, true);
  assert.equal(tr.spec, TOOL_SPECS.seal);
  assert.equal(tr.selectPaletteIdx, 2);
  assert.deepEqual(tr.preSeal, { tool: 'brush', layerId: 'layer_1', paletteIdx: 0 });
});

test('transitionTool exits seal mode restoring previous palette and valid layer only', () => {
  const tr = transitionTool({
    tool: 'seal',
    activeLayerId: 'layer_seal',
    activePaletteIdx: 2,
    preSealTool: 'brush',
    preSealLayerId: 'layer_1',
    preSealPaletteIdx: 1,
    layerIds: ['layer_1', 'layer_seal'],
  }, 'water');

  assert.equal(tr.tool, 'waterBrush');
  assert.equal(tr.spec, TOOL_SPECS.waterBrush);
  assert.equal(tr.selectPaletteIdx, 1);
  assert.equal(tr.restoreLayerId, 'layer_1');
  assert.deepEqual(tr.preSeal, { tool: null, layerId: null, paletteIdx: null });

  const trMissingLayer = transitionTool({
    tool: 'seal',
    preSealTool: 'brush',
    preSealLayerId: 'deleted_layer',
    preSealPaletteIdx: 0,
    layerIds: ['layer_2'],
  }, 'brush');
  assert.equal(trMissingLayer.restoreLayerId, null);
  assert.equal(trMissingLayer.selectPaletteIdx, 0);
});

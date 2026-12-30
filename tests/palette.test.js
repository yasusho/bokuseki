import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaletteController } from '../js/palette.js';

function makePaletteEnv(overrides = {}) {
  const COLORS = [
    { name: '黒墨', hex: '#1a1a1a' },
    { name: '青墨', hex: '#1f3a5f' },
    { name: '朱墨', hex: '#cf3a2c' },
  ];
  const DEFAULT_COLORS = COLORS.map((c) => ({ ...c }));
  const layer0 = {
    id: 'l0',
    name: '黒墨',
    isSeal: false,
    paletteIdx: 0,
    paletteColor: '#1a1a1a',
    hasInk: false,
    canvas: { width: 10, height: 10 },
    ctx: null,
    vectorStrokes: [{ color: '#1a1a1a' }],
  };
  const state = {
    activePaletteIdx: 0,
    color: '#1a1a1a',
    bellyInk: 0.7,
    tips: new Float32Array([0.5, 0.6]),
    inkByPalette: { 1: { bellyInk: 0.4, tips: [0.2, 0.3] } },
    newLayerArmed: false,
    layers: [layer0],
    activeLayerId: 'l0',
    ...overrides,
  };
  const el = {
    colorDot: { style: {} },
    customColor: { value: '' },
    colorPopPreview: { style: {} },
    colorPopName: { textContent: '' },
    colorPopHex: { textContent: '' },
    swatchGrid: null,
  };
  const calls = {
    savedPalette: [],
    bristleReset: 0,
    atlas: [],
    history: 0,
    autosave: 0,
    dirty: 0,
    emitted: [],
  };

  const ctrl = createPaletteController({
    state,
    el,
    COLORS,
    DEFAULT_COLORS,
    I18N_HELPER: { colorName: (_lang, name) => name },
    getCurrentLang: () => 'ja',
    t: (k) => k,
    getActiveLayer: () => state.layers.find((l) => l.id === state.activeLayerId) || null,
    isAutoLayerName: (n) => ['黒墨', '青墨', '朱墨', '自由色'].includes(n),
    savePaletteInk: (idx) => calls.savedPalette.push(idx),
    resetBristle: () => { calls.bristleReset++; },
    buildBrushTipAtlas: (hex) => calls.atlas.push(hex),
    updateDeskToolsUI: () => {},
    renderBrush3D: () => {},
    renderLayerList: () => {},
    compositeDisplay: () => {},
    pushHistory: () => { calls.history++; },
    scheduleAutosave: () => { calls.autosave++; },
    markBaseCompDirty: () => { calls.dirty++; },
    bus: { emit: (ev) => calls.emitted.push(ev) },
  });

  return { ctrl, state, COLORS, layer0, el, calls };
}

test('resolveColorNameByHex and getColorMeta resolve defaults and custom colors', () => {
  const { ctrl } = makePaletteEnv();
  assert.equal(ctrl.resolveColorNameByHex('#CF3A2C'), '朱墨');
  assert.equal(ctrl.resolveColorNameByHex('#123456'), '自由色');
  assert.equal(ctrl.getColorMeta('#1f3a5f').name, '青墨');
  assert.equal(ctrl.getColorMeta('#123456').name, '自由色');
});

test('selectPaletteSlot swaps ink state and recolors active layer only when not armed for new layer', () => {
  const { ctrl, state, layer0, calls } = makePaletteEnv();
  ctrl.selectPaletteSlot(1, true);

  assert.equal(state.activePaletteIdx, 1);
  assert.equal(state.color, '#1f3a5f');
  assert.equal(state.bellyInk, 0.4);
  assert.deepEqual(Array.from(state.tips), Array.from(new Float32Array([0.2, 0.3])));
  assert.deepEqual(calls.savedPalette, [0]);
  assert.equal(calls.bristleReset, 1);
  assert.equal(layer0.paletteIdx, 1);
  assert.equal(layer0.paletteColor, '#1f3a5f');
  assert.equal(layer0.name, '青墨');
  assert.equal(calls.history, 1);
  assert.equal(calls.autosave, 1);
  assert.equal(calls.dirty, 1);

  // When newLayerArmed is true, existing layer must remain untouched
  const armed = makePaletteEnv({ newLayerArmed: true });
  armed.ctrl.selectPaletteSlot(2, true);
  assert.equal(armed.state.color, '#cf3a2c');
  assert.equal(armed.layer0.paletteIdx, 0);
  assert.equal(armed.layer0.paletteColor, '#1a1a1a');
  assert.equal(armed.calls.history, 0);
});

test('applyPaletteSlotColor skips seal layers and recolorSelectedLayerCustom assigns paletteIdx', () => {
  const { ctrl, state, COLORS, layer0 } = makePaletteEnv();
  const sealLayer = {
    id: 'seal',
    name: '落款',
    isSeal: true,
    paletteIdx: null,
    paletteColor: '#cf3a2c',
    hasInk: false,
    canvas: { width: 10, height: 10 },
    ctx: null,
    vectorStrokes: [],
  };
  state.layers.push(sealLayer);

  ctrl.applyPaletteSlotColor(0, '#334455');
  assert.equal(COLORS[0].hex, '#334455');
  assert.equal(COLORS[0].name, '自由色');
  assert.equal(layer0.paletteColor, '#334455');
  assert.equal(sealLayer.paletteColor, '#cf3a2c');

  ctrl.recolorSelectedLayerCustom('#abcdef', false);
  assert.equal(layer0.paletteIdx, -1);
  assert.equal(layer0.paletteColor, '#abcdef');

  state.activeLayerId = 'seal';
  ctrl.recolorSelectedLayerCustom('#ff0000', false);
  assert.equal(sealLayer.paletteIdx, null);
  assert.equal(sealLayer.paletteColor, '#ff0000');
});

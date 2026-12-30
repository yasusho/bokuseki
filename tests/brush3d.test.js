import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrush3DController } from '../js/brush3d.js';

function makeBrush3DEnv() {
  const state = {
    tool: 'brush',
    sheetW: 800,
    sheetH: 600,
    showBrush3D: false,
    tiltOffsetX: 0,
    tiltOffsetY: 0,
  };
  const el = {
    stage: {},
    displayCanvas: { style: { width: '400px' } },
    brush3dCanvas: null,
    diagTilt: { textContent: '' },
    diagTiltCal: { textContent: '' },
  };
  const toasts = [];
  let resets = 0;
  let hwUpdates = 0;

  const ctrl = createBrush3DController({
    state,
    el,
    t: (k, p) => (p ? `${k}:${p.x},${p.y}` : k),
    showToast: (msg) => toasts.push(msg),
    getTipSpec: () => ({ dragScale: 1 }),
    isDrawing: () => false,
    getStageRect: () => ({ left: 10, top: 20, width: 400, height: 300 }),
    fTX: { reset: () => { resets++; } },
    fTY: { reset: () => { resets++; } },
    updateHardwareAdaptiveUI: () => { hwUpdates++; },
  });

  return { ctrl, state, el, toasts, getResets: () => resets, getHwUpdates: () => hwUpdates };
}

test('getCanvasScaleOnStage computes stage scale and handles empty inline width', () => {
  const { ctrl, el } = makeBrush3DEnv();
  assert.equal(ctrl.getCanvasScaleOnStage(), 0.5);
  el.displayCanvas.style.width = '';
  assert.equal(ctrl.getCanvasScaleOnStage(), 1);
});

test('calibrateTiltNow guards when no pen tilt seen, then clamps and resets tilt offsets', () => {
  const { ctrl, state, el, toasts, getResets, getHwUpdates } = makeBrush3DEnv();

  ctrl.calibrateTiltNow();
  assert.equal(state.tiltOffsetX, 0);
  assert.equal(state.tiltOffsetY, 0);
  assert.equal(toasts.length, 1);

  ctrl.updateBrush3DCursorFromEvent({
    pointerType: 'pen',
    clientX: 110,
    clientY: 70,
    tiltX: 60,
    tiltY: -30,
  });
  assert.equal(ctrl.brush3dState.x, 100);
  assert.equal(ctrl.brush3dState.y, 50);
  assert.equal(ctrl.brush3dState.hasRealTilt, true);

  ctrl.calibrateTiltNow();
  assert.equal(state.tiltOffsetX, 45);
  assert.equal(state.tiltOffsetY, -30);
  assert.equal(el.diagTiltCal.textContent, '+45° / -30°');
  assert.equal(getResets(), 2);
  assert.equal(getHwUpdates(), 1);

  ctrl.resetTiltCal();
  assert.equal(state.tiltOffsetX, 0);
  assert.equal(state.tiltOffsetY, 0);
  assert.equal(el.diagTiltCal.textContent, '0° / 0°');
});

test('updateSensorUI updates diagnostic text and target tilt', () => {
  const { ctrl, el } = makeBrush3DEnv();
  ctrl.updateSensorUI('pen', 0.8, 12.4, -7.6);
  assert.equal(el.diagTilt.textContent, '12° / -8°');
  assert.equal(ctrl.brush3dState.targetTiltX, 12.4);
  assert.equal(ctrl.brush3dState.targetTiltY, -7.6);
  assert.equal(ctrl.brush3dState.targetPressure, 0);
});

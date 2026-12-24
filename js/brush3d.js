// カーソル追従 3D筆先オーバーレイ＆垂直傾き補正モジュール（純Canvas 2D）
import { clamp, lerp, readStorageJSON, writeStorageJSON } from './utils.js';

export function createBrush3DController({
  state,
  el,
  t,
  showToast,
  getTipSpec,
  isDrawing,
  getStageRect,
  fTX,
  fTY,
  updateHardwareAdaptiveUI,
}) {
  const brush3dState = {
    visible: false,
    x: 0,
    y: 0,
    pressure: 0,
    targetPressure: 0,
    tiltX: 0,
    tiltY: 0,
    targetTiltX: 0,
    targetTiltY: 0,
    bendX: 0,
    bendY: 0,
    targetBendX: 0,
    targetBendY: 0,
    rafId: null,
    hasRealTilt: false,
  };

  let lastBrush3DRect = null;
  let lastRawTiltX = 0;
  let lastRawTiltY = 0;
  let lastHasPenTilt = false;

  function resizeBrush3DOverlay() {
    const c = el.brush3dCanvas;
    if (!c || !el.stage) return null;
    const rect = getStageRect();
    const dpr = clamp(window.devicePixelRatio || 1, 1, 1.5);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
      lastBrush3DRect = null;
    }
    return { dpr, cssW: rect.width, cssH: rect.height, rect };
  }

  function getCanvasScaleOnStage() {
    const frameW = parseFloat(el.displayCanvas.style.width) || state.sheetW;
    return frameW / Math.max(1, state.sheetW);
  }

  function updateTiltCalUI() {
    if (el.diagTiltCal) {
      const ox = Math.round(state.tiltOffsetX);
      const oy = Math.round(state.tiltOffsetY);
      const fmt = (v) => (v > 0 ? '+' : '') + v + '°';
      el.diagTiltCal.textContent = `${fmt(ox)} / ${fmt(oy)}`;
    }
    if (typeof updateHardwareAdaptiveUI === 'function') updateHardwareAdaptiveUI();
  }

  function saveTiltCal() {
    writeStorageJSON('bokuseki_tilt_cal', {
      x: state.tiltOffsetX,
      y: state.tiltOffsetY,
    });
  }

  function loadTiltCal() {
    const obj = readStorageJSON('bokuseki_tilt_cal', null);
    if (obj && Number.isFinite(obj.x) && Number.isFinite(obj.y)) {
      state.tiltOffsetX = clamp(obj.x, -45, 45);
      state.tiltOffsetY = clamp(obj.y, -45, 45);
    }
    updateTiltCalUI();
  }

  function calibrateTiltNow() {
    if (!lastHasPenTilt && Math.abs(lastRawTiltX) < 0.5 && Math.abs(lastRawTiltY) < 0.5) {
      showToast('ペンをキャンバス上にかざしてから押してください');
      return;
    }
    state.tiltOffsetX = clamp(lastRawTiltX, -45, 45);
    state.tiltOffsetY = clamp(lastRawTiltY, -45, 45);
    saveTiltCal();
    updateTiltCalUI();
    fTX.reset();
    fTY.reset();
    brush3dState.targetTiltX = 0;
    brush3dState.targetTiltY = 0;
    triggerBrush3DUpdate();
    const _tx = Math.round(state.tiltOffsetX);
    const _ty = Math.round(state.tiltOffsetY);
    showToast(t('toastTiltCalibrated', { x: _tx, y: _ty }));
  }

  function resetTiltCal() {
    state.tiltOffsetX = 0;
    state.tiltOffsetY = 0;
    saveTiltCal();
    updateTiltCalUI();
    fTX.reset();
    fTY.reset();
    triggerBrush3DUpdate();
    showToast('垂直補正を解除しました');
  }

  function updateBrush3DCursorFromEvent(e) {
    if (!el.stage) return;
    const sRect = getStageRect();
    brush3dState.x = e.clientX - sRect.left;
    brush3dState.y = e.clientY - sRect.top;
    brush3dState.visible = state.tool === 'brush';

    const rTX = typeof e.tiltX === 'number' ? e.tiltX : 0;
    const rTY = typeof e.tiltY === 'number' ? e.tiltY : 0;
    const isPen = e.pointerType === 'pen';
    const hasRaw = isPen || Math.abs(rTX) > 0.5 || Math.abs(rTY) > 0.5;
    if (hasRaw) {
      lastRawTiltX = rTX;
      lastRawTiltY = rTY;
      lastHasPenTilt = true;
      brush3dState.hasRealTilt = true;
      const calTX = rTX - state.tiltOffsetX;
      const calTY = rTY - state.tiltOffsetY;
      brush3dState.targetTiltX = clamp(calTX, -55, 55);
      brush3dState.targetTiltY = clamp(calTY, -55, 55);
      if (el.diagTilt) {
        const _tt = `${Math.round(calTX)}° / ${Math.round(calTY)}°`;
        if (el.diagTilt.textContent !== _tt) el.diagTilt.textContent = _tt;
      }
    } else if (!brush3dState.hasRealTilt) {
      brush3dState.targetTiltX = 0;
      brush3dState.targetTiltY = 0;
    }
    triggerBrush3DUpdate();
  }

  function renderBrush3D() {
    const c = el.brush3dCanvas;
    if (!c) return;
    const dims = resizeBrush3DOverlay();
    if (!dims) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (lastBrush3DRect) {
      ctx.clearRect(lastBrush3DRect.x, lastBrush3DRect.y, lastBrush3DRect.w, lastBrush3DRect.h);
    } else {
      ctx.clearRect(0, 0, c.width, c.height);
    }

    if (!state.showBrush3D || !brush3dState.visible || state.tool !== 'brush') {
      if (lastBrush3DRect) {
        ctx.clearRect(0, 0, c.width, c.height);
        lastBrush3DRect = null;
      }
      ctx.restore();
      return;
    }

    ctx.setTransform(dims.dpr, 0, 0, dims.dpr, 0, 0);

    const cx = brush3dState.x;
    const cy = brush3dState.y;
    const p = clamp(brush3dState.pressure, 0, 1);
    const hovering = !isDrawing();

    const scaleOnStage = clamp(getCanvasScaleOnStage(), 0.35, 2.2);
    const brushR = clamp(state.brushSize * 0.45 * scaleOnStage, 3.5, 72);
    const footR = Math.max(2.2, brushR * (hovering ? 0.34 : lerp(0.18, 0.96, Math.pow(p, 1.25))));
    const tipSpec = getTipSpec();

    const tX = Math.sin(clamp(brush3dState.tiltX, -58, 58) * Math.PI / 180);
    const tY = Math.sin(clamp(brush3dState.tiltY, -58, 58) * Math.PI / 180);
    const tiltMag = Math.hypot(tX, tY);
    const bendMag = Math.hypot(brush3dState.bendX, brush3dState.bendY);

    const lineCol = 'rgba(30,26,22,0.28)';
    const faintCol = 'rgba(30,26,22,0.16)';

    // 1) 接地幅の細い円
    ctx.beginPath();
    ctx.arc(cx, cy, footR, 0, Math.PI * 2);
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 2) しなり／傾き方向への単線ティアドロップ
    if (bendMag > 0.08 || tiltMag > 0.06) {
      const dirX = bendMag > 0.08 ? -brush3dState.bendX : tX;
      const dirY = bendMag > 0.08 ? -brush3dState.bendY : tY;
      const dLen = Math.max(0.001, Math.hypot(dirX, dirY));
      const ux = dirX / dLen;
      const uy = dirY / dLen;
      const px = -uy;
      const py = ux;

      const len = footR * (1.7 + (bendMag > 0.08 ? bendMag * 0.9 : tiltMag * 1.25)) * (0.85 + tipSpec.dragScale * 0.2);
      const bellyR = footR * 0.78;
      const rootX = cx + ux * len;
      const rootY = cy + uy * len;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + ux * len * 0.55 + px * bellyR, cy + uy * len * 0.55 + py * bellyR, rootX, rootY);
      ctx.quadraticCurveTo(cx + ux * len * 0.55 - px * bellyR, cy + uy * len * 0.55 - py * bellyR, cx, cy);
      ctx.closePath();
      ctx.strokeStyle = faintCol;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // 3) 傾きがあるときだけ短い芯線を 1 本
    if (tiltMag > 0.05) {
      const axX = tX / tiltMag;
      const axY = tY / tiltMag;
      const stemLen = clamp(tiltMag * 38, 6, 42);
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + axX * stemLen, cy + axY * stemLen);
      ctx.stroke();
    }

    // 中心点
    ctx.fillStyle = lineCol;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.3, 0, Math.PI * 2);
    ctx.fill();

    const clearPad = Math.ceil((footR * 4.5 + 52) * dims.dpr);
    const pxCx = cx * dims.dpr;
    const pxCy = cy * dims.dpr;
    const lx = Math.max(0, Math.floor(pxCx - clearPad));
    const ly = Math.max(0, Math.floor(pxCy - clearPad));
    const rx = Math.min(c.width, Math.ceil(pxCx + clearPad));
    const ry = Math.min(c.height, Math.ceil(pxCy + clearPad));
    lastBrush3DRect = { x: lx, y: ly, w: Math.max(0, rx - lx), h: Math.max(0, ry - ly) };

    ctx.restore();
  }

  function stepBrush3DAnimation() {
    brush3dState.rafId = null;
    const eps = 0.008;
    brush3dState.pressure = lerp(brush3dState.pressure, brush3dState.targetPressure, 0.34);
    brush3dState.tiltX = lerp(brush3dState.tiltX, brush3dState.targetTiltX, 0.26);
    brush3dState.tiltY = lerp(brush3dState.tiltY, brush3dState.targetTiltY, 0.26);
    brush3dState.bendX = lerp(brush3dState.bendX, brush3dState.targetBendX, 0.30);
    brush3dState.bendY = lerp(brush3dState.bendY, brush3dState.targetBendY, 0.30);

    renderBrush3D();

    const moving =
      Math.abs(brush3dState.pressure - brush3dState.targetPressure) > eps ||
      Math.abs(brush3dState.tiltX - brush3dState.targetTiltX) > 0.35 ||
      Math.abs(brush3dState.tiltY - brush3dState.targetTiltY) > 0.35 ||
      Math.abs(brush3dState.bendX - brush3dState.targetBendX) > eps ||
      Math.abs(brush3dState.bendY - brush3dState.targetBendY) > eps;

    if (moving && state.showBrush3D && brush3dState.visible) {
      brush3dState.rafId = requestAnimationFrame(stepBrush3DAnimation);
    }
  }

  function triggerBrush3DUpdate() {
    if (!state.showBrush3D) return;
    if (!brush3dState.rafId) {
      brush3dState.rafId = requestAnimationFrame(stepBrush3DAnimation);
    }
  }

  function updateSensorUI(pointerType, pressure, tx, ty) {
    if (el.diagTilt) el.diagTilt.textContent = `${Math.round(tx)}° / ${Math.round(ty)}°`;
    brush3dState.targetPressure = isDrawing() ? clamp(pressure, 0, 1) : 0;
    if (Math.abs(tx || 0) > 0.5 || Math.abs(ty || 0) > 0.5) {
      brush3dState.hasRealTilt = true;
      brush3dState.targetTiltX = clamp(tx, -55, 55);
      brush3dState.targetTiltY = clamp(ty, -55, 55);
    }
    triggerBrush3DUpdate();
  }

  return {
    brush3dState,
    loadTiltCal,
    calibrateTiltNow,
    resetTiltCal,
    updateBrush3DCursorFromEvent,
    renderBrush3D,
    triggerBrush3DUpdate,
    updateSensorUI,
    getCanvasScaleOnStage,
  };
}

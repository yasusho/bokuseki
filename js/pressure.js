// 筆圧カーブ・毛質・穂長・擬似筆圧の純粋関数群
(function (global) {
  'use strict';

  const { clamp, lerp } = global.BokusekiUtils;

  // 毛質ごとの筆圧カーブ
  const CURVE_PRESETS = {
    langhao: [{ x: 0.48, y: 0.14 }, { x: 0.82, y: 0.64 }],
    jianhao: [{ x: 0.30, y: 0.30 }, { x: 0.68, y: 0.72 }],
    yanghao: [{ x: 0.16, y: 0.46 }, { x: 0.56, y: 0.92 }]
  };

  // 毛質ごとの物理特性
  const HAIR_PHYSICS = {
    langhao: { snap: 1.85, inkHold: 0.68, minW: 0.08, maxW: 1.10 },
    jianhao: { snap: 1.00, inkHold: 1.00, minW: 0.14, maxW: 1.48 },
    yanghao: { snap: 0.38, inkHold: 1.95, minW: 0.24, maxW: 2.05 }
  };

  // 穂の長さごとの物理特性
  const TIP_LENGTHS = {
    short:  { dragScale: 0.38, elongScale: 0.68, inkHold: 0.72, rangeScale: 0.72 },
    medium: { dragScale: 1.00, elongScale: 1.00, inkHold: 1.00, rangeScale: 1.00 },
    long:   { dragScale: 2.25, elongScale: 1.68, inkHold: 1.55, rangeScale: 1.42 }
  };

  function sanitizePressureCal(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const pMin = Number(obj.pMin);
    const pMid = Number(obj.pMid);
    const pMax = Number(obj.pMax);
    if (!Number.isFinite(pMin) || !Number.isFinite(pMid) || !Number.isFinite(pMax)) return null;
    const lo = clamp(pMin, 0, 0.85);
    const hi = clamp(pMax, lo + 0.08, 1.0);
    const mid = clamp(pMid, lo + 0.02, hi - 0.02);
    return { pMin: lo, pMid: mid, pMax: hi };
  }

  // 擬似筆圧の初期状態を生成
  function createPseudoState(x, y, tSec, isMouse) {
    return {
      lastX: x, lastY: y, lastT: tSec, startT: tSec,
      smoothP: isMouse ? 0.50 : 0.48,
      smoothSpeed: 0, prevSpeed: 0,
      prevUx: 0, prevUy: 0, hasDir: false,
      turnBoost: 0
    };
  }

  // 前回状態と入力サンプルから、次状態と擬似筆圧を算出
  function stepPseudoPressure(prev, sample) {
    const { x, y, tSec, viewScale, isMouse } = sample;
    const rawDt = prev.lastT != null ? Math.max(0, tSec - prev.lastT) : 0.016;
    // 極小dtのサンプルは速度が暴れるため、状態を進めず前回値を返す（距離は次回に蓄積）
    if (prev.lastT != null && rawDt < 0.005) {
      return { pressure: prev.pressure != null ? prev.pressure : prev.smoothP, next: prev };
    }
    const dxRaw = prev.lastX != null ? (x - prev.lastX) : 0;
    const dyRaw = prev.lastY != null ? (y - prev.lastY) : 0;
    const dist = Math.hypot(dxRaw, dyRaw);
    const instSpeed = (dist * viewScale) / Math.max(rawDt, 0.008);
    const speedAlpha = 1 - Math.exp(-rawDt / 0.070);
    const prevSpeed = prev.smoothSpeed;
    const smoothSpeed = lerp(prev.smoothSpeed, instSpeed, speedAlpha);

    let turnBoost = prev.turnBoost * Math.exp(-rawDt / 0.11);
    let prevUx = prev.prevUx;
    let prevUy = prev.prevUy;
    let hasDir = prev.hasDir;
    if (dist * viewScale >= 2.6) {
      const ux = dxRaw / dist;
      const uy = dyRaw / dist;
      if (hasDir) {
        const dot = clamp(ux * prevUx + uy * prevUy, -1, 1);
        if (dot < 0.78) {
          const turnMag = clamp((0.78 - dot) / 0.98, 0, 1);
          turnBoost = Math.max(turnBoost, turnMag * turnMag * 0.26);
        }
      }
      prevUx = ux;
      prevUy = uy;
      hasDir = true;
    }

    const speedFloor = isMouse ? 90 : 120;
    const speedCeil = isMouse ? 1400 : 1850;
    const pHigh = isMouse ? 0.86 : 0.80;
    const pLow = isMouse ? 0.14 : 0.34;
    const sLin = clamp((smoothSpeed - speedFloor) / (speedCeil - speedFloor), 0, 1);
    const sCurve = sLin * sLin * (3 - 2 * sLin);
    let targetP = lerp(pHigh, pLow, Math.pow(sCurve, isMouse ? 0.96 : 1.00));

    const accel = (smoothSpeed - prevSpeed) / Math.max(rawDt, 0.012);
    const accelBias = clamp(-accel / 12000, -0.06, 0.05);
    targetP = clamp(targetP + accelBias + turnBoost, pLow, pHigh);

    const heldSec = prev.startT != null ? Math.max(0, tSec - prev.startT) : 0;
    const dwT = clamp((240 - smoothSpeed) / (240 - 70), 0, 1);
    const dwellGate = dwT * dwT * (3 - 2 * dwT);
    if (dwellGate > 0 && heldSec > 0.05) {
      const dwellBoost = clamp((heldSec - 0.05) / 0.26, 0, 1);
      const dwellTarget = lerp(0.60, isMouse ? 0.86 : 0.80, dwellBoost);
      targetP = lerp(targetP, Math.max(targetP, dwellTarget), dwellGate);
    }

    const entryP = isMouse ? 0.50 : 0.48;
    if (heldSec < 0.085) {
      const entryEase = heldSec / 0.085;
      targetP = lerp(entryP, targetP, entryEase * entryEase * (3 - 2 * entryEase));
    }

    const pTau = targetP < prev.smoothP
      ? (isMouse ? 0.036 : 0.072)
      : (isMouse ? 0.080 : 0.085);
    const alpha = 1 - Math.exp(-rawDt / pTau);
    const smoothP = lerp(prev.smoothP, targetP, alpha);
    // 2段目の平滑化 + 変化率制限で階段状・ギザギザを抑える
    const prevOut = prev.pressure != null ? prev.pressure : prev.smoothP;
    const alpha2 = 1 - Math.exp(-rawDt / 0.030);
    let out = lerp(prevOut, smoothP, alpha2);
    const maxStep = 2.2 * Math.max(rawDt, 0.008);
    out = prevOut + clamp(out - prevOut, -maxStep, maxStep);
    const pressure = clamp(out, pLow, pHigh);

    return {
      pressure,
      next: {
        lastX: x, lastY: y, lastT: tSec, startT: prev.startT,
        smoothP, pressure, smoothSpeed, prevSpeed, prevUx, prevUy, hasDir, turnBoost
      }
    };
  }

  global.BokusekiPressure = {
    CURVE_PRESETS,
    HAIR_PHYSICS,
    TIP_LENGTHS,
    sanitizePressureCal,
    createPseudoState,
    stepPseudoPressure
  };
})(window);

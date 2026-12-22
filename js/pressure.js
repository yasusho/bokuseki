// 筆圧カーブ・毛質・穂長・擬似筆圧の純粋関数群
import { clamp, lerp } from './utils.js';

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
      smoothP: isMouse ? 0.34 : 0.26,
      smoothSpeed: 0, prevSpeed: 0,
      prevUx: 0, prevUy: 0, hasDir: false,
      turnBoost: 0,
      strokeLen: 0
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
    const scaledDist = dist * viewScale;
    const strokeLen = (prev.strokeLen || 0) + scaledDist;
    const instSpeed = scaledDist / Math.max(rawDt, 0.008);
    // 加速（払い・跳ね）には素早く追従し、減速（止め・溜め）は滑らかに抑える
    const speedTau = instSpeed > prev.smoothSpeed ? 0.048 : 0.082;
    const speedAlpha = 1 - Math.exp(-rawDt / speedTau);
    const prevSpeed = prev.smoothSpeed;
    const smoothSpeed = lerp(prev.smoothSpeed, instSpeed, speedAlpha);

    // 転折（折れ・曲がり）の抑え検知：方向変化が大きいほど自然に筆圧が乗る
    let turnBoost = prev.turnBoost * Math.exp(-rawDt / 0.13);
    let prevUx = prev.prevUx;
    let prevUy = prev.prevUy;
    let hasDir = prev.hasDir;
    if (scaledDist >= 2.2) {
      const ux = dxRaw / dist;
      const uy = dyRaw / dist;
      if (hasDir) {
        const dot = clamp(ux * prevUx + uy * prevUy, -1, 1);
        if (dot < 0.82) {
          const turnMag = clamp((0.82 - dot) / 1.02, 0, 1);
          turnBoost = Math.max(turnBoost, Math.pow(turnMag, 1.5) * 0.30);
        }
      }
      prevUx = ux;
      prevUy = uy;
      hasDir = true;
    }

    // 実筆の運筆レンジ（通常120〜380px/s、速い払い450〜1100px/s）に適合させた動的レンジ
    const speedFloor = isMouse ? 75 : 95;
    const speedCeil = isMouse ? 1200 : 1250;
    const pHigh = isMouse ? 0.94 : 0.84;
    const pLow = isMouse ? 0.16 : 0.18;
    const sLin = clamp((smoothSpeed - speedFloor) / (speedCeil - speedFloor), 0, 1);
    const sCurve = sLin * sLin * (3 - 2 * sLin);
    let targetP = lerp(pHigh, pLow, Math.pow(sCurve, isMouse ? 0.86 : 0.94));

    // 加減速による提按（減速＝押さえ込み／加速＝抜き上げ）
    const accel = (smoothSpeed - prevSpeed) / Math.max(rawDt, 0.012);
    const accelBias = clamp(-accel / 9500, -0.10, 0.08);
    targetP = clamp(targetP + accelBias + turnBoost, pLow, pHigh);

    // 滞留（頓筆・止め）：ゆっくり留まるほど自然に筆腹が開く
    const heldSec = prev.startT != null ? Math.max(0, tSec - prev.startT) : 0;
    const dwT = clamp((230 - smoothSpeed) / (230 - 65), 0, 1);
    const dwellGate = dwT * dwT * (3 - 2 * dwT);
    if (dwellGate > 0 && heldSec > 0.045) {
      const dwellBoost = clamp((heldSec - 0.045) / 0.24, 0, 1);
      const dwellTarget = lerp(0.56, pHigh, dwellBoost);
      targetP = lerp(targetP, Math.max(targetP, dwellTarget), dwellGate);
    }

    // 起筆（入り）：軽く入ってから滑らかに広がる（打ち込みの団子化を防ぐ）
    const entryP = isMouse ? 0.34 : 0.28;
    if (heldSec < 0.11 || strokeLen < 12) {
      const timeEase = clamp(heldSec / 0.11, 0, 1);
      const lenEase = clamp(strokeLen / 12, 0, 1);
      const entryEase = Math.max(timeEase * timeEase, lenEase * 0.85);
      const eSmooth = entryEase * entryEase * (3 - 2 * entryEase);
      targetP = lerp(entryP, targetP, eSmooth);
    }

    // 非対称時定数：抜き（圧を下げる）は素早く、押し込み（圧を上げる）は粘り強く
    const isReleasing = targetP < prev.smoothP;
    const pTau = isReleasing
      ? (isMouse ? 0.028 : 0.042)
      : (isMouse ? 0.072 : 0.076);
    const alpha = 1 - Math.exp(-rawDt / pTau);
    const smoothP = lerp(prev.smoothP, targetP, alpha);

    // 2段目の平滑化 + 非対称変化率制限（ギザギザを抑えつつ払いのキレを出す）
    const prevOut = prev.pressure != null ? prev.pressure : prev.smoothP;
    const outTau = isReleasing ? 0.020 : 0.030;
    const alpha2 = 1 - Math.exp(-rawDt / outTau);
    let out = lerp(prevOut, smoothP, alpha2);
    const dtSafe = Math.max(rawDt, 0.008);
    const maxUp = 2.0 * dtSafe;
    const maxDown = 3.2 * dtSafe;
    out = prevOut + clamp(out - prevOut, -maxDown, maxUp);
    const pressure = clamp(out, pLow, pHigh);

    return {
      pressure,
      next: {
        lastX: x, lastY: y, lastT: tSec, startT: prev.startT,
        smoothP, pressure, smoothSpeed, prevSpeed, prevUx, prevUy, hasDir, turnBoost, strokeLen
      }
    };
  }

export { CURVE_PRESETS, HAIR_PHYSICS, TIP_LENGTHS, sanitizePressureCal, createPseudoState, stepPseudoPressure };

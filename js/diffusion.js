// 和紙毛細管セルラー拡散エンジン（滲みリアルタイム計算・軽量版）
import { clamp, lerp, hexToRgbTuple } from './utils.js';
import { mixPigmentRgb } from './pigment-mix.js';

function createWetDiffusionEngine(deps) {
  const {
    state,
    getPaperCapData,
    getPaperHeightW,
    getPaperHeightH,
    getPaperAbsorb,
    getCurrentPaper,
    compositeDisplay,
    strokeCanvas,
    strokeCtx,
    isDrawing,
  } = deps;

  const activeWetJobs = [];
  const _mixRgbTmp = [0, 0, 0];
  let wetRafId = null;
  let wetTmpC = null;
  let wetTmpCtx = null;

  function stopAllWetDiffusion() {
    activeWetJobs.length = 0;
    if (wetRafId != null) {
      cancelAnimationFrame(wetRafId);
      wetRafId = null;
    }
  }

  // ワールド座標に固定された軽量バリューノイズ（格子ムラが出ない滑らかな補間）
  function hash2(ix, iy) {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function vnoise2(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy);
    const b = hash2(ix + 1, iy);
    const c = hash2(ix, iy + 1);
    const d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  // 真・和紙毛細管セルラー拡散エンジン（2Dピクセル空間での水分・顔料の異方性浸透＋自然乾燥）
  // 2フィールド(W/I)のみで拡散計算を行い、同一レイヤー上の別色との境界だけ出力時に軽量混色する
  function enqueueWetDiffusion(layer, points, opts) {
    if (!layer || !points || points.length === 0 || !getPaperCapData()) return;
    // UI 100% が従来の 140% 相当になるよう内部物理量へ換算（直接入力は 300% まで許可）
    const water = clamp(opts.water, 0, 3.0) * 1.4;
    if (water <= 0.12) return;
    const paperAbsorb = Number.isFinite(opts.paperBleed) ? clamp(opts.paperBleed, 0, 3) : getPaperAbsorb(opts.paperId);
    if (paperAbsorb < 0.12) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let maxR = state.brushSize * 0.6;
    let maxDwellMs = 0;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
      const r = (pt.size || state.brushSize) * 0.65;
      if (r > maxR) maxR = r;
      if (Number.isFinite(pt.dwellMs) && pt.dwellMs > maxDwellMs) maxDwellMs = pt.dwellMs;
    }
    const dwellExpand = maxDwellMs > 120
      ? Math.round((12 + water * 22) * Math.sqrt(Math.min(maxDwellMs, 4000) / 1000) * clamp(paperAbsorb, 0.4, 2.0))
      : 0;
    const spreadMargin = Math.ceil(maxR + (14 + water * 28) * clamp(paperAbsorb, 0.5, 2.2) + Math.min(dwellExpand, 68));
    const sx = Math.max(0, Math.floor(minX - spreadMargin));
    const sy = Math.max(0, Math.floor(minY - spreadMargin));
    const ex = Math.min(state.sheetW, Math.ceil(maxX + spreadMargin));
    const ey = Math.min(state.sheetH, Math.ceil(maxY + spreadMargin));
    const bw = ex - sx;
    const bh = ey - sy;
    if (bw < 6 || bh < 6) return;

    // 0.75スケールで紙繊維の細部を残す（大面積は自動で間引いて軽快に保つ）
    let scale = 0.75;
    let gw = Math.max(8, Math.ceil(bw * scale));
    let gh = Math.max(8, Math.ceil(bh * scale));
    const maxCells = 72000;
    if (gw * gh > maxCells) {
      const k = Math.sqrt(maxCells / (gw * gh));
      scale *= k;
      gw = Math.max(8, Math.ceil(bw * scale));
      gh = Math.max(8, Math.ceil(bh * scale));
    }
    const n = gw * gh;

    if (!wetTmpC) {
      wetTmpC = document.createElement('canvas');
      wetTmpCtx = wetTmpC.getContext('2d', { willReadFrequently: true });
    }
    const tmpC = wetTmpC;
    if (tmpC.width !== gw || tmpC.height !== gh) {
      tmpC.width = gw;
      tmpC.height = gh;
    }
    const tmpCtx = wetTmpCtx;
    tmpCtx.clearRect(0, 0, gw, gh);
    tmpCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in tmpCtx) tmpCtx.imageSmoothingQuality = 'low';
    tmpCtx.drawImage(strokeCanvas, sx, sy, bw, bh, 0, 0, gw, gh);
    const strokePix = tmpCtx.getImageData(0, 0, gw, gh).data;

    // 同一レイヤー上の既存色のみを参照（異レイヤー間は compositeSheetPigment が非破壊で減法混色する）
    let bgPix = null;
    if (!opts.useLight) {
      tmpCtx.clearRect(0, 0, gw, gh);
      tmpCtx.drawImage(layer.canvas, sx, sy, bw, bh, 0, 0, gw, gh);
      bgPix = tmpCtx.getImageData(0, 0, gw, gh).data;
    }

    const [cr, cg, cb] = hexToRgbTuple(opts.color);
    const W = new Float32Array(n);
    const I = new Float32Array(n);
    const core = new Float32Array(n);
    const rendered = new Float32Array(n);
    const capLocal = new Float32Array(n);
    const waterGain = clamp((water - 0.08) / 0.82, 0, 1.65);
    const initWaterScale = 1.15 + waterGain * 3.15 * clamp(paperAbsorb, 0.4, 2.2);

    // 速度・滞留時間ベースの初期水分マップ（固定24×24の超軽量グリッドでO(1)参照）
    const DWN = 24;
    const dwSum = new Float32Array(DWN * DWN);
    const dwCnt = new Float32Array(DWN * DWN);
    const invBw = DWN / Math.max(1, bw);
    const invBh = DWN / Math.max(1, bh);
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      let spd = Number.isFinite(pt.speed) ? pt.speed : 320;
      if (!Number.isFinite(pt.speed) && i > 0) {
        const prev = points[i - 1];
        const dt = Math.max(4, (pt.t || 0) - (prev.t || 0));
        spd = (Math.hypot(pt.x - prev.x, pt.y - prev.y) / dt) * 1000;
      }
      // 遅い起筆・転折・留めは多く滲み(1.48x)、速い払いはシャープに抑える(0.50x)。
      // さらに同じ場所で長く置いた滞留時間(dwellMs)を √t 則で上乗せする。
      const isHoldEnd = (i <= 1 || i >= points.length - 2) && spd < 240;
      const ptDwellMs = Number.isFinite(pt.dwellMs) ? clamp(pt.dwellMs, 0, 4000) : 0;
      const dwellTimeBoost = ptDwellMs > 120 ? 0.65 * Math.sqrt(Math.min(ptDwellMs / 600, 4.0)) : 0;
      const dw = clamp(lerp(1.48, 0.50, clamp((spd - 80) / 870, 0, 1)) + (isHoldEnd ? 0.14 : 0) + dwellTimeBoost, 0.48, 3.10);
      const bx = clamp(((pt.x - sx) * invBw) | 0, 0, DWN - 1);
      const by = clamp(((pt.y - sy) * invBh) | 0, 0, DWN - 1);
      for (let oy = -1; oy <= 1; oy++) {
        const yy = by + oy;
        if (yy < 0 || yy >= DWN) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = bx + ox;
          if (xx < 0 || xx >= DWN) continue;
          const wt = (ox === 0 && oy === 0) ? 1.0 : 0.45;
          const di = yy * DWN + xx;
          dwSum[di] += dw * wt;
          dwCnt[di] += wt;
        }
      }
    }

    const pH = getPaperHeightH();
    const pW = getPaperHeightW();
    const capData = getPaperCapData();

    const paperId = getCurrentPaper().id;
    const capContrast = paperId === 'torinoko' ? 1.15
      : (paperId === 'gasen' || paperId === 'xuan') ? 2.15
      : 1.75;

    let anyInk = false;
    let hasSameLayerMix = false;
    let ax0 = gw - 2, ay0 = gh - 2, ax1 = 1, ay1 = 1;
    for (let gy = 0; gy < gh; gy++) {
      const wy = sy + (gy + 0.5) / scale;
      const hy = clamp((wy * 0.5) | 0, 0, pH - 1);
      const hRow = hy * pW;
      const gRow = gy * gw;
      const dby = clamp(((gy * DWN) / gh) | 0, 0, DWN - 1) * DWN;
      for (let gx = 0; gx < gw; gx++) {
        const idx = gRow + gx;
        const p4 = idx * 4;
        const a = strokePix[p4 + 3] / 255;
        core[idx] = a;

        if (a > 0.04) {
          anyInk = true;
          if (gx < ax0) ax0 = gx;
          if (gx > ax1) ax1 = gx;
          if (gy < ay0) ay0 = gy;
          if (gy > ay1) ay1 = gy;
          const di = dby + clamp(((gx * DWN) / gw) | 0, 0, DWN - 1);
          const dwellMul = dwCnt[di] > 0 ? (dwSum[di] / dwCnt[di]) : 1.0;
          I[idx] = a;
          W[idx] = a * initWaterScale * dwellMul;
          rendered[idx] = a * a;
        }
        if (bgPix && !hasSameLayerMix && bgPix[p4 + 3] >= 12) {
          if (Math.abs(bgPix[p4] - cr) > 28 || Math.abs(bgPix[p4 + 1] - cg) > 28 || Math.abs(bgPix[p4 + 2] - cb) > 28) {
            hasSameLayerMix = true;
          }
        }
        const wx = sx + (gx + 0.5) / scale;
        const hx = clamp((wx * 0.5) | 0, 0, pW - 1);
        const rawCap = capData[hRow + hx];
        const baseCap = 0.5 + (rawCap - 0.5) * capContrast;
        // 実写和紙の起伏＋ワールド固定の2層ノイズ（細かい紙目＋横方向の繊維スジ）を合成
        const fiberScale = paperId === 'torinoko' ? 0.20 : (paperId === 'gasen' || paperId === 'xuan' ? 0.58 : 0.46);
        const fineTooth = vnoise2(wx * 0.34, wy * 0.34) - 0.5;
        const laidFiber = vnoise2(wx * 0.085, wy * 0.30 + fineTooth * 0.6) - 0.5;
        const microMottle = vnoise2(wx * 0.14 + 31.7, wy * 0.14 + 17.3) - 0.5;
        const paperGrain = (fineTooth * 0.52 + laidFiber * 0.62 + microMottle * 0.44) * fiberScale * 1.65;
        capLocal[idx] = clamp(baseCap + paperGrain, 0.02, 1.0);
      }
    }
    if (!anyInk) return;

    const outC = document.createElement('canvas');
    outC.width = gw;
    outC.height = gh;
    const outCtx = outC.getContext('2d');
    const outImg = outCtx.createImageData(gw, gh);
    // 滞留点がある場合はステップ数を最大56まで緩やかに伸ばし、通常運筆は最大40に抑えて軽快に完了させる
    const extraDwellSteps = maxDwellMs > 120
      ? Math.min(16, Math.round(8 * Math.sqrt(Math.min(maxDwellMs, 4000) / 1000)))
      : 0;
    const totalSteps = Math.min(56, Math.round((18 + waterGain * 30) * clamp(paperAbsorb, 0.55, 1.9)) + extraDwellSteps);

    activeWetJobs.push({
      layer,
      sx, sy, bw, bh, gw, gh,
      ax0: Math.max(1, ax0 - 1),
      ay0: Math.max(1, ay0 - 1),
      ax1: Math.min(gw - 2, ax1 + 1),
      ay1: Math.min(gh - 2, ay1 + 1),
      bgPix: hasSameLayerMix ? bgPix : null,
      W, I,
      W2: new Float32Array(n),
      I2: new Float32Array(n),
      core,
      rendered,
      capLocal,
      outC, outCtx, outImg,
      cr, cg, cb,
      waterGain,
      density: opts.density,
      paperAbsorb,
      paperId: getCurrentPaper().id,
      useLight: opts.useLight,
      step: 0,
      totalSteps
    });
    if (activeWetJobs.length > 2) activeWetJobs.shift();
    if (wetRafId == null) {
      wetRafId = requestAnimationFrame(stepWetDiffusion);
    }
  }

  function stepWetDiffusion() {
    wetRafId = null;
    if (activeWetJobs.length === 0) return;

    let anyDrawn = false;
    for (let j = activeWetJobs.length - 1; j >= 0; j--) {
      const job = activeWetJobs[j];
      if (!job || !job.layer || !job.layer.ctx || job.layer.hasInk === false) {
        activeWetJobs.splice(j, 1);
        continue;
      }
      const { gw, gh, capLocal, core, rendered, outImg, bgPix } = job;
      let { W, I, W2, I2 } = job;

      const sub = 2;
      const evap = lerp(0.017, 0.0045, clamp(job.waterGain, 0, 1.5) / 1.5) / Math.max(0.55, job.paperAbsorb);
      const flowRate = (0.33 + job.waterGain * 0.24) * clamp(job.paperAbsorb, 0.65, 1.75);
      const pigmentMob = 0.72;

      const richGlue = clamp((job.density - 0.55) / 0.45, 0, 1);
      const glueMob = lerp(1.0, 0.58, richGlue * (1.0 - clamp((job.waterGain - 0.9) / 0.75, 0, 0.55)));
      const laidX = (job.paperId === 'torinoko') ? 1.0 : 1.28;
      const laidY = (job.paperId === 'torinoko') ? 1.0 : 0.78;
      const flowBase = flowRate * 0.20;
      const nOff0 = -1, nOff1 = 1, nOff2 = -gw, nOff3 = gw;
      const nOff4 = -gw - 1, nOff5 = -gw + 1, nOff6 = gw - 1, nOff7 = gw + 1;
      const invTotalSteps = 1 / Math.max(1, job.totalSteps);

      for (let s = 0; s < sub && job.step < job.totalSteps; s++) {
        job.step++;
        const xMin = job.ax0, xMax = job.ax1, yMin = job.ay0, yMax = job.ay1;
        const lwSlow = 1.0 / Math.sqrt(1.0 + (job.step * invTotalSteps) * 3.4);
        const mobNow = pigmentMob * lwSlow * glueMob;
        W2.set(W);
        I2.set(I);

        for (let y = yMin; y <= yMax; y++) {
          const row = y * gw;
          for (let x = xMin; x <= xMax; x++) {
            const idx = row + x;
            const w0 = W[idx];
            if (w0 <= 0.012) continue;
            const i0 = I[idx];
            if (i0 <= 1e-4) continue;
            const concMob = (i0 / (w0 + 1e-4)) * mobNow;
            let totalOutW = 0, totalOutI = 0, ni, diff, cVal, perm, fW, fI;

            // 繊維の溝（高cap）に沿って毛細管現象で走り、凸部・糊層（低cap）で堰き止められる
            ni = idx + nOff0; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff1; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff2; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff3; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff4; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff5; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff6; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff7; diff = w0 - W[ni];
            if (diff > 0.008) { cVal = capLocal[ni]; perm = 0.28 + cVal * cVal * 1.12; fW = diff * flowBase * perm * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }

            const nextW = W2[idx] - totalOutW - evap;
            W2[idx] = nextW > 0 ? nextW : 0;
            const remI = I2[idx] - totalOutI;
            const coreFloor = core[idx] * 0.82;
            I2[idx] = remI > coreFloor ? remI : coreFloor;
          }
        }
        let tmp;
        tmp = W; W = W2; W2 = tmp;
        tmp = I; I = I2; I2 = tmp;
        if (job.ax0 > 1) job.ax0--;
        if (job.ay0 > 1) job.ay0--;
        if (job.ax1 < gw - 2) job.ax1++;
        if (job.ay1 < gh - 2) job.ay1++;
      }
      job.W = W; job.I = I;
      job.W2 = W2; job.I2 = I2;

      // 主線マスク外の「新しく染み出した増分」のみを合成
      const pix = outImg.data;
      let dirty = false;
      const densityScale = clamp(0.16 + job.density * 0.30, 0.16, 0.46) * (0.62 + job.waterGain * 0.48);
      const baseR = job.cr, baseG = job.cg, baseB = job.cb;
      const outY0 = job.ay0, outY1 = job.ay1, outX0 = job.ax0, outX1 = job.ax1;

      for (let y = outY0; y <= outY1; y++) {
        const row = y * gw;
        for (let x = outX0; x <= outX1; x++) {
          const i = row + x;
          const p4 = i * 4;
          const coreMask = clamp(core[i], 0, 1);
          const c2 = coreMask * coreMask;
          const outside = clamp(1.0 - c2 * c2 * 0.85, 0, 1);
          if (outside <= 0.02) {
            pix[p4 + 3] = 0;
            continue;
          }
          const curI = I[i];
          const delta = curI - rendered[i];
          if (delta <= 0.0025) {
            pix[p4 + 3] = 0;
            continue;
          }
          const curW = W[i];
          const cap = capLocal[i];
          // 外縁がエアブラシ状に均一にならず、繊維の谷だけ先に伸びて毛羽立つ境界にする
          const edgeThresh = lerp(0.21, 0.025, cap);
          const wetFade = clamp((curW - edgeThresh) / 0.13, 0, 1);
          if (wetFade <= 0.005) {
            pix[p4 + 3] = 0;
            continue;
          }
          // 紙の凸部（低cap）はインクが乗りにくく白く抜け、谷・繊維（高cap）に濃く染み込む
          const tooth = clamp((cap - 0.14) / 0.78, 0, 1);
          const fiberMul = lerp(0.16, 1.58, tooth * 0.55 + tooth * tooth * 0.45);
          // 乾き際（低curW帯）の繊維の谷に顔料溜まりを立たせ、すぐ内側をわずかに抜く
          const pinDist = Math.abs(curW - 0.12) / 0.12;
          const pinBand = pinDist < 1.0 ? (1.0 - pinDist * pinDist) : 0.0;
          const innerRelief = clamp((curW - 0.28) / 0.35, 0, 1) * 0.14;
          const pinMul = Math.max(0.75, 1.0 + pinBand * 0.42 * (tooth * tooth) - innerRelief);
          const alpha = clamp(delta * outside * densityScale * wetFade * pinMul * fiberMul, 0, 0.26);
          const a255 = (alpha * 255) | 0;
          if (a255 >= 1) {
            rendered[i] = curI;
            let mr = baseR, mg = baseG, mb = baseB;
            // 同一レイヤー上に「別の色」があるピクセルのみ6波長 Kubelka-Munk 減法混色（同色はアルファ合成のみ）
            if (bgPix) {
              const bgA = bgPix[p4 + 3];
              if (bgA >= 12) {
                const bgr = bgPix[p4], bgg = bgPix[p4 + 1], bgb = bgPix[p4 + 2];
                const diff = Math.abs(bgr - baseR) + Math.abs(bgg - baseG) + Math.abs(bgb - baseB);
                if (diff > 36) {
                  const mixT = clamp((bgA / 255) * (0.34 + job.waterGain * 0.16), 0, 0.52);
                  mixPigmentRgb(baseR, baseG, baseB, bgr, bgg, bgb, mixT, _mixRgbTmp);
                  mr = _mixRgbTmp[0];
                  mg = _mixRgbTmp[1];
                  mb = _mixRgbTmp[2];
                }
              }
            }
            // 滲み縁は人工的な色味シフトを掛けず、その色自身の薄い濃度（alpha）で自然に広げる
            pix[p4] = mr | 0;
            pix[p4 + 1] = mg | 0;
            pix[p4 + 2] = mb | 0;
            pix[p4 + 3] = a255;
            dirty = true;
          } else {
            pix[p4 + 3] = 0;
          }
        }
      }

      if (dirty) {
        job.outCtx.putImageData(outImg, 0, 0, outX0, outY0, outX1 - outX0 + 1, outY1 - outY0 + 1);
        const lCtx = job.layer.ctx;
        lCtx.save();
        lCtx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in lCtx) lCtx.imageSmoothingQuality = 'medium';
        lCtx.globalCompositeOperation = 'source-over';
        lCtx.globalAlpha = 1.0;
        lCtx.drawImage(job.outC, 0, 0, gw, gh, job.sx, job.sy, job.bw, job.bh);
        lCtx.restore();
        anyDrawn = true;
      }

      if (job.step >= job.totalSteps) {
        activeWetJobs.splice(j, 1);
      }
    }

    if (anyDrawn) {
      compositeDisplay(isDrawing() && state.tool === 'brush');
    }
    if (activeWetJobs.length > 0) {
      wetRafId = requestAnimationFrame(stepWetDiffusion);
    }
  }

  return {
    stopAllWetDiffusion,
    enqueueWetDiffusion,
    stepWetDiffusion,
  };
}

export { createWetDiffusionEngine };

// 和紙毛細管セルラー拡散エンジン（滲みリアルタイム計算・軽量版）
import { clamp, lerp, hexToRgbTuple, mixPigmentChannel } from './utils.js';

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
  let wetRafId = null;

  function stopAllWetDiffusion() {
    activeWetJobs.length = 0;
    if (wetRafId != null) {
      cancelAnimationFrame(wetRafId);
      wetRafId = null;
    }
  }

  // 真・和紙毛細管セルラー拡散エンジン（2Dピクセル空間での水分・顔料の異方性浸透＋自然乾燥）
  // 2フィールド(W/I)のみで拡散計算を行い、同一レイヤー上の別色との境界だけ出力時に軽量混色する
  function enqueueWetDiffusion(layer, points, opts) {
    if (!layer || !points || points.length === 0 || !getPaperCapData()) return;
    const water = clamp(opts.water, 0, 1.5);
    if (water <= 0.12) return;
    const paperAbsorb = Number.isFinite(opts.paperBleed) ? clamp(opts.paperBleed, 0, 3) : getPaperAbsorb(opts.paperId);
    if (paperAbsorb < 0.12) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let maxR = state.brushSize * 0.6;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
      const r = (pt.size || state.brushSize) * 0.65;
      if (r > maxR) maxR = r;
    }
    const spreadMargin = Math.ceil(maxR + (14 + water * 28) * clamp(paperAbsorb, 0.5, 2.2));
    const sx = Math.max(0, Math.floor(minX - spreadMargin));
    const sy = Math.max(0, Math.floor(minY - spreadMargin));
    const ex = Math.min(state.sheetW, Math.ceil(maxX + spreadMargin));
    const ey = Math.min(state.sheetH, Math.ceil(maxY + spreadMargin));
    const bw = ex - sx;
    const bh = ey - sy;
    if (bw < 6 || bh < 6) return;

    // 1/2スケールで計算（大面積は自動でさらに間引いてフレーム落ちを防ぐ）
    let scale = 0.5;
    let gw = Math.max(8, Math.ceil(bw * scale));
    let gh = Math.max(8, Math.ceil(bh * scale));
    const maxCells = 110000;
    if (gw * gh > maxCells) {
      const k = Math.sqrt(maxCells / (gw * gh));
      scale *= k;
      gw = Math.max(8, Math.ceil(bw * scale));
      gh = Math.max(8, Math.ceil(bh * scale));
    }
    const n = gw * gh;

    if (!window._wetTmpC) {
      window._wetTmpC = document.createElement('canvas');
      window._wetTmpCtx = window._wetTmpC.getContext('2d', { willReadFrequently: true });
    }
    const tmpC = window._wetTmpC;
    if (tmpC.width !== gw || tmpC.height !== gh) {
      tmpC.width = gw;
      tmpC.height = gh;
    }
    const tmpCtx = window._wetTmpCtx;
    tmpCtx.clearRect(0, 0, gw, gh);
    tmpCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in tmpCtx) tmpCtx.imageSmoothingQuality = 'high';
    tmpCtx.drawImage(strokeCanvas, sx, sy, bw, bh, 0, 0, gw, gh);
    const strokePix = tmpCtx.getImageData(0, 0, gw, gh).data;

    // 表示中レイヤーの既存色を参照（黄＋青→緑など色版をまたいだ湿潤境界でもKubelka-Munk減法混色）
    let bgPix = null;
    if (!opts.useLight) {
      tmpCtx.clearRect(0, 0, gw, gh);
      for (let li = 0; li < state.layers.length; li++) {
        const ol = state.layers[li];
        if (!ol.visible) continue;
        tmpCtx.drawImage(ol.canvas, sx, sy, bw, bh, 0, 0, gw, gh);
      }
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

    const pH = getPaperHeightH();
    const pW = getPaperHeightW();
    const capData = getPaperCapData();

    let anyInk = false;
    let hasSameLayerMix = false;
    let ax0 = gw - 2, ay0 = gh - 2, ax1 = 1, ay1 = 1;
    for (let gy = 0; gy < gh; gy++) {
      const wy = sy + (gy + 0.5) / scale;
      const hy = clamp((wy * 0.5) | 0, 0, pH - 1);
      const hRow = hy * pW;
      const gRow = gy * gw;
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
          I[idx] = a;
          W[idx] = a * initWaterScale;
          rendered[idx] = a;
        }
        if (bgPix && !hasSameLayerMix && bgPix[p4 + 3] > 24) {
          if (Math.abs(bgPix[p4] - cr) > 14 || Math.abs(bgPix[p4 + 1] - cg) > 14 || Math.abs(bgPix[p4 + 2] - cb) > 14) {
            hasSameLayerMix = true;
          }
        }
        const wx = sx + (gx + 0.5) / scale;
        const hx = clamp((wx * 0.5) | 0, 0, pW - 1);
        capLocal[idx] = capData[hRow + hx];
      }
    }
    if (!anyInk) return;

    const outC = document.createElement('canvas');
    outC.width = gw;
    outC.height = gh;
    const outCtx = outC.getContext('2d');
    const outImg = outCtx.createImageData(gw, gh);
    // ステップ数を最大56に抑えつつ1ステップ流量を最適化して軽快に完了させる
    const totalSteps = Math.min(56, Math.round((18 + waterGain * 30) * clamp(paperAbsorb, 0.55, 1.9)));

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
      const { gw, gh, capLocal, core, rendered, outImg, bgPix } = job;
      let { W, I, W2, I2 } = job;

      const sub = 2;
      const evap = lerp(0.017, 0.0045, clamp(job.waterGain, 0, 1.5) / 1.5) / Math.max(0.55, job.paperAbsorb);
      const flowRate = (0.33 + job.waterGain * 0.24) * clamp(job.paperAbsorb, 0.65, 1.75);
      const pigmentMob = 0.86;

      const richGlue = clamp((job.density - 0.55) / 0.45, 0, 1);
      const glueMob = lerp(1.0, 0.58, richGlue * (1.0 - clamp((job.waterGain - 0.9) / 0.75, 0, 0.55)));
      const laidX = (job.paperId === 'torinoko') ? 1.0 : 1.12;
      const laidY = (job.paperId === 'torinoko') ? 1.0 : 0.90;
      const flowBase = flowRate * 0.22;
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
            let totalOutW = 0, totalOutI = 0, ni, diff, fW, fI;

            ni = idx + nOff0; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff1; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff2; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff3; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff4; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff5; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff6; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }
            ni = idx + nOff7; diff = w0 - W[ni];
            if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; totalOutW += fW; totalOutI += fI; }

            const nextW = W2[idx] - totalOutW - evap;
            W2[idx] = nextW > 0 ? nextW : 0;
            const remI = I2[idx] - totalOutI;
            I2[idx] = remI > 0 ? remI : 0;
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
      const densityScale = clamp(0.22 + job.density * 0.46, 0.22, 0.68) * (0.72 + job.waterGain * 0.95);
      const baseR = job.cr, baseG = job.cg, baseB = job.cb;
      const isBaseDark = (baseR * 0.2126 + baseG * 0.7152 + baseB * 0.0722) < 95;
      const outY0 = job.ay0, outY1 = job.ay1, outX0 = job.ax0, outX1 = job.ax1;

      for (let y = outY0; y <= outY1; y++) {
        const row = y * gw;
        for (let x = outX0; x <= outX1; x++) {
          const i = row + x;
          const p4 = i * 4;
          const outside = clamp(1.0 - core[i] * 0.92, 0, 1);
          if (outside <= 0.01) {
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
          const wetFade = clamp(curW / 0.16, 0, 1);
          const pinDist = Math.abs(curW - 0.11) / 0.09;
          const pinBand = pinDist < 1.0 ? (1.0 - pinDist * pinDist) : 0.0;
          const pinMul = 1.0 + pinBand * 0.12 * (0.65 + capLocal[i] * 0.55);
          const alpha = clamp(delta * outside * densityScale * wetFade * pinMul, 0, 0.40);
          const a255 = (alpha * 255) | 0;
          if (a255 >= 1) {
            rendered[i] = curI;
            let mr = baseR, mg = baseG, mb = baseB;
            // 同一レイヤー上に別色がある場合は高速Kubelka-Munk減法混色（黄+青→緑など）
            if (bgPix) {
              const bgA = bgPix[p4 + 3];
              if (bgA > 20) {
                const mixT = clamp((bgA / 255) * (0.34 + job.waterGain * 0.16), 0, 0.52);
                mr = mixPigmentChannel(baseR, bgPix[p4], mixT);
                mg = mixPigmentChannel(baseG, bgPix[p4 + 1], mixT);
                mb = mixPigmentChannel(baseB, bgPix[p4 + 2], mixT);
              }
            }
            const isDarkMix = bgPix ? ((mr * 0.2126 + mg * 0.7152 + mb * 0.0722) < 95) : isBaseDark;
            if (isDarkMix && !job.useLight) {
              const conc = clamp(curI / (curW + 0.05), 0, 1);
              const haloShift = clamp((1.0 - conc) * job.waterGain, 0, 1.0);
              pix[p4] = clamp(Math.round(mr + haloShift * 26), 0, 255);
              pix[p4 + 1] = clamp(Math.round(mg + haloShift * 30), 0, 255);
              pix[p4 + 2] = clamp(Math.round(mb + haloShift * 42), 0, 255);
            } else {
              pix[p4] = mr | 0;
              pix[p4 + 1] = mg | 0;
              pix[p4 + 2] = mb | 0;
            }
            pix[p4 + 3] = a255;
            dirty = true;
          } else {
            pix[p4 + 3] = 0;
          }
        }
      }

      if (dirty) {
        job.outCtx.putImageData(outImg, 0, 0);
        const lCtx = job.layer.ctx;
        lCtx.save();
        lCtx.imageSmoothingEnabled = true;
        if ('imageSmoothingQuality' in lCtx) lCtx.imageSmoothingQuality = 'high';
        lCtx.globalCompositeOperation = (job.useLight || job.bgPix) ? 'source-over' : 'multiply';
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

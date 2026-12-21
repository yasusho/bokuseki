// 和紙毛細管セルラー拡散エンジン（滲みリアルタイム計算）
(function (global) {
  'use strict';

  const { clamp, lerp, hexToRgbTuple } = global.BokusekiUtils;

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
  // ストロークのバウンディング領域だけを1/2スケールで切り出し、paperCapData(和紙繊維透過率)に沿って
  // 連続的な有機輪郭の「本物の滲み」をリアルタイム生成する（主線内部はcoreMaskで完全保護）
  function enqueueWetDiffusion(layer, points, opts) {
    if (!layer || !points || points.length === 0 || !getPaperCapData()) return;
    const water = clamp(opts.water, 0, 1.5);
    if (water <= 0.12) return;
    const paperAbsorb = Number.isFinite(opts.paperBleed) ? clamp(opts.paperBleed, 0, 3) : getPaperAbsorb(opts.paperId);
    if (paperAbsorb < 0.12) return;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.min(260, Math.round(state.brushSize * 1.15 + 34 + water * 78 * paperAbsorb));
    const sx = Math.max(0, Math.floor(minX - pad));
    const sy = Math.max(0, Math.floor(minY - pad));
    const ex = Math.min(state.sheetW, Math.ceil(maxX + pad));
    const ey = Math.min(state.sheetH, Math.ceil(maxY + pad));
    const bw = ex - sx;
    const bh = ey - sy;
    if (bw < 6 || bh < 6) return;

    // 単色高速化＋有効矩形トラッキングにより、高精細440px（scale上限0.5）でも軽量に滑らかな滲みを生成
    const maxDim = Math.max(bw, bh);
    const scale = Math.min(0.5, 440 / Math.max(1, maxDim));
    const gw = Math.max(6, Math.ceil(bw * scale));
    const gh = Math.max(6, Math.ceil(bh * scale));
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

    // 既存レイヤー＋他の表示中レイヤーの墨色を取得（一色一レイヤーでも色同士が境界で自然に混ざる）
    tmpCtx.clearRect(0, 0, gw, gh);
    if (state.layers.length > 1) {
      for (const ol of state.layers) {
        if (!ol.visible) continue;
        tmpCtx.drawImage(ol.canvas, sx, sy, bw, bh, 0, 0, gw, gh);
      }
    } else {
      tmpCtx.drawImage(layer.canvas, sx, sy, bw, bh, 0, 0, gw, gh);
    }
    const bgPix = tmpCtx.getImageData(0, 0, gw, gh).data;

    const [cr, cg, cb] = hexToRgbTuple(opts.color);
    const W = new Float32Array(n);
    const I = new Float32Array(n);
    const core = new Float32Array(n);
    const rendered = new Float32Array(n);
    const capLocal = new Float32Array(n);
    const waterGain = clamp((water - 0.08) / 0.82, 0, 1.65);
    const initWaterScale = 1.15 + waterGain * 3.15 * clamp(paperAbsorb, 0.4, 2.2);

    let anyInk = false;
    let hasBgMix = false;
    let ax0 = gw - 2, ay0 = gh - 2, ax1 = 1, ay1 = 1;
    for (let gy = 0; gy < gh; gy++) {
      const wy = sy + (gy + 0.5) / scale;
      const hy = clamp((wy * 0.5) | 0, 0, getPaperHeightH() - 1);
      const hRow = hy * getPaperHeightW();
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
          rendered[idx] = a; // 既に描かれている主線分は増分描画対象外
          if (!hasBgMix && bgPix[p4 + 3] > 20) {
            if (Math.abs(bgPix[p4] - cr) > 10 || Math.abs(bgPix[p4 + 1] - cg) > 10 || Math.abs(bgPix[p4 + 2] - cb) > 10) {
              hasBgMix = true;
            }
          }
        }
        const wx = sx + (gx + 0.5) / scale;
        const hx = clamp((wx * 0.5) | 0, 0, getPaperHeightW() - 1);
        capLocal[idx] = getPaperCapData()[hRow + hx];
      }
    }
    if (!anyInk) return;

    let R = null, G = null, B = null, R2 = null, G2 = null, B2 = null;
    if (hasBgMix) {
      R = new Float32Array(n);
      G = new Float32Array(n);
      B = new Float32Array(n);
      R2 = new Float32Array(n);
      G2 = new Float32Array(n);
      B2 = new Float32Array(n);
      // 減法混色（幾何平均ベース）で青×黄→緑、朱×藍→紫など濁りの少ない水彩・墨彩の混色を実現
      for (let idx = 0; idx < n; idx++) {
        const a = I[idx];
        if (a <= 0) continue;
        const p4 = idx * 4;
        const bgA = bgPix[p4 + 3] / 255;
        if (bgA > 0.06) {
          const t = clamp(bgA * (0.42 + waterGain * 0.24), 0, 0.62);
          const inv = 1 - t;
          const sr = Math.max(1, cr) / 255, dr = Math.max(1, bgPix[p4]) / 255;
          const sg = Math.max(1, cg) / 255, dg = Math.max(1, bgPix[p4 + 1]) / 255;
          const sb = Math.max(1, cb) / 255, db = Math.max(1, bgPix[p4 + 2]) / 255;
          R[idx] = a * (Math.pow(sr, inv) * Math.pow(dr, t) * 255);
          G[idx] = a * (Math.pow(sg, inv) * Math.pow(dg, t) * 255);
          B[idx] = a * (Math.pow(sb, inv) * Math.pow(db, t) * 255);
        } else {
          R[idx] = a * cr;
          G[idx] = a * cg;
          B[idx] = a * cb;
        }
      }
    }

    const outC = document.createElement('canvas');
    outC.width = gw;
    outC.height = gh;
    const outCtx = outC.getContext('2d');
    const outImg = outCtx.createImageData(gw, gh);
    const totalSteps = Math.min(96, Math.round((24 + waterGain * 48) * clamp(paperAbsorb, 0.55, 2.0)));

    activeWetJobs.push({
      layer,
      sx, sy, bw, bh, gw, gh,
      ax0: Math.max(1, ax0 - 1),
      ay0: Math.max(1, ay0 - 1),
      ax1: Math.min(gw - 2, ax1 + 1),
      ay1: Math.min(gh - 2, ay1 + 1),
      hasBgMix,
      W, I, R, G, B,
      W2: new Float32Array(n),
      I2: new Float32Array(n),
      R2, G2, B2,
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
      const { gw, gh, capLocal, core, rendered, outImg, hasBgMix } = job;
      let { W, I, R, G, B, W2, I2, R2, G2, B2 } = job;

      // 1フレームあたり2ステップの毛細管セルラー拡散（単色時はW/Iのみ計算して大幅高速化）
      const sub = 2;
      const evap = lerp(0.015, 0.0038, clamp(job.waterGain, 0, 1.5) / 1.5) / Math.max(0.55, job.paperAbsorb);
      const flowRate = (0.29 + job.waterGain * 0.22) * clamp(job.paperAbsorb, 0.65, 1.75);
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
        // 有効矩形を1pxずつ広げ、空白マージンの無駄スキャンを回避
        const xMin = job.ax0, xMax = job.ax1, yMin = job.ay0, yMax = job.ay1;
        const lwSlow = 1.0 / Math.sqrt(1.0 + (job.step * invTotalSteps) * 3.8);
        const mobNow = pigmentMob * lwSlow * glueMob;
        W2.set(W);
        I2.set(I);
        if (hasBgMix) {
          R2.set(R); G2.set(G); B2.set(B);
          for (let y = yMin; y <= yMax; y++) {
            const row = y * gw;
            for (let x = xMin; x <= xMax; x++) {
              const idx = row + x;
              const w0 = W[idx];
              if (w0 <= 0.012) continue;
              const i0 = I[idx];
              if (i0 <= 1e-4) continue;
              const concMob = (i0 / (w0 + 1e-4)) * mobNow;
              const r0 = R[idx] / i0;
              const g0 = G[idx] / i0;
              const b0 = B[idx] / i0;
              let totalOutW = 0, totalOutI = 0, ni, diff, fW, fI;

              ni = idx + nOff0; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff1; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidX; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff2; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff3; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * laidY; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff4; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff5; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff6; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }
              ni = idx + nOff7; diff = w0 - W[ni];
              if (diff > 0.008) { fW = diff * flowBase * (0.65 + capLocal[ni] * 0.50) * 0.55; fI = fW * concMob; W2[ni] += fW; I2[ni] += fI; R2[ni] += fI * r0; G2[ni] += fI * g0; B2[ni] += fI * b0; totalOutW += fW; totalOutI += fI; }

              const nextW = W2[idx] - totalOutW - evap;
              W2[idx] = nextW > 0 ? nextW : 0;
              const remI = I2[idx] - totalOutI;
              if (remI > 0) {
                I2[idx] = remI; R2[idx] = remI * r0; G2[idx] = remI * g0; B2[idx] = remI * b0;
              } else {
                I2[idx] = 0; R2[idx] = 0; G2[idx] = 0; B2[idx] = 0;
              }
            }
          }
          let t;
          t = R; R = R2; R2 = t;
          t = G; G = G2; G2 = t;
          t = B; B = B2; B2 = t;
        } else {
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
        }
        let t;
        t = W; W = W2; W2 = t;
        t = I; I = I2; I2 = t;
        if (job.ax0 > 1) job.ax0--;
        if (job.ay0 > 1) job.ay0--;
        if (job.ax1 < gw - 2) job.ax1++;
        if (job.ay1 < gh - 2) job.ay1++;
      }
      job.W = W; job.I = I; job.R = R; job.G = G; job.B = B;
      job.W2 = W2; job.I2 = I2; job.R2 = R2; job.G2 = G2; job.B2 = B2;

      // 主線マスク外の「新しく染み出した増分」のみを量子化ムラなしでレイヤーへ合成
      const pix = outImg.data;
      let dirty = false;
      const densityScale = clamp(0.22 + job.density * 0.46, 0.22, 0.68) * (0.72 + job.waterGain * 0.95);
      const isBaseDark = (job.cr * 0.2126 + job.cg * 0.7152 + job.cb * 0.0722) < 95;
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
          if (delta <= 0.002) {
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
            const mr = hasBgMix ? (curI > 1e-4 ? R[i] / curI : job.cr) : job.cr;
            const mg = hasBgMix ? (curI > 1e-4 ? G[i] / curI : job.cg) : job.cg;
            const mb = hasBgMix ? (curI > 1e-4 ? B[i] / curI : job.cb) : job.cb;
            const isDarkMix = hasBgMix ? ((mr * 0.2126 + mg * 0.7152 + mb * 0.0722) < 95) : isBaseDark;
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
        lCtx.globalCompositeOperation = job.useLight ? 'source-over' : 'multiply';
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

  global.BokusekiDiffusion = { createWetDiffusionEngine };
})(window);

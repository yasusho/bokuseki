// 落款スタンプ描画モジュール
import { clamp, lerp } from './utils.js';
import { syncElementsDisplay } from './ui-helpers.js';

  function stampRakkanSeal(layer, cx, cy, state, samplePaperHeight) {
    if (!layer) return;
    const size = clamp(Number(state.sealSize) || 96, 36, 240);
    const chip = clamp(state.sealChip != null ? state.sealChip : 0.45, 0, 1);
    const pad = 6;
    const off = document.createElement('canvas');
    off.width = size + pad * 2;
    off.height = size + pad * 2;
    const ox = off.getContext('2d');
    const half = size * 0.5;
    const oxC = half + pad;
    const oyC = half + pad;
    const col = state.color || '#CF3A2C';

    if (state.sealImg) {
      // カスタム印画像：透過PNGはそのまま、白背景画像は明度からインク部分だけ抜いて現在色で着色
      const iw = state.sealImg.naturalWidth || state.sealImg.width;
      const ih = state.sealImg.naturalHeight || state.sealImg.height;
      if (iw > 0 && ih > 0) {
        const sc = Math.min(size / iw, size / ih);
        const dw = iw * sc;
        const dh = ih * sc;
        const dx = oxC - dw * 0.5;
        const dy = oyC - dh * 0.5;
        ox.drawImage(state.sealImg, dx, dy, dw, dh);
        const idata = ox.getImageData(0, 0, off.width, off.height);
        const d = idata.data;
        const rx0 = Math.max(0, Math.floor(dx) + 1);
        const ry0 = Math.max(0, Math.floor(dy) + 1);
        const rx1 = Math.min(off.width, Math.ceil(dx + dw) - 1);
        const ry1 = Math.min(off.height, Math.ceil(dy + dh) - 1);
        let transparentPx = 0;
        let sampledPx = 0;
        for (let y = ry0; y < ry1; y += 2) {
          for (let x = rx0; x < rx1; x += 2) {
            sampledPx++;
            if (d[(y * off.width + x) * 4 + 3] < 240) transparentPx++;
          }
        }
        const hasTransparent = sampledPx > 0 && transparentPx > Math.max(4, sampledPx * 0.02);
        if (!hasTransparent) {
          for (let i = 0; i < d.length; i += 4) {
            const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
            d[i + 3] = Math.round(clamp((0.92 - lum) / 0.55, 0, 1) * d[i + 3]);
          }
          ox.putImageData(idata, 0, 0);
        }
        ox.globalCompositeOperation = 'source-in';
        ox.fillStyle = col;
        ox.fillRect(0, 0, off.width, off.height);
        ox.globalCompositeOperation = 'source-over';
      }
    } else {
      const text = (String(state.sealText || '墨').trim() || '墨').slice(0, 9);
      const shape = state.sealShape === 'circle' ? 'circle' : 'square';
      const style = state.sealStyle === 'shubun' ? 'shubun' : 'hakubun';

      ox.save();
      if (style === 'hakubun') {
        ox.fillStyle = col;
        ox.beginPath();
        if (shape === 'circle') {
          ox.arc(oxC, oyC, half * 0.95, 0, Math.PI * 2);
        } else {
          const rr = Math.max(3, size * 0.05);
          ox.roundRect(pad + 1, pad + 1, size - 2, size - 2, rr);
        }
        ox.fill();
        ox.globalCompositeOperation = 'destination-out';
        ox.fillStyle = '#000';
      } else {
        ox.strokeStyle = col;
        ox.lineWidth = Math.max(4, size * 0.088);
        ox.beginPath();
        if (shape === 'circle') {
          ox.arc(oxC, oyC, half * 0.89, 0, Math.PI * 2);
        } else {
          const rr = Math.max(3, size * 0.045);
          ox.roundRect(pad + size * 0.04, pad + size * 0.04, size * 0.92, size * 0.92, rr);
        }
        ox.stroke();
        ox.fillStyle = col;
      }

      // 篆書風フォント優先（または Zen Maru Gothic）＋実描画バウンディングボックス基準で厳密に中央配置
      ox.textAlign = 'center';
      ox.textBaseline = 'alphabetic';
      const fontFam = getSealFontFamily(state.sealFont);
      const drawCenteredChar = (ch, tx, ty, sx = 1, sy = 1) => {
        const m = ox.measureText(ch);
        const dx = (Number.isFinite(m.actualBoundingBoxLeft) && Number.isFinite(m.actualBoundingBoxRight))
          ? (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) * 0.5
          : 0;
        const dy = (Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent))
          ? (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * 0.5
          : 0;
        ox.save();
        ox.translate(tx, ty);
        if (sx !== 1 || sy !== 1) ox.scale(sx, sy);
        ox.fillText(ch, dx, dy);
        ox.restore();
      };

      const chars = Array.from(text);
      if (chars.length === 1) {
        ox.font = `400 ${Math.round(size * 0.78)}px ${fontFam}`;
        drawCenteredChar(chars[0], oxC, oyC);
      } else if (chars.length === 2) {
        // 2文字：右横書き（右→左）＋縦方向に引き伸ばして印面いっぱいへ埋める
        const vScale = shape === 'circle' ? 1.48 : 1.85;
        const hScale = shape === 'circle' ? 0.90 : 0.96;
        ox.font = `400 ${Math.round(size * 0.43)}px ${fontFam}`;
        drawCenteredChar(chars[0], oxC + size * 0.21, oyC, hScale, vScale);
        drawCenteredChar(chars[1], oxC - size * 0.21, oyC, hScale, vScale);
      } else if (chars.length === 3) {
        // 3文字：右列2文字（上→下）・左列1文字を縦方向に引き伸ばして印面いっぱいへ埋める
        const vScale = shape === 'circle' ? 1.50 : 1.92;
        const hScale = shape === 'circle' ? 0.92 : 0.98;
        ox.font = `400 ${Math.round(size * 0.40)}px ${fontFam}`;
        drawCenteredChar(chars[0], oxC + size * 0.21, oyC - size * 0.205);
        drawCenteredChar(chars[1], oxC + size * 0.21, oyC + size * 0.205);
        drawCenteredChar(chars[2], oxC - size * 0.21, oyC, hScale, vScale);
      } else if (chars.length === 4) {
        ox.font = `400 ${Math.round(size * 0.39)}px ${fontFam}`;
        drawCenteredChar(chars[0], oxC + size * 0.205, oyC - size * 0.205);
        drawCenteredChar(chars[1], oxC + size * 0.205, oyC + size * 0.205);
        drawCenteredChar(chars[2], oxC - size * 0.205, oyC - size * 0.205);
        drawCenteredChar(chars[3], oxC - size * 0.205, oyC + size * 0.205);
      } else {
        // 5〜9文字：伝統的な配字（右→左へ列、各列は上→下）
        const colCounts = chars.length === 5 ? [3, 2]
          : chars.length === 6 ? [3, 3]
          : chars.length === 7 ? [3, 2, 2]
          : chars.length === 8 ? [3, 3, 2]
          : [3, 3, 3];
        const numCols = colCounts.length;
        const maxRows = Math.max(...colCounts);
        const spanX = shape === 'circle' ? size * 0.66 : size * 0.78;
        const spanY = shape === 'circle' ? size * 0.68 : size * 0.80;
        const cellW = spanX / numCols;
        const cellH = spanY / maxRows;
        const fontSize = Math.round(Math.min(cellW, cellH) * 0.96);
        ox.font = `400 ${fontSize}px ${fontFam}`;
        let idx = 0;
        for (let c = 0; c < numCols; c++) {
          const rows = colCounts[c];
          const tx = oxC + (spanX * 0.5) - cellW * (c + 0.5);
          const rowStep = spanY / rows;
          const sy = rows < maxRows ? (maxRows / rows) * 0.92 : 1;
          const sx = numCols === 2 ? 1.05 : 1;
          for (let r = 0; r < rows && idx < chars.length; r++) {
            const ty = oyC - (spanY * 0.5) + rowStep * (r + 0.5);
            drawCenteredChar(chars[idx++], tx, ty, sx, sy);
          }
        }
      }
      ox.restore();
    }

    // 簡易ハッシュ＆2Dバリューノイズ（印泥の厚みムラ・石の欠け用・超軽量）
    const seed = Math.random() * 10000;
    const hash2 = (x, y) => {
      const s = Math.sin(x * 127.1 + y * 311.7 + seed) * 43758.5453123;
      return s - Math.floor(s);
    };
    const vnoise = (x, y) => {
      const ix = Math.floor(x), iy = Math.floor(y);
      const fx = x - ix, fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy), b = hash2(ix + 1, iy);
      const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
      return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
    };

    const isCircle = !state.sealImg && state.sealShape === 'circle';
    const scaleS = Math.max(0.6, size / 96);

    // 1. 撃辺（げきへん）：辺欄・四隅に不規則な小欠けを寄せて自然な石彫りの表情を出す
    if (chip > 0.02) {
      const isShubun = !state.sealImg && state.sealStyle === 'shubun';
      ox.save();
      ox.globalCompositeOperation = 'destination-out';
      ox.fillStyle = '#000';

      const notchCount = Math.round(4 + chip * 12);
      const depthScale = isShubun ? 0.58 : 0.78;
      const widthScale = isShubun ? 0.72 : 0.88;
      for (let i = 0; i < notchCount; i++) {
        let ex, ey, inAngle;
        const isBold = Math.random() < 0.22;
        if (isCircle) {
          const ang = Math.random() * Math.PI * 2;
          const rr = half * (isShubun ? 0.94 : 0.96);
          ex = oxC + Math.cos(ang) * rr;
          ey = oyC + Math.sin(ang) * rr;
          inAngle = ang + Math.PI;
        } else {
          const side = Math.floor(Math.random() * 4);
          let t = Math.random();
          if (Math.random() < 0.35) {
            t = Math.random() < 0.5 ? Math.random() * 0.20 : 0.80 + Math.random() * 0.20;
          } else {
            t = 0.12 + Math.random() * 0.76;
          }
          const inset = isShubun ? size * 0.035 : 0.5;
          if (side === 0) { ex = pad + t * size; ey = pad + inset; inAngle = Math.PI * 0.5; }
          else if (side === 1) { ex = pad + size - inset; ey = pad + t * size; inAngle = Math.PI; }
          else if (side === 2) { ex = pad + t * size; ey = pad + size - inset; inAngle = -Math.PI * 0.5; }
          else { ex = pad + inset; ey = pad + t * size; inAngle = 0; }
        }
        const nx = Math.cos(inAngle), ny = Math.sin(inAngle);
        const tx = -ny, ty = nx;

        const subCount = isBold ? 3 : (Math.random() < 0.55 ? 2 : 1);
        for (let s = 0; s < subCount; s++) {
          const offsetT = s === 0 ? 0 : (Math.random() - 0.5) * 4.5 * scaleS;
          const subX = ex + tx * offsetT;
          const subY = ey + ty * offsetT;
          const halfW = (isBold ? (0.9 + Math.random() * (1.8 + chip * 2.6)) : (0.45 + Math.random() * (0.95 + chip * 1.4))) * scaleS * widthScale * (s === 0 ? 1 : 0.7);
          const depth = (isBold ? (1.8 + Math.random() * (2.6 + chip * 5.2)) : (0.9 + Math.random() * (1.6 + chip * 2.6))) * scaleS * depthScale * (s === 0 ? 1 : 0.65);
          const skew = (Math.random() - 0.5) * halfW * 1.8;

          ox.globalAlpha = 0.78 + Math.random() * 0.22;
          ox.beginPath();
          ox.moveTo(subX - tx * halfW - nx * 2.5, subY - ty * halfW - ny * 2.5);
          ox.lineTo(subX + tx * halfW - nx * 2.5, subY + ty * halfW - ny * 2.5);
          ox.lineTo(subX + tx * (halfW * 0.62 + skew * 0.35) + nx * depth * (0.38 + Math.random() * 0.2), subY + ty * (halfW * 0.62 + skew * 0.35) + ny * depth * (0.38 + Math.random() * 0.2));
          ox.lineTo(subX + tx * skew + nx * depth, subY + ty * skew + ny * depth);
          ox.lineTo(subX + tx * (-halfW * 0.45 + skew * 0.4) + nx * depth * (0.42 + Math.random() * 0.25), subY + ty * (-halfW * 0.45 + skew * 0.4) + ny * depth * (0.42 + Math.random() * 0.25));
          ox.closePath();
          ox.fill();
        }
      }
      ox.restore();
    }

    // 2. 印泥×和紙の転写（縁溜まり・押し圧のムラ・紙目の谷抜けでハンコ感を強調）
    const img = ox.getImageData(0, 0, off.width, off.height);
    const d = img.data;
    const W = off.width;
    const H = off.height;
    const pressAngle = Math.random() * Math.PI * 2;
    const pDx = Math.cos(pressAngle);
    const pDy = Math.sin(pressAngle);
    const tiltBias = 0.16 + Math.random() * 0.14;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        const a0 = d[idx + 3];
        if (a0 === 0) continue;

        const nx = (x - oxC) / half;
        const ny = (y - oyC) / half;
        const distNorm = isCircle ? Math.hypot(nx, ny) : Math.max(Math.abs(nx), Math.abs(ny));

        if (a0 > 12 && a0 < 245) {
          const edgeWarp = (vnoise(x * 0.30, y * 0.30) - 0.5) * (80 + chip * 85);
          if (a0 + edgeWarp < 105) {
            d[idx + 3] = 0;
            continue;
          }
        }

        const wx = cx - half + (x - pad);
        const wy = cy - half + (y - pad);
        const paperH = samplePaperHeight(wx, wy);

        const nLow = vnoise(x * 0.06, y * 0.06);
        const nMid = vnoise(x * 0.22 + 9.1, y * 0.22 - 4.7);
        const pressGrad = clamp(1.0 + (nx * pDx + ny * pDy) * tiltBias, 0.72, 1.16);
        const rimBoost = distNorm > 0.78 ? clamp((distNorm - 0.78) / 0.18, 0, 1) * 0.16 : 0;
        const inkCov = clamp((paperH * 0.56 + nLow * 0.34 + nMid * 0.16 + rimBoost) * pressGrad - 0.05, 0, 1);

        let alphaMul = 1.0;
        if (inkCov < 0.26) {
          alphaMul = lerp(0.06, 0.56, inkCov / 0.26);
        } else if (inkCov < 0.48) {
          alphaMul = lerp(0.56, 0.94, (inkCov - 0.26) / 0.22);
        } else {
          alphaMul = lerp(0.94, 1.0, (inkCov - 0.48) / 0.52);
        }

        const shade = lerp(1.07, 0.86, clamp(nLow * 0.55 + rimBoost * 2.4, 0, 1));
        d[idx] = clamp(Math.round(d[idx] * shade), 0, 255);
        d[idx + 1] = clamp(Math.round(d[idx + 1] * (shade * 0.96)), 0, 255);
        d[idx + 2] = clamp(Math.round(d[idx + 2] * (shade * 0.94)), 0, 255);
        d[idx + 3] = clamp(Math.round(a0 * alphaMul), 0, 255);
      }
    }
    ox.putImageData(img, 0, 0);

    // ごくわずかな手押しの傾き（±1.5°）を付けて押印＋和紙への油分のにじみ（印泥ハロ）
    const rot = (Math.random() - 0.5) * 0.052;
    const bleedR = clamp(size * 0.025, 1.6, 4.0);
    layer.ctx.save();
    layer.ctx.globalCompositeOperation = 'source-over';
    layer.ctx.translate(cx, cy);
    layer.ctx.rotate(rot);
    layer.ctx.save();
    layer.ctx.globalAlpha = 0.30;
    layer.ctx.shadowColor = col;
    layer.ctx.shadowBlur = bleedR * 2.2;
    layer.ctx.shadowOffsetX = 0;
    layer.ctx.shadowOffsetY = 0;
    layer.ctx.drawImage(off, -oxC, -oyC);
    layer.ctx.restore();
    layer.ctx.drawImage(off, -oxC, -oyC);
    layer.ctx.restore();
  }

function getSealFontFamily(sealFont) {
  if (sealFont === 'zen-maru') {
    return "'Zen Maru Gothic','Hiragino Maru Gothic ProN','Yu Gothic',sans-serif";
  }
  return "'Yuji Syuku','DFTensho-W3','Hiragino Kaku Gothic ProN','Yu Gothic',serif";
}

function syncSealImgRows(hasImg, clearBtn) {
  syncElementsDisplay(['sealTextRow', 'sealFontRow', 'sealShapeRow', 'sealStyleRow'], !hasImg);
  if (clearBtn) clearBtn.style.display = hasImg ? '' : 'none';
}

export { stampRakkanSeal, syncSealImgRows, getSealFontFamily };

// 落款スタンプ描画モジュール
(function (global) {
  'use strict';

  const { clamp, lerp } = global.BokusekiUtils;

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
    const col = state.color || '#C4362C';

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
        let hasTransparent = false;
        for (let i = 3; i < d.length; i += 16) {
          if (d[i] < 240) { hasTransparent = true; break; }
        }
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
      const text = (String(state.sealText || '墨').trim() || '墨').slice(0, 4);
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
        ox.lineWidth = Math.max(3.5, size * 0.075);
        ox.beginPath();
        if (shape === 'circle') {
          ox.arc(oxC, oyC, half * 0.90, 0, Math.PI * 2);
        } else {
          const rr = Math.max(3, size * 0.05);
          ox.roundRect(pad + size * 0.035, pad + size * 0.035, size * 0.93, size * 0.93, rr);
        }
        ox.stroke();
        ox.fillStyle = col;
      }

      // 篆書風フォント優先（端末にあれば使用、無ければ等幅太字系で明朝体を回避）
      ox.textAlign = 'center';
      ox.textBaseline = 'middle';
      const fontFam = "'Yuji Syuku','DFTensho-W3','Hiragino Kaku Gothic ProN','Yu Gothic',serif";
      const chars = Array.from(text);
      if (chars.length === 1) {
        ox.font = `400 ${Math.round(size * 0.84)}px ${fontFam}`;
        ox.fillText(chars[0], oxC, oyC + size * 0.03);
      } else if (chars.length === 2) {
        ox.font = `400 ${Math.round(size * 0.50)}px ${fontFam}`;
        ox.fillText(chars[0], oxC, oyC - size * 0.215);
        ox.fillText(chars[1], oxC, oyC + size * 0.235);
      } else if (chars.length === 3) {
        ox.font = `400 ${Math.round(size * 0.44)}px ${fontFam}`;
        ox.fillText(chars[0], oxC + size * 0.22, oyC - size * 0.215);
        ox.fillText(chars[1], oxC + size * 0.22, oyC + size * 0.225);
        ox.fillText(chars[2], oxC - size * 0.22, oyC + size * 0.01);
      } else {
        ox.font = `400 ${Math.round(size * 0.43)}px ${fontFam}`;
        ox.fillText(chars[0], oxC + size * 0.215, oyC - size * 0.21);
        ox.fillText(chars[1], oxC + size * 0.215, oyC + size * 0.225);
        ox.fillText(chars[2], oxC - size * 0.215, oyC - size * 0.21);
        ox.fillText(chars[3], oxC - size * 0.215, oyC + size * 0.225);
      }
      ox.restore();
    }

    // 撃辺（げきへん）：外周縁の石彫り欠け・辺欄のゆらぎを不規則に彫り込む
    if (chip > 0.02) {
      ox.save();
      ox.globalCompositeOperation = 'destination-out';
      ox.fillStyle = '#000';
      const chipCount = Math.round((14 + chip * 44) * Math.max(0.7, size / 96));
      const isCircle = !state.sealImg && state.sealShape === 'circle';
      for (let i = 0; i < chipCount; i++) {
        let ex, ey;
        if (isCircle) {
          const ang = Math.random() * Math.PI * 2;
          const rr = half * (0.87 + Math.random() * 0.12);
          ex = oxC + Math.cos(ang) * rr;
          ey = oyC + Math.sin(ang) * rr;
        } else {
          const side = Math.floor(Math.random() * 4);
          const t = Math.random();
          const edgeJitter = (Math.random() - 0.35) * size * 0.045;
          if (side === 0) { ex = pad + t * size; ey = pad + 2 + edgeJitter; }
          else if (side === 1) { ex = pad + size - 2 - edgeJitter; ey = pad + t * size; }
          else if (side === 2) { ex = pad + t * size; ey = pad + size - 2 - edgeJitter; }
          else { ex = pad + 2 + edgeJitter; ey = pad + t * size; }
        }
        const rw = (1.2 + Math.random() * (2.6 + chip * 5.2)) * Math.max(0.65, size / 96);
        const rh = (0.9 + Math.random() * (1.8 + chip * 3.4)) * Math.max(0.65, size / 96);
        ox.globalAlpha = 0.72 + Math.random() * 0.28;
        ox.beginPath();
        ox.ellipse(ex, ey, rw, rh, Math.random() * Math.PI, 0, Math.PI * 2);
        ox.fill();
      }
      ox.restore();
    }

    // 印泥と和紙の凹凸による微細な掠れ抜け
    ox.save();
    ox.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < Math.round(size * 1.3); i++) {
      const rx = pad + Math.random() * size;
      const ry = pad + Math.random() * size;
      const h = samplePaperHeight(cx - half + rx - pad, cy - half + ry - pad);
      if (h < 0.34) {
        ox.globalAlpha = lerp(0.16, 0.50, (0.34 - h) / 0.34);
        ox.beginPath();
        ox.arc(rx, ry, 0.5 + Math.random() * 1.3, 0, Math.PI * 2);
        ox.fill();
      }
    }
    ox.restore();

    layer.ctx.save();
    layer.ctx.globalCompositeOperation = 'source-over';
    layer.ctx.drawImage(off, cx - oxC, cy - oyC);
    layer.ctx.restore();
  }


  global.BokusekiSeal = { stampRakkanSeal };
})(window);

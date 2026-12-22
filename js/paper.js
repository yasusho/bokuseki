// 和紙テクスチャ描画・凹凸/毛細管透過率マップ生成モジュール
import { clamp } from './utils.js';

  function createPaperEngine(deps) {
    const { paperCanvas, paperCtx, state, el, BUILTIN_PAPER_IMGS, ensureBufferSizes, getCurrentPaper, drawPaperGuides } = deps;

  function renderPaper() {
    paperCanvas.width = state.sheetW;
    paperCanvas.height = state.sheetH;
    ensureBufferSizes();

    const paper = getCurrentPaper();
    el.frame.style.background = paper.bg;

    paperCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in paperCtx) paperCtx.imageSmoothingQuality = 'high';
    paperCtx.fillStyle = paper.bg;
    paperCtx.fillRect(0, 0, state.sheetW, state.sheetH);

    if (state.customPaperImg) {
      const img = state.customPaperImg;
      const sw = state.sheetW;
      const sh = state.sheetH;
      const scale = Math.max(sw / Math.max(1, img.width), sh / Math.max(1, img.height));
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (sw - dw) * 0.5;
      const dy = (sh - dh) * 0.5;
      paperCtx.drawImage(img, dx, dy, dw, dh);
      if (state.customBg) {
        paperCtx.save();
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.65;
        paperCtx.fillStyle = state.customBg;
        paperCtx.fillRect(0, 0, sw, sh);
        paperCtx.restore();
      }
      buildPaperHeightMapFromCanvas(paperCanvas);
      drawPaperGuides(paper);
      return;
    }

    const texKey = (paper.id === 'indigo' || paper.id === 'sumi')
      ? 'dark'
      : (paper.id === 'torinoko' ? 'torinoko' : 'washi');
    const builtinImg = BUILTIN_PAPER_IMGS[texKey];
    if (builtinImg && builtinImg.complete && builtinImg.naturalWidth > 0) {
      const sw = state.sheetW;
      const sh = state.sheetH;
      const scale = Math.max(sw / builtinImg.naturalWidth, sh / builtinImg.naturalHeight);
      const dw = builtinImg.naturalWidth * scale;
      const dh = builtinImg.naturalHeight * scale;
      const dx = (sw - dw) * 0.5;
      const dy = (sh - dh) * 0.5;
      paperCtx.drawImage(builtinImg, dx, dy, dw, dh);
      // テクスチャ画像内の微細な継ぎ目・格子ムラを、低不透明度の反転オーバーレイ＋紙地ベールで自然に均す
      paperCtx.save();
      paperCtx.globalAlpha = 0.22;
      paperCtx.translate(sw, sh);
      paperCtx.scale(-1, -1);
      paperCtx.drawImage(builtinImg, dx, dy, dw, dh);
      paperCtx.restore();
      paperCtx.save();
      paperCtx.globalAlpha = 0.18;
      paperCtx.fillStyle = paper.bg;
      paperCtx.fillRect(0, 0, sw, sh);
      paperCtx.restore();

      paperCtx.save();
      if (state.customBg) {
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.65;
        paperCtx.fillStyle = state.customBg;
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'xuan') {
        paperCtx.globalCompositeOperation = 'screen';
        paperCtx.globalAlpha = 0.24;
        paperCtx.fillStyle = '#FFFFFF';
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'hanshi') {
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.28;
        paperCtx.fillStyle = '#F6F1E5';
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'gasen') {
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.45;
        paperCtx.fillStyle = '#E8DCC4';
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'torinoko') {
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.32;
        paperCtx.fillStyle = '#EFE6CE';
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'indigo') {
        paperCtx.globalCompositeOperation = 'color';
        paperCtx.globalAlpha = 0.85;
        paperCtx.fillStyle = '#1D2939';
        paperCtx.fillRect(0, 0, sw, sh);
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.38;
        paperCtx.fillStyle = '#1D2939';
        paperCtx.fillRect(0, 0, sw, sh);
      } else if (paper.id === 'sumi') {
        paperCtx.globalCompositeOperation = 'multiply';
        paperCtx.globalAlpha = 0.35;
        paperCtx.fillStyle = '#1A1918';
        paperCtx.fillRect(0, 0, sw, sh);
      }
      paperCtx.restore();

      buildPaperHeightMapFromCanvas(paperCanvas);
      drawPaperGuides(paper);
      return;
    }

    // Deterministic PRNG fallback while embedded texture decodes on first frame
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1) 和紙のわずかな漉きムラ（静かで品のある陰影）
    for (let m = 0; m < 24; m++) {
      const mx = rnd() * state.sheetW;
      const my = rnd() * state.sheetH;
      const mr = 110 + rnd() * 240;
      const isLight = rnd() > 0.5;
      const g = paperCtx.createRadialGradient(mx, my, 0, mx, my, mr);
      if (paper.dark) {
        g.addColorStop(0, isLight ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.032)');
      } else {
        g.addColorStop(0, isLight ? 'rgba(255,252,245,0.12)' : 'rgba(130,112,86,0.022)');
      }
      g.addColorStop(1, 'rgba(0,0,0,0)');
      paperCtx.fillStyle = g;
      paperCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    }

    // 2) 簀の目（控えめな横細線＋極薄の縦編み糸）
    paperCtx.strokeStyle = paper.grain;
    paperCtx.globalAlpha = paper.dark ? 0.16 : 0.20;
    paperCtx.lineWidth = 1;
    for (let y = 0; y < state.sheetH; y += 7) {
      paperCtx.beginPath();
      paperCtx.moveTo(0, y + 0.5);
      paperCtx.lineTo(state.sheetW, y + 0.5);
      paperCtx.stroke();
    }
    paperCtx.globalAlpha = paper.dark ? 0.06 : 0.08;
    for (let x = 32; x < state.sheetW; x += 64) {
      paperCtx.beginPath();
      paperCtx.moveTo(x + 0.5, 0);
      paperCtx.lineTo(x + 0.5, state.sheetH);
      paperCtx.stroke();
    }

    // 3) 控えめな湾曲和紙繊維
    paperCtx.lineCap = 'round';
    for (let i = 0; i < 380; i++) {
      const x = rnd() * state.sheetW;
      const y = rnd() * state.sheetH;
      const len = 7 + Math.pow(rnd(), 1.5) * 26;
      const ang = rnd() * Math.PI * 2;
      const bend = (rnd() - 0.5) * len * 0.32;
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      const cx = (x + ex) * 0.5 - Math.sin(ang) * bend;
      const cy = (y + ey) * 0.5 + Math.cos(ang) * bend;
      const isHighlight = rnd() > 0.65;
      paperCtx.strokeStyle = isHighlight
        ? (paper.dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,253,247,0.38)')
        : paper.grain;
      paperCtx.lineWidth = 0.5 + rnd() * 0.7;
      paperCtx.globalAlpha = 0.08 + rnd() * 0.14;
      paperCtx.beginPath();
      paperCtx.moveTo(x, y);
      paperCtx.quadraticCurveTo(cx, cy, ex, ey);
      paperCtx.stroke();
    }
    paperCtx.globalAlpha = 1.0;

    buildPaperHeightMap();
    drawPaperGuides(paper);
  }

  let paperHeightW = 0;
  let paperHeightH = 0;
  let paperHeightData = null;
  let paperCapData = null;

  // アップロードされた実写和紙画像の輝度から直接、凹凸マップ(paperHeightData)と毛細管透過率マップ(paperCapData)を抽出
  function buildPaperHeightMapFromCanvas(srcCanvas) {
    const w = Math.max(1, Math.ceil(state.sheetW * 0.5));
    const h = Math.max(1, Math.ceil(state.sheetH * 0.5));
    paperHeightW = w;
    paperHeightH = h;
    const data = new Uint8Array(w * h);
    const cap = new Float32Array(w * h);

    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tCtx = tmp.getContext('2d', { willReadFrequently: true });
    tCtx.drawImage(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height, 0, 0, w, h);
    let px;
    try {
      px = tCtx.getImageData(0, 0, w, h).data;
    } catch (_) {
      buildPaperHeightMap();
      return;
    }

    let sum = 0;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p4 = i * 4;
      const l = (px[p4] * 0.2126 + px[p4 + 1] * 0.7152 + px[p4 + 2] * 0.0722) / 255;
      lum[i] = l;
      sum += l;
    }
    const mean = sum / Math.max(1, w * h);
    let varSum = 0;
    for (let i = 0; i < w * h; i++) {
      const d = lum[i] - mean;
      varSum += d * d;
    }
    const std = Math.max(0.035, Math.sqrt(varSum / Math.max(1, w * h)));

    if (!state.customBg) {
    }

    const roughness = state.paperId === 'gasen' ? 1.15
      : state.paperId === 'xuan' ? 1.08
      : state.paperId === 'torinoko' ? 0.65
      : 0.92;

    for (let i = 0; i < w * h; i++) {
      const norm = clamp((lum[i] - mean) / (std * 2.6), -1, 1);
      const hVal = clamp(0.5 + norm * 0.42 * roughness, 0, 1);
      data[i] = (hVal * 255) | 0;
      cap[i] = clamp(0.52 + (-norm * 0.46) * roughness, 0.08, 1.0);
    }
    paperHeightData = data;
    paperCapData = cap;
  }

  function buildPaperHeightMap() {
    const w = Math.max(1, Math.ceil(state.sheetW * 0.5));
    const h = Math.max(1, Math.ceil(state.sheetH * 0.5));
    paperHeightW = w;
    paperHeightH = h;
    const data = new Uint8Array(w * h);
    const cap = new Float32Array(w * h);

    // 紙の粗さ（生宣・画仙紙は繊維差が強く、鳥の子は滑らか）
    const roughness = state.paperId === 'gasen' ? 1.15
      : state.paperId === 'xuan' ? 1.08
      : state.paperId === 'torinoko' ? 0.65
      : 0.92;

    // 連続バリューノイズ格子（64×64の周期格子を3オクターブfBm補間し、雲状の和紙密度ムラを生成）
    const G = 64;
    const grid = new Float32Array(G * G);
    let seed = 4219;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();

    const sampleSmooth = (fx, fy) => {
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const ux = tx * tx * (3 - 2 * tx);
      const uy = ty * ty * (3 - 2 * ty);
      const ix0 = ((x0 % G) + G) % G;
      const iy0 = ((y0 % G) + G) % G;
      const ix1 = (ix0 + 1) % G;
      const iy1 = (iy0 + 1) % G;
      const a = grid[iy0 * G + ix0];
      const b = grid[iy0 * G + ix1];
      const c = grid[iy1 * G + ix0];
      const d = grid[iy1 * G + ix1];
      return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
    };

    for (let y = 0; y < h; y++) {
      const laid = Math.sin(y * 0.44 + Math.sin(y * 0.08) * 0.5) * 0.14;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const f1 = sampleSmooth(x * 0.032, y * 0.032);
        const f2 = sampleSmooth(x * 0.085 + 13.7, y * 0.085 + 7.3);
        const f3 = sampleSmooth(x * 0.21 + 29.1, y * 0.21 + 19.4);
        const fbm = (f1 * 0.52 + f2 * 0.31 + f3 * 0.17) - 0.5;
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const grain = ((hash - Math.floor(hash)) - 0.5) * 0.16;

        const hVal = 0.5 + (laid + fbm * 0.82 + grain) * roughness;
        data[row + x] = hVal <= 0 ? 0 : hVal >= 1 ? 255 : (hVal * 255) | 0;

        // 毛細管透過率：繊維の疎密（fBm）を強く反映し、滲みの輪郭が自然な雲状・繊維状になるように
        const cVal = clamp(0.50 + (-fbm * 1.35 + laid * 0.45) * roughness, 0.08, 1.0);
        cap[row + x] = cVal;
      }
    }

    // 和紙繊維の通り道（毛細管チャネル）をマップに焼き込み、滲みが繊維沿いにわずかに走るようにする
    const fiberChannels = Math.min(1800, Math.round((w * h) / 220));
    for (let f = 0; f < fiberChannels; f++) {
      let fx = rnd() * w;
      let fy = rnd() * h;
      const ang = rnd() * Math.PI * 2;
      const len = 6 + rnd() * 22;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const isChannel = rnd() > 0.35; // 65%は毛細管通り道、35%は密な繊維壁
      const delta = isChannel ? 0.22 : -0.20;
      for (let s = 0; s < len; s++) {
        const ix = fx | 0;
        const iy = fy | 0;
        if (ix >= 0 && ix < w && iy >= 0 && iy < h) {
          const idx = iy * w + ix;
          cap[idx] = clamp(cap[idx] + delta, 0.05, 1.0);
        }
        fx += dx;
        fy += dy;
      }
    }

    paperHeightData = data;
    paperCapData = cap;
  }

  function samplePaperHeight(x, y) {
    if (!paperHeightData || paperHeightW === 0 || paperHeightH === 0) return 0.5;
    const hx = Math.max(0, Math.min(paperHeightW - 1, (x * 0.5) | 0));
    const hy = Math.max(0, Math.min(paperHeightH - 1, (y * 0.5) | 0));
    return paperHeightData[hy * paperHeightW + hx] / 255;
  }

    return {
      renderPaper,
      buildPaperHeightMapFromCanvas,
      buildPaperHeightMap,
      samplePaperHeight,
      getHeightW: () => paperHeightW,
      getHeightH: () => paperHeightH,
      getCapData: () => paperCapData,
    };
  }


  // --- 罫紙・補助線グリッド描画 ---
  function getGuideStrokeColor(paper, mode, state) {
    const cm = (state && state.guideColorMode) || 'auto';
    const op = clamp(state && state.guideOpacity != null ? state.guideOpacity : 0.50, 0.08, 1.0);
    if (cm === 'shu' || (cm === 'auto' && (mode === 'keishi-v' || mode === 'keishi-h'))) {
      return paper.dark ? `rgba(218, 118, 102, ${op.toFixed(2)})` : `rgba(182, 70, 54, ${op.toFixed(2)})`;
    }
    if (cm === 'ai') {
      return paper.dark ? `rgba(130, 170, 212, ${op.toFixed(2)})` : `rgba(48, 92, 138, ${op.toFixed(2)})`;
    }
    if (cm === 'sumi') {
      return paper.dark ? `rgba(195, 200, 206, ${op.toFixed(2)})` : `rgba(92, 92, 90, ${op.toFixed(2)})`;
    }
    // 'cha' or default auto
    return paper.dark ? `rgba(155, 170, 185, ${op.toFixed(2)})` : `rgba(168, 146, 114, ${op.toFixed(2)})`;
  }

  function drawPaperGuides(paper, paperCtx, state) {
    const w = state.sheetW, h = state.sheetH;
    // カスタム罫紙・お手本画像の重ね描画（毛細管マップには影響させない）
    if (state.guideImg) {
      paperCtx.save();
      paperCtx.globalCompositeOperation = paper.dark ? 'screen' : 'multiply';
      paperCtx.globalAlpha = clamp(state.guideImgOpacity != null ? state.guideImgOpacity : 0.45, 0.05, 1.0);
      const iw = state.guideImg.naturalWidth || state.guideImg.width;
      const ih = state.guideImg.naturalHeight || state.guideImg.height;
      if (iw > 0 && ih > 0) {
        const scale = Math.min(w / iw, h / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (w - dw) * 0.5;
        const dy = (h - dh) * 0.5;
        paperCtx.drawImage(state.guideImg, dx, dy, dw, dh);
      }
      paperCtx.restore();
    }
    const mode = state.guideMode || 'none';
    if (mode === 'none') return;

    const marginRatio = clamp(state.guideMargin != null ? state.guideMargin : 0.06, 0, 0.22);
    const pad = Math.round(Math.min(w, h) * marginRatio);
    const rx = pad, ry = pad;
    const rw = Math.max(40, w - pad * 2);
    const rh = Math.max(40, h - pad * 2);
    const cols = clamp(Math.round(state.guideCols || 2), 1, 24);
    const rows = clamp(Math.round(state.guideRows || 2), 1, 24);
    const strokeMain = getGuideStrokeColor(paper, mode, state);

    paperCtx.save();
    paperCtx.strokeStyle = strokeMain;

    if (mode === 'keishi-v' || mode === 'keishi-h') {
      paperCtx.setLineDash([]);
      // 外枠（二重罫）
      paperCtx.lineWidth = 3;
      paperCtx.strokeRect(rx, ry, rw, rh);
      paperCtx.lineWidth = 1.2;
      paperCtx.strokeRect(rx + 6, ry + 6, Math.max(10, rw - 12), Math.max(10, rh - 12));
      // 内罫
      paperCtx.lineWidth = 1.2;
      paperCtx.beginPath();
      if (mode === 'keishi-v') {
        for (let i = 1; i < cols; i++) {
          const gx = rx + (rw * i) / cols;
          paperCtx.moveTo(gx, ry + 6);
          paperCtx.lineTo(gx, ry + rh - 6);
        }
      } else {
        for (let i = 1; i < rows; i++) {
          const gy = ry + (rh * i) / rows;
          paperCtx.moveTo(rx + 6, gy);
          paperCtx.lineTo(rx + rw - 6, gy);
        }
      }
      paperCtx.stroke();
    } else if (mode === 'mizige' || mode === 'jiugong') {
      // 正方形マスを保って中央配置（書道用練習格）
      const cellSize = Math.min(rw / cols, rh / rows);
      const gridW = cellSize * cols;
      const gridH = cellSize * rows;
      const ox = rx + (rw - gridW) * 0.5;
      const oy = ry + (rh - gridH) * 0.5;

      // 外枠＆マス境界（実線）
      paperCtx.setLineDash([]);
      paperCtx.lineWidth = 2.0;
      paperCtx.strokeRect(ox, oy, gridW, gridH);
      paperCtx.lineWidth = 1.3;
      paperCtx.beginPath();
      for (let c = 1; c < cols; c++) {
        const x = ox + cellSize * c;
        paperCtx.moveTo(x, oy);
        paperCtx.lineTo(x, oy + gridH);
      }
      for (let r = 1; r < rows; r++) {
        const y = oy + cellSize * r;
        paperCtx.moveTo(ox, y);
        paperCtx.lineTo(ox + gridW, y);
      }
      paperCtx.stroke();

      // マス内部の補助線（破線）
      paperCtx.save();
      paperCtx.globalAlpha = 0.72;
      paperCtx.lineWidth = 1.1;
      const dashLen = clamp(Math.round(cellSize * 0.045), 4, 12);
      paperCtx.setLineDash([dashLen, Math.max(3, Math.round(dashLen * 0.75))]);
      paperCtx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = ox + cellSize * c;
          const cy = oy + cellSize * r;
          if (mode === 'mizige') {
            // 十字＋斜め対角線
            paperCtx.moveTo(cx + cellSize * 0.5, cy);
            paperCtx.lineTo(cx + cellSize * 0.5, cy + cellSize);
            paperCtx.moveTo(cx, cy + cellSize * 0.5);
            paperCtx.lineTo(cx + cellSize, cy + cellSize * 0.5);
            paperCtx.moveTo(cx, cy);
            paperCtx.lineTo(cx + cellSize, cy + cellSize);
            paperCtx.moveTo(cx + cellSize, cy);
            paperCtx.lineTo(cx, cy + cellSize);
          } else if (mode === 'jiugong') {
            for (let k = 1; k <= 2; k++) {
              const sub = (cellSize * k) / 3;
              paperCtx.moveTo(cx + sub, cy);
              paperCtx.lineTo(cx + sub, cy + cellSize);
              paperCtx.moveTo(cx, cy + sub);
              paperCtx.lineTo(cx + cellSize, cy + sub);
            }
          }
        }
      }
      paperCtx.stroke();
      paperCtx.restore();
    }
    paperCtx.restore();
  }

  // 2分の1解像度の和紙凹凸マップ＋毛細管繊維ネットワーク（かすれ＆本物の有機的滲み用）

export { createPaperEngine, getGuideStrokeColor, drawPaperGuides };

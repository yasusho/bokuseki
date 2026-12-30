// bokuseki 描画エンジン
// 構成: 1.状態・バッファ / 2.用紙・合成キャッシュ / 3.筆圧スプライン・補正
//       4.毛筆スタンプ・滲み・かすれ / 5.入力・rAF描画 / 6.ペン補正モーダル
//       7.URL共有コーデック / 8.多言語連携
  import { clamp, lerp, lerpAngle, hexLuminance, hexToRgbTuple, mixRgb, lerpSpec, OneEuroFilter, createEventBus } from './js/utils.js';
import { cubicBezier1D, catmullRom1D, buildMonotoneTangents, evalMonotoneSpline, smoothResampleSpline as _smoothResampleSpline } from './js/spline.js';
import { LEGACY_LS_KEY, idbPutWorkspace, idbGetWorkspace, idbClearWorkspace, idbListProjects, idbPutProject, idbGetProject, idbDeleteProject, encodeBrushHash, decodeBrushHash, encodePaletteHash, decodePaletteHash, serializeProjectFile, parseProjectFile, sanitizeProjectFilename } from './js/storage.js';
import { CURVE_PRESETS, HAIR_PHYSICS, TIP_LENGTHS, sanitizePressureCal, createPseudoState, stepPseudoPressure } from './js/pressure.js';
import { createPaperEngine, getGuideStrokeColor as _getGuideStrokeColor, drawPaperGuides as _drawPaperGuides } from './js/paper.js';
import { TIP_TEX_SIZE, buildBrushTipAtlas as _buildBrushTipAtlas } from './js/brush-tip.js';
import { createWetDiffusionEngine } from './js/diffusion.js';
import { isOpaqueLightColor, commitStrokePigment, compositeSheetPigment } from './js/pigment-mix.js';
import { stampRakkanSeal as _stampRakkanSeal } from './js/seal.js';
import { traceCanvasToSvgPath } from './js/svg-trace.js';
import { createControlsBinder } from './js/controls.js';
import { I18N, I18N_HELPER, createLanguageApplier } from './i18n.js';
      const smoothResampleSpline = (points, stepPx = 2.0) => _smoothResampleSpline(points, stepPx, strokeStartInk, state.bellyInk);

  // グローバルエラー表示
  window.addEventListener('error', (e) => {
    const b = el.errorBanner;
    if (b) {
      b.textContent = 'エラー: ' + (e.message || '描画の初期化に失敗しました');
      b.style.display = 'block';
    }
  });

  const PRESETS = {
    large:  { size: 68, cap: 1.4, dry: 0.55 },
    medium: { size: 38, cap: 1.0, dry: 0.65 },
    small:  { size: 18, cap: 1.15, dry: 0.45 },
    dry:    { size: 46, cap: 0.42, dry: 0.92 }
  };

  const DEFAULT_COLORS = [
    { name: '黒墨', hex: '#141210' },
    { name: '青墨', hex: '#26394A' },
    { name: '朱墨', hex: '#CF3A2C' },
    { name: '臙脂', hex: '#A62B47' },
    { name: '藤黄', hex: '#E0AC2B' },
    { name: '緑青', hex: '#2B7A5B' },
    { name: '本藍', hex: '#1F5288' },
    { name: '紫根', hex: '#62467E' },
    { name: '代赭', hex: '#984B2F' },
    { name: '胡粉', hex: '#F7F3EA' }
  ];
  const COLORS = DEFAULT_COLORS.map(c => ({ ...c }));

  const PAPERS = [
    { id: 'hanshi', name: '半紙', bg: '#F6F1E5', grain: '#E2D8C3', dark: false, absorb: 0.90 },
    { id: 'xuan',   name: '生宣', bg: '#FBF8F0', grain: '#E8E0CE', dark: false, absorb: 1.45 },
    { id: 'gasen',  name: '画仙紙', bg: '#F1E9D8', grain: '#D7CBB2', dark: false, absorb: 1.22 },
    { id: 'torinoko', name: '鳥の子', bg: '#EFE6CE', grain: '#D5C6A3', dark: false, absorb: 0.25 },
    { id: 'indigo', name: '藍紙', bg: '#1D2939', grain: '#28384D', dark: true, absorb: 0.78 },
    { id: 'sumi',   name: '墨紙', bg: '#1A1918', grain: '#282624', dark: true, absorb: 0.78 }
  ];

  const BUILTIN_PAPER_DATA = {
  washi: "assets/papers/washi.jpg",
  torinoko: "assets/papers/torinoko.jpg",
  dark: "assets/papers/dark.jpg"
};
  const BUILTIN_PAPER_IMGS = {};
  Object.keys(BUILTIN_PAPER_DATA).forEach((key) => {
    const img = new Image();
    img.onload = () => {
      BUILTIN_PAPER_IMGS[key] = img;
      const curId = (typeof state !== 'undefined' && state.paperId) || 'hanshi';
      const wantKey = (curId === 'indigo' || curId === 'sumi') ? 'dark' : (curId === 'torinoko' ? 'torinoko' : 'washi');
      if (wantKey === key && typeof renderPaper === 'function') {
        renderPaper();
        if (typeof compositeDisplay === 'function') compositeDisplay();
      }
    };
    img.src = BUILTIN_PAPER_DATA[key];
  });

  const state = {
    orientation: 'landscape',
    sheetW: 1600,
    sheetH: 1120,
    tool: 'brush',
    preset: 'medium',
    brushSize: 36,
    inkDensity: 1.0,
    color: '#0D0C0B',
    entryStyle: 'auto',
    inkCapacity: 1.0,
    infiniteInk: false,
    waterAmount: 0.40,
    showBrush3D: true,
    dryStrength: 0.65,
    splatterStrength: 0.55,
    smoothLevel: 0.58,
    dunbiStrength: 0.50,
    speedSens: 0.50,
    tiltSens: 0.70,
    twistSens: 0.70,
    tiltOffsetX: 0,
    pressureCal: null,
    tiltOffsetY: 0,
    refineOnCommit: false,
    pressureCurve: [
      { x: 0.30, y: 0.30 },
      { x: 0.68, y: 0.72 }
    ],
    curvePreset: 'jianhao',
    hairSoftness: 0.50,
    tipLength: 'medium',
    tipLengthRatio: 0.50,
    splitStrength: 0.50,
    sheenStrength: 0.50,
    metallic: false,
    activePaletteIdx: 0,
    newLayerArmed: true,
    sealText: '墨',
    sealShape: 'square',
    sealStyle: 'hakubun',
    sealSize: 96,
    sealChip: 0.45,
    sealImg: null,
    linkedPalette: true,
    paperId: 'hanshi',
    paperBleed: 0.90,
    zoom: 1.0,
    panX: 0,
    panY: 0,
    paperSizePreset: 'default',
    guideMode: 'none',
    guideCols: 2,
    guideRows: 2,
    guideMargin: 0.06,
    guideOpacity: 0.50,
    guideColorMode: 'auto',
    guideImg: null,
    guideImgOpacity: 0.45,
    customBg: null,
    customPaperImg: null,
    penOnly: false,
    bellyInk: 1.0,
    inkByPalette: {},
    tips: new Float32Array(36).fill(1.0),
    tipJitter: Float32Array.from({ length: 36 }, (_, i) => {
      const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
      return s - Math.floor(s);
    }),
    layers: [],
    activeLayerId: null,
    layerSeq: 1,
    history: [],
    redoStack: [],
    maxHistory: 40
  };

  const fX = new OneEuroFilter(1.8, 0.02, 1.0);
  const fY = new OneEuroFilter(1.8, 0.02, 1.0);
  const fP = new OneEuroFilter(18.0, 0.45, 1.0);
  const fTX = new OneEuroFilter(2.0, 0.02, 1.0);
  const fTY = new OneEuroFilter(2.0, 0.02, 1.0);

  const paperCanvas = document.createElement('canvas');
  const paperCtx = paperCanvas.getContext('2d');
  const strokeCanvas = document.createElement('canvas');
  const strokeCtx = strokeCanvas.getContext('2d');
  const bleedCanvas = document.createElement('canvas');
  const bleedCtx = bleedCanvas.getContext('2d');
  const strokeCompCanvas = document.createElement('canvas');
  const strokeCompCtx = strokeCompCanvas.getContext('2d');
  const sheenBufCanvas = document.createElement('canvas');
  const sheenBufCtx = sheenBufCanvas.getContext('2d');
  const _metallicPatCache = new Map();
  function getMetallicPattern(ctx, hexColor) {
    const key = String(hexColor || '#CFA034').toLowerCase();
    if (_metallicPatCache.has(key)) return _metallicPatCache.get(key);
    const sz = 256;
    const c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const x = c.getContext('2d');
    if (!x) return null;

    const [br0, bg0, bb0] = hexToRgbTuple(hexColor || '#CFA034');
    const lum = 0.299 * br0 + 0.587 * bg0 + 0.114 * bb0;
    // 極端に暗い色（黒など）はガンメタル箔としてわずかに持ち上げる
    const lift = lum < 55 ? (55 - lum) * 0.62 : 0;
    const br = Math.min(255, Math.round(br0 + lift));
    const bg = Math.min(255, Math.round(bg0 + lift));
    const bb = Math.min(255, Math.round(bb0 + lift));
    const isWarm = (br > bb + 18);
    const mixRgb = (r1, g1, b1, r2, g2, b2, t) => [
      Math.round(r1 + (r2 - r1) * t),
      Math.round(g1 + (g2 - g1) * t),
      Math.round(b1 + (b2 - b1) * t)
    ];
    const [hr, hg, hb] = isWarm ? mixRgb(br, bg, bb, 255, 242, 186, 0.72) : mixRgb(br, bg, bb, 255, 255, 255, 0.74);
    const [sr, sg, sb] = isWarm ? mixRgb(br, bg, bb, 255, 248, 210, 0.90) : [255, 255, 255];
    const [mr, mg, mb] = mixRgb(br, bg, bb, 255, 255, 255, 0.44);
    const [dr, dg, db] = [Math.round(br * 0.46), Math.round(bg * 0.42), Math.round(bb * 0.44)];

    // 1) ベース塗り
    x.fillStyle = `rgb(${br},${bg},${bb})`;
    x.fillRect(0, 0, sz, sz);

    // トーラス（上下左右ラップ）描画ヘルパー → タイル境界の四角い切れ目を完全にゼロにする
    const drawWrappedRadial = (gx, gy, gr, r, g, b, alpha) => {
      for (let ox = -sz; ox <= sz; ox += sz) {
        const cx = gx + ox;
        if (cx + gr < 0 || cx - gr > sz) continue;
        for (let oy = -sz; oy <= sz; oy += sz) {
          const cy = gy + oy;
          if (cy + gr < 0 || cy - gr > sz) continue;
          const rg = x.createRadialGradient(cx, cy, 0, cx, cy, gr);
          rg.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
          rg.addColorStop(1, `rgba(${r},${g},${b},0)`);
          x.fillStyle = rg;
          x.fillRect(cx - gr, cy - gr, gr * 2, gr * 2);
        }
      }
    };

    let seed = ((br * 73856093) ^ (bg * 19349663) ^ (bb * 83492791)) >>> 0;
    if (seed === 0) seed = 2027;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    // 2) シームレスな雲状メタリック陰影（色箔・金箔・銀箔すべての色相に対応）
    for (let i = 0; i < 46; i++) {
      const gx = rnd() * sz;
      const gy = rnd() * sz;
      const gr = 26 + rnd() * 54;
      const bright = rnd() > 0.42;
      if (bright) {
        drawWrappedRadial(gx, gy, gr, hr, hg, hb, 0.42);
      } else {
        drawWrappedRadial(gx, gy, gr, dr, dg, db, 0.30);
      }
    }

    // 3) シームレスな微細箔・マイカ粒子（赤箔・緑箔・藍箔・金銀すべてできらめく）
    for (let i = 0; i < 1100; i++) {
      const px = rnd() * sz;
      const py = rnd() * sz;
      const r = 0.55 + rnd() * 1.1;
      const spark = rnd();
      if (spark > 0.90) {
        x.globalAlpha = 0.62 + rnd() * 0.34;
        x.fillStyle = `rgb(${sr},${sg},${sb})`;
      } else if (spark > 0.48) {
        x.globalAlpha = 0.20 + rnd() * 0.24;
        x.fillStyle = `rgb(${mr},${mg},${mb})`;
      } else {
        x.globalAlpha = 0.14 + rnd() * 0.18;
        x.fillStyle = `rgb(${dr},${dg},${db})`;
      }
      x.fillRect(px, py, r, r);
      if (px + r > sz) x.fillRect(px - sz, py, r, r);
      if (py + r > sz) x.fillRect(px, py - sz, r, r);
      if (px + r > sz && py + r > sz) x.fillRect(px - sz, py - sz, r, r);
    }
    x.globalAlpha = 1.0;

    const pat = ctx.createPattern(c, 'repeat');
    if (_metallicPatCache.size >= 24) {
      const firstKey = _metallicPatCache.keys().next().value;
      _metallicPatCache.delete(firstKey);
    }
    _metallicPatCache.set(key, pat);
    return pat;
  }
  const strokeCrossCanvas = document.createElement('canvas');
  const strokeCrossCtx = strokeCrossCanvas.getContext('2d');
  const baseCompCanvas = document.createElement('canvas');
  const baseCompCtx = baseCompCanvas.getContext('2d');
  let baseCompDirty = true;
  let strokeHasCross = false;
  const wetPatchCanvas = document.createElement('canvas');
  const wetPatchCtx = wetPatchCanvas.getContext('2d');

  // DOM要素は初回アクセス時に自動キャッシュ（id名そのまま el.<id> で参照可能）
  const el = new Proxy({ frame: document.getElementById('canvasFrame'), brush3dCanvas: document.getElementById('brush3dOverlayCanvas') }, {
    get(cache, prop) {
      if (typeof prop !== 'string') return undefined;
      if (!(prop in cache)) cache[prop] = document.getElementById(prop);
      return cache[prop];
    }
  });

  const displayCtx = el.displayCanvas.getContext('2d', { desynchronized: true }) || el.displayCanvas.getContext('2d');
  let currentLang = 'ja';
  function t(key, params) {
    if (I18N_HELPER) return I18N_HELPER.t(currentLang, key, params);
    const dict = I18N[currentLang] || I18N.ja || {};
    let str = dict[key];
    if (str == null) str = (I18N.ja && I18N.ja[key]) || '';
    if (params && typeof str === 'string') {
      str = str.replace(/\{(\w+)\}/g, (_, k) => (params[k] != null ? String(params[k]) : ''));
    }
    return str;
  }

  let toastTimer = null;

  function showToast(msg, duration = 1800) {
    if (!el.toast) return;
    el.toast.textContent = I18N_HELPER ? I18N_HELPER.translateToast(currentLang, msg) : msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), duration);
  }

  function ensureBufferSizes() {
    if (strokeCanvas.width !== state.sheetW || strokeCanvas.height !== state.sheetH) {
      strokeCanvas.width = state.sheetW;
      strokeCanvas.height = state.sheetH;
    }
    if (bleedCanvas.width !== state.sheetW || bleedCanvas.height !== state.sheetH) {
      bleedCanvas.width = state.sheetW;
      bleedCanvas.height = state.sheetH;
    }
    if (strokeCompCanvas.width !== state.sheetW || strokeCompCanvas.height !== state.sheetH) {
      strokeCompCanvas.width = state.sheetW;
      strokeCompCanvas.height = state.sheetH;
    }
    if (strokeCrossCanvas.width !== state.sheetW || strokeCrossCanvas.height !== state.sheetH) {
      strokeCrossCanvas.width = state.sheetW;
      strokeCrossCanvas.height = state.sheetH;
    }
    if (baseCompCanvas.width !== state.sheetW || baseCompCanvas.height !== state.sheetH) {
      baseCompCanvas.width = state.sheetW;
      baseCompCanvas.height = state.sheetH;
      baseCompDirty = true;
    }
  }

  function createLayer(name) {
    const c = document.createElement('canvas');
    c.width = state.sheetW;
    c.height = state.sheetH;
    const id = 'L' + (state.layerSeq++);
    return {
      id,
      name: name || ('紙層 ' + (state.layerSeq - 1)),
      visible: true,
      opacity: 1.0,
      blend: 'multiply',
      canvas: c,
      ctx: c.getContext('2d')
    };
  }

  function getActiveLayer() {
    return state.layers.find(l => l.id === state.activeLayerId) || state.layers[0];
  }

  function deriveGrainColor(hex, isDark) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const delta = isDark ? 18 : -22;
    const c = (v) => clamp(Math.round(v + delta), 0, 255).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`;
  }

  function getPaperAbsorb(paperId) {
    if (Number.isFinite(state.paperBleed)) return clamp(state.paperBleed, 0, 3);
    const target = PAPERS.find(p => p.id === (paperId || state.paperId)) || PAPERS[0];
    return Number.isFinite(target.absorb) ? target.absorb : 0.90;
  }

  function syncPaperBleedUI() {
    const val = getPaperAbsorb();
    if (el.paperBleedSlider) el.paperBleedSlider.value = String(val.toFixed(2));
    if (el.paperBleedVal) el.paperBleedVal.textContent = Math.round(val * 100) + '%';
    const tp = el.toolPaper;
    if (tp) {
      const pDef = PAPERS.find(p => p.id === state.paperId) || PAPERS[0];
      const pct = Math.round(val * 100);
      const baseTip = t('paperBtn') || '用紙・サイズ・補助線';
      tp.title = `${baseTip} (${pDef.name} ${pct}%)`;
    }
  }

  function getCurrentPaper() {
    const base = PAPERS.find(p => p.id === state.paperId) || PAPERS[0];
    if (!state.customBg) return base;
    const isDark = hexLuminance(state.customBg) < 0.42;
    return {
      ...base,
      bg: state.customBg,
      grain: deriveGrainColor(state.customBg, isDark),
      dark: isDark
    };
  }

  // 濃さ＝主線の明暗のみ、水量＝外縁のにじみ・粒子拡散のみ（完全分離）
  function getStrokeCompositeAlphas() {
    const water = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0);
    const d = clamp(state.inkDensity, 0.14, 1.0);
    const strokeAlpha = clamp(Math.pow(d, 0.72), 0.22, 1.0);
    const absorbScale = clamp(getPaperAbsorb() / 0.90, 0, 2.0);
    const richInk = clamp((state.inkDensity - 0.78) / 0.22, 0, 1);
    const glueTighten = lerp(1.0, 0.62, richInk * (1.0 - clamp((water - 0.90) / 0.60, 0, 0.85)));
    const bleedGain = clamp((water - 0.28) / 0.72, 0, 1.70) * glueTighten;
    const bleedRelAlpha = (bleedGain <= 0 || absorbScale <= 0.01) ? 0 : clamp((0.02 + bleedGain * 0.14) * absorbScale, 0, 0.28);
    return { strokeAlpha, bleedRelAlpha };
  }

  // 主線を描画した後に滲みバッファを背面(destination-over)へ敷く
  // → 輪郭の白フチを完全に防ぎつつ、淡墨・薄墨でも水量を増やして線の芯が濃くなることはゼロになる
  function composeActiveStrokeBuffer(dirtyRect = null) {
    const { strokeAlpha, bleedRelAlpha } = getStrokeCompositeAlphas();
    const cw = strokeCompCanvas.width;
    const ch = strokeCompCanvas.height;
    const sx = dirtyRect ? dirtyRect.sx : 0;
    const sy = dirtyRect ? dirtyRect.sy : 0;
    const sw = dirtyRect ? dirtyRect.sw : cw;
    const sh = dirtyRect ? dirtyRect.sh : ch;
    strokeCompCtx.save();
    strokeCompCtx.setTransform(1, 0, 0, 1, 0, 0);
    strokeCompCtx.clearRect(sx, sy, sw, sh);

    strokeCompCtx.globalCompositeOperation = 'source-over';
    strokeCompCtx.globalAlpha = 1.0;
    strokeCompCtx.drawImage(strokeCanvas, sx, sy, sw, sh, sx, sy, sw, sh);

    if (bleedRelAlpha > 0.001) {
      // 主線の背面に滲みを敷く（destination-over）ことで、アンチエイリアス縁の白フチを完全に防ぎつつ芯の濃さは変えない
      strokeCompCtx.globalCompositeOperation = 'destination-over';
      strokeCompCtx.globalAlpha = bleedRelAlpha;
      strokeCompCtx.drawImage(bleedCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    }
    strokeCompCtx.globalCompositeOperation = 'source-over';
    strokeCompCtx.globalAlpha = 1.0;

    // 同一ストローク内の自己交差をBeer-Lambert則（二重減衰なし）で自然に重ねて濃くする
    // 例: 淡墨(0.24)→交差部で実効約0.42、中墨(0.62)→約0.85、濃墨は過度なベタ黒化を抑えて重みを出す
    const paper = getCurrentPaper();
    const lightInk = isOpaqueLightColor(state.color, paper.dark);
    const dBase = clamp(state.inkDensity, 0.14, 1.0);
    const wFactor = lerp(0.88, 1.18, clamp((state.waterAmount * 1.4) / 1.5, 0, 1));
    const crossAlpha = clamp((1.0 - (1.0 - dBase) * (1.0 - dBase)) * wFactor * 0.72, 0.22, 0.68);
    if (strokeHasCross) {
      strokeCompCtx.globalCompositeOperation = lightInk ? 'source-over' : 'multiply';
      strokeCompCtx.globalAlpha = crossAlpha;
      strokeCompCtx.drawImage(strokeCrossCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    }

    // ストローク一括の「つややかな墨（油煙墨のしっとりした濡れ照り）」＆「金彩・銀彩（金泥・銀泥の落ち着いた粒子光沢）」
    // → プラスチック風のベベル輪郭を避け、柔らかい面光沢と微細な色調ムラで自然に仕上げる
    const sheenG = clamp(state.sheenStrength != null ? state.sheenStrength : 0.50, 0, 1);
    const glossT = Math.max(0, (sheenG - 0.5) * 2);
    const isMetallic = !!state.metallic;
    if (glossT > 0.03 || isMetallic) {
      const w = strokeCompCanvas.width;
      const h = strokeCompCanvas.height;
      const [cr, cg, cb] = hexToRgbTuple(state.color);
      const isGold = isMetallic && (cr > 110 && cg > 70 && cr > cb + 20);
      const waterNorm = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0);
      const effGloss = isMetallic
        ? clamp(0.35 + sheenG * 0.65, 0.35, 1.0)
        : (glossT * lerp(0.55, 1.0, clamp(state.inkDensity * 1.15, 0, 1)) * lerp(1.0, 0.72, clamp((waterNorm - 0.85) / 0.65, 0, 1)));

      if (effGloss > 0.04 && w > 0 && h > 0) {
        if (isMetallic) {
          // 箔（全色対応・シームレス）：選択色そのものを基調にきらめく色箔を重ねる
          const pat = getMetallicPattern(strokeCompCtx, state.color);
          if (pat) {
            strokeCompCtx.globalCompositeOperation = 'source-atop';
            strokeCompCtx.globalAlpha = clamp(0.76 + sheenG * 0.20, 0.76, 0.96);
            strokeCompCtx.fillStyle = pat;
            strokeCompCtx.fillRect(sx, sy, sw, sh);
          }

          // ストローク中はフルサイズsheenBufの多重描画を省いて60fpsを保ち、確定時に高品質エッジハイライトを掛ける
          if (!drawing) {
            if (sheenBufCanvas.width !== w || sheenBufCanvas.height !== h) {
              sheenBufCanvas.width = w;
              sheenBufCanvas.height = h;
            }
            const shift = lerp(1.6, 2.8, clamp(0.4 + sheenG * 0.6, 0.4, 1.0));
            sheenBufCtx.save();
            sheenBufCtx.setTransform(1, 0, 0, 1, 0, 0);
            sheenBufCtx.clearRect(0, 0, w, h);
            sheenBufCtx.globalCompositeOperation = 'source-over';
            sheenBufCtx.globalAlpha = 1.0;
            sheenBufCtx.drawImage(strokeCanvas, 0, 0);
            sheenBufCtx.globalCompositeOperation = 'destination-out';
            sheenBufCtx.drawImage(strokeCanvas, shift, shift);
            sheenBufCtx.globalCompositeOperation = 'source-in';
            const isWarmRim = (cr > cb + 18);
            sheenBufCtx.fillStyle = isWarmRim ? '#FFF6CC' : '#FFFFFF';
            sheenBufCtx.fillRect(0, 0, w, h);
            sheenBufCtx.restore();

            strokeCompCtx.globalCompositeOperation = 'source-atop';
            strokeCompCtx.globalAlpha = clamp(effGloss * 0.34, 0, 0.36);
            strokeCompCtx.drawImage(sheenBufCanvas, 1.2, 1.2);
          }
        } else {
          // つややかな墨（油煙墨）：軽量＆大人しい濡れ照り（ストローク中はエッジ光沢パスを確定時へ回して軽量化）
          strokeCompCtx.globalCompositeOperation = 'source-atop';
          strokeCompCtx.globalAlpha = clamp(effGloss * 0.22, 0, 0.22);
          strokeCompCtx.fillStyle = state.color;
          strokeCompCtx.fillRect(sx, sy, sw, sh);

          if (!drawing) {
            if (sheenBufCanvas.width !== w || sheenBufCanvas.height !== h) {
              sheenBufCanvas.width = w;
              sheenBufCanvas.height = h;
            }
            const shift = lerp(2.2, 4.2, glossT);
            sheenBufCtx.save();
            sheenBufCtx.setTransform(1, 0, 0, 1, 0, 0);
            sheenBufCtx.clearRect(0, 0, w, h);
            sheenBufCtx.globalCompositeOperation = 'source-over';
            sheenBufCtx.globalAlpha = 1.0;
            sheenBufCtx.drawImage(strokeCanvas, 0, 0);
            sheenBufCtx.globalCompositeOperation = 'destination-out';
            sheenBufCtx.drawImage(strokeCanvas, shift, shift);
            sheenBufCtx.globalCompositeOperation = 'source-in';
            const isWarm = (cr > cb + 35);
            sheenBufCtx.fillStyle = isWarm ? '#E9DAC2' : '#BAC7DE';
            sheenBufCtx.fillRect(0, 0, w, h);
            sheenBufCtx.restore();

            strokeCompCtx.globalCompositeOperation = 'source-atop';
            strokeCompCtx.globalAlpha = clamp(effGloss * 0.14, 0, 0.16);
            strokeCompCtx.drawImage(sheenBufCanvas, 2.2, 2.2);
            strokeCompCtx.globalAlpha = clamp(effGloss * 0.10, 0, 0.12);
            strokeCompCtx.drawImage(sheenBufCanvas, 1.4, 1.4);
          }
        }
      }
    }
    strokeCompCtx.restore();
    return strokeAlpha;
  }

  function compositeDisplay(includeActiveStroke) {
    if (!displayCtx) return;
    const scaleX = el.displayCanvas.width / Math.max(1, state.sheetW);
    const scaleY = el.displayCanvas.height / Math.max(1, state.sheetH);
    displayCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    displayCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in displayCtx) displayCtx.imageSmoothingQuality = includeActiveStroke ? 'low' : 'high';
    displayCtx.globalCompositeOperation = 'source-over';
    displayCtx.globalAlpha = 1.0;

    const compPaper = getCurrentPaper();
    const resolveLayerHex = (l) => (COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color;
    const needRebuildBase = !includeActiveStroke || baseCompDirty || baseCompCanvas.width !== state.sheetW || baseCompCanvas.height !== state.sheetH;
    if (needRebuildBase) {
      if (baseCompCanvas.width !== state.sheetW || baseCompCanvas.height !== state.sheetH) {
        baseCompCanvas.width = state.sheetW;
        baseCompCanvas.height = state.sheetH;
      }
      compositeSheetPigment(baseCompCtx, paperCanvas, state.layers, {
        isDarkPaper: compPaper.dark,
        resolveLayerHex,
      });
      baseCompDirty = false;
    }
    const dirtyRect = includeActiveStroke ? getActiveStrokeDirtyRect() : null;
    if (!needRebuildBase && !displayFullRedrawNeeded && dirtyRect) {
      displayCtx.drawImage(baseCompCanvas, dirtyRect.sx, dirtyRect.sy, dirtyRect.sw, dirtyRect.sh, dirtyRect.sx, dirtyRect.sy, dirtyRect.sw, dirtyRect.sh);
    } else {
      displayCtx.drawImage(baseCompCanvas, 0, 0);
      displayFullRedrawNeeded = false;
    }

    if (includeActiveStroke) {
      const useLightBleed = isOpaqueLightColor(state.color, compPaper.dark);
      const strokeAlpha = composeActiveStrokeBuffer(dirtyRect);
      displayCtx.globalCompositeOperation = useLightBleed ? 'source-over' : 'multiply';
      displayCtx.globalAlpha = strokeAlpha;
      if (dirtyRect) {
        displayCtx.drawImage(strokeCompCanvas, dirtyRect.sx, dirtyRect.sy, dirtyRect.sw, dirtyRect.sh, dirtyRect.sx, dirtyRect.sy, dirtyRect.sw, dirtyRect.sh);
      } else {
        displayCtx.drawImage(strokeCompCanvas, 0, 0);
      }
    }
    displayCtx.globalCompositeOperation = 'source-over';
    displayCtx.globalAlpha = 1.0;
  }

  const paperEngine = createPaperEngine({
    paperCanvas,
    paperCtx,
    state,
    el,
    BUILTIN_PAPER_IMGS,
    ensureBufferSizes: () => ensureBufferSizes(),
    getCurrentPaper: () => getCurrentPaper(),
    drawPaperGuides: (paper) => drawPaperGuides(paper),
  });
  const renderPaper = () => paperEngine.renderPaper();

  const getGuideStrokeColor = (paper, mode) => _getGuideStrokeColor(paper, mode, state);
  const drawPaperGuides = (paper) => _drawPaperGuides(paper, paperCtx, state);

  const buildPaperHeightMapFromCanvas = (srcCanvas) => paperEngine.buildPaperHeightMapFromCanvas(srcCanvas);
  const buildPaperHeightMap = () => paperEngine.buildPaperHeightMap();
  const samplePaperHeight = (x, y) => paperEngine.samplePaperHeight(x, y);



  function getHairSpec() {
    return lerpSpec(HAIR_PHYSICS.langhao, HAIR_PHYSICS.jianhao, HAIR_PHYSICS.yanghao, state.hairSoftness);
  }

  function getTipSpec() {
    return lerpSpec(TIP_LENGTHS.short, TIP_LENGTHS.medium, TIP_LENGTHS.long, state.tipLengthRatio);
  }

  // 旧2点ベジェ形式・新マルチポイント形式の両方を正規化して単調3次スプラインで補間
  function ensureSplineCurve() {
    if (!Array.isArray(state.pressureCurve) || state.pressureCurve.length < 2) {
      state.pressureCurve = [
        { x: 0, y: 0 }, { x: 0.33, y: 0.33 }, { x: 0.67, y: 0.67 }, { x: 1, y: 1 }
      ];
      return state.pressureCurve;
    }
    const first = state.pressureCurve[0];
    const last = state.pressureCurve[state.pressureCurve.length - 1];
    if (state.pressureCurve.length === 2 && (first.x > 0.01 || last.x < 0.99)) {
      const c1 = first;
      const c2 = last;
      state.pressureCurve = [
        { x: 0, y: 0 },
        { x: clamp(c1.x, 0.04, 0.94), y: clamp(c1.y, 0, 1) },
        { x: clamp(c2.x, 0.06, 0.96), y: clamp(c2.y, 0, 1) },
        { x: 1, y: 1 }
      ];
    }
    state.pressureCurve.sort((a, b) => a.x - b.x);
    state.pressureCurve[0].x = 0;
    state.pressureCurve[state.pressureCurve.length - 1].x = 1;
    return state.pressureCurve;
  }

  const PRESSURE_CAL_KEY = 'bokuseki_pressure_cal_v1';
  function savePressureCal() {
    try {
      if (state.pressureCal) localStorage.setItem(PRESSURE_CAL_KEY, JSON.stringify(state.pressureCal));
      else localStorage.removeItem(PRESSURE_CAL_KEY);
    } catch (_) {}
  }
  function loadPressureCal() {
    try {
      const raw = localStorage.getItem(PRESSURE_CAL_KEY);
      if (raw) state.pressureCal = sanitizePressureCal(JSON.parse(raw));
    } catch (_) {}
  }
  function buildCalibratedCurvePoints(cal) {
    if (!cal) return null;
    const xMin = clamp(cal.pMin, 0.05, 0.42);
    const xMax = clamp(cal.pMax, Math.max(0.58, xMin + 0.16), 0.95);
    const xMid = clamp(cal.pMid, xMin + 0.06, xMax - 0.06);
    return [
      { x: 0, y: 0 },
      { x: Number(xMin.toFixed(3)), y: 0.14 },
      { x: Number(xMid.toFixed(3)), y: 0.50 },
      { x: Number(xMax.toFixed(3)), y: 0.92 },
      { x: 1, y: 1 }
    ];
  }
  function applyCalibrationToCurve(_cal) {
    // 入力段（state.pressureCal）は表現段（state.pressureCurve / hairSoftness）と分離して保持する
    drawPressureCurve();
    renderBrush3D();
  }
  function evalCalibratedPressure(rawP) {
    const x = clamp(rawP, 0, 1);
    if (!state.pressureCal) return x;
    const calPts = buildCalibratedCurvePoints(state.pressureCal);
    if (!calPts) return x;
    const calTangents = buildMonotoneTangents(calPts);
    return clamp(evalMonotoneSpline(calPts, calTangents, x), 0, 1);
  }
  function evalPressureCurve(x, useCal = strokeHasRealPressure) {
    const pts = ensureSplineCurve();
    const tangents = buildMonotoneTangents(pts);
    const calibrated = useCal ? evalCalibratedPressure(x) : clamp(x, 0, 1);
    return clamp(evalMonotoneSpline(pts, tangents, calibrated), 0.05, 1.0);
  }


  function drawPressureCurve() {
    const canvas = el.pressureCurveCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = rect.width > 0 ? Math.round(rect.width) : 224;
    const cssH = rect.height > 0 ? Math.round(rect.height) : 112;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = cssW;
    const h = cssH;
    const pad = 10;
    const iw = Math.max(1, w - pad * 2);
    const ih = Math.max(1, h - pad * 2);

    ctx.clearRect(0, 0, w, h);
    // グリッドと対角ガイド
    ctx.strokeStyle = '#E1DBD0';
    ctx.lineWidth = 1;
    for (let gIdx = 1; gIdx <= 3; gIdx++) {
      const g = gIdx / 4;
      ctx.beginPath();
      ctx.moveTo(pad + iw * g, pad);
      ctx.lineTo(pad + iw * g, pad + ih);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, pad + ih * g);
      ctx.lineTo(pad + iw, pad + ih * g);
      ctx.stroke();
    }
    ctx.strokeStyle = '#CBC3B5';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pad, pad + ih);
    ctx.lineTo(pad + iw, pad);
    ctx.stroke();
    ctx.setLineDash([]);

    const pts = ensureSplineCurve();
    const tangents = buildMonotoneTangents(pts);
    const toPx = (pt) => ({ x: pad + pt.x * iw, y: pad + (1 - pt.y) * ih });
    const steps = Math.max(48, Math.round(iw * 0.6));

    // キャリブレーション有効時は、補正前の表現カーブを破線で表示
    if (state.pressureCal) {
      ctx.strokeStyle = 'rgba(110, 102, 92, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const sx = s / steps;
        const sy = evalMonotoneSpline(pts, tangents, sx);
        const px = toPx({ x: sx, y: sy });
        if (s === 0) ctx.moveTo(px.x, px.y);
        else ctx.lineTo(px.x, px.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 曲線本体（入力段の筆圧補正を合成した実効カーブ）
    ctx.strokeStyle = '#1F1D1B';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const sx = s / steps;
      const u = evalCalibratedPressure(sx);
      const sy = evalMonotoneSpline(pts, tangents, u);
      const px = toPx({ x: sx, y: sy });
      if (s === 0) ctx.moveTo(px.x, px.y);
      else ctx.lineTo(px.x, px.y);
    }
    ctx.stroke();

    // 制御点（端点は控えめ、中間点は朱印色）
    pts.forEach((rawPt, idx) => {
      const pt = toPx(rawPt);
      const isEnd = (idx === 0 || idx === pts.length - 1);
      ctx.fillStyle = isEnd ? '#4A443E' : '#A93226';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isEnd ? 4.5 : 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  function updateOrientIcon() {
    if (!el.orientRect) return;
    if (state.orientation === 'landscape') {
      el.orientRect.setAttribute('x', '2.5');
      el.orientRect.setAttribute('y', '7');
      el.orientRect.setAttribute('width', '15');
      el.orientRect.setAttribute('height', '11');
    } else {
      el.orientRect.setAttribute('x', '4.5');
      el.orientRect.setAttribute('y', '5.5');
      el.orientRect.setAttribute('width', '11');
      el.orientRect.setAttribute('height', '15');
    }
  }

  function updateBrushSizeDot() {
    const norm = clamp((state.brushSize - 6) / (240 - 6), 0, 1);
    if (el.brushSizeDot) {
      const px = Math.round(lerp(4, 16, Math.pow(norm, 0.55)));
      el.brushSizeDot.style.width = px + 'px';
      el.brushSizeDot.style.height = px + 'px';
      el.brushSizeDot.style.background = state.color;
    }
    const sFill = el.sizeBarFill;
    if (sFill) {
      const pct = Math.round(clamp(lerp(8, 100, Math.pow(norm, 0.55)), 8, 100));
      sFill.style.width = pct + '%';
      sFill.style.background = state.color;
    }
    if (el.sizePopVal) {
      el.sizePopVal.textContent = Math.round(state.brushSize) + 'px';
    }
    document.querySelectorAll('.size-preset-btn[data-size], .q-size-btn[data-size]').forEach(b => {
      const s = Number(b.dataset.size);
      b.classList.toggle('active', Math.abs(s - state.brushSize) <= 1);
    });
  }

  let _lastInkRingPct = -1;
  function updateInkUI() {
    const pct = state.infiniteInk ? 100 : Math.round(state.bellyInk * 100);
    if (el.inkRingArc && pct !== _lastInkRingPct) {
      _lastInkRingPct = pct;
      const circum = 114.35;
      el.inkRingArc.style.strokeDashoffset = String(circum * (1 - pct / 100));
    }
    updateDeskToolsUI();
  }

  let _lastDeskUiKey = '';
  function updateDeskToolsUI() {
    const inkPct = Math.round(clamp(state.bellyInk, 0, 1) * 100);
    const denPct = Math.round(clamp(state.inkDensity, 0, 1) * 100);
    const watPct = Math.round(clamp(state.waterAmount, 0, 3.0) * 100);
    const _deskKey = `${inkPct}|${denPct}|${watPct}|${state.color}|${state.infiniteInk ? 1 : 0}|${currentLang}`;
    if (_deskKey === _lastDeskUiKey) return;
    _lastDeskUiKey = _deskKey;

    const inkValText = state.infiniteInk ? t('inkInfiniteVal') : t('inkRemainVal', { pct: inkPct });
    if (el.inkstoneVal) {
      el.inkstoneVal.textContent = inkValText;
    }
    if (el.inkstoneBtn) {
      el.inkstoneBtn.title = `${t('inkstone')} (${inkValText})`;
    }

    // 硯アイコン内の上半分（海）は常に黒く固定して視認性を保ち、墨残量は外周リングゲージのみで表現する
    const isLowInk = !state.infiniteInk && state.bellyInk <= 0.20 && state.bellyInk > 0.03;
    const isEmptyInk = !state.infiniteInk && state.bellyInk <= 0.03;
    if (el.inkstoneBtn) {
      el.inkstoneBtn.classList.toggle('ink-low', isLowInk);
      el.inkstoneBtn.classList.toggle('ink-empty', isEmptyInk);
      el.inkstoneBtn.title = isEmptyInk ? t('inkEmptyTip') : t('inkstone');
    }
    if (el.inkRingArc) {
      el.inkRingArc.setAttribute('stroke', isEmptyInk ? '#C4362C' : (isLowInk ? '#B87333' : state.color));
      const ringAlpha = isEmptyInk ? 0.95 : clamp(0.20 + state.inkDensity * 0.80, 0.20, 1.0);
      el.inkRingArc.setAttribute('stroke-opacity', ringAlpha.toFixed(2));
    }
    const inkCoreEl = el.inkShadeCore;
    if (inkCoreEl) {
      inkCoreEl.setAttribute('fill', state.color);
      inkCoreEl.setAttribute('fill-opacity', clamp(0.24 + state.inkDensity * 0.76, 0.24, 1.0).toFixed(2));
    }
    const watHaloEl = el.inkWaterHalo;
    const wNorm = clamp(state.waterAmount, 0, 1);
    if (watHaloEl) {
      watHaloEl.setAttribute('fill-opacity', (wNorm < 0.04 ? 0.04 : lerp(0.12, 0.86, wNorm)).toFixed(2));
      watHaloEl.setAttribute('stroke-opacity', (wNorm < 0.04 ? 0.32 : lerp(0.48, 0.96, wNorm)).toFixed(2));
    }
    if (el.inkShadeBars) {
      const level = state.inkDensity >= 0.90 ? 5
        : state.inkDensity >= 0.72 ? 4
        : state.inkDensity >= 0.52 ? 3
        : state.inkDensity >= 0.33 ? 2
        : 1;
      const segs = el.inkShadeBars.querySelectorAll('.rail-seg');
      segs.forEach((seg, idx) => {
        if (idx < level) {
          seg.style.background = state.color;
          seg.style.opacity = String(clamp(0.45 + state.inkDensity * 0.55, 0.45, 1.0));
        } else {
          seg.style.background = 'var(--border)';
          seg.style.opacity = '0.55';
        }
      });
    }
    if (el.waterJarBars) {
      const wLevel = state.waterAmount < 0.04 ? 0
        : state.waterAmount < 0.20 ? 1
        : state.waterAmount < 0.38 ? 2
        : state.waterAmount < 0.58 ? 3
        : state.waterAmount < 0.78 ? 4
        : 5;
      const segs = el.waterJarBars.querySelectorAll('.rail-seg');
      segs.forEach((seg, idx) => {
        seg.style.background = idx < wLevel ? '#2C8BA8' : 'rgba(20,18,16,0.14)';
        seg.style.opacity = idx < wLevel ? '1' : '0.55';
      });
    }
    updateBrushSizeDot();
    document.querySelectorAll('.ink-shade-btn[data-density]').forEach(btn => {
      const d = Number(btn.dataset.density);
      btn.classList.toggle('active', Math.abs(d - state.inkDensity) < 0.005);
      const dot = btn.querySelector('.ink-shade-dot');
      if (dot) dot.style.background = state.color;
    });
    document.querySelectorAll('.water-btn[data-water]').forEach(btn => {
      const w = Number(btn.dataset.water);
      btn.classList.toggle('active', Math.abs(w - state.waterAmount) < 0.005);
    });
    document.querySelectorAll('.q-shade-btn[data-density]').forEach(btn => {
      const d = Number(btn.dataset.density);
      btn.classList.toggle('active', Math.abs(d - state.inkDensity) < 0.005);
      const dot = btn.querySelector('.q-dot');
      if (dot) dot.style.background = state.color;
    });
    document.querySelectorAll('.q-water-btn[data-water]').forEach(btn => {
      const w = Number(btn.dataset.water);
      btn.classList.toggle('active', Math.abs(w - state.waterAmount) < 0.005);
    });
  }

  function updateHistoryUI() {
    if (el.btnUndo) el.btnUndo.disabled = state.history.length === 0;
    if (el.btnRedo) el.btnRedo.disabled = state.redoStack.length === 0;
  }

  function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  function releaseCanvas(c) {
    if (!c) return;
    c.width = 0;
    c.height = 0;
  }

  function releaseHistoryEntry(entry) {
    if (!entry) return;
    if (entry.kind === 'layer') {
      releaseCanvas(entry.canvas);
    } else if (Array.isArray(entry.layers)) {
      for (let i = 0; i < entry.layers.length; i++) releaseCanvas(entry.layers[i].canvas);
    }
  }

  // Memory-efficient history: store single layer canvas when only drawing/erasing, full snapshot only on structural ops
  function createFullSnapshot() {
    return {
      kind: 'full',
      orientation: state.orientation,
      sheetW: state.sheetW,
      sheetH: state.sheetH,
      paperSizePreset: state.paperSizePreset || 'default',
      guideCols: state.guideCols,
      guideRows: state.guideRows,
      guideMode: state.guideMode,
      activeLayerId: state.activeLayerId,
      layerSeq: state.layerSeq,
      layers: state.layers.map(l => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        opacity: l.opacity,
        blend: l.blend,
        canvas: l.hasInk ? cloneCanvas(l.canvas) : null,
        vectorStrokes: (l.vectorStrokes || []).slice(),
        paletteColor: l.paletteColor || null,
        paletteIdx: l.isSeal ? null : (l.paletteIdx != null ? l.paletteIdx : 0),
        isSeal: !!l.isSeal,
        hasInk: !!l.hasInk
      }))
    };
  }

  function createLayerSnapshot(layer) {
    return {
      kind: 'layer',
      layerId: layer.id,
      sheetW: state.sheetW,
      sheetH: state.sheetH,
      canvas: layer.hasInk ? cloneCanvas(layer.canvas) : null,
      hasInk: !!layer.hasInk,
      vectorStrokes: (layer.vectorStrokes || []).slice()
    };
  }

  function applyEntryAndCaptureInverse(entry) {
    if (entry.kind === 'layer') {
      const target = state.layers.find(l => l.id === entry.layerId);
      if (!target) return null;
      const inverse = createLayerSnapshot(target);
      if (target.canvas.width !== state.sheetW || target.canvas.height !== state.sheetH) {
        target.canvas.width = state.sheetW;
        target.canvas.height = state.sheetH;
      }
      target.ctx.clearRect(0, 0, target.canvas.width, target.canvas.height);
      if (entry.canvas) {
        target.ctx.drawImage(entry.canvas, 0, 0, target.canvas.width, target.canvas.height);
      }
      target.hasInk = entry.hasInk != null ? !!entry.hasInk : !!entry.canvas;
      target.vectorStrokes = (entry.vectorStrokes || []).slice();
      if (entry.paletteColor) target.paletteColor = entry.paletteColor;
      if (entry.paletteIdx != null) target.paletteIdx = entry.paletteIdx;
      renderLayerList();
      compositeDisplay(false);
      return inverse;
    }

    const inverse = createFullSnapshot();
    state.orientation = entry.orientation;
    state.sheetW = entry.sheetW;
    state.sheetH = entry.sheetH;
    if (entry.paperSizePreset != null) state.paperSizePreset = entry.paperSizePreset;
    if (entry.guideCols != null) state.guideCols = entry.guideCols;
    if (entry.guideRows != null) state.guideRows = entry.guideRows;
    if (entry.guideMode != null) state.guideMode = entry.guideMode;
    state.layerSeq = entry.layerSeq;
    state.activeLayerId = entry.activeLayerId;
    ensureBufferSizes();
    if (el.paperSizePreset) el.paperSizePreset.value = state.paperSizePreset || 'default';
    if (el.customSheetSizeRow) el.customSheetSizeRow.style.display = state.paperSizePreset === 'custom' ? 'flex' : 'none';
    if (el.customSheetW) el.customSheetW.value = String(state.sheetW);
    if (el.customSheetH) el.customSheetH.value = String(state.sheetH);
    if (el.guideMode && state.guideMode != null) el.guideMode.value = state.guideMode;
    if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
    updateOrientIcon();
    state.layers = entry.layers.map(s => {
      let c;
      if (s.canvas) {
        c = cloneCanvas(s.canvas);
      } else {
        c = document.createElement('canvas');
        c.width = entry.sheetW;
        c.height = entry.sheetH;
      }
      return {
        id: s.id,
        name: s.name,
        visible: s.visible,
        opacity: s.opacity,
        blend: s.blend,
        canvas: c,
        ctx: c.getContext('2d'),
        vectorStrokes: (s.vectorStrokes || []).slice(),
        paletteColor: s.paletteColor || null,
        paletteIdx: s.isSeal ? null : (s.paletteIdx != null ? s.paletteIdx : 0),
        isSeal: !!s.isSeal,
        hasInk: !!s.hasInk
      };
    });
    buildBrushTipAtlas(state.color);
    renderPaper();
    fitCanvas();
    renderLayerList();
    compositeDisplay(false);
    return inverse;
  }

  function pushHistory(full = false) {
    const active = getActiveLayer();
    const entry = (!full && active) ? createLayerSnapshot(active) : createFullSnapshot();
    state.history.push(entry);
    while (state.history.length > state.maxHistory) {
      releaseHistoryEntry(state.history.shift());
    }
    for (let i = 0; i < state.redoStack.length; i++) {
      releaseHistoryEntry(state.redoStack[i]);
    }
    state.redoStack.length = 0;
    updateHistoryUI();
  }

  function undo() {
    stopAllWetDiffusion();
    if (!state.history.length) return;
    const entry = state.history.pop();
    const inv = applyEntryAndCaptureInverse(entry);
    if (inv) state.redoStack.push(inv);
    updateHistoryUI();
  }

  function redo() {
    stopAllWetDiffusion();
    if (!state.redoStack.length) return;
    const entry = state.redoStack.pop();
    const inv = applyEntryAndCaptureInverse(entry);
    if (inv) state.history.push(inv);
    updateHistoryUI();
  }

  let draggedLayerId = null;

  let _layerColorPop = null;
  function closeLayerColorPop() {
    if (_layerColorPop && _layerColorPop.parentNode) {
      _layerColorPop.parentNode.removeChild(_layerColorPop);
    }
    _layerColorPop = null;
  }
  function isAutoLayerName(name) {
    if (!name) return true;
    if (/^紙層 \d+$/.test(name) || /^レイヤー \d+$/.test(name) || /^墨層 \d+$/.test(name) || /^自由色( \d+)?$/.test(name)) return true;
    const matchesList = (list) => list.some(c => {
      const n = c && c.name;
      return n && (name === n || name.startsWith(n + ' '));
    });
    return matchesList(COLORS) || matchesList(DEFAULT_COLORS);
  }
  function openLayerColorPop(layer, anchorEl) {
    if (!layer) return;
    if (_layerColorPop && _layerColorPop._layerId === layer.id) {
      closeLayerColorPop();
      return;
    }
    closeLayerColorPop();
    const curHex = layer.isSeal
      ? (layer.paletteColor || state.color || '#CF3A2C')
      : ((COLORS[layer.paletteIdx != null ? layer.paletteIdx : 0]?.hex) || layer.paletteColor || state.color);
    const pop = document.createElement('div');
    pop.id = 'layerColorPop';
    pop.className = 'layer-color-pop';
    pop._layerId = layer.id;
    pop.onpointerdown = (ev) => ev.stopPropagation();
    pop.onclick = (ev) => ev.stopPropagation();

    const head = document.createElement('div');
    head.className = 'layer-color-pop-head';
    const label = document.createElement('span');
    label.className = 'layer-color-pop-title';
    label.textContent = t('layerColorPopTitle');
    const customWrap = document.createElement('label');
    customWrap.className = 'layer-color-pop-custom';
    customWrap.title = t('layerColorChangeTip');
    const customTxt = document.createElement('span');
    customTxt.textContent = t('layerColorCustom');
    const customInp = document.createElement('input');
    customInp.type = 'color';
    customInp.value = /^#[0-9a-fA-F]{6}$/.test(curHex) ? curHex : '#141210';
    let customHistorySaved = false;
    customInp.oninput = (ev) => {
      ev.stopPropagation();
      const hex = ev.target.value;
      if (!customHistorySaved) {
        pushHistory(true);
        customHistorySaved = true;
      }
      layer.paletteIdx = layer.isSeal ? null : -1;
      layer.paletteColor = hex;
      recolorLayerCanvas(layer, hex);
      pop.querySelectorAll('.layer-color-pop-sw.active').forEach(n => n.classList.remove('active'));
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
    };
    customWrap.append(customTxt, customInp);
    head.append(label, customWrap);
    pop.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'layer-color-pop-grid';
    COLORS.forEach((slot, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      const isSwActive = layer.isSeal
        ? ((layer.paletteColor || '').toLowerCase() === (slot.hex || '').toLowerCase())
        : ((layer.paletteIdx != null ? layer.paletteIdx : 0) === idx);
      b.className = 'layer-color-pop-sw' + (isSwActive ? ' active' : '');
      b.style.background = slot.hex;
      b.title = slot.name || `色 ${idx + 1}`;
      b.setAttribute('aria-label', slot.name || `色 ${idx + 1}`);
      b.onclick = (ev) => {
        ev.stopPropagation();
        pushHistory(true);
        if (layer.isSeal) {
          layer.paletteIdx = null;
          layer.paletteColor = slot.hex;
          if (/^落款(\s|$)/.test(layer.name || '')) {
            const baseName = slot.name || `色 ${idx + 1}`;
            const otherSeals = state.layers.filter(x => x.id !== layer.id && x.isSeal).length;
            layer.name = otherSeals > 0 ? `落款 ${baseName}` : '落款';
          }
        } else {
          layer.paletteIdx = idx;
          layer.paletteColor = slot.hex;
          if (isAutoLayerName(layer.name)) {
            const baseName = slot.name || `色 ${idx + 1}`;
            const others = state.layers.filter(x => x.id !== layer.id && !x.isSeal && (x.paletteIdx != null ? x.paletteIdx : 0) === idx).length;
            layer.name = others > 0 ? `${baseName} ${others + 1}` : baseName;
          }
        }
        recolorLayerCanvas(layer, slot.hex);
        closeLayerColorPop();
        renderLayerList();
        compositeDisplay(false);
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      };
      grid.appendChild(b);
    });
    pop.appendChild(grid);

    document.body.appendChild(pop);
    const rect = anchorEl.getBoundingClientRect();
    const pw = pop.offsetWidth || 168;
    const ph = pop.offsetHeight || 86;
    const left = Math.min(window.innerWidth - pw - 8, Math.max(8, rect.right + 8));
    const top = Math.min(window.innerHeight - ph - 8, Math.max(8, rect.top - 12));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    _layerColorPop = pop;
  }
  window.addEventListener('pointerdown', (e) => {
    if (_layerColorPop && !_layerColorPop.contains(e.target)) closeLayerColorPop();
  });

  function isLayerEmpty(l) {
    return !!l && !l.isSeal && !l.hasInk && (!l.vectorStrokes || l.vectorStrokes.length === 0);
  }

  function renderLayerList() {
    if (!el.layerList) return;
    el.layerList.innerHTML = '';
    const paper = getCurrentPaper();
    const total = state.layers.length;
    const isSingleBlankCanvas = (total === 0 || (total === 1 && isLayerEmpty(state.layers[0])));
    if (isSingleBlankCanvas && !drawing && !state.newLayerArmed) {
      state.newLayerArmed = true;
    }

    const clearDropMarks = () => {
      el.layerList.querySelectorAll('.drag-over-top,.drag-over-bottom,.dragging').forEach(n => {
        n.classList.remove('drag-over-top', 'drag-over-bottom', 'dragging');
      });
    };

    const nextSlotIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
    const nextSlotDef = COLORS[nextSlotIdx];
    const nextHex = (nextSlotDef && nextSlotDef.hex) || state.color;
    const nextRawName = (nextSlotDef && nextSlotDef.name) ? nextSlotDef.name : '';
    const nextLocalName = nextRawName ? I18N_HELPER.colorName(currentLang, nextRawName) : t('newPlateTitle');
    const newRow = document.createElement('button');
    newRow.type = 'button';
    newRow.className = 'layer-item layer-item-new' + (state.newLayerArmed ? ' active' : '');
    newRow.setAttribute('aria-pressed', state.newLayerArmed ? 'true' : 'false');
    newRow.title = t('newPlateTip');
    const newTab = document.createElement('span');
    newTab.className = 'layer-color-dot is-display-only';
    newTab.style.background = nextHex;
    const newPlus = document.createElement('span');
    newPlus.className = 'layer-eye-btn layer-new-eye-slot';
    newPlus.setAttribute('aria-hidden', 'true');
    newPlus.textContent = '＋';
    const newThumb = document.createElement('span');
    newThumb.className = 'layer-thumb layer-thumb-standby';
    newThumb.style.background = paper.bg;
    newThumb.setAttribute('aria-hidden', 'true');
    const newTextCol = document.createElement('div');
    newTextCol.className = 'layer-text-col';
    const newTitle = document.createElement('span');
    newTitle.className = 'layer-name';
    newTitle.textContent = nextLocalName;
    newTextCol.append(newTitle);
    const newBadge = document.createElement('span');
    newBadge.className = 'layer-state-badge';
    newBadge.textContent = t('newLayerBadge');
    newRow.append(newTab, newPlus, newThumb, newTextCol, newBadge);
    newRow.onclick = () => {
      if (!state.newLayerArmed) {
        state.newLayerArmed = true;
        selectPaletteSlot(state.activePaletteIdx != null ? state.activePaletteIdx : 0, false);
      }
      renderLayerList();
    };
    el.layerList.appendChild(newRow);

    for (let i = total - 1; i >= 0; i--) {
      const l = state.layers[i];
      // 全く描いていない段階では新規（予備）レイヤーのみを表示する
      if (isSingleBlankCanvas) continue;
      const slotHexForRow = l.isSeal
        ? (l.paletteColor || '#CF3A2C')
        : ((COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color);
      const item = document.createElement('div');
      item.className = 'layer-item'
        + (!state.newLayerArmed && l.id === state.activeLayerId ? ' active' : '')
        + (!l.visible ? ' is-hidden' : '');
      item.style.setProperty('--layer-col', slotHexForRow);
      item.dataset.layerId = l.id;
      item.onpointerdown = (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target.closest('button, input, select')) return;
        const startX = e.clientX;
        const startY = e.clientY;
        let dragging = false;
        let dropTargetId = null;
        let dropAbove = false;
        const isTouch = e.pointerType === 'touch';
        let cancelled = false;
        let pressTimer = null;
        const onTouchMove = (ev) => { if (dragging && ev.cancelable) ev.preventDefault(); };
        if (isTouch) {
          // タッチは長押しでドラッグ開始（通常のスワイプはリストのスクロールに使う）
          pressTimer = setTimeout(() => {
            dragging = true;
            item.classList.add('dragging');
            if (navigator.vibrate) try { navigator.vibrate(10); } catch (_) {}
          }, 350);
          window.addEventListener('touchmove', onTouchMove, { passive: false });
        }
        const onMove = (ev) => {
          if (isTouch && !dragging) {
            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
              clearTimeout(pressTimer);
              cancelled = true;
            }
            return;
          }
          if (!isTouch && !dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
            dragging = true;
            item.classList.add('dragging');
          }
          if (!dragging) return;
          clearDropMarks();
          const hit = document.elementFromPoint(ev.clientX, ev.clientY);
          const overItem = hit && hit.closest ? hit.closest('.layer-item') : null;
          if (overItem && overItem !== item && overItem.dataset.layerId) {
            const rect = overItem.getBoundingClientRect();
            dropAbove = (ev.clientY - rect.top) < rect.height * 0.5;
            dropTargetId = overItem.dataset.layerId;
            overItem.classList.toggle('drag-over-top', dropAbove);
            overItem.classList.toggle('drag-over-bottom', !dropAbove);
          } else {
            dropTargetId = null;
          }
        };
        const onUp = (ev) => {
          clearTimeout(pressTimer);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          window.removeEventListener('touchmove', onTouchMove);
          item.classList.remove('dragging');
          clearDropMarks();
          if (ev && ev.type === 'pointercancel' && !dragging) return;
          if (cancelled) return;
          if (dragging && dropTargetId && dropTargetId !== l.id) {
            const fromIdx = state.layers.findIndex(x => x.id === l.id);
            const toIdx = state.layers.findIndex(x => x.id === dropTargetId);
            if (fromIdx >= 0 && toIdx >= 0) {
              let insertAt = dropAbove ? toIdx + 1 : toIdx;
              if (fromIdx < insertAt) insertAt -= 1;
              if (insertAt !== fromIdx) {
                pushHistory(true);
                const [moved] = state.layers.splice(fromIdx, 1);
                state.layers.splice(insertAt, 0, moved);
                renderLayerList();
                compositeDisplay(false);
                if (typeof scheduleAutosave === 'function') scheduleAutosave();
              }
            }
          } else if (!dragging) {
            // タッチのダブルタップでリネーム
            const now = Date.now();
            if (isTouch && renderLayerList._lastTap && renderLayerList._lastTap.id === l.id && now - renderLayerList._lastTap.t < 350) {
              renderLayerList._lastTap = null;
              const nm = el.layerList.querySelector('.layer-item[data-layer-id="' + l.id + '"] .layer-name');
              if (nm && nm.ondblclick) nm.ondblclick(new Event('dblclick'));
              return;
            }
            renderLayerList._lastTap = { id: l.id, t: now };
            if (state.newLayerArmed || state.activeLayerId !== l.id) {
              state.newLayerArmed = false;
              state.activeLayerId = l.id;
              if (!l.isSeal && l.paletteIdx != null && l.paletteIdx >= 0) {
                selectPaletteSlot(l.paletteIdx, false);
              } else if (!l.isSeal && l.paletteColor) {
                state.color = l.paletteColor;
                buildBrushTipAtlas(l.paletteColor);
                el.colorDot.style.background = l.paletteColor;
                bus.emit('brush:changed');
              }
              renderLayerList();
            }
          }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      };

      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'layer-eye-btn';
      eyeBtn.title = l.visible ? t('layerVisibleTip') : t('layerHiddenTip');
      eyeBtn.setAttribute('aria-label', eyeBtn.title);
      eyeBtn.innerHTML = l.visible
        ? '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>'
        : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.7A9.8 9.8 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17.5 17.5 0 0 1-3.1 4.1"/><path d="M6.6 6.6A17.8 17.8 0 0 0 2 12s3.8 6.5 10 6.5a9.9 9.9 0 0 0 4.2-.9"/></svg>';
      eyeBtn.onclick = (e) => {
        e.stopPropagation();
        l.visible = !l.visible;
        renderLayerList();
        compositeDisplay(false);
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      };

      const thumb = document.createElement('canvas');
      thumb.className = 'layer-thumb';
      const tw = 44, th = 30;
      thumb.width = tw;
      thumb.height = th;
      const tctx = thumb.getContext('2d');
      tctx.clearRect(0, 0, tw, th);
      const sw = Math.max(1, l.canvas.width || state.sheetW);
      const sh = Math.max(1, l.canvas.height || state.sheetH);
      const scale = Math.min((tw - 2) / sw, (th - 2) / sh);
      const dw = Math.max(1, sw * scale);
      const dh = Math.max(1, sh * scale);
      const dx = (tw - dw) / 2;
      const dy = (th - dh) / 2;
      tctx.fillStyle = paper.bg;
      tctx.fillRect(dx, dy, dw, dh);
      tctx.strokeStyle = 'rgba(20, 18, 16, 0.14)';
      tctx.lineWidth = 1;
      tctx.strokeRect(dx + 0.5, dy + 0.5, Math.max(0, dw - 1), Math.max(0, dh - 1));
      if (l.hasInk || (l.vectorStrokes && l.vectorStrokes.length > 0)) {
        tctx.drawImage(l.canvas, dx, dy, dw, dh);
      }

      const textCol = document.createElement('div');
      textCol.className = 'layer-text-col';

      const name = document.createElement('span');
      name.className = 'layer-name';
      name.textContent = l.name;
      name.title = t('layerRenameTip');
      name.ondblclick = (e) => {
        e.stopPropagation();
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'layer-rename-input';
        inp.value = l.name;
        let done = false;
        const finish = (save) => {
          if (done) return;
          done = true;
          const next = inp.value.trim();
          if (save && next) l.name = next;
          renderLayerList();
          if (save && next && typeof scheduleAutosave === 'function') scheduleAutosave();
        };
        inp.onpointerdown = (ev) => ev.stopPropagation();
        inp.onclick = (ev) => ev.stopPropagation();
        inp.onkeydown = (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
          else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
        };
        inp.onblur = () => finish(true);
        item.draggable = false;
        name.replaceWith(inp);
        inp.focus();
        inp.select();
      };
      textCol.appendChild(name);

      const blendLabels = { 'source-over': '通常', darken: '比較暗', 'color-burn': '焼込', screen: 'スクリーン', overlay: 'オーバーレイ' };
      const metaParts = [];
      const effB = l.blend || 'multiply';
      if (effB !== 'multiply' && blendLabels[effB]) metaParts.push(blendLabels[effB]);
      if (Math.round(l.opacity * 100) < 100) metaParts.push(Math.round(l.opacity * 100) + '%');
      if (metaParts.length > 0) {
        const meta = document.createElement('span');
        meta.className = 'layer-meta';
        meta.textContent = metaParts.join(' · ');
        textCol.appendChild(meta);
      }

      const colorDot = document.createElement('span');
      colorDot.className = 'layer-color-dot is-display-only' + (l.isSeal ? ' is-seal' : '');
      colorDot.style.background = slotHexForRow;
      colorDot.setAttribute('aria-hidden', 'true');
      if (l.isSeal) {
        colorDot.textContent = t('sealGlyph');
      }
      const moveWrap = document.createElement('div');
      moveWrap.className = 'layer-move-btns';
      const mkMove = (dir) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'layer-move-btn';
        b.setAttribute('aria-label', dir > 0 ? '上へ' : '下へ');
        b.title = dir > 0 ? '上へ' : '下へ';
        b.innerHTML = dir > 0
          ? '<svg viewBox="0 0 10 10"><path d="M2 6.5 5 3.5 8 6.5"/></svg>'
          : '<svg viewBox="0 0 10 10"><path d="M2 3.5 5 6.5 8 3.5"/></svg>';
        const from = state.layers.findIndex(x => x.id === l.id);
        const to = from + dir;
        b.disabled = to < 0 || to >= total;
        b.onpointerdown = (e) => e.stopPropagation();
        b.onclick = (e) => {
          e.stopPropagation();
          if (b.disabled) return;
          pushHistory(true);
          const [moved] = state.layers.splice(from, 1);
          state.layers.splice(to, 0, moved);
          renderLayerList();
          compositeDisplay(false);
          if (typeof scheduleAutosave === 'function') scheduleAutosave();
        };
        return b;
      };
      moveWrap.append(mkMove(1), mkMove(-1));
      item.append(colorDot, eyeBtn, thumb, textCol, moveWrap);
      el.layerList.appendChild(item);
    }

    const active = getActiveLayer();
    const activeIdx = state.layers.findIndex(l => l.id === state.activeLayerId);
    const editingLayer = (!state.newLayerArmed && active) ? active : null;

    if (el.platePopover) {
      el.platePopover.classList.toggle('is-editing-layer', !!editingLayer);
    }
    if (el.plateModeText) {
      el.plateModeText.textContent = editingLayer
        ? t('editingPlateModePill', { name: editingLayer.name })
        : t('newPlateModePill');
    }
    if (el.btnBackToNewPlate) {
      el.btnBackToNewPlate.hidden = !editingLayer;
      el.btnBackToNewPlate.textContent = t('backToNewPlate');
    }
    if (el.lblCustomColorEdit) {
      el.lblCustomColorEdit.textContent = editingLayer
        ? t('customPlateColorEdit')
        : t('lblCustomColorEdit');
    }
    if (el.layerInspectorHint) {
      el.layerInspectorHint.hidden = !!editingLayer;
      el.layerInspectorHint.textContent = t('plateInspectorHint');
    }
    if (el.layerInspectorControls) {
      el.layerInspectorControls.hidden = !editingLayer;
    }

    if (editingLayer) {
      el.layerOpacity.value = Math.round(editingLayer.opacity * 100);
      el.layerOpacityVal.textContent = Math.round(editingLayer.opacity * 100) + '%';
      el.layerBlend.value = editingLayer.blend || 'multiply';
      const editHex = editingLayer.isSeal
        ? (editingLayer.paletteColor || '#CF3A2C')
        : ((COLORS[editingLayer.paletteIdx != null ? editingLayer.paletteIdx : 0]?.hex) || editingLayer.paletteColor || state.color);
      const editColorName = (!editingLayer.isSeal && editingLayer.paletteIdx != null && COLORS[editingLayer.paletteIdx])
        ? COLORS[editingLayer.paletteIdx].name
        : resolveColorNameByHex(editHex);
      if (el.platePopover) el.platePopover.style.setProperty('--editing-col', editHex);
      if (el.plateModeDot) {
        el.plateModeDot.classList.add('is-editing');
        el.plateModeDot.style.background = editHex;
      }
      updateColorHeader(editHex, editColorName);
      if (el.customColor && /^#[0-9a-fA-F]{6}$/.test(editHex)) el.customColor.value = editHex;
    } else {
      if (el.platePopover) el.platePopover.style.removeProperty('--editing-col');
      if (el.plateModeDot) {
        el.plateModeDot.classList.remove('is-editing');
        el.plateModeDot.style.background = '';
      }
      updateColorHeader(nextHex, nextRawName);
      if (el.customColor && /^#[0-9a-fA-F]{6}$/.test(nextHex)) el.customColor.value = nextHex;
    }
    syncSwatchGridUI();

    if (el.btnDupLayer) el.btnDupLayer.disabled = !editingLayer;
    if (el.btnMergeLayer) el.btnMergeLayer.disabled = (!editingLayer || activeIdx <= 0);
    if (el.btnDelLayer) el.btnDelLayer.disabled = (!editingLayer || total <= 1);
    renderPlateBar();
  }

  function renderPlateBar() {
    if (el.railAddColorBtn) {
      const nextSlotIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
      const nextSlotDef = COLORS[nextSlotIdx];
      const nextHex = (nextSlotDef && nextSlotDef.hex) || state.color || '#141210';
      const nextName = (nextSlotDef && nextSlotDef.name) ? I18N_HELPER.colorName(currentLang, nextSlotDef.name) : '';
      const [rr, gg, bb] = hexToRgbTuple(nextHex);
      const lum = (0.2126 * rr + 0.7152 * gg + 0.0722 * bb) / 255;
      el.railAddColorBtn.style.background = nextHex;
      el.railAddColorBtn.style.color = lum > 0.62 ? '#141210' : '#FFFFFF';
      el.railAddColorBtn.classList.toggle('active', !!state.newLayerArmed);
      el.railAddColorBtn.setAttribute('aria-pressed', state.newLayerArmed ? 'true' : 'false');
      el.railAddColorBtn.title = nextName ? t('railAddColorTip', { name: nextName }) : t('newPlateTip');
    }
    const stack = el.railPlateStack;
    if (!stack) return;
    stack.innerHTML = '';
    const isSingleBlankCanvas = (state.layers.length === 0 || (state.layers.length === 1 && isLayerEmpty(state.layers[0])));
    if (isSingleBlankCanvas) return;
    // 上のレイヤーが上に来るように逆順表示（ドラッグ＆ドロップで即並び替え）
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      const slotIdx = l.paletteIdx != null ? l.paletteIdx : 0;
      const slotDef = COLORS[slotIdx];
      const hex = l.isSeal
        ? (l.paletteColor || '#CF3A2C')
        : ((slotDef && slotDef.hex) || l.paletteColor || state.color);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rail-plate-dot'
        + (l.isSeal ? ' is-seal' : '')
        + (!state.newLayerArmed && l.id === state.activeLayerId ? ' active' : '')
        + (!l.visible ? ' is-hidden' : '');
      btn.style.background = hex;
      if (l.isSeal) btn.textContent = t('sealGlyph');
      btn.title = t('layerDotTip', { name: l.name });
      btn.setAttribute('aria-label', l.name);
      btn.dataset.layerId = l.id;
      btn.onpointerdown = (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.stopPropagation();
        const startX = e.clientX;
        const startY = e.clientY;
        let dragged = false;
        let targetId = null;
        const onMove = (ev) => {
          const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
          if (!dragged && dist > 5) {
            dragged = true;
            btn.classList.add('is-dragging');
          }
          if (!dragged) return;
          const hit = document.elementFromPoint(ev.clientX, ev.clientY);
          const overBtn = hit && hit.closest ? hit.closest('.rail-plate-dot') : null;
          stack.querySelectorAll('.drag-over').forEach(n => n.classList.remove('drag-over'));
          if (overBtn && overBtn !== btn && overBtn.dataset.layerId) {
            targetId = overBtn.dataset.layerId;
            overBtn.classList.add('drag-over');
          } else {
            targetId = null;
          }
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          btn.classList.remove('is-dragging');
          stack.querySelectorAll('.drag-over').forEach(n => n.classList.remove('drag-over'));
          if (dragged && targetId && targetId !== l.id) {
            const fromIdx = state.layers.findIndex(x => x.id === l.id);
            const toIdx = state.layers.findIndex(x => x.id === targetId);
            if (fromIdx >= 0 && toIdx >= 0) {
              pushHistory(true);
              const [moved] = state.layers.splice(fromIdx, 1);
              state.layers.splice(toIdx, 0, moved);
              renderLayerList();
              compositeDisplay(false);
              if (typeof scheduleAutosave === 'function') scheduleAutosave();
            }
          } else if (!dragged) {
            if (!state.newLayerArmed && state.activeLayerId === l.id) {
              const pop = el.platePopover;
              if (pop) {
                const next = !pop.classList.contains('open');
                pop.classList.toggle('open', next);
                const lb = el.railLayersBtn;
                if (lb) lb.classList.toggle('active', next);
              }
            } else {
              state.newLayerArmed = false;
              state.activeLayerId = l.id;
              if (!l.isSeal && l.paletteIdx != null && l.paletteIdx >= 0) {
                selectPaletteSlot(l.paletteIdx, false);
              } else if (!l.isSeal && l.paletteColor) {
                state.color = l.paletteColor;
                buildBrushTipAtlas(l.paletteColor);
                el.colorDot.style.background = l.paletteColor;
                bus.emit('brush:changed');
              }
              renderLayerList();
            }
          }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      };
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        l.visible = !l.visible;
        renderLayerList();
        compositeDisplay(false);
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      };
      stack.appendChild(btn);
    }
  }

  const VIEW_ZOOM_MIN = 0.25;
  const VIEW_ZOOM_MAX = 8.0;
  const MAX_DISPLAY_DIM = 3072;
  let viewBaseScale = 1.0;
  let viewBaseCssW = 800;
  let viewBaseCssH = 600;
  let crispRedrawTimer = null;
  let lastBackingResScale = 0;
  let isSpaceDown = false;
  let isPanning = false;
  let isPinching = false;
  let displayFullRedrawNeeded = true;
  const strokeCache = {
    canvasRect: null,
    stageRect: null,
    paperAbsorb: null,
    bleedTick: 0,
    dirtyMinX: Infinity,
    dirtyMinY: Infinity,
    dirtyMaxX: -Infinity,
    dirtyMaxY: -Infinity,
  };
  function invalidateStrokeRects() {
    strokeCache.canvasRect = null;
    strokeCache.stageRect = null;
  }
  function resetActiveStrokeCaches() {
    invalidateStrokeRects();
    strokeCache.paperAbsorb = null;
    strokeCache.bleedTick = 0;
    strokeCache.dirtyMinX = Infinity;
    strokeCache.dirtyMinY = Infinity;
    strokeCache.dirtyMaxX = -Infinity;
    strokeCache.dirtyMaxY = -Infinity;
  }
  function expandActiveStrokeDirtyRect(x, y, pad = 0) {
    const p = pad > 0 ? pad : 0;
    if (x - p < strokeCache.dirtyMinX) strokeCache.dirtyMinX = x - p;
    if (x + p > strokeCache.dirtyMaxX) strokeCache.dirtyMaxX = x + p;
    if (y - p < strokeCache.dirtyMinY) strokeCache.dirtyMinY = y - p;
    if (y + p > strokeCache.dirtyMaxY) strokeCache.dirtyMaxY = y + p;
  }
  function getActiveStrokeDirtyRect() {
    if (!Number.isFinite(strokeCache.dirtyMinX) || !strokeCompCanvas) return null;
    const cw = strokeCompCanvas.width;
    const ch = strokeCompCanvas.height;
    if (cw <= 0 || ch <= 0) return null;
    const pad = 16;
    const sx = Math.max(0, Math.floor(strokeCache.dirtyMinX - pad));
    const sy = Math.max(0, Math.floor(strokeCache.dirtyMinY - pad));
    const ex = Math.min(cw, Math.ceil(strokeCache.dirtyMaxX + pad));
    const ey = Math.min(ch, Math.ceil(strokeCache.dirtyMaxY + pad));
    const sw = ex - sx;
    const sh = ey - sy;
    if (sw <= 0 || sh <= 0 || sw * sh >= cw * ch * 0.5) return null;
    return { sx, sy, sw, sh };
  }
  const _softDotCache = new Map();
  function getSoftDotSprite(color, midStop) {
    const key = `${color}|${midStop}`;
    let c = _softDotCache.get(key);
    if (c) return c;
    if (_softDotCache.size > 24) _softDotCache.clear();
    const size = 128;
    const half = size * 0.5;
    c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, color);
    g.addColorStop(midStop, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    _softDotCache.set(key, c);
    return c;
  }

  function clampPan(px, py, z) {
    const rect = el.stage ? el.stage.getBoundingClientRect() : { width: 800, height: 600 };
    const scaledW = viewBaseCssW * z;
    const scaledH = viewBaseCssH * z;
    const minVisible = Math.min(80, Math.min(scaledW, scaledH) * 0.45);
    const maxX = Math.max(0, (rect.width + scaledW) * 0.5 - minVisible);
    const maxY = Math.max(0, (rect.height + scaledH) * 0.5 - minVisible);
    return {
      x: clamp(Number.isFinite(px) ? px : 0, -maxX, maxX),
      y: clamp(Number.isFinite(py) ? py : 0, -maxY, maxY),
    };
  }

  function applyViewTransform(animate = false) {
    const z = clamp(Number.isFinite(state.zoom) ? state.zoom : 1.0, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    state.zoom = z;
    const clamped = clampPan(state.panX, state.panY, z);
    state.panX = clamped.x;
    state.panY = clamped.y;
    if (el.frame) {
      if (animate) {
        el.frame.classList.add('zoom-anim');
      } else {
        el.frame.classList.remove('zoom-anim');
      }
      el.frame.style.transform = `translate3d(${state.panX.toFixed(2)}px, ${state.panY.toFixed(2)}px, 0) scale(${z.toFixed(4)})`;
    }
    const zLbl = el.btnZoomReset;
    if (zLbl) zLbl.textContent = Math.round(z * 100) + '%';
    const zPill = el.zoomPill;
    if (zPill) {
      const moved = Math.abs(state.panX) > 2 || Math.abs(state.panY) > 2;
      zPill.classList.toggle('active-zoom', Math.abs(z - 1.0) > 0.005 || moved);
    }
    invalidateStrokeRects();
  }

  function renderDisplayBacking(z = state.zoom, force = false) {
    if (!force && (isPinching || isPanning || (typeof drawing !== 'undefined' && drawing))) return;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 1.5);
    // 段階的な解像度バケットにして頻繁なキャンバス再確保・チラつきを防ぐ
    const rawScale = clamp(z, 1.0, 4.0);
    const resScale = rawScale <= 1.25 ? 1.0 : rawScale <= 2.0 ? 1.75 : rawScale <= 3.0 ? 2.5 : 3.5;
    if (!force && lastBackingResScale === resScale && el.displayCanvas.width > 0) return;
    let bufW = Math.max(1, Math.round(viewBaseCssW * resScale * dpr));
    let bufH = Math.max(1, Math.round(viewBaseCssH * resScale * dpr));
    const maxSide = Math.max(bufW, bufH);
    if (maxSide > MAX_DISPLAY_DIM) {
      const shrink = MAX_DISPLAY_DIM / maxSide;
      bufW = Math.max(1, Math.round(bufW * shrink));
      bufH = Math.max(1, Math.round(bufH * shrink));
    }
    if (el.displayCanvas.width !== bufW || el.displayCanvas.height !== bufH) {
      el.displayCanvas.width = bufW;
      el.displayCanvas.height = bufH;
      displayFullRedrawNeeded = true;
    }
    lastBackingResScale = resScale;
    displayCtx.setTransform(bufW / state.sheetW, 0, 0, bufH / state.sheetH, 0, 0);
    displayFullRedrawNeeded = true;
    compositeDisplay(typeof drawing !== 'undefined' && drawing && state.tool === 'brush');
  }

  function scheduleCrispRedraw() {
    if (crispRedrawTimer) clearTimeout(crispRedrawTimer);
    crispRedrawTimer = setTimeout(() => {
      crispRedrawTimer = null;
      renderDisplayBacking(state.zoom, false);
    }, 220);
  }

  function fitCanvas() {
    const rect = el.stage ? el.stage.getBoundingClientRect() : { width: 800, height: 600 };
    const availW = Math.max(240, rect.width - 32);
    const availH = Math.max(200, rect.height - 32);
    viewBaseScale = Math.min(availW / state.sheetW, availH / state.sheetH, 1.25);
    viewBaseCssW = Math.max(120, Math.round(state.sheetW * viewBaseScale));
    viewBaseCssH = Math.max(90, Math.round(state.sheetH * viewBaseScale));

    el.frame.style.width = viewBaseCssW + 'px';
    el.frame.style.height = viewBaseCssH + 'px';
    el.displayCanvas.style.width = viewBaseCssW + 'px';
    el.displayCanvas.style.height = viewBaseCssH + 'px';
    applyViewTransform(false);
    renderDisplayBacking(state.zoom, true);
  }

  function zoomTo(nextZoom, clientX = null, clientY = null, animate = false) {
    const prevZ = clamp(Number.isFinite(state.zoom) ? state.zoom : 1.0, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    const newZ = clamp(nextZoom, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
    if (Math.abs(newZ - prevZ) < 0.0005 && !animate) return;
    if (clientX != null && clientY != null && el.stage) {
      const rect = el.stage.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const ratio = newZ / prevZ;
      state.panX = dx - (dx - state.panX) * ratio;
      state.panY = dy - (dy - state.panY) * ratio;
    } else {
      const ratio = newZ / prevZ;
      state.panX *= ratio;
      state.panY *= ratio;
    }
    state.zoom = newZ;
    applyViewTransform(animate);
    scheduleCrispRedraw();
  }

  function resetView() {
    state.zoom = 1.0;
    state.panX = 0;
    state.panY = 0;
    applyViewTransform(true);
    scheduleCrispRedraw();
  }

  function cancelActiveStroke() {
    if (!drawing) return;
    const pid = activePointerId;
    drawing = false;
    activePointerId = null;
    activePointerType = null;
    resetActiveStrokeCaches();
    rawPoints = [];
    lastPoint = null;
    lastErased = null;
    if (pid != null) {
      try { el.displayCanvas.releasePointerCapture(pid); } catch (_) {}
    }
    strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    bleedCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    strokeHasCross = false;
    compositeDisplay(false);
  }

  function getCanvasCoords(e) {
    const rect = (drawing && strokeCache.canvasRect) ? strokeCache.canvasRect : el.displayCanvas.getBoundingClientRect();
    const safeW = Math.max(1, rect.width);
    const safeH = Math.max(1, rect.height);
    return {
      x: clamp(((e.clientX - rect.left) / safeW) * state.sheetW, 0, state.sheetW),
      y: clamp(((e.clientY - rect.top) / safeH) * state.sheetH, 0, state.sheetH)
    };
  }

  function computeWidth(pressure, speed, dist, distToEnd, isEnd, exitSpeed, exitLift = 0) {
    const hair = getHairSpec();
    const tip = getTipSpec();
    const pCurve = evalPressureCurve(clamp(pressure, 0, 1));
    // 提按（ティアン）：弱圧で鋭い鋒尖を保ち、中〜強圧で筆腹が粘り強く開く（中国書法ブラシ系S字レスポンス）
    const speedStr = clamp(state.speedSens != null ? state.speedSens : 0.50, 0, 1) * 2.0;
    const rawSpeedDelta = clamp(0.12 - speed / 3400, -0.34, 0.12);
    const speedFactor = clamp(1.0 + rawSpeedDelta * speedStr, 0.32, 1.24);
    const sizeNorm = clamp((state.brushSize - 20) / 220, 0, 1);
    const tipFloor = clamp((0.85 + Math.pow(state.brushSize / 36, 0.42) * 1.45) * lerp(0.74, 1.12, state.hairSoftness), 0.75, 5.2);
    const bellyExp = lerp(0.90, 1.50, sizeNorm) * lerp(0.84, 1.32, state.hairSoftness);
    const rawResp = Math.pow(pCurve, bellyExp);
    // 高筆圧域の自然な飽和（機械的な膨らみ過多を防ぎ、筆毛の弾力感を残す）
    const pResp = rawResp / (1 + 0.14 * rawResp);
    const normResp = pResp * 1.14;
    const maxWidth = state.brushSize * hair.maxW * tip.rangeScale;
    let w = lerp(tipFloor, Math.max(tipFloor + 2, maxWidth), clamp(normResp, 0, 1.08)) * speedFactor;

    // 顿笔（トンビ・押さえ）：低速かつ強筆圧で穂先がわずかに開き、墨が溜まったような厚みを作る
    const dunbiStr = clamp(state.dunbiStrength != null ? state.dunbiStrength : 0.50, 0, 1);
    const slowFactor = clamp((480 - speed) / 420, 0, 1);
    const pressFactor = clamp((pCurve - 0.42) / 0.50, 0, 1);
    if (dunbiStr > 0.01 && slowFactor > 0.01 && pressFactor > 0.01) {
      const dunbiAmt = slowFactor * slowFactor * (3 - 2 * slowFactor) * Math.pow(pressFactor, 0.85);
      const hairBloom = lerp(0.11, 0.22, state.hairSoftness) * (dunbiStr * 2.0);
      w *= 1.0 + dunbiAmt * hairBloom;
    }

    // 起筆（入り）：蔵鋒は滑らかに収めて入り、軽い入筆は穂先からスッと入って強い打ち込みはしっかり残す
    if (state.entryStyle === 'zangfeng') {
      const entryLen = Math.max(18, state.brushSize * 0.72);
      if (dist < entryLen) {
        const t = clamp(dist / entryLen, 0, 1);
        w *= lerp(0.46, 1.0, t * t * (3 - 2 * t));
      }
    } else if (pressure < 0.65) {
      const entryLen = Math.max(14, state.brushSize * 0.48);
      if (dist < entryLen) {
        const t = clamp(dist / entryLen, 0, 1);
        const lightBias = clamp((0.65 - pressure) / 0.50, 0, 1);
        w *= lerp(1.0 - 0.64 * lightBias, 1.0, t * t * (3 - 2 * t));
      }
    }

    // 終筆（抜き）：速度（払い）と圧抜け（リフト）の両方を反映し、入りはそのまま・終端だけ針先まで鋭く絞る
    const refSpeed = exitSpeed != null ? exitSpeed : speed;
    const sRaw = clamp((refSpeed - 180) / 420, 0, 1);
    const exitSpeedBlend = sRaw * sRaw * (3 - 2 * sRaw);
    const exitLiftBlend = clamp(exitLift, 0, 1);
    const exitBlend = Math.max(exitSpeedBlend, exitLiftBlend);
    if (exitBlend > 0.01) {
      const lenMix = Math.max(exitSpeedBlend, exitLiftBlend * 0.85);
      const exitLen = Math.max(26, state.brushSize * lerp(0.85, 1.80, lenMix) * tip.elongScale);
      if (distToEnd < exitLen) {
        const t = clamp(distToEnd / exitLen, 0, 1);
        const minTipScale = lerp(1.0, 0.0, Math.pow(exitBlend, 0.46));
        const curveExp = lerp(1.05, 1.72, exitBlend);
        w *= lerp(minTipScale, 1.0, Math.pow(t, curveExp));
      }
    }
    return Math.max(0.30, w);
  }

  function computeBristleProfile(count) {
    const bundles = [];
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
      const jitter = state.tipJitter[i % state.tipJitter.length];
      const s2 = Math.sin(i * 41.317 + 19.7) * 43758.5453;
      const j2 = s2 - Math.floor(s2);
      // 芯（中央）ほど長く、太く、墨を抱え込みやすい
      const coreWeight = 1 - Math.pow(Math.abs(u), 1.55);
      const lengthBias = 0.42 + coreWeight * 0.58 + (jitter - 0.5) * 0.12;
      const widthBias = (0.52 + coreWeight * 0.85) * (0.72 + j2 * 0.56);
      const freq = 0.018 + jitter * 0.045;
      const phase = j2 * Math.PI * 2;
      const skipBias = (Math.abs(u) * 0.38) + (1 - j2) * 0.28;
      bundles.push({ u, jitter, j2, coreWeight, lengthBias, widthBias, freq, phase, skipBias });
    }
    return bundles;
  }

  const BRISTLE_BUNDLES = computeBristleProfile(36);

  let prevTangent = null;
  let prevEdgeL = null;
  let prevEdgeR = null;
  let prevAngle = 0;

  // =========================================================================
  // リアル毛筆エンジン:
  // 1) ティアドロップ型（筆腹＋尖った穂先）の高精細プロシージャル毛束チップ（潤/中/渇/極渇）
  // 2) 物理的な穂先の引きずりモデル（Tractrix trailing bristle physics）
  //    → 起筆の45°打ち込み、転折の「肩の張り・筆の返り」、払いの抜きをリアルタイム再現
  // 3) 和紙凹凸マップ連動の飛白（かすれ）＆繊維滲み
  // =========================================================================
  const buildBrushTipAtlas = (color) => _buildBrushTipAtlas(color);

  // 穂先の物理状態（筆軸に対して穂先が後ろに引きずられる）
  let bristleTailX = null;
  let bristleTailY = null;
  let bristleAngle = -Math.PI * 0.24; // 書道の起筆角（約43°）
  let prevStampDist = 0;
  const STROKE_PAST_CAP = 420;
  const strokePastPts = new Array(STROKE_PAST_CAP);
  let strokePastHead = 0;
  let strokePastCount = 0;
  let lastSavedCrossDist = -999;
  let bristleSplit = 0; // 0:まとまった穂先 → 1:2〜3束に割れた双筆・枯筆
  let bristleTwist = 0; // 転折時のねじれ方向(-1..1)
  let strokeStartTwist = null; // ハードウェアtwist基準角（deg）

  function resetStrokeGeometry() {
    bristleTailX = null;
    bristleTailY = null;
    bristleAngle = -Math.PI * 0.24;
    prevStampDist = 0;
    strokePastHead = 0;
    strokePastCount = 0;
    lastSavedCrossDist = -999;
    bristleSplit = 0;
    bristleTwist = 0;
    strokeStartTwist = null;
  }

  function initBristleAt(pt, w) {
    // 起筆は書道の基本角（左上→右下の打ち込み方向）に穂先を寝かせて開始
    const initAng = state.entryStyle === 'zangfeng'
      ? Math.PI * 0.76
      : -Math.PI * 0.24;
    const len = Math.max(8, w * 0.52);
    bristleAngle = initAng;
    if (pt && pt.hasTw && typeof pt.tw === 'number') {
      strokeStartTwist = pt.tw;
    }
    bristleTailX = pt.x - Math.cos(initAng) * len;
    bristleTailY = pt.y - Math.sin(initAng) * len;
  }

  function updateBristlePhysics(pt, w) {
    if (bristleTailX === null || bristleTailY === null) {
      initBristleAt(pt, w);
      return bristleAngle;
    }
    // 筆圧が高いほど穂先が紙に沈んで引きずり長さが伸び、転折時の「肩」が自然に出る
    const press = pt.p != null ? pt.p : 0.5;
    const hair = getHairSpec();
    const tip = getTipSpec();
    const lightTipFactor = lerp(0.56, 1.0, clamp((press - 0.12) / 0.55, 0, 1));
    const dragLen = clamp(w * (0.32 + press * 0.42) * tip.dragScale * lightTipFactor, 2, 180);
    const dx = pt.x - bristleTailX;
    const dy = pt.y - bristleTailY;
    const d = Math.hypot(dx, dy);

    if (d > 0.35) {
      const targetAng = Math.atan2(dy, dx);
      // 傾きセンサーがある場合はわずかに穂先方向へ寄せる
      const tiltX = clamp((pt.tx || 0) / 45, -1, 1) * state.tiltSens;
      const tiltY = clamp((pt.ty || 0) / 45, -1, 1) * state.tiltSens;
      const tiltMag = Math.hypot(tiltX, tiltY);
      const blendedTarget = tiltMag > 0.08
        ? lerpAngle(targetAng, Math.atan2(tiltY, tiltX), 0.14 * clamp(tiltMag, 0, 1))
        : targetAng;

      // 距離が進むほど素直に進行方向へ寝て、急転折ではわずかに粘って書道の「肩」を作る
      const prevAng = bristleAngle;
      const turnRate = clamp((d / Math.max(4.0, dragLen * 0.95)) * hair.snap, 0.08, 0.97);
      bristleAngle = lerpAngle(bristleAngle, blendedTarget, turnRate);

      // 筆の割れ・ねじれ物理（急な転折／強押／墨切れ／割れやすさ設定で穂先が2〜3束に分かれる）
      const angDiff = Math.atan2(Math.sin(bristleAngle - prevAng), Math.cos(bristleAngle - prevAng));
      const absTurn = Math.abs(angDiff);
      const water = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0);
      const splitParam = clamp(state.splitStrength != null ? state.splitStrength : 0.50, 0, 1);
      // 含水量が少ないほど、また「割れやすさ」が高いほど押し込みで割れやすい
      const dryPressFactor = clamp((lerp(0.28, 0.85, splitParam) - water) / 0.55, 0, 1) * clamp((press - 0.38) / 0.62, 0, 1);
      const lowInkFactor = state.infiniteInk ? 0 : clamp((0.56 - state.bellyInk) / 0.56, 0, 1);
      const turnImpulse = absTurn > 0.06 ? clamp((absTurn - 0.06) * lerp(2.2, 3.6, splitParam), 0, lerp(0.65, 1.0, splitParam)) : 0;
      // 割れやすさが高いときは直線でもわずかに穂先が分かれるベース量を持たせる
      const baseSplit = Math.max(0, splitParam - 0.45) * 0.58 * clamp(press + 0.15, 0, 1);
      // 柔らかい羊毫・長鋒ほどねじれて割れやすい
      const flexMul = lerp(0.45, 1.65, state.hairSoftness) * lerp(0.65, 1.45, state.tipLengthRatio);
      const targetSplit = splitParam <= 0.01
        ? 0
        : clamp((baseSplit + turnImpulse + dryPressFactor * 0.85 + lowInkFactor * 0.65) * flexMul, 0, 1);
      if (targetSplit > bristleSplit) {
        bristleSplit = lerp(bristleSplit, targetSplit, lerp(0.32, 0.52, splitParam));
      } else {
        // 潤筆時はまとまり直し、渇筆時や割れやすさ高設定時は割れが粘る
        const recoverRate = lerp(0.05, 0.16, water) * lerp(1.15, 0.45, splitParam);
        bristleSplit = lerp(bristleSplit, targetSplit, recoverRate);
      }
      if (absTurn > 0.06) {
        bristleTwist = clamp(bristleTwist * 0.72 + Math.sign(angDiff) * Math.min(1, absTurn * 3.5) * 0.38, -1, 1);
      } else {
        bristleTwist *= 0.90;
      }

      if (pt && pt.hasTw && typeof pt.tw === 'number') {
        if (strokeStartTwist === null) strokeStartTwist = pt.tw;
        let diffDeg = (pt.tw - strokeStartTwist) % 360;
        if (diffDeg > 180) diffDeg -= 360;
        if (diffDeg < -180) diffDeg += 360;
        const hwTwistNorm = clamp(Math.sin(diffDeg * Math.PI / 180) * (state.twistSens != null ? state.twistSens : 0.70), -1, 1);
        bristleTwist = lerp(bristleTwist, hwTwistNorm, 0.55);
      }

      if (d > dragLen) {
        const pull = d - dragLen;
        bristleTailX += (dx / d) * pull;
        bristleTailY += (dy / d) * pull;
      }
    }
    return bristleAngle;
  }

  // 1フットプリント（水滴毛束スタンプ＋和紙凹凸変調＋毛細管滲み）を描画
  const dwellPoolRingCache = new Map();
  function stampFootprint(sCtx, bCtx, x, y, w, angle, inkVal, speed, press, distFromStart, distToEnd, exitSpeed, isFastExit, tiltXDeg, tiltYDeg, twistDeg, hasTwist) {
    const stages = buildBrushTipAtlas(state.color);
    const radius = Math.max(0.35, w * 0.5);

    // 乾燥度の計算：潤筆時は0（真っ黒）、墨が減るか高速の払いで1へ
    const safeEntryDist = Math.max(22, state.brushSize * 1.05);
    const entryMask = distFromStart < safeEntryDist
      ? clamp((distFromStart - safeEntryDist * 0.3) / (safeEntryDist * 0.7), 0, 1)
      : 1.0;

    const exitLen = Math.max(40, state.brushSize * 1.85);
    const exitBoost = (isFastExit && distToEnd < exitLen)
      ? (1.0 - clamp(distToEnd / exitLen, 0, 1)) * 0.65
      : 0.0;

    const water = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0);

    // 筆腹の絞り出し物理：残墨がある状態で強く・ゆっくり押し込むと、腹の墨が穂先へ降りて一時的に濃くなる
    const slowSqueeze = lerp(1.22, 0.55, clamp(speed / 950, 0, 1));
    const pressSqueeze = Math.pow(clamp((press - 0.38) / 0.62, 0, 1), 1.25) * slowSqueeze;
    const reserveFactor = state.infiniteInk ? 1.0 : clamp((inkVal - 0.025) / 0.20, 0, 1);
    const cornerAmt = Math.min(1, Math.abs(bristleTwist));
    const squeezeBoost = state.infiniteInk ? 0.0 : clamp(pressSqueeze * 0.38 * reserveFactor * lerp(1.0, 0.58, cornerAmt), 0, 0.34);
    const effInk = state.infiniteInk ? 1.0 : clamp(inkVal + squeezeBoost, 0, 1.0);

    // 完全に墨が切れたら（掠れきったら）描画しない
    if (!state.infiniteInk && effInk < 0.018) {
      return;
    }
    const exhaustFade = state.infiniteInk ? 1.0 : clamp((effInk - 0.018) / 0.16, 0, 1);

    const inkDeficit = Math.max(0, (0.50 - effInk) / 0.50);
    const speedDry = clamp((speed - 720) / 1200, 0, 0.82);
    // 残墨がある間の押し込みはしっかり渇きを抑え、残墨が減るか速く走らせると飛白がスッと開く
    const pressHold = state.infiniteInk
      ? clamp(1.0 - (press - 0.48) * 0.72, 0.42, 1.32)
      : clamp(1.0 - (press - 0.45) * (0.34 + 0.90 * reserveFactor), 0.32, 1.38);

    // 和紙の凹凸（谷＝paperHが低い場所ほど乾燥時に掠れが強く出る）
    // 光沢スライダーが低い（松煙墨・ざらつき）ほど紙目の影響を受けやすく、高い（油煙墨・つや）ほど膠で谷を埋めて滑らかに乗る
    const sheenGTooth = clamp(state.sheenStrength != null ? state.sheenStrength : 0.50, 0, 1);
    const matteToothT = Math.max(0, (0.5 - sheenGTooth) * 2);
    const glossToothT = Math.max(0, (sheenGTooth - 0.5) * 2);
    const paperH = samplePaperHeight(x, y);
    const toothMod = lerp(lerp(1.40, 1.88, matteToothT), lerp(0.73, 0.89, glossToothT), paperH);

    const waterDryBias = Math.pow(clamp((0.38 - water) / 0.38, 0, 1), 1.18) * 0.64;
    const dryWaterMod = lerp(1.96, 0.24, water);
    const dryEntryFloor = water < 0.35 ? lerp(0.42, 0.0, water / 0.35) : 0.0;
    const effEntryMask = Math.max(entryMask, dryEntryFloor);
    const rawDry = state.infiniteInk
      ? (waterDryBias * 0.74 + speedDry * lerp(0.62, 0.14, water) + exitBoost * lerp(0.90, 0.34, water))
      : (waterDryBias + Math.pow(inkDeficit, 0.96) * 1.32 + (effInk < 0.78 || water < 0.38 ? speedDry * 0.78 : speedDry * 0.22) + exitBoost);
    const sheenDryScale = lerp(1.0 + matteToothT * 0.32, 1.0 - glossToothT * 0.28, glossToothT > 0 ? 1 : 0);
    const dry = clamp(rawDry * pressHold * Math.max(0.25, state.dryStrength) * dryWaterMod * effEntryMask * toothMod * sheenDryScale, 0, 1.0);

    // 4段階チップの連続ブレンド（潤→中→渇→極渇）
    const stagePos = dry * 3.0;
    const idx0 = Math.min(3, Math.floor(stagePos));
    const idx1 = Math.min(3, idx0 + 1);
    const frac = stagePos - idx0;

    // 側鋒（ペンの傾きによる筆腹の偏り）と筆圧・速度による縦横比
    const tip = getTipSpec();
    const tNormX = clamp((tiltXDeg || 0) / 48, -1, 1) * state.tiltSens;
    const tNormY = clamp((tiltYDeg || 0) / 48, -1, 1) * state.tiltSens;
    const tiltMag = Math.min(1, Math.hypot(tNormX, tNormY));
    const sideShiftX = tNormX * radius * 0.34;
    const sideShiftY = tNormY * radius * 0.34;

    // 入り抜き（低筆圧）では長鋒でもスタンプを過剰に引き伸ばさず、仮名の針先のようなキレを保つ
    const tipSlim = clamp((press - 0.14) / 0.56, 0, 1);
    const effElongScale = lerp(0.92, tip.elongScale, tipSlim);
    // 押さえ（低速＋強筆圧）時は丸く潰れず、穂先の方向へ引き締まった雫形を保つ
    const pressSettle = clamp((press - 0.42) / 0.58, 0, 1) * clamp(1.0 - speed / 420, 0, 1);
    const elong = clamp((1.12 + (speed / 2600) * 0.28 - press * 0.06 + pressSettle * 0.14 + tiltMag * 0.22) * effElongScale, 0.86, 1.68);
    const drawW = radius * 2.42 * elong;
    const drawH = radius * (2.22 - pressSettle * 0.14 + tiltMag * 0.20);

    // 和紙の谷で渇きが強いときはスタンプ自体を間引いて紙の白（飛白）をはっきり抜く
    const skipThresh = lerp(0.43, 0.68, water) * lerp(0.54, 1.0, exhaustFade);
    if (dry > skipThresh && paperH < (dry - 0.31 + (1.0 - exhaustFade) * 0.43)) {
      return;
    }

    // 同じ一画の中でも筆圧・速度・墨残量・転折・和紙の吸水ムラで有機的に濃淡が揺らぐ
    const absorbNoise = samplePaperHeight(x * 0.27 + 19.3, y * 0.27 + 7.1);
    const densityBoost = clamp((state.inkDensity - 0.50) / 0.50, 0, 1);
    const pressTone = lerp(0.32, 0.88, Math.pow(clamp(press, 0.05, 1), 0.78));
    const speedTone = lerp(1.0, 0.62, clamp(speed / 1500, 0, 1));
    const inkTone = lerp(0.10, 1.0, Math.pow(clamp(effInk, 0, 1), 0.62));
    const squeezeDarken = 1.0 + squeezeBoost * 0.68;
    // 頓筆・留め・折れ曲がり（転折）の墨だまり物理：筆が滞留・反転する箇所ほど墨が乗って自然に濃くなる
    const turnPool = clamp(cornerAmt * 0.62, 0, 0.55) * reserveFactor;
    const dwellPool = clamp((1.0 - speed / 380), 0, 1) * clamp((press - 0.32) / 0.68, 0, 1) * reserveFactor;
    const poolDarken = 1.0 + Math.max(dwellPool, turnPool) * lerp(0.16, 0.34, water);
    const paperTone = lerp(0.80, 1.12, paperH) * lerp(0.86, 1.12, absorbNoise);
    // 濃墨レジーム（inkDensity 0.80〜1.0）：膠の多い重厚な漆黒にし、淡墨・中墨では Beer-Lambert 逆算で濃淡を際立たせる
    const richInk = clamp((state.inkDensity - 0.78) / 0.22, 0, 1);
    const rawTarget = pressTone * speedTone * inkTone * squeezeDarken * poolDarken * paperTone * (1.0 - dry * 0.34);
    const normalTarget = clamp(lerp(rawTarget, Math.min(0.96, rawTarget * 1.18), densityBoost * 0.55), 0.0, 0.96);
    const richTarget = clamp(rawTarget * 1.55 + 0.14 * inkTone * (1.0 - dry * 0.75), 0.0, 0.995);
    const targetOpacity = lerp(normalTarget, richTarget, richInk) * Math.pow(exhaustFade, lerp(0.85, 0.62, richInk));
    // 淡墨・中墨は約10回/幅の重ねで0.55〜0.80に留めて濃淡と交差を生かし、濃墨は指数を引き上げて深い漆黒へ立ち上げる
    const overlapExp = lerp(0.115, 0.32, richInk * (1.0 - clamp((water - 0.85) / 0.65, 0, 0.45)));
    const isEntryDab = (distFromStart === 0 && speed === 0);
    const baseAlpha = isEntryDab
      ? clamp(targetOpacity * lerp(0.45, 0.96, clamp(press, 0, 1)), 0.0, 0.96)
      : clamp(1.0 - Math.pow(1.0 - targetOpacity, overlapExp), 0.0, 0.98);
    if (baseAlpha < 0.008) {
      return;
    }

    // 和紙の凹凸に応じた微細な毛先の揺らぎ（湿った押さえ時は抑えて輪郭を整える）
    const jitCalm = lerp(1.0, 0.35, pressSettle * (1.0 - dry));
    const fiberJitLat = (paperH - 0.5) * radius * (0.045 + dry * 0.09) * jitCalm;
    const fiberJitRot = ((absorbNoise - 0.5) * (0.045 + dry * 0.065) + bristleTwist * 0.025) * jitCalm;

    if (drawing) {
      expandActiveStrokeDirtyRect(x + sideShiftX, y + sideShiftY, Math.max(drawW, drawH) * 0.72 + 10);
    }
    sCtx.save();
    sCtx.translate(x + sideShiftX, y + sideShiftY);
    let twistRot = 0;
    if (hasTwist && typeof twistDeg === 'number' && strokeStartTwist !== null) {
      let diffDeg = (twistDeg - strokeStartTwist) % 360;
      if (diffDeg > 180) diffDeg -= 360;
      if (diffDeg < -180) diffDeg += 360;
      twistRot = diffDeg * (Math.PI / 180) * (state.twistSens != null ? state.twistSens : 0.70);
    }
    sCtx.rotate(angle + twistRot);
    sCtx.globalCompositeOperation = 'source-over';

    const splitParam = clamp(state.splitStrength != null ? state.splitStrength : 0.50, 0, 1);
    const splitMul = splitParam <= 0.01 ? 0 : clamp(splitParam * 2.2, 0, 2.2);
    const splitAmt = clamp(bristleSplit * splitMul * lerp(1.15, lerp(0.45, 0.85, splitParam), water), 0, 1);
    const canSplit = splitAmt > 0.18 && radius >= 4.2;
    const drawStageAt = (ox, oy, sw, sh, rot, alphaMul) => {
      sCtx.save();
      sCtx.translate(ox, oy);
      if (rot !== 0) sCtx.rotate(rot);
      if (idx0 === idx1 || frac < 0.04) {
        sCtx.globalAlpha = baseAlpha * alphaMul;
        sCtx.drawImage(stages[idx0], -sw * 0.54, -sh * 0.50, sw, sh);
      } else {
        sCtx.globalAlpha = baseAlpha * alphaMul * (1.0 - frac * 0.75);
        sCtx.drawImage(stages[idx0], -sw * 0.54, -sh * 0.50, sw, sh);
        sCtx.globalAlpha = baseAlpha * alphaMul * clamp(frac * 1.05, 0, 1);
        sCtx.drawImage(stages[idx1], -sw * 0.54, -sh * 0.50, sw, sh);
      }
      sCtx.restore();
    };

    // 頓筆・留めの墨溜まり：真円リングで輪郭を丸く潰さず、穂先と同じ雫形マスクで軽く締める
    if (dwellPool > 0.24 && effInk > 0.14 && radius >= 4.5) {
      sCtx.globalAlpha = clamp(dwellPool * 0.065 * exhaustFade * lerp(0.7, 1.15, water), 0, 0.09);
      sCtx.drawImage(stages[0], -drawW * 0.54, -drawH * 0.50, drawW, drawH);
      sCtx.globalAlpha = 1.0;
    }

    if (!canSplit) {
      // 側鋒のときは筆腹側へわずかに重心と非対称の広がりを寄せる
      const asymScale = 1.0 + tiltMag * 0.12;
      drawStageAt(0, fiberJitLat, drawW, drawH * asymScale, fiberJitRot, 1.0);
    } else {
      // 筆割れ（双筆／三つ割れ）：2束が左右へ開き、間に和紙の白い谷が残る
      const sNorm = clamp((splitAmt - 0.18) / 0.82, 0, 1);
      const sep = radius * (0.30 + sNorm * 0.56);
      const twistBias = bristleTwist * radius * 0.09 * sNorm;
      const splay = (0.08 + sNorm * 0.18);
      const subH = drawH * lerp(0.76, 0.46, sNorm);
      const subW = drawW * lerp(0.96, 0.86, sNorm);
      // 左束・右束（ねじれ方向で片側がやや太く濃い非対称のリアルさ）
      drawStageAt(-twistBias, -sep, subW, subH * (1 + bristleTwist * 0.12), -splay, 0.94);
      drawStageAt(twistBias, sep, subW, subH * (1 - bristleTwist * 0.12), splay, 0.92);
      // 割れが深いときは中央に細い第3の芯束がわずかに残る（三つ割れ）
      if (sNorm > 0.42 && radius >= 8.5) {
        drawStageAt(-drawW * 0.04, bristleTwist * sep * 0.16, subW * 0.84, subH * 0.42, bristleTwist * 0.06, 0.72);
      }
    }
    sCtx.restore();

    // 同一ストロークの自己交差・折り返し検出（弧長差のある再接近や鋭い折れを Beer-Lambert 濃度で crossCtx へ重ね描き）
    const minArcGap = Math.max(14, w * 0.95);
    let isCrossing = false;
    if (distFromStart >= minArcGap) {
      for (let i = 0; i < strokePastCount; i++) {
        const pp = strokePastPts[(strokePastHead + i) % STROKE_PAST_CAP];
        if (distFromStart - pp.dist < minArcGap) break;
        const hitR = (w + pp.w) * 0.48;
        const dxC = x - pp.x;
        const dyC = y - pp.y;
        if (dxC * dxC + dyC * dyC <= hitR * hitR) {
          isCrossing = true;
          break;
        }
      }
    }
    if (isCrossing && bCtx) {
      strokeHasCross = true;
      strokeCrossCtx.save();
      strokeCrossCtx.translate(x + sideShiftX, y + sideShiftY);
      strokeCrossCtx.rotate(angle);
      strokeCrossCtx.globalCompositeOperation = 'source-over';
      strokeCrossCtx.globalAlpha = clamp(baseAlpha * 1.15, 0.08, 0.45);
      strokeCrossCtx.drawImage(stages[idx0], -drawW * 0.54, -drawH * 0.50, drawW, drawH);
      strokeCrossCtx.restore();
    }
    if (distFromStart - lastSavedCrossDist >= Math.max(5, w * 0.28)) {
      const writeIdx = (strokePastHead + strokePastCount) % STROKE_PAST_CAP;
      const slot = strokePastPts[writeIdx];
      if (slot) {
        slot.x = x; slot.y = y; slot.w = w; slot.dist = distFromStart;
      } else {
        strokePastPts[writeIdx] = { x, y, w, dist: distFromStart };
      }
      if (strokePastCount < STROKE_PAST_CAP) {
        strokePastCount++;
      } else {
        strokePastHead = (strokePastHead + 1) % STROKE_PAST_CAP;
      }
      lastSavedCrossDist = distFromStart;
    }

    // 毛細管滲み（にじみ）：水量が多いほど淡く広く外へ拡散する水暈（中心を濃くしない）
    const paperAbsorb = strokeCache.paperAbsorb != null ? strokeCache.paperAbsorb : getPaperAbsorb(state.paperId);
    if (bCtx && water > 0.14 && paperAbsorb > 0.02) {
      const waterGain = clamp((water - 0.14) / 0.86, 0, 1);
      const dwellRaw = clamp(1.0 - speed / (640 + waterGain * 1150), 0.0, 1.0);
      const dwell = dwellRaw * dwellRaw;
      const wet = clamp(effInk * exhaustFade * (1.0 - dry * 0.92) * (0.18 + waterGain * 1.15) * (0.38 + dwell * 1.05) * paperAbsorb, 0.0, 1.8);

      if (wet > 0.04) {
        // 水量が増えるほど遠くまで淡く広く滲む
        const br = Math.max(radius * 1.30, radius * (1.24 + waterGain * 1.65 * wet) + waterGain * 26.0 * wet);
        const alpha = clamp((0.005 + Math.pow(waterGain, 1.15) * 0.025) * wet * (0.80 + (1 - paperH) * 0.42), 0.003, 0.032);

        // ストローク中は2スタンプに1回の湿り気プレビューに間引き、確定時は全点で描画
        if (!drawing || ((++strokeCache.bleedTick) & 1) === 0) {
          const brDraw = br * 0.78;
          if (drawing) expandActiveStrokeDirtyRect(x, y, brDraw + 4);
          const prevAlpha = bCtx.globalAlpha;
          bCtx.globalAlpha = alpha * (drawing ? 0.88 : 0.52);
          bCtx.drawImage(getSoftDotSprite(state.color, 0.55), x - brDraw, y - brDraw, brDraw * 2, brDraw * 2);
          bCtx.globalAlpha = prevAlpha;
        }
      }
    }

    // 高速払いの飛沫（やりすぎない上品な量感に調整）
    const splatMul = clamp((state.splatterStrength != null ? state.splatterStrength : 0.55) / 0.55, 0, 2.0);
    if (inkVal > 0.12 && radius >= 2.0 && splatMul > 0.10) {
      const speedRatio = clamp((speed - 780) / 1150, 0, 1);
      if (speedRatio > 0.28) {
        const hRand = (k) => {
          const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
          return s - Math.floor(s);
        };
        const flickCount = Math.min(3, Math.max(1, Math.round((speedRatio * 2.2 + (isFastExit ? 1.2 : 0)) * splatMul)));
        sCtx.save();
        sCtx.fillStyle = state.color;
        for (let fk = 0; fk < flickCount; fk++) {
          const rA = (hRand(fk * 19.7 + 71.3) - 0.5) * 0.72;
          const rD = hRand(fk * 23.1 + 13.7);
          const rS = hRand(fk * 31.3 + 5.9);
          const fang = angle + rA;
          const reach = (0.95 + speedRatio * 2.1 + (isFastExit ? 0.9 : 0)) * Math.min(1.5, splatMul);
          const fdist = radius * (1.02 + Math.pow(rD, 0.72) * reach);
          const fx = x + sideShiftX + Math.cos(fang) * fdist;
          const fy = y + sideShiftY + Math.sin(fang) * fdist;
          const isStreak = rS > 0.70;
          const frx = isStreak ? (0.9 + rS * 1.9) : (0.45 + rS * 0.95);
          const fry = isStreak ? (0.4 + rS * 0.65) : (0.4 + rS * 0.75);
          if (drawing) expandActiveStrokeDirtyRect(fx, fy, Math.max(frx, fry) + 3);
          sCtx.globalAlpha = clamp((0.14 + rS * 0.26) * inkVal * (1 - rD * 0.5), 0.06, 0.42);
          sCtx.beginPath();
          sCtx.ellipse(fx, fy, frx, fry, fang, 0, Math.PI * 2);
          sCtx.fill();
        }
        sCtx.restore();
      }
    }

    // 墨質の両極表現：
    //   光沢 0 (松煙墨・ざらつき): 紙目に沿った微細な炭素粒の抜け・マットな肌理を加える
    //   光沢 100 (油煙墨・つややか): 深い漆黒の濡れ芯＋細くシャープな反射リッジを乗せる（霧っぽい青白ボケを防ぐ）
    const sheenG = clamp(state.sheenStrength != null ? state.sheenStrength : 0.50, 0, 1);
    const matteT = Math.max(0, (0.5 - sheenG) * 2);
    const sheenT = Math.max(0, (sheenG - 0.5) * 2);

    if (matteT > 0.08 && radius >= 2.6 && inkVal > 0.10) {
      const grainStrength = matteT * lerp(1.25, 0.55, paperH) * lerp(1.0, 0.55, water * 0.5);
      const holeCount = Math.min(18, Math.max(2, Math.round(radius * 0.42 * grainStrength)));
      const seedBase = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const lowPts = [];
      const highPts = [];
      for (let gi = 0; gi < holeCount; gi++) {
        const s1 = Math.sin((seedBase + gi * 1.618) * 91.7 + x * 0.17) * 43758.5453;
        const s2 = Math.sin((seedBase + gi * 2.414) * 53.3 + y * 0.23) * 43758.5453;
        const u1 = s1 - Math.floor(s1);
        const u2 = s2 - Math.floor(s2);
        const ga = u1 * Math.PI * 2;
        const gd = Math.sqrt(u2) * radius * 1.05;
        const gx = x + sideShiftX + Math.cos(ga) * gd;
        const gy = y + sideShiftY + Math.sin(ga) * gd;
        const gr = 0.55 + (u1 * 0.95 + (1 - paperH) * 0.65) * (0.65 + matteT * 0.55);
        if (u2 < 0.5) lowPts.push(gx, gy, gr);
        else highPts.push(gx, gy, gr);
      }
      sCtx.save();
      sCtx.globalCompositeOperation = 'destination-out';
      if (lowPts.length) {
        sCtx.globalAlpha = clamp(0.16 + grainStrength * 0.30 * 0.625, 0.10, 0.58);
        sCtx.beginPath();
        for (let k = 0; k < lowPts.length; k += 3) {
          const gx = lowPts[k], gy = lowPts[k + 1], gr = lowPts[k + 2];
          sCtx.moveTo(gx + gr, gy);
          sCtx.arc(gx, gy, gr, 0, Math.PI * 2);
        }
        sCtx.fill();
      }
      if (highPts.length) {
        sCtx.globalAlpha = clamp(0.16 + grainStrength * 0.30 * 0.875, 0.10, 0.58);
        sCtx.beginPath();
        for (let k = 0; k < highPts.length; k += 3) {
          const gx = highPts[k], gy = highPts[k + 1], gr = highPts[k + 2];
          sCtx.moveTo(gx + gr, gy);
          sCtx.arc(gx, gy, gr, 0, Math.PI * 2);
        }
        sCtx.fill();
      }
      sCtx.restore();
    }

    // 注: 油煙墨の連続した艶ハイライト（メニスカス反射）は composeActiveStrokeBuffer() で
    // ストローク全体に対して一括合成するため、スタンプごとの screen 楕円重ねは行わない。

    // 墨溜まり（筆を止めた／遅い入筆・転折・収筆箇所に濃い基墨がわずかに溜まる）
    if (speed < 240 && inkVal > 0.25 && radius >= 3.0) {
      const dwell = Math.pow(clamp(1.0 - speed / 240, 0, 1), 1.6);
      const poolAlpha = clamp(dwell * 0.065 * (0.65 + state.inkDensity * 0.55) * (1.0 - dry * 0.7), 0.015, 0.095);
      const pr = radius * 0.82;
      const prevAlpha = sCtx.globalAlpha;
      sCtx.globalAlpha = poolAlpha;
      sCtx.drawImage(getSoftDotSprite(state.color, 0.65), x + sideShiftX - pr, y + sideShiftY - pr, pr * 2, pr * 2);
      sCtx.globalAlpha = prevAlpha;
    }
  }

  // 起筆の打ち込み（斜め43°で紙面に当てたティアドロップ。軽入筆は鋒尖から細く、強押さえは筆腹の重みを出す）
  function drawEntryDab(sCtx, bCtx, pt, w, inkT) {
    initBristleAt(pt, w);
    const ep = clamp(pt.p != null ? pt.p : 0.6, 0.08, 1);
    const dabScale = lerp(0.38, 1.06, Math.pow(ep, 0.68)) * lerp(0.95, 1.08, state.hairSoftness);
    stampFootprint(
      sCtx, bCtx,
      pt.x, pt.y,
      w * dabScale,
      bristleAngle,
      inkT,
      0,
      ep,
      0,
      9999,
      0,
      false
    );
  }

  // リアルタイム描画：高密度フットプリントスタンプ＋物理トレーラー穂先
  function renderSegmentToBuffers(sCtx, bCtx, p0, p1, startInk, endInk, tipsArr, isFirst, isFinal, distToEnd, exitSpeed) {
    if (!p0 || !p1) return;
    if (isFirst) resetStrokeGeometry();

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dist = Math.hypot(dx, dy);
    const speed = p1.speed || 0;
    const d1 = p1.dist || 0;
    const d0 = Math.max(0, d1 - dist);
    const isFastExit = (exitSpeed != null ? exitSpeed : speed) > 600;

    const w1 = computeWidth(p1.p, speed, d1, distToEnd, isFinal, exitSpeed);
    const w0 = isFirst
      ? Math.max(2.0, w1 * 0.78)
      : computeWidth(p0.p, p0.speed || speed, d0, distToEnd + dist, false, exitSpeed);

    if (dist < 0.6) {
      drawEntryDab(sCtx, bCtx, p1, w1, endInk);
      return;
    }

    // スタンプ間隔：潤筆は超密（半径×0.14）、渇筆はやや間隔を開けて毛束の粒立ちを活かす
    const avgW = (w0 + w1) * 0.5;
    const dryEst = state.infiniteInk ? 0 : clamp((0.42 - endInk) / 0.42, 0, 1);
    const stepPx = clamp(avgW * lerp(0.15, 0.24, dryEst), 1.6, 14.0);
    const steps = Math.max(1, Math.min(32, Math.ceil(dist / stepPx)));

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = lerp(p0.x, p1.x, t);
      const y = lerp(p0.y, p1.y, t);
      const p = lerp(p0.p != null ? p0.p : 0.5, p1.p != null ? p1.p : 0.5, t);
      const sp = lerp(p0.speed || speed, speed, t);
      const w = lerp(w0, w1, t);
      const ink = lerp(startInk, endInk, t);
      const curDist = lerp(d0, d1, t);
      const curToEnd = distToEnd + dist * (1 - t);

      const ang = updateBristlePhysics({ x, y, p, tx: p1.tx, ty: p1.ty, tw: p1.tw, hasTw: p1.hasTw }, w);
      stampFootprint(sCtx, bCtx, x, y, w, ang, ink, sp, p, curDist, curToEnd, exitSpeed, isFastExit, p1.tx, p1.ty, p1.tw, p1.hasTw);
    }

    // 飛白の連続毛筋：低水量または乾き始めた区間では細い毛束ラインを連続描画し、本物の掠れ筋にする
    const water = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0);
    const waterDryFil = Math.pow(clamp((0.40 - water) / 0.40, 0, 1), 1.1) * 0.68;
    const dryGuide = state.infiniteInk
      ? clamp((waterDryFil * 0.72 + Math.max(0, (speed - 1050) / 1400) * lerp(0.65, 0.15, water)) * Math.max(0.25, state.dryStrength), 0, 0.85)
      : clamp((waterDryFil + Math.max(0, (0.44 - endInk) / 0.44)) * lerp(1.55, 0.25, water) * Math.max(0.25, state.dryStrength), 0, 1);
    const exhaustFilGate = state.infiniteInk ? 1.0 : clamp((endInk - 0.02) / 0.14, 0, 1);
    if (dryGuide > 0.20 && dist > 1.2 && exhaustFilGate > 0.02) {
      const nx = -dy / dist;
      const ny = dx / dist;
      const filamentCount = 6;
      sCtx.save();
      sCtx.strokeStyle = state.color;
      sCtx.lineCap = 'round';
      for (let f = 0; f < filamentCount; f++) {
        const b = BRISTLE_BUNDLES[(f * 6) % BRISTLE_BUNDLES.length];
        const hMid = samplePaperHeight((p0.x + p1.x) * 0.5 + nx * b.u * avgW * 0.44, (p0.y + p1.y) * 0.5 + ny * b.u * avgW * 0.44);
        if (hMid < dryGuide * 0.58 - 0.10) continue;
        const off0 = b.u * w0 * 0.44;
        const off1 = b.u * w1 * 0.44;
        sCtx.lineWidth = clamp(avgW * (0.022 + b.widthBias * 0.024) * (1.0 - dryGuide * 0.35), 0.7, 3.8);
        sCtx.globalAlpha = clamp((0.22 + dryGuide * 0.42) * lerp(1.0, 0.78, water), 0.10, 0.68) * exhaustFilGate;
        sCtx.beginPath();
        sCtx.moveTo(p0.x + nx * off0, p0.y + ny * off0);
        sCtx.lineTo(p1.x + nx * off1, p1.y + ny * off1);
        sCtx.stroke();
      }
      sCtx.restore();
    }
  }

  // 確定時の整筆：描画中と全く同じティアドロップ・チップエンジンでリプレイし、
  // 終筆の「払い」テーパーと曲線だけを自然に整える（見た目のギャップゼロ）
  function replayStrokeWithExitShaping(points) {
    if (!points || points.length < 2) return;

    const tailStart = Math.max(1, points.length - Math.min(6, Math.max(2, Math.floor(points.length * 0.25))));
    let sumSpeed = 0;
    let peakTailSpeed = 0;
    let count = 0;
    for (let i = tailStart; i < points.length; i++) {
      const sv = points[i].speed || 0;
      sumSpeed += sv;
      if (sv > peakTailSpeed) peakTailSpeed = sv;
      count++;
    }
    const avgExitSpeed = count > 0 ? sumSpeed / count : 0;
    const exitSpeed = Math.max(avgExitSpeed, peakTailSpeed * 0.85);
    const isFastExit = exitSpeed > 320;

    const pts = smoothResampleSpline(points, 2.0);
    const totalDist = pts[pts.length - 1].dist || 1;

    const lastP = pts[pts.length - 1].p != null ? pts[pts.length - 1].p : 0.5;
    const liftWinStart = Math.max(0, pts.length - Math.min(18, Math.max(4, Math.floor(pts.length * 0.30))));
    let tailPeakP = lastP;
    for (let i = liftWinStart; i < pts.length; i++) {
      const pv = pts[i].p != null ? pts[i].p : 0.5;
      if (pv > tailPeakP) tailPeakP = pv;
    }
    const exitLift = clamp((tailPeakP - lastP - 0.02) / 0.26, 0, 1);

    // 回鋒（終筆でゆっくり折り返す動き）のみ検知（高速な跳ね・払いは除外する）
    let isReturnStroke = false;
    let turnDist = 0;
    let turnIdx = -1;
    const lastPt = pts[pts.length - 1];
    if (!isFastExit && exitSpeed < 420) {
      const maxReturnLen = Math.max(58, state.brushSize * 1.6);
      const searchFrom = Math.max(2, Math.floor(pts.length * 0.55));
      const endCheckIdx = Math.max(searchFrom + 1, pts.length - 4);
      for (let i = endCheckIdx; i >= searchFrom; i--) {
        const vBackX = lastPt.x - pts[i].x;
        const vBackY = lastPt.y - pts[i].y;
        const lenBack = Math.hypot(vBackX, vBackY);
        if (lenBack < 8 || lenBack > maxReturnLen) continue;
        const prev = pts[Math.max(0, i - 14)];
        const vFwdX = pts[i].x - prev.x;
        const vFwdY = pts[i].y - prev.y;
        const lenFwd = Math.hypot(vFwdX, vFwdY);
        if (lenFwd < 12) continue;
        const cos = (vFwdX * vBackX + vFwdY * vBackY) / (lenFwd * lenBack);
        if (cos < -0.55) {
          isReturnStroke = true;
          turnDist = pts[i].dist || 0;
          turnIdx = i;
          break;
        }
      }
    }

    const widths = pts.map((p, idx) => {
      const distToEnd = Math.max(0, totalDist - p.dist);
      // 回鋒の折り返しより手前では抜きテーパーをかけず、右肩の丸みをしっかり残す
      const effExitSpeed = (isReturnStroke && p.dist < turnDist) ? 0 : exitSpeed;
      const effExitLift = (isReturnStroke && p.dist < turnDist) ? 0 : exitLift;
      return computeWidth(p.p, p.speed || 0, p.dist, distToEnd, idx === pts.length - 1, effExitSpeed, effExitLift);
    });
    // 押さえの筆圧ピークを潰さないよう、移動平均は行わず生の幅変化をそのまま活かす

    strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    bleedCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    resetStrokeGeometry();

    drawEntryDab(strokeCtx, bleedCtx, pts[0], widths[0], pts[0].inkStart != null ? pts[0].inkStart : strokeStartInk);

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const w = widths[i];
      const distToEnd = Math.max(0, totalDist - p.dist);
      const ink = p.inkEnd != null ? p.inkEnd : state.bellyInk;
      const ang = updateBristlePhysics(p, w);
      stampFootprint(strokeCtx, bleedCtx, p.x, p.y, w, ang, ink, p.speed || 0, p.p != null ? p.p : 0.5, p.dist, distToEnd, exitSpeed, isFastExit, p.tx, p.ty, p.tw, p.hasTw);
    }

    // 収筆（止め・抑え）：圧を残した止め or 回鋒の折り返し肩に、丸い団子ではなく三角形の抑えの稜線を形成する
    const dunbiStr = clamp(state.dunbiStrength != null ? state.dunbiStrength : 0.50, 0, 1);
    const lastPtCheck = pts[pts.length - 1];
    const lastPCheck = lastPtCheck.p != null ? lastPtCheck.p : 0.5;
    const isTomeStop = !isFastExit && exitSpeed < 220 && exitLift < 0.24 && lastPCheck >= 0.28 && tailPeakP >= 0.28 && totalDist > state.brushSize * 0.55;
    const doTriangleTome = (isReturnStroke && turnIdx >= 0 && tailPeakP >= 0.26) || isTomeStop;
    if (doTriangleTome && dunbiStr > 0.02) {
      const anchorIdx = (isReturnStroke && turnIdx >= 0) ? turnIdx : (pts.length - 1);
      const anchor = pts[anchorIdx];
      const prevIdx = Math.max(0, anchorIdx - 12);
      const prev = pts[prevIdx];
      let tx = anchor.x - prev.x;
      let ty = anchor.y - prev.y;
      const tLen = Math.hypot(tx, ty);
      if (tLen > 0.5) {
        tx /= tLen;
        ty /= tLen;
      } else {
        tx = 1;
        ty = 0;
      }
      // 進行方向に対する左法線（右向き横画なら上側＝右肩の稜線方向）
      const nx = ty;
      const ny = -tx;
      const endInk = anchor.inkEnd != null ? anchor.inkEnd : state.bellyInk;
      const baseW = Math.max(4, widths[anchorIdx] || widths[widths.length - 1] || state.brushSize * 0.5);
      const stopScale = (isReturnStroke ? 0.92 : clamp(1.0 - exitSpeed / 220, 0.25, 1)) * lerp(0.65, 1.22, dunbiStr);
      const angBase = Math.atan2(ty, tx) + 0.72;
      const ridgeP = clamp(tailPeakP, 0.35, 1);
      const anchorDist = anchor.dist != null ? anchor.dist : totalDist;

      // 小さな径のスタンプで右肩の角→斜め下の収め方向へ三角の稜線を組む（丸み過多を防ぐ）
      const wedgePts = [
        { fwd: -0.26, up: 0.16 * stopScale, w: 0.68, da: -0.18 },
        { fwd: -0.04, up: 0.24 * stopScale, w: 0.50, da: -0.06 },
        { fwd: 0.14,  up: 0.04 * stopScale, w: 0.44, da: 0.10 },
        { fwd: 0.20,  up: -0.18 * stopScale, w: 0.38, da: 0.24 },
      ];
      for (const wp of wedgePts) {
        stampFootprint(
          strokeCtx, bleedCtx,
          anchor.x + tx * (baseW * wp.fwd) + nx * (baseW * wp.up),
          anchor.y + ty * (baseW * wp.fwd) + ny * (baseW * wp.up),
          baseW * wp.w * lerp(0.90, 1.12, state.hairSoftness),
          angBase + wp.da,
          endInk,
          0,
          ridgeP,
          anchorDist,
          0,
          0,
          false,
          anchor.tx, anchor.ty, anchor.tw, anchor.hasTw
        );
      }
    }
  }

  // Pointer & stroke state
  let drawing = false;
  let activePointerId = null;
  let activePointerType = null;
  let rawPoints = [];
  let lastPoint = null;
  let lastErased = null;
  let smoothedSpeed = 0;
  let strokeStartInk = 1.0;
  let tipLagX = null;
  let tipLagY = null;
  let tipVelX = 0;
  let tipVelY = 0;
  let tipPhysT = null;
  let rafPending = false;
  const wetDiffusionEngine = createWetDiffusionEngine({
    state,
    getPaperCapData: () => paperEngine.getCapData(),
    getPaperHeightW: () => paperEngine.getHeightW(),
    getPaperHeightH: () => paperEngine.getHeightH(),
    getPaperAbsorb,
    getCurrentPaper,
    compositeDisplay,
    strokeCanvas,
    strokeCtx,
    isDrawing: () => drawing,
  });
  const stopAllWetDiffusion = () => wetDiffusionEngine.stopAllWetDiffusion();
  const enqueueWetDiffusion = (layer, points, opts) => wetDiffusionEngine.enqueueWetDiffusion(layer, points, opts);
  const stepWetDiffusion = () => wetDiffusionEngine.stepWetDiffusion();

  function scheduleDisplay(includeActiveStroke) {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      compositeDisplay(includeActiveStroke);
    });
  }

  // === カーソル追従 3D筆先オーバーレイ（純Canvas 2D・外部依存なし） ===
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
    hasRealTilt: false
  };

  let lastBrush3DRect = null;

  function resizeBrush3DOverlay() {
    const c = el.brush3dCanvas;
    if (!c || !el.stage) return null;
    const rect = (drawing && strokeCache.stageRect) ? strokeCache.stageRect : el.stage.getBoundingClientRect();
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

  let lastRawTiltX = 0;
  let lastRawTiltY = 0;
  let lastHasPenTilt = false;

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
    try {
      localStorage.setItem('bokuseki_tilt_cal', JSON.stringify({
        x: state.tiltOffsetX,
        y: state.tiltOffsetY
      }));
    } catch (_) {}
  }

  function loadTiltCal() {
    try {
      const raw = localStorage.getItem('bokuseki_tilt_cal');
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (obj && Number.isFinite(obj.x) && Number.isFinite(obj.y)) {
        state.tiltOffsetX = clamp(obj.x, -45, 45);
        state.tiltOffsetY = clamp(obj.y, -45, 45);
      }
    } catch (_) {}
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
    const _tx = Math.round(state.tiltOffsetX), _ty = Math.round(state.tiltOffsetY);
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
    const sRect = (drawing && strokeCache.stageRect) ? strokeCache.stageRect : el.stage.getBoundingClientRect();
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
      if (el.diagTilt) { const _tt = `${Math.round(calTX)}° / ${Math.round(calTY)}°`; if (el.diagTilt.textContent !== _tt) el.diagTilt.textContent = _tt; }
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

    const isDark = false;
    const cx = brush3dState.x;
    const cy = brush3dState.y;
    const p = clamp(brush3dState.pressure, 0, 1);
    const hovering = !drawing;

    const scaleOnStage = clamp(getCanvasScaleOnStage(), 0.35, 2.2);
    const brushR = clamp(state.brushSize * 0.45 * scaleOnStage, 3.5, 72);
    const footR = Math.max(2.2, brushR * (hovering ? 0.34 : lerp(0.18, 0.96, Math.pow(p, 1.25))));
    const tipSpec = getTipSpec();

    // 補正済みの実傾きをそのまま真上から投影（垂直時は偏りゼロ）
    const tX = Math.sin(clamp(brush3dState.tiltX, -58, 58) * Math.PI / 180);
    const tY = Math.sin(clamp(brush3dState.tiltY, -58, 58) * Math.PI / 180);
    const tiltMag = Math.hypot(tX, tY);
    const bendMag = Math.hypot(brush3dState.bendX, brush3dState.bendY);

    const lineCol = isDark ? 'rgba(245,240,232,0.34)' : 'rgba(30,26,22,0.28)';
    const faintCol = isDark ? 'rgba(245,240,232,0.18)' : 'rgba(30,26,22,0.16)';

    // 1) 接地幅の細い円
    ctx.beginPath();
    ctx.arc(cx, cy, footR, 0, Math.PI * 2);
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 2) しなり／傾き方向へのあっさりした単線ティアドロップ（塗りなし）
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
    const pPct = Math.round(clamp(pressure, 0, 1) * 100);
    if (el.diagTilt) el.diagTilt.textContent = `${Math.round(tx)}° / ${Math.round(ty)}°`;

    brush3dState.targetPressure = drawing ? clamp(pressure, 0, 1) : 0;
    if (Math.abs(tx || 0) > 0.5 || Math.abs(ty || 0) > 0.5) {
      brush3dState.hasRealTilt = true;
      brush3dState.targetTiltX = clamp(tx, -55, 55);
      brush3dState.targetTiltY = clamp(ty, -55, 55);
    }
    triggerBrush3DUpdate();
  }

  function consumeInk(dist, pressure) {
    if (state.infiniteInk) {
      state.bellyInk = 1.0;
      updateInkUI();
      return;
    }
    const waterNorm = clamp((state.waterAmount != null ? state.waterAmount : 0.40) * 1.4, 0, 2.0) / 1.5;
    const waterHold = lerp(0.62, 2.55, Math.pow(waterNorm, 1.02));
    const cap = Math.max(0.28, state.inkCapacity * getHairSpec().inkHold * getTipSpec().inkHold * waterHold);
    // 剛毛は押し込み時にやや速く吐き出して掠れやすく、柔毛は腹の墨を穏やかに保つ
    const soft = clamp(state.hairSoftness != null ? state.hairSoftness : 0.5, 0, 1);
    const pressDrain = lerp(0.46 + pressure * 0.68, 0.34 + pressure * 0.46, soft);
    const rate = (dist / Math.max(2400, state.brushSize * 112)) * pressDrain / cap;
    state.bellyInk = clamp(state.bellyInk - rate, 0.0, 1.0);
    for (let i = 0; i < state.tips.length; i++) {
      const jitter = state.tipJitter[i];
      const drain = rate * (0.80 + jitter * 0.55);
      state.tips[i] = clamp(state.tips[i] - drain, 0.0, 1.0);
    }
    updateInkUI();
  }

  // 筆圧非対応デバイス（マウス・トラックパッド・固定0.5のタッチ等）用の擬似筆圧状態
  // ハードウェア対応状況（セッションを通して保持し、設定UIを動的に切り替える）
  const hwCaps = {
    pointerType: null,
    pressure: null, // null=未検出, true=実筆圧あり, false=擬似筆圧
    tilt: null,     // null=未検出, true=傾き対応, false=非対応
    twist: null     // null=未検出, true=ねじり対応, false=非対応
  };
  function detectInitialHardwareHints() {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const fine = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
    if (hwCaps.pressure === null) {
      if (fine && !coarse) {
        // マウス・トラックパッド主体のPCは初期状態から擬似筆圧モードとして表示
        hwCaps.pointerType = 'mouse';
        hwCaps.pressure = false;
        hwCaps.tilt = false;
        hwCaps.twist = false;
      } else if (coarse) {
        hwCaps.pointerType = 'touch';
        hwCaps.pressure = false;
        hwCaps.tilt = false;
        hwCaps.twist = false;
      }
    }
  }
  function updateHardwareAdaptiveUI() {
    const elP = el.hwItemPressure;
    const elT = el.hwItemTilt;
    const elTw = el.hwItemTwist;
    const elPs = el.hwItemPseudo;
    const btnCal = el.btnOpenPressureCal;
    const rowTilt = el.rowTiltSens;
    const rowTwist = el.rowTwistSens;
    const curveBox = el.curveBox;
    const pseudoNote = el.pseudoCurveNote;

    const hasP = hwCaps.pressure === true;
    const hasT = hwCaps.tilt === true;
    const hasTw = hwCaps.twist === true;
    if (elP) {
      elP.hidden = !hasP;
      elP.classList.toggle('is-on', hasP);
      elP.title = t('hwPressureTip');
    }
    if (elPs) {
      elPs.hidden = hasP;
      elPs.classList.toggle('is-pseudo', !hasP);
      elPs.title = t('hwPseudoTip');
    }
    if (elT) {
      elT.hidden = !hasT;
      elT.classList.toggle('is-on', hasT);
      elT.title = t('hwTiltTip');
    }
    if (elTw) {
      elTw.hidden = !hasTw;
      elTw.classList.toggle('is-on', hasTw);
      elTw.title = t('hwTwistTip');
    }
    if (btnCal) {
      const canCal = hwCaps.pressure === true || hwCaps.tilt === true;
      const hasTiltCal = Math.abs(state.tiltOffsetX || 0) > 0.5 || Math.abs(state.tiltOffsetY || 0) > 0.5;
      btnCal.hidden = !canCal;
      const calLbl = el.btnOpenPressureCalLabel;
      if (calLbl) {
        const dd = (typeof I18N !== 'undefined' && I18N[currentLang]) ? I18N[currentLang] : null;
        calLbl.textContent = (state.pressureCal || hasTiltCal)
          ? (dd && dd.hwCalBtnDone || '補正 (済)')
          : (dd && dd.hwCalBtn || '補正');
      }
    }
    if (rowTilt) rowTilt.hidden = hwCaps.tilt !== true;
    if (rowTwist) rowTwist.hidden = hwCaps.twist !== true;
    const isPseudo = hwCaps.pressure === false;
    if (curveBox) curveBox.classList.toggle('is-pseudo', isPseudo);
    if (pseudoNote) pseudoNote.hidden = !isPseudo;
    if (el.toolPenOnly) {
      el.toolPenOnly.hidden = isPseudo;
      if (isPseudo && state.penOnly) {
        state.penOnly = false;
        el.toolPenOnly.classList.remove('active');
      }
    }
  }
  let strokeHasRealPressure = false;
  let pseudoState = null;

  function sampleToPoint(e, tSec) {
    const coords = getCanvasCoords(e);
    const hwP = typeof e.pressure === 'number' ? e.pressure : 0;
    const isMouse = e.pointerType === 'mouse';
    const isPen = e.pointerType === 'pen';
    if (!drawing || rawPoints.length === 0) {
      const prevP = hwCaps.pressure;
      const prevT = hwCaps.tilt;
      const prevPtr = hwCaps.pointerType;
      // ペンは実筆圧候補として扱い、タッチは固定値(1.0や0.5等)を誤認しないよう変化するまで擬似筆圧を使う
      strokeHasRealPressure = isPen && hwP > 0 && Math.abs(hwP - 0.5) > 0.015;
      hwCaps.pointerType = e.pointerType || hwCaps.pointerType;
      if (strokeHasRealPressure) {
        hwCaps.pressure = true;
      } else if (hwCaps.pressure !== true) {
        hwCaps.pressure = false;
      }
      if (hwCaps.tilt !== true && !isPen) {
        hwCaps.tilt = false;
      }
      if (prevP !== hwCaps.pressure || prevT !== hwCaps.tilt || prevPtr !== hwCaps.pointerType) {
        updateHardwareAdaptiveUI();
      }
      pseudoState = createPseudoState(coords.x, coords.y, tSec, isMouse);
    } else if (isPen && hwP > 0 && Math.abs(hwP - 0.5) > 0.015) {
      // Android Chromeのタッチ面積由来e.pressure変動を誤認しないよう、実筆圧への切替はペン入力のみに限定
      strokeHasRealPressure = true;
      if (hwCaps.pressure !== true) { hwCaps.pressure = true; updateHardwareAdaptiveUI(); }
    }
    let rawP;
    if (strokeHasRealPressure) {
      rawP = hwP > 0 ? hwP : 0.02;
    } else {
      const viewScale = (typeof getCanvasScaleOnStage === 'function')
        ? clamp(getCanvasScaleOnStage() || 1, 0.15, 2.0)
        : 1.0;
      const res = stepPseudoPressure(
        pseudoState || createPseudoState(coords.x, coords.y, tSec, isMouse),
        { x: coords.x, y: coords.y, tSec, viewScale, isMouse }
      );
      pseudoState = res.next;
      rawP = res.pressure;
    }
    const origTX = typeof e.tiltX === 'number' ? e.tiltX : 0;
    const origTY = typeof e.tiltY === 'number' ? e.tiltY : 0;
    if (Math.abs(origTX) > 0.5 || Math.abs(origTY) > 0.5) {
      lastRawTiltX = origTX;
      lastRawTiltY = origTY;
      lastHasPenTilt = true;
      if (hwCaps.tilt !== true) { hwCaps.tilt = true; updateHardwareAdaptiveUI(); }
    } else if (e.pointerType === 'pen') {
      lastRawTiltX = origTX;
      lastRawTiltY = origTY;
      lastHasPenTilt = true;
    }
    const rawTX = origTX - state.tiltOffsetX;
    const rawTY = origTY - state.tiltOffsetY;
    const origTw = typeof e.twist === 'number' && Number.isFinite(e.twist) ? ((e.twist % 360) + 360) % 360 : 0;
    const hasRealTwist = isPen && typeof e.twist === 'number' && origTw > 0 && origTw < 360;
    if (hasRealTwist && hwCaps.twist !== true) {
      hwCaps.twist = true;
      updateHardwareAdaptiveUI();
    }

    const smoothFactor = clamp(state.smoothLevel, 0, 1);
    const smoothCurve = Math.pow(smoothFactor, 1.15);
    fX.minCutoff = lerp(12.0, 0.45, smoothCurve);
    fY.minCutoff = lerp(12.0, 0.45, smoothCurve);
    fX.beta = lerp(0.06, 0.004, smoothCurve);
    fY.beta = lerp(0.06, 0.004, smoothCurve);
    fP.minCutoff = lerp(24.0, 6.0, smoothFactor);

    const fx = fX.filter(coords.x, tSec);
    const fy = fY.filter(coords.y, tSec);
    const fpFiltered = fP.filter(rawP, tSec);
    const fp = strokeHasRealPressure
      ? (rawP > fpFiltered ? rawP : lerp(rawP, fpFiltered, lerp(0.25, 0.72, smoothFactor)))
      : rawP;
    const ftx = fTX.filter(rawTX, tSec);
    const fty = fTY.filter(rawTY, tSec);

    const rawBlend = clamp(smoothFactor * 1.15, 0, 1);
    const targetX = lerp(coords.x, fx, rawBlend);
    const targetY = lerp(coords.y, fy, rawBlend);

    // 穂先の2Dバネ・ダンパー弾性物理（軽量な半陰的オイラー法：毛質・穂長・筆圧摩擦に連動）
    if (tipLagX === null || tipLagY === null) {
      tipLagX = targetX;
      tipLagY = targetY;
      tipVelX = 0;
      tipVelY = 0;
      tipPhysT = tSec;
    } else {
      const dt = clamp(tipPhysT != null ? (tSec - tipPhysT) : 0.016, 0.002, 0.04);
      tipPhysT = tSec;
      const flex = lerp(0.55, 1.55, state.hairSoftness) * lerp(0.75, 1.38, state.tipLengthRatio);
      const maxLag = clamp(state.brushSize * (0.14 + 0.28 * flex), 3, 52);
      const stiffness = lerp(220, 62, clamp(flex * 0.65, 0, 1)) * lerp(1.18, 0.72, fp);
      const damping = lerp(26, 12, clamp(flex * 0.65, 0, 1));
      const ax = (targetX - tipLagX) * stiffness - tipVelX * damping;
      const ay = (targetY - tipLagY) * stiffness - tipVelY * damping;
      tipVelX += ax * dt;
      tipVelY += ay * dt;
      tipLagX += tipVelX * dt;
      tipLagY += tipVelY * dt;
      const ldx = tipLagX - targetX;
      const ldy = tipLagY - targetY;
      const ldist = Math.hypot(ldx, ldy);
      if (ldist > maxLag && ldist > 0.001) {
        const s = maxLag / ldist;
        tipLagX = targetX + ldx * s;
        tipLagY = targetY + ldy * s;
        tipVelX *= 0.5;
        tipVelY *= 0.5;
      }
    }

    // Shiftキー押下時のみ縦横の直線ロック
    if (drawing && state.tool === 'brush' && e.shiftKey && rawPoints.length >= 1) {
      const anchor = rawPoints[0];
      const adx = tipLagX - anchor.x;
      const ady = tipLagY - anchor.y;
      if (Math.hypot(adx, ady) > 4) {
        if (Math.abs(ady) >= Math.abs(adx)) tipLagX = anchor.x;
        else tipLagY = anchor.y;
      }
    }

    updateSensorUI(e.pointerType, fp, ftx, fty);
    return { x: tipLagX, y: tipLagY, p: fp, tx: ftx, ty: fty, tw: origTw, hasTw: hasRealTwist || hwCaps.twist === true, t: tSec, speed: 0, dist: 0 };
  }

  // 吸い取り紙：和紙の凹凸（凸部から先に吸収）と筆圧に応じて墨を柔らかく吸い取る
  function eraseSegment(layer, p0, p1) {
    if (!layer || !p1) return;
    const r = Math.max(16, state.brushSize * 0.85);
    const press = clamp(p1.p != null ? p1.p : 0.55, 0.15, 1.0);
    const strength = clamp(0.24 + press * 0.38, 0.20, 0.68);
    layer.ctx.save();
    layer.ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 14; i++) {
      const s1 = Math.sin(p1.x * 17.3 + p1.y * 23.9 + i * 9.1) * 43758.5453;
      const a = (s1 - Math.floor(s1)) * Math.PI * 2;
      const s2 = Math.sin(p1.x * 7.1 + p1.y * 41.3 + i * 13.7) * 43758.5453;
      const dist = Math.sqrt(s2 - Math.floor(s2)) * r * 0.88;
      const bx = p1.x + Math.cos(a) * dist;
      const by = p1.y + Math.sin(a) * dist;
      const tooth = samplePaperHeight(bx, by);
      const localAlpha = strength * lerp(0.28, 1.15, tooth) * (1 - dist / (r * 1.1));
      if (localAlpha <= 0.02) continue;
      const br = clamp(r * (0.20 + (s1 - Math.floor(s1)) * 0.24), 4, 28);
      const g = layer.ctx.createRadialGradient(bx, by, 0, bx, by, br);
      g.addColorStop(0, `rgba(0,0,0,${clamp(localAlpha, 0, 0.65).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      layer.ctx.fillStyle = g;
      layer.ctx.beginPath();
      layer.ctx.arc(bx, by, br, 0, Math.PI * 2);
      layer.ctx.fill();
    }
    layer.ctx.restore();
  }

  // 水筆ツール：乗算の重ね描きを廃止し、乗算済みRGBAの質量保存拡散のみで柔らかくぼかす
  // （薄い墨をなぞっても顔料総量が増えず、不自然に濃くならない）
  function applyWaterBrush(layer, pt) {
    if (!layer || !pt) return;
    const r = Math.max(16, Math.round(state.brushSize * 0.72));
    const d = r * 2;
    const sx = Math.max(0, Math.floor(pt.x - r));
    const sy = Math.max(0, Math.floor(pt.y - r));
    const sw = Math.min(state.sheetW - sx, d);
    const sh = Math.min(state.sheetH - sy, d);
    if (sw <= 4 || sh <= 4) return;

    if (wetPatchCanvas.width !== sw || wetPatchCanvas.height !== sh) {
      wetPatchCanvas.width = sw;
      wetPatchCanvas.height = sh;
    }
    wetPatchCtx.clearRect(0, 0, sw, sh);
    wetPatchCtx.drawImage(layer.canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    let imgData;
    try {
      imgData = wetPatchCtx.getImageData(0, 0, sw, sh);
    } catch (_) {
      return;
    }
    const src = imgData.data;
    let hasInk = false;
    for (let i = 3; i < src.length; i += 16) {
      if (src[i] > 2) {
        hasInk = true;
        break;
      }
    }
    if (!hasInk) return;

    const wGain = 0.22 + clamp(state.waterAmount * 1.4, 0, 2.2) * 0.60;
    const step = Math.max(1, Math.round(1.4 + wGain * 1.8));
    const blendBase = clamp(0.32 + wGain * 0.30, 0.26, 0.64);
    const cx = pt.x - sx;
    const cy = pt.y - sy;
    const rSq = r * r;

    layer.hasInk = true;
    if (!applyWaterBrush._outBuf || applyWaterBrush._outBuf.length !== src.length) {
      applyWaterBrush._outBuf = new Uint8ClampedArray(src.length);
    }
    const out = applyWaterBrush._outBuf;
    out.set(src);
    const rowStride = sw * 4;
    const sRow = step * rowStride;
    const sCol = step * 4;

    for (let y = 0; y < sh; y++) {
      const dy = y - cy;
      const dySq = dy * dy;
      if (dySq >= rSq) continue;
      const yUp = y >= step ? -sRow : -y * rowStride;
      const yDn = y + step < sh ? sRow : (sh - 1 - y) * rowStride;
      const rowOff = y * rowStride;

      for (let x = 0; x < sw; x++) {
        const dx = x - cx;
        const dSq = dx * dx + dySq;
        if (dSq >= rSq) continue;

        const t = 1 - Math.sqrt(dSq) / r;
        const mask = t * t * blendBase;
        if (mask <= 0.004) continue;

        const xLt = x >= step ? -sCol : -x * 4;
        const xRt = x + step < sw ? sCol : (sw - 1 - x) * 4;
        const idx = rowOff + x * 4;

        // 9タップ等方カーネル [1 2 1; 2 4 2; 1 2 1] / 16（乗算済みアルファ空間）
        const i0 = idx;
        const iN = idx + yUp;
        const iS = idx + yDn;
        const iW = idx + xLt;
        const iE = idx + xRt;
        const iNW = iN + xLt;
        const iNE = iN + xRt;
        const iSW = iS + xLt;
        const iSE = iS + xRt;

        const a0 = src[i0 + 3], aN = src[iN + 3], aS = src[iS + 3], aW = src[iW + 3], aE = src[iE + 3];
        const aNW = src[iNW + 3], aNE = src[iNE + 3], aSW = src[iSW + 3], aSE = src[iSE + 3];
        const blurA = (a0 * 4 + (aN + aS + aW + aE) * 2 + aNW + aNE + aSW + aSE) * 0.0625;
        if (blurA <= 0.01 && a0 <= 0.01) continue;

        const pr0 = src[i0] * a0, pg0 = src[i0 + 1] * a0, pb0 = src[i0 + 2] * a0;
        const blurPR = (pr0 * 4 + (src[iN] * aN + src[iS] * aS + src[iW] * aW + src[iE] * aE) * 2
          + src[iNW] * aNW + src[iNE] * aNE + src[iSW] * aSW + src[iSE] * aSE) * 0.0625;
        const blurPG = (pg0 * 4 + (src[iN + 1] * aN + src[iS + 1] * aS + src[iW + 1] * aW + src[iE + 1] * aE) * 2
          + src[iNW + 1] * aNW + src[iNE + 1] * aNE + src[iSW + 1] * aSW + src[iSE + 1] * aSE) * 0.0625;
        const blurPB = (pb0 * 4 + (src[iN + 2] * aN + src[iS + 2] * aS + src[iW + 2] * aW + src[iE + 2] * aE) * 2
          + src[iNW + 2] * aNW + src[iNE + 2] * aNE + src[iSW + 2] * aSW + src[iSE + 2] * aSE) * 0.0625;

        const outA = a0 + (blurA - a0) * mask;
        if (outA <= 0.05) {
          out[idx + 3] = 0;
          continue;
        }
        const invA = 1 / outA;
        out[idx] = (pr0 + (blurPR - pr0) * mask) * invA;
        out[idx + 1] = (pg0 + (blurPG - pg0) * mask) * invA;
        out[idx + 2] = (pb0 + (blurPB - pb0) * mask) * invA;
        out[idx + 3] = outA;
      }
    }

    imgData.data.set(out);
    layer.ctx.putImageData(imgData, sx, sy);
  }

  const stampRakkanSeal = (layer, cx, cy) => _stampRakkanSeal(layer, cx, cy, state, samplePaperHeight);

  function onPointerDown(e) {
    if (isSpaceDown || isPanning || isPinching) return;
    if (state.penOnly && e.pointerType !== 'pen') return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (drawing) {
      if (activePointerType === 'pen' && e.pointerType !== 'pen' && e.pointerId !== activePointerId) {
        return;
      }
      finishStroke();
    }
    e.preventDefault();

    const hasOpenPopover = !!document.querySelector('.popover.open') ||
      (!window._platePopPinned && el.platePopover && el.platePopover.classList.contains('open'));
    if (hasOpenPopover) {
      if (typeof closeAllPopovers === 'function') {
        closeAllPopovers();
      } else {
        document.querySelectorAll('.popover.open').forEach(p => p.classList.remove('open'));
        if (!window._platePopPinned && el.platePopover) el.platePopover.classList.remove('open');
      }
      return;
    }

    drawing = true;
    activePointerId = e.pointerId;
    activePointerType = e.pointerType || null;
    resetActiveStrokeCaches();
    strokeCache.canvasRect = el.displayCanvas.getBoundingClientRect();
    strokeCache.stageRect = el.stage ? el.stage.getBoundingClientRect() : null;
    strokeCache.paperAbsorb = getPaperAbsorb(state.paperId);
    try { el.displayCanvas.setPointerCapture(e.pointerId); } catch (_) {}

    const tSec = (typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : performance.now()) / 1000;
    fX.reset(); fY.reset(); fP.reset(); fTX.reset(); fTY.reset();
    smoothedSpeed = 0;
    strokeStartInk = state.bellyInk;
    tipLagX = null;
    tipLagY = null;
    rawPoints = [];

    ensureBufferSizes();
    strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    bleedCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    strokeHasCross = false;
    baseCompDirty = true;

    const pt = sampleToPoint(e, tSec);
    pt.inkStart = strokeStartInk;
    pt.inkEnd = state.bellyInk;
    pt.tipsSnap = state.tips.slice();
    expandActiveStrokeDirtyRect(pt.x, pt.y, state.brushSize * 0.6 + 12);
    rawPoints.push(pt);

    const warnIfInkOnlyOnOtherLayer = (activeL, p, toolLabel) => {
      if (!activeL || !p) return;
      const now = performance.now();
      if (warnIfInkOnlyOnOtherLayer._lastTs && now - warnIfInkOnlyOnOtherLayer._lastTs < 3500) return;
      const r = Math.max(20, Math.round(state.brushSize * 0.9));
      const sx = Math.max(0, Math.floor(p.x - r));
      const sy = Math.max(0, Math.floor(p.y - r));
      const sw = Math.min(state.sheetW - sx, r * 2);
      const sh = Math.min(state.sheetH - sy, r * 2);
      if (sw <= 2 || sh <= 2) return;
      const hasAlphaInRect = (layer) => {
        if (!layer || !layer.hasInk || !layer.ctx) return false;
        try {
          const d = layer.ctx.getImageData(sx, sy, sw, sh).data;
          for (let i = 3; i < d.length; i += 24) {
            if (d[i] > 4) return true;
          }
        } catch (_) {}
        return false;
      };
      if (hasAlphaInRect(activeL)) return;
      for (let i = state.layers.length - 1; i >= 0; i--) {
        const l = state.layers[i];
        if (!l || l.id === activeL.id || !l.visible) continue;
        if (hasAlphaInRect(l)) {
          warnIfInkOnlyOnOtherLayer._lastTs = now;
          showToast(`${toolLabel}は現在のレイヤーにのみ効きます（「${l.name}」を選択すると操作できます）`, 3200);
          return;
        }
      }
    };

    if (state.tool === 'eraser') {
      pushHistory(false);
      lastErased = pt;
      const activeL = getActiveLayer();
      warnIfInkOnlyOnOtherLayer(activeL, pt, '吸い取り紙');
      eraseSegment(activeL, null, pt);
      scheduleDisplay(false);
    } else if (state.tool === 'waterBrush') {
      pushHistory(false);
      lastErased = pt;
      const activeL = getActiveLayer();
      warnIfInkOnlyOnOtherLayer(activeL, pt, '水筆');
      applyWaterBrush(activeL, pt);
      scheduleDisplay(false);
    } else if (state.tool === 'seal') {
      // 落款も1レイヤー1色：常に最上位へ配置し、同じ色の落款レイヤーがあれば再利用、別色なら新規作成
      const curIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 2;
      const curHex = (state.color || (COLORS[curIdx] && COLORS[curIdx].hex) || '#CF3A2C').toLowerCase();
      const curBaseName = (COLORS[curIdx] && COLORS[curIdx].name) ? COLORS[curIdx].name : `色 ${curIdx + 1}`;
      const curActive = getActiveLayer();
      let sealIdx = state.layers.findIndex(l => l.isSeal && ((l.paletteColor || '').toLowerCase() === curHex));
      if (sealIdx < 0 && curActive && curActive.isSeal && !curActive.hasInk) {
        sealIdx = state.layers.findIndex(l => l.id === curActive.id);
      }
      let sealLayer = sealIdx >= 0 ? state.layers[sealIdx] : null;
      pushHistory(true);
      if (!sealLayer) {
        const hasAnySeal = state.layers.some(l => l.isSeal);
        sealLayer = createLayer(hasAnySeal ? `落款 ${curBaseName}` : '落款');
        sealLayer.isSeal = true;
        sealLayer.paletteIdx = null;
        sealLayer.paletteColor = curHex;
        sealLayer.blend = 'source-over';
        sealLayer.opacity = 1.0;
        state.layers.push(sealLayer);
      } else {
        if (!sealLayer.visible) sealLayer.visible = true;
        if (!sealLayer.hasInk) sealLayer.paletteColor = curHex;
        if (sealIdx !== state.layers.length - 1) {
          state.layers.splice(sealIdx, 1);
          state.layers.push(sealLayer);
        }
      }
      state.activeLayerId = sealLayer.id;
      stampRakkanSeal(sealLayer, pt.x, pt.y);
      sealLayer.hasInk = true;
      drawing = false;
      activePointerId = null;
      activePointerType = null;
      // 押印後も落款ツールのまま維持して連続押印できるようにする（別ツール切替時にsetToolで色・レイヤーを復元）
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      showToast('落款を押印しました');
    } else {
      // 描画開始時の色版管理：
      // ・「新しい色版」待機中（デフォルト）：最上部の描画版が同色なら続きを描き、別色なら新しい色版を上に積む
      // ・既存の色版を明示選択中：その選んだ色版にそのまま描き足す
      const curIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
      const curHex = (COLORS[curIdx] && COLORS[curIdx].hex) || state.color;
      const curBaseName = (COLORS[curIdx] && COLORS[curIdx].name) ? COLORS[curIdx].name : `色 ${curIdx + 1}`;
      const firstSealPos = state.layers.findIndex(x => x.isSeal);
      const topPaintIdx = firstSealPos >= 0 ? firstSealPos - 1 : state.layers.length - 1;
      const topPaintLayer = topPaintIdx >= 0 ? state.layers[topPaintIdx] : null;
      const curActive = getActiveLayer();

      const createAndInsertPlate = (insertAt) => {
        pushHistory(true);
        const sameCount = state.layers.filter(l => !l.isSeal && (l.paletteIdx != null ? l.paletteIdx : 0) === curIdx).length;
        const nextL = createLayer(sameCount > 0 ? `${curBaseName} ${sameCount + 1}` : curBaseName);
        nextL.paletteIdx = curIdx;
        nextL.paletteColor = curHex;
        nextL.hasInk = false;
        const clampedAt = (firstSealPos >= 0 && insertAt > firstSealPos) ? firstSealPos : insertAt;
        state.layers.splice(clampedAt, 0, nextL);
        state.activeLayerId = nextL.id;
        state.newLayerArmed = false;
        renderLayerList();
      };

      if (state.newLayerArmed) {
        if (topPaintLayer && isLayerEmpty(topPaintLayer)) {
          topPaintLayer.paletteIdx = curIdx;
          topPaintLayer.paletteColor = curHex;
          if (isAutoLayerName(topPaintLayer.name)) {
            const others = state.layers.filter(l => l.id !== topPaintLayer.id && !l.isSeal && (l.paletteIdx != null ? l.paletteIdx : 0) === curIdx).length;
            topPaintLayer.name = others > 0 ? `${curBaseName} ${others + 1}` : curBaseName;
          }
          state.activeLayerId = topPaintLayer.id;
          state.newLayerArmed = false;
          renderLayerList();
        } else if (topPaintLayer && !topPaintLayer.isSeal && topPaintLayer.paletteIdx === curIdx) {
          state.activeLayerId = topPaintLayer.id;
          state.newLayerArmed = false;
          renderLayerList();
        } else {
          createAndInsertPlate(topPaintIdx + 1);
        }
      } else if (!curActive || curActive.isSeal) {
        const activePos = curActive ? state.layers.findIndex(x => x.id === curActive.id) : -1;
        createAndInsertPlate(activePos >= 0 ? activePos + 1 : state.layers.length);
      } else if (isLayerEmpty(curActive) && curActive.paletteIdx !== -1) {
        curActive.paletteIdx = curIdx;
        curActive.paletteColor = curHex;
        if (isAutoLayerName(curActive.name)) {
          const others = state.layers.filter(l => l.id !== curActive.id && !l.isSeal && (l.paletteIdx != null ? l.paletteIdx : 0) === curIdx).length;
          curActive.name = others > 0 ? `${curBaseName} ${others + 1}` : curBaseName;
        }
        renderLayerList();
      }
      if (!state.infiniteInk && state.bellyInk <= 0.02) {
        showToast('墨が切れました（硯ボタンをタップして墨つぎ）');
      }
      lastPoint = pt;
      renderSegmentToBuffers(strokeCtx, bleedCtx, pt, pt, strokeStartInk, state.bellyInk, state.tips, true, false, 9999, 0);
      startDwellAt(pt);
      scheduleDisplay(true);
    }
  }

  // 静止滞留（インク溜まり）リアルタイムループ：
  // 同じ場所に 120ms 以上置くと Washburn 則（√t）で外側の水暈がじわっと広がり、
  // 離筆後のセルラー拡散（diffusion.js）へ pt.dwellMs を引き継ぐ。
  let dwellRafId = null;
  let dwellAnchor = null;

  function stopDwellLoop() {
    if (dwellRafId != null) {
      cancelAnimationFrame(dwellRafId);
      dwellRafId = null;
    }
    dwellAnchor = null;
  }

  function stampDwellHalosForPoints(points) {
    if (!Array.isArray(points) || points.length === 0) return;
    const waterGain = clamp((state.waterAmount * 1.4 - 0.08) / 0.92, 0, 1.4);
    const paperAbsorb = strokeCache.paperAbsorb != null ? strokeCache.paperAbsorb : getPaperAbsorb(state.paperId);
    if (waterGain <= 0.02 || paperAbsorb <= 0.02) return;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (!pt || !Number.isFinite(pt.dwellMs) || pt.dwellMs <= 120) continue;
      const tSec = Math.min(pt.dwellMs, 4000) / 1000;
      const baseR = Math.max(4, (state.brushSize * 0.5) * lerp(0.55, 1.0, clamp(pt.p != null ? pt.p : 0.5, 0, 1)));
      const pressW = lerp(0.65, 1.25, clamp(pt.p != null ? pt.p : 0.5, 0, 1));
      const steps = Math.max(1, Math.min(8, Math.round(tSec * 2.5)));
      for (let s = 1; s <= steps; s++) {
        const st = (tSec * s) / steps;
        const haloR = baseR * (1.0 + 0.55 * waterGain * clamp(paperAbsorb, 0.4, 2.0) * pressW * Math.sqrt(st));
        const haloAlpha = clamp((0.024 * waterGain * Math.min(1.6, paperAbsorb)) / (Math.sqrt(1 + st * 1.4) * Math.sqrt(steps)), 0.004, 0.036);
        const prevA = bleedCtx.globalAlpha;
        bleedCtx.globalAlpha = haloAlpha;
        bleedCtx.drawImage(getSoftDotSprite(state.color, 0.52), pt.x - haloR, pt.y - haloR, haloR * 2, haloR * 2);
        bleedCtx.globalAlpha = prevA;
      }
    }
  }

  function tickDwell() {
    dwellRafId = null;
    if (!drawing || state.tool !== 'brush' || !dwellAnchor) return;
    const now = performance.now();
    const elapsedMs = now - dwellAnchor.startMs;
    if (elapsedMs >= 120) {
      const cappedMs = Math.min(elapsedMs, 4000);
      dwellAnchor.pt.dwellMs = cappedMs;
      if (now - dwellAnchor.lastStampMs >= 42) {
        dwellAnchor.lastStampMs = now;
        const waterGain = clamp((state.waterAmount * 1.4 - 0.08) / 0.92, 0, 1.4);
        const paperAbsorb = strokeCache.paperAbsorb != null ? strokeCache.paperAbsorb : getPaperAbsorb(state.paperId);
        if (waterGain > 0.02 && paperAbsorb > 0.02 && state.bellyInk > 0.04) {
          const tSec = cappedMs / 1000;
          const baseR = Math.max(4, dwellAnchor.baseRadius);
          const pressW = lerp(0.65, 1.25, clamp(dwellAnchor.pt.p != null ? dwellAnchor.pt.p : 0.5, 0, 1));
          const haloR = baseR * (1.0 + 0.55 * waterGain * clamp(paperAbsorb, 0.4, 2.0) * pressW * Math.sqrt(tSec));
          const haloAlpha = clamp(
            0.012 * waterGain * Math.min(1.6, paperAbsorb) * (0.35 + state.bellyInk * 0.65) / Math.sqrt(1 + tSec * 1.4),
            0.002,
            0.022
          );
          expandActiveStrokeDirtyRect(dwellAnchor.x, dwellAnchor.y, haloR + 8);
          const prevBA = bleedCtx.globalAlpha;
          bleedCtx.globalAlpha = haloAlpha;
          bleedCtx.drawImage(getSoftDotSprite(state.color, 0.52), dwellAnchor.x - haloR, dwellAnchor.y - haloR, haloR * 2, haloR * 2);
          bleedCtx.globalAlpha = prevBA;

          if (tSec < 0.9) {
            const coreR = baseR * 0.85;
            const prevSA = strokeCtx.globalAlpha;
            strokeCtx.globalAlpha = clamp(0.007 * (1.0 - tSec / 0.9) * (0.5 + state.inkDensity * 0.5), 0.002, 0.010);
            strokeCtx.drawImage(getSoftDotSprite(state.color, 0.62), dwellAnchor.x - coreR, dwellAnchor.y - coreR, coreR * 2, coreR * 2);
            strokeCtx.globalAlpha = prevSA;
          }
          if (!state.infiniteInk) {
            state.bellyInk = Math.max(0.02, state.bellyInk - 0.0025 * Math.min(1.5, paperAbsorb));
          }
          scheduleDisplay(true);
        }
      }
    }
    if (elapsedMs < 4200) {
      dwellRafId = requestAnimationFrame(tickDwell);
    }
  }

  function startDwellAt(pt) {
    stopDwellLoop();
    if (!pt || state.tool !== 'brush') return;
    const now = performance.now();
    dwellAnchor = {
      x: pt.x,
      y: pt.y,
      pt,
      startMs: now,
      lastStampMs: now,
      baseRadius: Math.max(4, (state.brushSize * 0.5) * lerp(0.55, 1.0, clamp(pt.p != null ? pt.p : 0.5, 0, 1)))
    };
    dwellRafId = requestAnimationFrame(tickDwell);
  }

  function resetDwellAt(pt) {
    if (!pt || state.tool !== 'brush') return;
    if (!dwellAnchor || Math.hypot(pt.x - dwellAnchor.x, pt.y - dwellAnchor.y) >= 3.0) {
      startDwellAt(pt);
    } else {
      dwellAnchor.pt = pt;
    }
  }

  function onPointerMove(e) {
    if (!drawing || e.pointerId !== activePointerId) return;
    e.preventDefault();
    updateBrush3DCursorFromEvent(e);

    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    const events = (coalesced && coalesced.length > 0) ? coalesced : [e];
    const layer = getActiveLayer();

    for (const ev of events) {
      const tSec = (typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : performance.now()) / 1000;
      const pt = sampleToPoint(ev, tSec);

      if (state.tool === 'eraser') {
        eraseSegment(layer, lastErased, pt);
        lastErased = pt;
        continue;
      }
      if (state.tool === 'waterBrush') {
        if (!lastErased || Math.hypot(pt.x - lastErased.x, pt.y - lastErased.y) >= 4) {
          applyWaterBrush(layer, pt);
          lastErased = pt;
        }
        continue;
      }

      if (!lastPoint) {
        pt.inkStart = state.bellyInk;
        pt.inkEnd = state.bellyInk;
        pt.tipsSnap = state.tips.slice();
        lastPoint = pt;
        expandActiveStrokeDirtyRect(pt.x, pt.y);
        rawPoints.push(pt);
        continue;
      }

      const dx = pt.x - lastPoint.x;
      const dy = pt.y - lastPoint.y;
      const dist = Math.hypot(dx, dy);
      const dt = clamp(pt.t - lastPoint.t, 0.002, 0.08);
      const instSpeed = dist / dt;
      smoothedSpeed = lerp(smoothedSpeed, instSpeed, 0.35);
      pt.speed = smoothedSpeed;
      pt.dist = (lastPoint.dist || 0) + dist;

      const pDelta = Math.abs((pt.p != null ? pt.p : 0) - (lastPoint.p != null ? lastPoint.p : 0));
      if (dist < 0.6 || (dist < 1.2 && (!strokeHasRealPressure || pDelta < 0.035))) continue;

      const startInkAtSeg = state.bellyInk;
      consumeInk(dist, pt.p);
      pt.inkStart = startInkAtSeg;
      pt.inkEnd = state.bellyInk;
      pt.tipsSnap = state.tips.slice();

      const isFirst = rawPoints.length === 1;
      const prevPt = lastPoint;
      expandActiveStrokeDirtyRect(pt.x, pt.y);
      rawPoints.push(pt);
      resetDwellAt(pt);

      // 高速移動時はサブステップ補間でリアルタイムプレビューの折れ線を防ぐ
      const subSteps = dist > 8 ? Math.min(4, Math.ceil(dist / 8)) : 1;
      if (subSteps === 1) {
        renderSegmentToBuffers(strokeCtx, bleedCtx, prevPt, pt, startInkAtSeg, state.bellyInk, state.tips, isFirst, false, 9999, 0);
      } else {
        let subPrev = prevPt;
        for (let s = 1; s <= subSteps; s++) {
          const t = s / subSteps;
          const pA = rawPoints.length >= 3 ? rawPoints[rawPoints.length - 3] : prevPt;
          const sx = rawPoints.length >= 3
            ? catmullRom1D(pA.x, prevPt.x, pt.x, pt.x + (pt.x - prevPt.x) * 0.35, t)
            : lerp(prevPt.x, pt.x, t);
          const sy = rawPoints.length >= 3
            ? catmullRom1D(pA.y, prevPt.y, pt.y, pt.y + (pt.y - prevPt.y) * 0.35, t)
            : lerp(prevPt.y, pt.y, t);
          const subPt = {
            x: sx,
            y: sy,
            p: lerp(prevPt.p, pt.p, t),
            tx: lerp(prevPt.tx || 0, pt.tx || 0, t),
            ty: lerp(prevPt.ty || 0, pt.ty || 0, t),
            tw: pt.hasTw ? pt.tw : 0,
            hasTw: pt.hasTw,
            t: lerp(prevPt.t, pt.t, t),
            speed: lerp(prevPt.speed || pt.speed, pt.speed, t),
            dist: lerp(prevPt.dist || 0, pt.dist, t)
          };
          renderSegmentToBuffers(
            strokeCtx,
            bleedCtx,
            subPrev,
            subPt,
            lerp(startInkAtSeg, state.bellyInk, (s - 1) / subSteps),
            lerp(startInkAtSeg, state.bellyInk, t),
            state.tips,
            isFirst && s === 1,
            false,
            9999,
            0
          );
          subPrev = subPt;
        }
      }
      // 3D筆先へ進行方向の逆向きしなりを反映
      if (state.tool === 'brush' && dist > 0.6) {
        const bx = -dx / dist;
        const by = -dy / dist;
        const bendAmp = clamp(0.35 + (pt.p || 0.5) * 0.65, 0.25, 1.0);
        brush3dState.targetBendX = bx * bendAmp;
        brush3dState.targetBendY = by * bendAmp;
        brush3dState.targetPressure = clamp(pt.p || 0.5, 0, 1);
        triggerBrush3DUpdate();
      }
      lastPoint = pt;
    }

    scheduleDisplay(state.tool === 'brush');
  }

  // 1ストローク単位のSVG等高線トレースをアイドル時に非同期実行（品質はそのまま・pointerupの引っかかりゼロ）
  const pendingSvgTraceJobs = [];
  let pendingSvgTraceTimer = null;
  const scheduleSvgTraceWork = () => {
    if (pendingSvgTraceTimer != null || pendingSvgTraceJobs.length === 0) return;
    const run = () => {
      pendingSvgTraceTimer = null;
      const job = pendingSvgTraceJobs.shift();
      if (job) {
        const res = traceCanvasToSvgPath(job.canvas, {
          offsetX: job.offsetX,
          offsetY: job.offsetY,
          alphaThresh: 68,
          maxGrid: 512,
        });
        job.strokeObj.d = res.d || '';
        job.canvas.width = 0;
        job.canvas.height = 0;
      }
      if (pendingSvgTraceJobs.length > 0) scheduleSvgTraceWork();
    };
    if (typeof window.requestIdleCallback === 'function') {
      pendingSvgTraceTimer = window.requestIdleCallback(run, { timeout: 250 });
    } else {
      pendingSvgTraceTimer = window.setTimeout(run, 16);
    }
  };
  function enqueueSvgTrace(srcCanvas, bbox, strokeObj) {
    if (!srcCanvas || !bbox || !strokeObj) return;
    const sx = Math.max(0, Math.floor(bbox.sx));
    const sy = Math.max(0, Math.floor(bbox.sy));
    const ex = Math.min(srcCanvas.width, Math.ceil(bbox.ex));
    const ey = Math.min(srcCanvas.height, Math.ceil(bbox.ey));
    const w = ex - sx;
    const h = ey - sy;
    if (w < 2 || h < 2) return;
    const snap = document.createElement('canvas');
    snap.width = w;
    snap.height = h;
    snap.getContext('2d').drawImage(srcCanvas, sx, sy, w, h, 0, 0, w, h);
    pendingSvgTraceJobs.push({ canvas: snap, offsetX: sx, offsetY: sy, strokeObj });
    scheduleSvgTraceWork();
  }
  function flushPendingSvgTraces() {
    if (pendingSvgTraceTimer != null) {
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(pendingSvgTraceTimer);
      else window.clearTimeout(pendingSvgTraceTimer);
      pendingSvgTraceTimer = null;
    }
    while (pendingSvgTraceJobs.length > 0) {
      const job = pendingSvgTraceJobs.shift();
      const res = traceCanvasToSvgPath(job.canvas, {
        offsetX: job.offsetX,
        offsetY: job.offsetY,
        alphaThresh: 68,
        maxGrid: 512,
      });
      job.strokeObj.d = res.d || '';
      job.canvas.width = 0;
      job.canvas.height = 0;
    }
  }

  function finishStroke(e) {
    if (!drawing || (e && e.pointerId !== activePointerId)) return;
    stopDwellLoop();
    const pid = activePointerId;
    drawing = false;
    activePointerId = null;
    activePointerType = null;
    resetActiveStrokeCaches();
    if (pid != null) {
      try { el.displayCanvas.releasePointerCapture(pid); } catch (_) {}
    }

    if (state.tool === 'eraser' || state.tool === 'waterBrush') {
      lastErased = null;
      renderLayerList();
      compositeDisplay(false);
      return;
    }

    if (state.tool === 'brush' && rawPoints.length) {
      pushHistory(false);

      if (state.refineOnCommit && rawPoints.length >= 3) {
        replayStrokeWithExitShaping(rawPoints);
        stampDwellHalosForPoints(rawPoints);
      }

      const layer = getActiveLayer();
      const paper = getCurrentPaper();
      const useLightBleed = isOpaqueLightColor(state.color, paper.dark);

      const strokeAlpha = composeActiveStrokeBuffer();
      let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
      let maxDwellMs = 0;
      for (let i = 0; i < rawPoints.length; i++) {
        const pt = rawPoints[i];
        if (pt.x < cMinX) cMinX = pt.x;
        if (pt.x > cMaxX) cMaxX = pt.x;
        if (pt.y < cMinY) cMinY = pt.y;
        if (pt.y > cMaxY) cMaxY = pt.y;
        if (Number.isFinite(pt.dwellMs) && pt.dwellMs > maxDwellMs) maxDwellMs = pt.dwellMs;
      }
      const dwellPad = maxDwellMs > 120
        ? Math.ceil(state.brushSize * 0.65 * Math.sqrt(Math.min(maxDwellMs, 4000) / 1000) * Math.max(0.2, state.waterAmount * 1.4))
        : 0;
      const cPad = Math.ceil(state.brushSize * 1.6 + 48 + dwellPad);
      const strokeBbox = Number.isFinite(cMinX)
        ? { sx: cMinX - cPad, sy: cMinY - cPad, ex: cMaxX + cPad, ey: cMaxY + cPad }
        : null;
      commitStrokePigment(layer.ctx, strokeCompCanvas, strokeAlpha, strokeBbox, { useLight: useLightBleed, srcRgb: hexToRgbTuple(state.color) });

      // SVG書き出し用に可変幅アウトライン用ストロークを記録（入り抜きを正確に反映）
      if (!layer.vectorStrokes) layer.vectorStrokes = [];
      const vPts = [];
      const vTailStart = Math.max(1, rawPoints.length - Math.min(6, Math.max(2, Math.floor(rawPoints.length * 0.25))));
      let vSumSpeed = 0, vCount = 0;
      for (let i = vTailStart; i < rawPoints.length; i++) { vSumSpeed += rawPoints[i].speed || 0; vCount++; }
      const vExitSpeed = vCount > 0 ? vSumSpeed / vCount : 0;
      const vLastP = rawPoints[rawPoints.length - 1].p != null ? rawPoints[rawPoints.length - 1].p : 0.5;
      const vLiftStart = Math.max(0, rawPoints.length - Math.min(18, Math.max(4, Math.floor(rawPoints.length * 0.30))));
      let vPeakP = vLastP;
      for (let i = vLiftStart; i < rawPoints.length; i++) {
        const pv = rawPoints[i].p != null ? rawPoints[i].p : 0.5;
        if (pv > vPeakP) vPeakP = pv;
      }
      const vExitLift = clamp((vPeakP - vLastP - 0.05) / 0.34, 0, 1);
      const totalVDist = rawPoints[rawPoints.length - 1].dist || 0;
      const stepKeep = Math.max(1, Math.floor(rawPoints.length / 260));
      for (let i = 0; i < rawPoints.length; i++) {
        if (i !== 0 && i !== rawPoints.length - 1 && (i % stepKeep) !== 0) continue;
        const p = rawPoints[i];
        const distToEnd = Math.max(0, totalVDist - (p.dist || 0));
        const w = Math.max(0.35, computeWidth(p.p != null ? p.p : 0.5, p.speed || 0, p.dist || 0, distToEnd, i === rawPoints.length - 1, vExitSpeed, vExitLift));
        vPts.push({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), w: Number(w.toFixed(2)) });
      }
      // 品質を落とさずにpointerupの詰まりをなくすため、1ストロークの等高線トレースはアイドル時に非同期実行する
      const strokeObj = {
        color: state.color,
        opacity: Number(clamp(strokeAlpha, 0.05, 1.0).toFixed(3)),
        d: '',
        points: vPts
      };
      layer.hasInk = true;
      layer.vectorStrokes.push(strokeObj);
      enqueueSvgTrace(strokeCompCanvas, strokeBbox, strokeObj);

      enqueueWetDiffusion(layer, rawPoints, {
        color: state.color,
        water: state.waterAmount,
        density: state.inkDensity,
        splatter: state.splatterStrength,
        paperId: state.paperId,
        paperBleed: getPaperAbsorb(),
        useLight: useLightBleed
      });

      bleedCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      state.newLayerArmed = false;
      renderLayerList();
    }

    rawPoints = [];
    lastPoint = null;
    brush3dState.targetPressure = 0;
    brush3dState.targetBendX = 0;
    brush3dState.targetBendY = 0;
    triggerBrush3DUpdate();
    compositeDisplay(false);
  }

  function setTool(tool) {
    const prevTool = state.tool;
    if (prevTool !== 'seal' && tool === 'seal') {
      // 落款ツールへ入る前のツール・レイヤー・筆色を記憶し、黒系（黒墨/青墨）なら自動で朱墨(2)へ切替
      state._preSealTool = prevTool || 'brush';
      state._preSealLayerId = state.activeLayerId;
      state._preSealPaletteIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
      if (state.activePaletteIdx == null || state.activePaletteIdx === 0 || state.activePaletteIdx === 1) {
        selectPaletteSlot(2, false);
      }
    } else if (prevTool === 'seal' && tool !== 'seal') {
      // 落款ツールから戻る際は、元の筆色・レイヤーへ復元（赤のままにならないようにする）
      if (state._preSealPaletteIdx != null && state._preSealPaletteIdx >= 0) {
        selectPaletteSlot(state._preSealPaletteIdx, false);
      }
      if (state._preSealLayerId && state.layers.some(l => l.id === state._preSealLayerId)) {
        state.activeLayerId = state._preSealLayerId;
      }
      state._preSealTool = null;
      state._preSealLayerId = null;
      state._preSealPaletteIdx = null;
    }
    state.tool = tool;
    el.toolBrush.classList.toggle('active', tool === 'brush');
    el.toolEraser.classList.toggle('active', tool === 'eraser');
    if (el.toolWaterBrush) el.toolWaterBrush.classList.toggle('active', tool === 'waterBrush');
    const tsEl = el.toolSeal;
    if (tsEl) tsEl.classList.toggle('active', tool === 'seal');
    const isBrushLike = tool === 'brush' || tool === 'waterBrush';
    const isSeal = tool === 'seal';
    if (el.railSepInk) el.railSepInk.style.display = isBrushLike ? '' : 'none';
    if (el.inkstoneBtn) el.inkstoneBtn.style.display = isBrushLike ? '' : 'none';
    if (el.wipeInkBtn) el.wipeInkBtn.style.display = isBrushLike ? '' : 'none';
    if (el.btnInkShade) {
      el.btnInkShade.style.display = isBrushLike ? '' : 'none';
      if (!isBrushLike && el.inkPopover) {
        el.inkPopover.classList.remove('open');
        el.btnInkShade.classList.remove('open');
      }
    }
    if (el.railSepBrush) el.railSepBrush.style.display = isSeal ? 'none' : '';
    if (el.btnHairTip) {
      el.btnHairTip.style.display = isBrushLike ? '' : 'none';
      if (!isBrushLike && el.hairTipPopover) {
        el.hairTipPopover.classList.remove('open');
        el.btnHairTip.classList.remove('open');
      }
    }
    if (el.btnBrushSize) {
      el.btnBrushSize.style.display = isSeal ? 'none' : '';
      if (isSeal && el.sizePopover) {
        el.sizePopover.classList.remove('open');
        el.btnBrushSize.classList.remove('open');
      }
    }
    el.displayCanvas.style.cursor = tool === 'eraser' ? 'cell' : (tool === 'waterBrush' ? 'grab' : (tool === 'seal' ? 'pointer' : 'crosshair'));
  }

  function savePaletteInk(idx) {
    if (idx == null || idx < 0) return;
    if (!state.inkByPalette) state.inkByPalette = {};
    state.inkByPalette[idx] = {
      bellyInk: state.bellyInk,
      tips: new Float32Array(state.tips)
    };
  }

  function refillInk() {
    state.bellyInk = 1.0;
    state.tips.fill(1.0);
    bristleSplit = 0;
    bristleTwist = 0;
    savePaletteInk(state.activePaletteIdx);
    updateInkUI();
    renderBrush3D();
    showToast('墨をつぎました');
  }

  function wipeInk() {
    if (state.infiniteInk) {
      showToast('常に潤筆オンのため残量は変わりません');
      return;
    }
    const minFloor = 0.12;
    if (state.bellyInk <= minFloor + 0.005) {
      showToast('これ以上は落ちません');
      return;
    }
    const drop = state.bellyInk > 0.35 ? 0.22 : 0.10;
    state.bellyInk = Math.max(minFloor, state.bellyInk - drop);
    const n = state.tips.length;
    const center = (n - 1) * 0.5;
    for (let i = 0; i < n; i++) {
      const edge = Math.abs(i - center) / Math.max(1, center);
      state.tips[i] = Math.max(0.08, state.tips[i] * (0.86 - edge * 0.18));
    }
    if ((state.splitStrength != null ? state.splitStrength : 0.50) > 0.01) {
      bristleSplit = Math.min(1, bristleSplit + 0.12);
    } else {
      bristleSplit = 0;
    }
    savePaletteInk(state.activePaletteIdx);
    updateInkUI();
    renderBrush3D();
    showToast(`穂先の墨を落としました（残 ${Math.round(state.bellyInk * 100)}%）`);
  }

  function getColorMeta(hex) {
    const lower = hex.toLowerCase();
    return COLORS.find(c => c.hex.toLowerCase() === lower) || { name: '自由色', hex };
  }

  function updateColorHeader(hex, nameOverride) {
    const meta = getColorMeta(hex);
    if (el.colorPopPreview) el.colorPopPreview.style.background = hex;
    if (el.colorPopName) el.colorPopName.textContent = I18N_HELPER.colorName(currentLang, nameOverride || meta.name);
    if (el.colorPopHex) el.colorPopHex.textContent = hex.toUpperCase();
  }

  let _recolorBufCanvas = null;
  let _recolorBufCtx = null;

  function recolorLayerCanvas(layer, newHex) {
    if (!layer || !layer.canvas) return;
    layer.paletteColor = newHex;
    if (layer.vectorStrokes && layer.vectorStrokes.length > 0) {
      for (let i = 0; i < layer.vectorStrokes.length; i++) {
        layer.vectorStrokes[i].color = newHex;
      }
    }
    if (!layer.hasInk) {
      baseCompDirty = true;
      return;
    }
    const w = layer.canvas.width;
    const h = layer.canvas.height;
    if (!_recolorBufCanvas) {
      _recolorBufCanvas = document.createElement('canvas');
      _recolorBufCtx = _recolorBufCanvas.getContext('2d');
    }
    if (_recolorBufCanvas.width !== w || _recolorBufCanvas.height !== h) {
      _recolorBufCanvas.width = w;
      _recolorBufCanvas.height = h;
    } else {
      _recolorBufCtx.setTransform(1, 0, 0, 1, 0, 0);
      _recolorBufCtx.globalCompositeOperation = 'source-over';
      _recolorBufCtx.globalAlpha = 1.0;
      _recolorBufCtx.clearRect(0, 0, w, h);
    }
    _recolorBufCtx.drawImage(layer.canvas, 0, 0);
    _recolorBufCtx.globalCompositeOperation = 'source-in';
    _recolorBufCtx.fillStyle = newHex;
    _recolorBufCtx.fillRect(0, 0, w, h);
    layer.ctx.save();
    layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    layer.ctx.globalCompositeOperation = 'source-over';
    layer.ctx.globalAlpha = 1.0;
    layer.ctx.clearRect(0, 0, w, h);
    layer.ctx.drawImage(_recolorBufCanvas, 0, 0);
    layer.ctx.restore();
    baseCompDirty = true;
  }

  function resolveColorNameByHex(hex) {
    const lower = String(hex || '').toLowerCase();
    const hit = DEFAULT_COLORS.find(c => c.hex.toLowerCase() === lower);
    return hit ? hit.name : '自由色';
  }

  function syncSwatchGridUI() {
    if (!el.swatchGrid) return;
    const btns = el.swatchGrid.querySelectorAll('.swatch');
    const editingLayer = !state.newLayerArmed ? getActiveLayer() : null;
    const editingHex = editingLayer
      ? (editingLayer.isSeal
        ? (editingLayer.paletteColor || '').toLowerCase()
        : (editingLayer.paletteIdx != null && editingLayer.paletteIdx >= 0
          ? (COLORS[editingLayer.paletteIdx]?.hex || '').toLowerCase()
          : (editingLayer.paletteColor || '').toLowerCase()))
      : null;
    btns.forEach((btn, idx) => {
      const slot = COLORS[idx];
      if (!slot) return;
      btn.style.background = slot.hex;
      btn.dataset.hex = slot.hex;
      btn.title = t('swatchTip', { name: slot.name });
      btn.setAttribute('aria-label', slot.name);
      let isActive = idx === state.activePaletteIdx;
      if (editingLayer) {
        if (editingLayer.isSeal) {
          isActive = editingHex === slot.hex.toLowerCase();
        } else if (editingLayer.paletteIdx != null && editingLayer.paletteIdx >= 0) {
          isActive = editingLayer.paletteIdx === idx;
        } else {
          isActive = false;
        }
      }
      btn.classList.toggle('active', isActive);
    });
  }

  function applyPaletteSlotColor(idx, newHex) {
    if (idx < 0 || idx >= COLORS.length) return;
    const prevName = COLORS[idx].name;
    const nextName = resolveColorNameByHex(newHex);
    COLORS[idx].hex = newHex;
    COLORS[idx].name = nextName;
    syncSwatchGridUI();
    for (const l of state.layers) {
      if (l.isSeal) continue;
      const lp = l.paletteIdx != null ? l.paletteIdx : 0;
      if (lp === idx) {
        recolorLayerCanvas(l, newHex);
        if (l.name === prevName || isAutoLayerName(l.name)) {
          const m = / (\d+)$/.exec(l.name || '');
          l.name = m ? `${nextName} ${m[1]}` : nextName;
        }
      }
    }
    if (state.activePaletteIdx === idx) {
      state.color = newHex;
      buildBrushTipAtlas(newHex);
      el.colorDot.style.background = newHex;
      el.customColor.value = newHex;
      updateColorHeader(newHex, COLORS[idx].name);
      bus.emit('brush:changed');
    }
    compositeDisplay(false);
    renderLayerList();
    if (typeof scheduleAutosave === 'function') scheduleAutosave();
  }

  function recolorSelectedLayerCustom(newHex, saveHistory = true) {
    const layer = getActiveLayer();
    if (!layer || !newHex) return;
    if (saveHistory) pushHistory(true);
    layer.paletteIdx = layer.isSeal ? null : -1;
    layer.paletteColor = newHex;
    recolorLayerCanvas(layer, newHex);
    if (!layer.isSeal) {
      state.color = newHex;
      buildBrushTipAtlas(newHex);
      el.colorDot.style.background = newHex;
      bus.emit('brush:changed');
    }
    compositeDisplay(false);
    renderLayerList();
    if (typeof scheduleAutosave === 'function') scheduleAutosave();
  }

  function selectPaletteSlot(idx, fromUser = true) {
    if (idx < 0 || idx >= COLORS.length) return;
    const prevIdx = state.activePaletteIdx;
    if (prevIdx !== idx) {
      savePaletteInk(prevIdx);
      state.activePaletteIdx = idx;
      const saved = state.inkByPalette && state.inkByPalette[idx];
      if (saved) {
        state.bellyInk = saved.bellyInk;
        state.tips = new Float32Array(saved.tips);
      } else {
        state.bellyInk = 1.0;
        state.tips.fill(1.0);
      }
      bristleSplit = 0;
      bristleTwist = 0;
      updateInkUI();
      renderBrush3D();
    } else {
      state.activePaletteIdx = idx;
    }
    const hex = COLORS[idx].hex;
    state.color = hex;
    buildBrushTipAtlas(hex);
    el.colorDot.style.background = hex;
    el.customColor.value = hex;
    if (!fromUser) {
      syncSwatchGridUI();
      updateColorHeader(hex, COLORS[idx].name);
    }
    if (fromUser) {
      const activeLayer = getActiveLayer();
      if (!state.newLayerArmed && activeLayer) {
        const curHex = activeLayer.isSeal
          ? (activeLayer.paletteColor || '').toLowerCase()
          : ((COLORS[activeLayer.paletteIdx != null ? activeLayer.paletteIdx : 0]?.hex) || activeLayer.paletteColor || '').toLowerCase();
        const sameSlot = !activeLayer.isSeal
          && (activeLayer.paletteIdx != null ? activeLayer.paletteIdx === idx : false)
          && (!activeLayer.paletteColor || activeLayer.paletteColor.toLowerCase() === hex.toLowerCase());
        if (!sameSlot && curHex !== hex.toLowerCase()) {
          pushHistory(true);
          if (activeLayer.isSeal) {
            activeLayer.paletteIdx = null;
            activeLayer.paletteColor = hex;
          } else {
            activeLayer.paletteIdx = idx;
            activeLayer.paletteColor = hex;
            if (isAutoLayerName(activeLayer.name)) {
              const baseName = (COLORS[idx] && COLORS[idx].name) ? COLORS[idx].name : `色 ${idx + 1}`;
              const others = state.layers.filter(l => l.id !== activeLayer.id && !l.isSeal && (l.paletteIdx != null ? l.paletteIdx : 0) === idx).length;
              activeLayer.name = others > 0 ? `${baseName} ${others + 1}` : baseName;
            }
          }
          recolorLayerCanvas(activeLayer, hex);
          compositeDisplay(false);
          if (typeof scheduleAutosave === 'function') scheduleAutosave();
        }
        renderLayerList();
      } else {
        // 「新しい色版」選択中：既存の版は一切変更せず、次に描く色だけを更新する
        renderLayerList();
      }
    }
    bus.emit('brush:changed');
  }

  const bus = createEventBus();
  bus.on('layers:changed', (opts = {}) => {
    renderLayerList();
    if (opts.composite) compositeDisplay(false);
    if (opts.save) scheduleAutosave();
  });
  bus.on('paper:changed', (opts = {}) => {
    renderPaper();
    syncPaperBleedUI();
    if (opts.composite) compositeDisplay(false);
    if (opts.save) scheduleAutosave();
  });

  const initControls = () => createControlsBinder({
    bus,
    state, el, t, COLORS, DEFAULT_COLORS, PAPERS,
    canvas: {
      paperCanvas, ensureBufferSizes, fitCanvas, compositeDisplay,
      renderPaper, getPaperAbsorb, getCurrentPaper, stopAllWetDiffusion, isDrawing: () => drawing,
      flushPendingSvgTraces,
    },
    input: {
      onPointerDown, onPointerMove, finishStroke,
      calibrateTiltNow, loadTiltCal, resetTiltCal, savePressureCal, ensureSplineCurve,
    },
    brush: {
      brush3dState, buildBrushTipAtlas, renderBrush3D,
      updateBrush3DCursorFromEvent, updateBrushSizeDot, refillInk, wipeInk,
    },
    layers: {
      createLayer, getActiveLayer, recolorLayerCanvas, renderLayerList,
      selectPaletteSlot, applyPaletteSlotColor, recolorSelectedLayerCustom, isAutoLayerName, pushHistory, undo, redo,
    },
    ui: {
      setTool, showToast, drawPressureCurve, syncPaperBleedUI, syncSwatchGridUI,
      updateColorHeader, updateDeskToolsUI, updateHardwareAdaptiveUI,
      updateInkUI, updateOrientIcon, disarmNewDoc: () => disarmNewDoc(),
    },
    storage: { scheduleAutosave },
  })();
  // 4-Language i18n (ja / en / zh-Hant / zh-Hans)

  const applyLanguage = createLanguageApplier({
    COLORS,
    I18N,
    el,
    t,
    setCurrentLang: (l) => { currentLang = l; },
    disarmNewDoc: () => disarmNewDoc(),
    renderLayerList: () => renderLayerList(),
    syncPaperBleedUI: () => syncPaperBleedUI(),
    updateDeskToolsUI: () => updateDeskToolsUI(),
    updateHardwareAdaptiveUI: () => updateHardwareAdaptiveUI(),
  });

  const btnLangEl = el.btnLang;
  const langPopoverEl = el.langPopover;
  if (btnLangEl && langPopoverEl) {
    btnLangEl.onclick = (e) => {
      e.stopPropagation();
      const willOpen = !langPopoverEl.classList.contains('open');
      document.querySelectorAll('.popover.open').forEach(p => p.classList.remove('open'));
      document.querySelectorAll('.rail-btn.open, .rail-param-btn.open, .icon-btn.open').forEach(b => b.classList.remove('open'));
      if (willOpen) {
        langPopoverEl.classList.add('open');
        btnLangEl.classList.add('open');
        const r = btnLangEl.getBoundingClientRect();
        const pw = langPopoverEl.offsetWidth || 128;
        langPopoverEl.style.bottom = 'auto';
        langPopoverEl.style.top = Math.round(r.bottom + 6) + 'px';
        langPopoverEl.style.left = Math.round(clamp(r.left, 8, Math.max(8, window.innerWidth - pw - 8))) + 'px';
      }
    };
    document.querySelectorAll('.lang-opt-btn').forEach(btn => {
      btn.onclick = () => {
        applyLanguage(btn.dataset.lang);
        langPopoverEl.classList.remove('open');
        btnLangEl.classList.remove('open');
      };
    });
    document.addEventListener('pointerdown', (e) => {
      if (!langPopoverEl.contains(e.target) && !btnLangEl.contains(e.target)) {
        langPopoverEl.classList.remove('open');
        btnLangEl.classList.remove('open');
      }
    });
  }
  let initialLang = null;
  try {
    const saved = localStorage.getItem('bokuseki_lang');
    if (saved && I18N[saved]) initialLang = saved;
  } catch (_) {}
  if (initialLang) {
    applyLanguage(initialLang, { persist: true });
  } else {
    applyLanguage(I18N_HELPER.detectBrowserLanguage(), { persist: false });
  }

  // Custom brush presets (localStorage, multi-slot named)
  const CUSTOM_BRUSHES_KEY = 'bokuseki_custom_brushes_v2';
  const btnCustomSave = el.btnCustomBrushSave;
  const customBrushListEl = el.customBrushList;
  let activeCustomBrushId = null;
  let copyCustomBrushShareUrl = null;

  const captureCurrentBrushPreset = () => ({
    v: 2,
    size: state.brushSize,
    density: state.inkDensity,
    water: state.waterAmount,
    hair: state.hairSoftness,
    tip: state.tipLengthRatio,
    split: state.splitStrength,
    sheen: state.sheenStrength,
    metallic: !!state.metallic,
    inkCapacity: state.inkCapacity,
    dryStrength: state.dryStrength,
    splatterStrength: state.splatterStrength,
    dunbiStrength: state.dunbiStrength,
    entryStyle: state.entryStyle,
    infiniteInk: !!state.infiniteInk,
    curvePreset: state.curvePreset,
    pressureCurve: Array.isArray(state.pressureCurve)
      ? state.pressureCurve.map(pt => ({ x: Number(pt.x), y: Number(pt.y) }))
      : null
  });

  const loadCustomBrushes = () => {
    try {
      const raw = localStorage.getItem(CUSTOM_BRUSHES_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr.filter(it => it && it.id && it.name && it.data);
      }
    } catch (_) {}
    return [];
  };

  const saveCustomBrushes = (arr) => {
    try {
      localStorage.setItem(CUSTOM_BRUSHES_KEY, JSON.stringify(arr));
    } catch (_) {}
  };

  const applyCustomBrushData = (p) => {
    if (!p || typeof p !== 'object') return;
    if (Number.isFinite(p.size)) state.brushSize = clamp(p.size, 1, 500);
    if (Number.isFinite(p.density)) state.inkDensity = clamp(p.density, 0.01, 1.0);
    if (Number.isFinite(p.water)) state.waterAmount = clamp(p.water, 0, 3.0);
    if (Number.isFinite(p.hair)) state.hairSoftness = clamp(p.hair, 0, 1);
    if (Number.isFinite(p.tip)) state.tipLengthRatio = clamp(p.tip, 0, 1);
    if (Number.isFinite(p.split)) state.splitStrength = clamp(p.split, 0, 1);
    if (Number.isFinite(p.sheen)) state.sheenStrength = clamp(p.sheen, 0, 1);
    if (typeof p.metallic === 'boolean') state.metallic = p.metallic;
    if (Number.isFinite(p.inkCapacity)) state.inkCapacity = clamp(p.inkCapacity, 0.3, 2.5);
    if (Number.isFinite(p.dryStrength)) state.dryStrength = clamp(p.dryStrength, 0, 1);
    if (Number.isFinite(p.splatterStrength)) state.splatterStrength = clamp(p.splatterStrength, 0, 1);
    if (Number.isFinite(p.dunbiStrength)) state.dunbiStrength = clamp(p.dunbiStrength, 0, 1);
    if (typeof p.entryStyle === 'string') state.entryStyle = p.entryStyle;
    if (typeof p.infiniteInk === 'boolean') state.infiniteInk = p.infiniteInk;
    if (Array.isArray(p.pressureCurve) && p.pressureCurve.length >= 2 && p.pressureCurve.length <= 9) {
      state.pressureCurve = p.pressureCurve.map(pt => ({ x: clamp(Number(pt.x) || 0, 0, 1), y: clamp(Number(pt.y) || 0, 0, 1) }));
      if (typeof p.curvePreset === 'string') state.curvePreset = p.curvePreset;
    }

    if (el.brushSize) el.brushSize.value = String(clamp(state.brushSize, 6, 240));
    updateBrushSizeDot();
    if (el.inkDensity) el.inkDensity.value = String(clamp(Math.round(state.inkDensity * 100), 20, 100));
    if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(state.inkDensity * 100) + '%';
    if (el.waterAmount) el.waterAmount.value = String(clamp(Math.round(state.waterAmount * 100), 0, 100));
    if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(state.waterAmount * 100) + '%';
    if (el.splitSlider) el.splitSlider.value = String(Math.round(state.splitStrength * 100));
    if (el.splitStrengthVal) el.splitStrengthVal.textContent = Math.round(state.splitStrength * 100) + '%';
    if (el.sheenSlider) el.sheenSlider.value = String(Math.round(state.sheenStrength * 100));
    if (el.sheenStrengthVal) el.sheenStrengthVal.textContent = Math.round(state.sheenStrength * 100) + '%';
    if (typeof window._syncSheenTip === 'function') window._syncSheenTip(Math.round(state.sheenStrength * 100));
    if (el.metallicToggle) el.metallicToggle.checked = !!state.metallic;
    if (el.inkFoilBadge) el.inkFoilBadge.hidden = !state.metallic;
    if (el.hairSlider) el.hairSlider.value = String(Math.round(state.hairSoftness * 100));
    if (el.hairSoftnessVal) el.hairSoftnessVal.textContent = Math.round(state.hairSoftness * 100) + '%';
    if (el.tipSlider) el.tipSlider.value = String(Math.round(state.tipLengthRatio * 100));
    if (el.tipLengthVal) el.tipLengthVal.textContent = Math.round(state.tipLengthRatio * 100) + '%';
    if (el.inkCap) el.inkCap.value = String(Math.round(state.inkCapacity * 100));
    if (el.inkCapVal) el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
    if (el.dryStrength) el.dryStrength.value = String(Math.round(state.dryStrength * 100));
    if (el.dryStrengthVal) el.dryStrengthVal.textContent = Math.round(state.dryStrength * 100) + '%';
    if (el.splatterStrength) el.splatterStrength.value = String(Math.round(state.splatterStrength * 100));
    if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = Math.round(state.splatterStrength * 100) + '%';

    document.querySelectorAll('.ink-shade-btn').forEach(b => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.density) - state.inkDensity) < 0.005);
    });
    document.querySelectorAll('.water-btn').forEach(b => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.water) - state.waterAmount) < 0.005);
    });
    document.querySelectorAll('[data-curve]').forEach(btn => {
      const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
      btn.classList.toggle('active', state.curvePreset !== 'custom' && Math.abs(state.hairSoftness - target) <= 0.08);
    });
    document.querySelectorAll('.brush-rack-btn').forEach(b => b.classList.remove('active'));
    if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
    drawPressureCurve();
    renderBrush3D();
    bus.emit('brush:changed');
  };

  const renderCustomBrushList = () => {
    if (!customBrushListEl) return;
    const list = loadCustomBrushes();
    customBrushListEl.innerHTML = '';
    list.forEach((item) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'brush-my-chip' + (item.id === activeCustomBrushId ? ' active' : '');
      chip.title = `${item.name} を呼び出す`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'brush-my-name';
      nameSpan.textContent = item.name;
      chip.appendChild(nameSpan);

      const shareBtn = document.createElement('span');
      shareBtn.className = 'brush-my-share';
      shareBtn.title = `「${item.name}」の共有リンクをコピー`;
      shareBtn.setAttribute('role', 'button');
      shareBtn.setAttribute('aria-label', `${item.name}の共有リンクをコピー`);
      shareBtn.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
      shareBtn.onclick = (ev) => {
        ev.stopPropagation();
        if (typeof copyCustomBrushShareUrl === 'function') {
          copyCustomBrushShareUrl(item);
        }
      };
      chip.appendChild(shareBtn);

      const delBtn = document.createElement('span');
      delBtn.className = 'brush-my-del';
      delBtn.textContent = '×';
      delBtn.title = `${item.name} を削除`;
      delBtn.setAttribute('role', 'button');
      delBtn.onclick = (ev) => {
        ev.stopPropagation();
        const next = loadCustomBrushes().filter(x => x.id !== item.id);
        saveCustomBrushes(next);
        if (activeCustomBrushId === item.id) activeCustomBrushId = null;
        renderCustomBrushList();
        showToast(`「${item.name}」を削除しました`);
      };
      chip.appendChild(delBtn);

      chip.onclick = () => {
        activeCustomBrushId = item.id;
        applyCustomBrushData(item.data);
        renderCustomBrushList();
        showToast(`「${item.name}」を呼び出しました`);
      };
      customBrushListEl.appendChild(chip);
    });
  };

  const saveRowEl = el.customBrushSaveRow;
  const nameInputEl = el.customBrushNameInput;
  const btnSaveConfirm = el.btnCustomBrushSaveConfirm;
  const btnSaveCancel = el.btnCustomBrushSaveCancel;

  const closeSaveRow = () => {
    if (saveRowEl) saveRowEl.hidden = true;
  };
  const openSaveRow = () => {
    if (!saveRowEl || !nameInputEl) return;
    const list = loadCustomBrushes();
    const activeItem = activeCustomBrushId ? list.find(x => x.id === activeCustomBrushId) : null;
    nameInputEl.value = activeItem ? activeItem.name : `マイ筆 ${list.length + 1}`;
    saveRowEl.hidden = false;
    setTimeout(() => {
      nameInputEl.focus();
      nameInputEl.select();
    }, 0);
  };
  const commitSaveRow = () => {
    const list = loadCustomBrushes();
    const defaultName = `マイ筆 ${list.length + 1}`;
    const raw = nameInputEl ? nameInputEl.value : '';
    const name = raw.trim().slice(0, 20) || defaultName;
    const data = captureCurrentBrushPreset();
    const existing = list.find(x => x.name === name);
    if (existing) {
      existing.data = data;
      activeCustomBrushId = existing.id;
    } else {
      const entry = { id: 'cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name, data };
      list.push(entry);
      activeCustomBrushId = entry.id;
    }
    saveCustomBrushes(list);
    closeSaveRow();
    renderCustomBrushList();
    showToast(`「${name}」を保存しました`);
  };

  if (btnCustomSave) {
    btnCustomSave.onclick = () => {
      if (saveRowEl && !saveRowEl.hidden) closeSaveRow();
      else openSaveRow();
    };
  }
  if (btnSaveConfirm) btnSaveConfirm.onclick = commitSaveRow;
  if (btnSaveCancel) btnSaveCancel.onclick = closeSaveRow;
  if (nameInputEl) {
    nameInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitSaveRow(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSaveRow(); }
    });
  }
  document.querySelectorAll('.brush-rack-btn').forEach(b => {
    b.addEventListener('click', () => {
      activeCustomBrushId = null;
      renderCustomBrushList();
    });
  });
  bus.on('customBrushes:changed', renderCustomBrushList);
  renderCustomBrushList();

  // ワークスペース / プロジェクト スナップショット用ヘルパー
  const imgElementToDataUrl = (img) => {
    if (!img || !(img.naturalWidth || img.width)) return null;
    try {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/png');
    } catch (_) {
      return null;
    }
  };
  const loadImageFromDataUrl = (src) => new Promise((resolve) => {
    if (!src || typeof src !== 'string') { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  const syncSealImgRowsUI = (hasImg) => {
    ['sealTextRow', 'sealShapeRow', 'sealStyleRow'].forEach(id => {
      const r = document.getElementById(id);
      if (r) r.style.display = hasImg ? 'none' : '';
    });
    if (el.btnClearSealImg) el.btnClearSealImg.style.display = hasImg ? '' : 'none';
  };

  const buildWorkspaceSnapshot = ({ includeAssets = false } = {}) => {
    const snap = {
      sheetW: state.sheetW, sheetH: state.sheetH,
      orientation: state.orientation, paperId: state.paperId, paperBleed: getPaperAbsorb(),
      paperSizePreset: state.paperSizePreset || 'default',
      customBg: state.customBg || null,
      guideMode: state.guideMode, guideCols: state.guideCols, guideRows: state.guideRows,
      guideMargin: state.guideMargin, guideOpacity: state.guideOpacity,
      guideColorMode: state.guideColorMode,
      guideImgOpacity: state.guideImgOpacity,
      colors: COLORS.map(c => ({ name: c.name, hex: c.hex })),
      layers: state.layers.map(l => ({
        name: l.name, visible: l.visible, opacity: l.opacity,
        blend: l.blend || 'source-over',
        isSeal: !!l.isSeal,
        paletteIdx: l.isSeal ? null : (l.paletteIdx ?? 0),
        paletteColor: l.paletteColor || null,
        data: l.canvas.toDataURL('image/png'),
        vectorStrokes: Array.isArray(l.vectorStrokes) ? l.vectorStrokes.slice() : []
      }))
    };
    if (includeAssets) {
      snap.customPaperImgData = imgElementToDataUrl(state.customPaperImg);
      snap.guideImgData = imgElementToDataUrl(state.guideImg);
      snap.seal = {
        sealText: state.sealText,
        sealShape: state.sealShape,
        sealStyle: state.sealStyle,
        sealSize: state.sealSize,
        sealChip: state.sealChip,
        sealImgData: imgElementToDataUrl(state.sealImg)
      };
    }
    return snap;
  };

  const generateProjectThumbnail = (maxW = 640, maxH = 400) => {
    try {
      const w = Math.max(1, state.sheetW);
      const h = Math.max(1, state.sheetH);
      const scale = Math.min(maxW / w, maxH / h, 1);
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      const c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      const cx = c.getContext('2d');
      cx.drawImage(paperCanvas, 0, 0, tw, th);
      const visible = state.layers.filter(l => l.visible);
      for (const l of visible) {
        cx.save();
        cx.globalAlpha = Number.isFinite(l.opacity) ? l.opacity : 1;
        cx.globalCompositeOperation = l.blend || 'source-over';
        cx.drawImage(l.canvas, 0, 0, tw, th);
        cx.restore();
      }
      return c.toDataURL('image/jpeg', 0.82);
    } catch (_) {
      return null;
    }
  };

  // Debounced IndexedDB workspace autosave (preserves both raster PNG and vectorStrokes)
  let autosaveTimer = null;
  const saveWorkspaceNow = async () => {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    try {
      const payload = buildWorkspaceSnapshot({ includeAssets: false });
      return await idbPutWorkspace(payload);
    } catch (_) {
      return false;
    }
  };
  const scheduleAutosave = () => {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      if (typeof drawing !== 'undefined' && drawing) { scheduleAutosave(); return; }
      const run = () => {
        if (typeof drawing !== 'undefined' && drawing) { scheduleAutosave(); return; }
        saveWorkspaceNow();
      };
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(run, { timeout: 2000 });
      } else {
        run();
      }
    }, 1600);
  };
  window.addEventListener('pointerup', scheduleAutosave);

  const applyRestoredWorkspace = (d, opts = {}) => {
    if (!d || !Array.isArray(d.layers) || d.layers.length === 0) return;
    stopAllWetDiffusion();
    if (Array.isArray(d.colors)) {
      d.colors.forEach((entry, idx) => {
        if (!COLORS[idx]) return;
        const hex = typeof entry === 'string' ? entry : (entry && typeof entry.hex === 'string' ? entry.hex : '');
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) COLORS[idx].hex = hex;
        if (entry && typeof entry === 'object' && typeof entry.name === 'string' && entry.name.trim()) {
          COLORS[idx].name = entry.name.trim().slice(0, 24);
        }
      });
    }
    if (d.paperId) state.paperId = d.paperId;
    if (d.paperSizePreset) {
      state.paperSizePreset = d.paperSizePreset;
      if (el.paperSizePreset) el.paperSizePreset.value = d.paperSizePreset;
    }
    if (Number.isFinite(d.paperBleed)) state.paperBleed = clamp(d.paperBleed, 0, 3);
    else { const pDef = PAPERS.find(p => p.id === state.paperId); if (pDef && Number.isFinite(pDef.absorb)) state.paperBleed = pDef.absorb; }
    syncPaperBleedUI();
    if (d.customBg !== undefined) state.customBg = d.customBg;
    if (d.guideMode) {
      state.guideMode = d.guideMode;
      if (el.guideMode) el.guideMode.value = d.guideMode;
    }
    if (Number.isFinite(d.guideCols)) state.guideCols = d.guideCols;
    if (Number.isFinite(d.guideRows)) state.guideRows = d.guideRows;
    if (Number.isFinite(d.guideMargin)) state.guideMargin = d.guideMargin;
    if (Number.isFinite(d.guideOpacity)) state.guideOpacity = d.guideOpacity;
    if (Number.isFinite(d.guideImgOpacity)) state.guideImgOpacity = d.guideImgOpacity;
    if (d.guideColorMode) state.guideColorMode = d.guideColorMode;
    if (d.seal && typeof d.seal === 'object') {
      const s = d.seal;
      if (typeof s.sealText === 'string') { state.sealText = s.sealText.slice(0, 4); if (el.sealText) el.sealText.value = state.sealText; }
      if (s.sealShape === 'square' || s.sealShape === 'circle') { state.sealShape = s.sealShape; if (el.sealShape) el.sealShape.value = s.sealShape; }
      if (s.sealStyle === 'hakubun' || s.sealStyle === 'shubun') { state.sealStyle = s.sealStyle; if (el.sealStyle) el.sealStyle.value = s.sealStyle; }
      if (Number.isFinite(s.sealSize)) { state.sealSize = clamp(s.sealSize, 24, 300); if (el.sealSize) el.sealSize.value = String(state.sealSize); if (el.sealSizeVal) el.sealSizeVal.textContent = state.sealSize + 'px'; }
      if (Number.isFinite(s.sealChip)) { state.sealChip = clamp(s.sealChip, 0, 1); if (el.sealChip) el.sealChip.value = String(state.sealChip); }
    }
    if (Number.isFinite(d.sheetW) && Number.isFinite(d.sheetH)) {
      state.sheetW = clamp(Math.round(d.sheetW), 200, 4000);
      state.sheetH = clamp(Math.round(d.sheetH), 200, 4000);
      state.orientation = d.orientation || (state.sheetW >= state.sheetH ? 'landscape' : 'portrait');
      ensureBufferSizes();
    }

    const assetJobs = [];
    if ('customPaperImgData' in d) {
      assetJobs.push(loadImageFromDataUrl(d.customPaperImgData).then((img) => {
        state.customPaperImg = img;
        if (el.btnClearPaperTex) el.btnClearPaperTex.style.display = img ? '' : 'none';
      }));
    }
    if ('guideImgData' in d) {
      assetJobs.push(loadImageFromDataUrl(d.guideImgData).then((img) => {
        state.guideImg = img;
        if (el.btnClearGuideImg) el.btnClearGuideImg.style.display = img ? '' : 'none';
      }));
    }
    if (d.seal && 'sealImgData' in d.seal) {
      assetJobs.push(loadImageFromDataUrl(d.seal.sealImgData).then((img) => {
        state.sealImg = img;
        syncSealImgRowsUI(!!img);
      }));
    }

    const restored = [];
    let pending = d.layers.length;
    const finishRestore = () => {
      Promise.all(assetJobs).then(() => {
        state.layers = restored;
        state.activeLayerId = restored[0].id;
        if (opts.resetHistory) {
          state.history = [];
          state.redoStack = [];
          updateHistoryUI();
        }
        if (typeof updateOrientIcon === 'function') updateOrientIcon();
        renderPaper();
        renderLayerList();
        compositeDisplay(false);
        fitCanvas();
        if (opts.autosave) scheduleAutosave();
        if (opts.toastText) {
          showToast(opts.toastText, 2400);
        } else {
          const hasRestoredArtwork = restored.some(l => l.hasInk || (l.vectorStrokes && l.vectorStrokes.length > 0));
          if (hasRestoredArtwork) {
            showToast('前回の作品を復元しました', 2400);
          }
        }
      });
    };
    d.layers.forEach((ld, idx) => {
      const c = document.createElement('canvas');
      c.width = state.sheetW; c.height = state.sheetH;
      const cx = c.getContext('2d');
      const isSeal = !!ld.isSeal;
      restored[idx] = {
        id: 'restored_' + idx + '_' + Date.now(),
        name: ld.name || `レイヤー ${idx + 1}`,
        visible: ld.visible !== false,
        opacity: Number.isFinite(ld.opacity) ? ld.opacity : 1,
        blend: ld.blend || 'source-over',
        isSeal,
        paletteIdx: isSeal ? null : (Number.isFinite(ld.paletteIdx) ? ld.paletteIdx : 0),
        paletteColor: ld.paletteColor || null,
        canvas: c, ctx: cx,
        vectorStrokes: Array.isArray(ld.vectorStrokes) ? ld.vectorStrokes.slice() : []
      };
      const done = () => { if (--pending === 0) finishRestore(); };
      const img = new Image();
      img.onload = () => { cx.drawImage(img, 0, 0); restored[idx].hasInk = true; done(); };
      img.onerror = done;
      img.src = ld.data;
    });
  };

  // --- プロジェクト管理（IndexedDB複数保存 ＋ .bokuseki.json 入出力） ---
  const ACTIVE_PROJECT_LS_KEY = 'bokuseki_active_project_v1';
  let activeProjectMeta = null;
  try {
    const raw = localStorage.getItem(ACTIVE_PROJECT_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.id === 'string' && parsed.id) {
        activeProjectMeta = { id: parsed.id, title: String(parsed.title || '') };
      }
    }
  } catch (_) {}

  const setActiveProject = (id, title = '') => {
    if (id) {
      activeProjectMeta = { id, title: String(title || '').trim() };
      try { localStorage.setItem(ACTIVE_PROJECT_LS_KEY, JSON.stringify(activeProjectMeta)); } catch (_) {}
    } else {
      activeProjectMeta = null;
      try { localStorage.removeItem(ACTIVE_PROJECT_LS_KEY); } catch (_) {}
    }
    syncActiveProjectUI();
  };

  const syncActiveProjectUI = () => {
    if (el.btnProjectSaveOverwrite) {
      el.btnProjectSaveOverwrite.disabled = !activeProjectMeta;
    }
    if (el.projectsActiveHint) {
      if (activeProjectMeta && activeProjectMeta.title) {
        el.projectsActiveHint.textContent = t('projectEditingHint', { title: activeProjectMeta.title }) || `編集中: ${activeProjectMeta.title}`;
      } else {
        el.projectsActiveHint.textContent = t('projectUnsavedHint') || '未保存のキャンバス';
      }
    }
  };

  const formatProjectDate = (ts) => {
    if (!Number.isFinite(ts)) return '';
    try {
      const d = new Date(ts);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch (_) {
      return '';
    }
  };

  const makeDefaultProjectTitle = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${t('projectUntitled') || '無題'} ${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const downloadProjectFile = (projectObj) => {
    const json = serializeProjectFile(projectObj);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = sanitizeProjectFilename(projectObj.title);
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const buildCurrentProjectRecord = (id, title, createdAt = null) => {
    const now = Date.now();
    const ws = buildWorkspaceSnapshot({ includeAssets: true });
    return {
      id,
      title: String(title || '').trim().slice(0, 80) || makeDefaultProjectTitle(),
      createdAt: Number.isFinite(createdAt) ? createdAt : now,
      updatedAt: now,
      sheetW: state.sheetW,
      sheetH: state.sheetH,
      paperId: state.paperId,
      layerCount: ws.layers.length,
      thumbnail: generateProjectThumbnail(),
      workspace: ws
    };
  };

  let previewOpenAction = null;
  const closeProjectPreview = () => {
    previewOpenAction = null;
    if (el.projectPreviewOverlay) el.projectPreviewOverlay.hidden = true;
    if (el.projectPreviewImg) el.projectPreviewImg.removeAttribute('src');
  };
  const openProjectPreview = (p, metaText, openFn) => {
    if (!el.projectPreviewOverlay) return;
    if (el.projectPreviewTitle) el.projectPreviewTitle.textContent = p.title || (t('projectUntitled') || '無題');
    if (el.projectPreviewMeta) el.projectPreviewMeta.textContent = metaText || '';
    if (el.projectPreviewImg) {
      el.projectPreviewImg.alt = p.title || '';
      if (p.thumbnail) el.projectPreviewImg.src = p.thumbnail;
      else el.projectPreviewImg.removeAttribute('src');
    }
    previewOpenAction = openFn || null;
    el.projectPreviewOverlay.hidden = false;
  };
  if (el.btnProjectPreviewClose) el.btnProjectPreviewClose.onclick = closeProjectPreview;
  if (el.btnProjectPreviewOpen) {
    el.btnProjectPreviewOpen.onclick = () => {
      const fn = previewOpenAction;
      closeProjectPreview();
      if (typeof fn === 'function') fn();
    };
  }
  if (el.projectPreviewOverlay) {
    el.projectPreviewOverlay.addEventListener('click', (e) => {
      if (e.target === el.projectPreviewOverlay) closeProjectPreview();
    });
  }

  const closeProjectsModal = () => {
    closeProjectPreview();
    if (el.projectsModal) el.projectsModal.hidden = true;
  };

  let armedDeleteProjectId = null;
  let armedDeleteProjectTimer = null;
  const clearArmedDelete = () => {
    armedDeleteProjectId = null;
    if (armedDeleteProjectTimer) { clearTimeout(armedDeleteProjectTimer); armedDeleteProjectTimer = null; }
  };

  const renderProjectsList = async () => {
    const listEl = el.projectsList;
    if (!listEl) return;
    const projects = await idbListProjects();
    if (activeProjectMeta && !projects.some(p => p.id === activeProjectMeta.id)) {
      setActiveProject(null);
    }
    syncActiveProjectUI();
    listEl.innerHTML = '';
    if (projects.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'projects-empty';
      empty.textContent = t('projectsEmpty') || '保存済みのプロジェクトはまだありません。上の「新規保存」または「ファイル読込」から始められます。';
      listEl.appendChild(empty);
      return;
    }
    projects.forEach((p) => {
      const isActive = !!(activeProjectMeta && activeProjectMeta.id === p.id);
      const card = document.createElement('div');
      card.className = 'project-card' + (isActive ? ' is-active' : '');

      const thumb = document.createElement('div');
      thumb.className = 'project-card-thumb';
      thumb.title = t('projectOpen') || '開く';
      if (p.thumbnail) {
        const img = document.createElement('img');
        img.src = p.thumbnail;
        img.alt = p.title || '';
        thumb.appendChild(img);
      }
      if (isActive) {
        const badge = document.createElement('span');
        badge.className = 'project-card-badge';
        badge.textContent = t('projectBadgeActive') || '編集中';
        thumb.appendChild(badge);
      }

      const previewBtn = document.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'project-thumb-preview-btn';
      previewBtn.textContent = t('projectPreview') || '拡大';
      previewBtn.title = t('projectPreview') || '簡易プレビュー';
      if (p.thumbnail) thumb.appendChild(previewBtn);

      const body = document.createElement('div');
      body.className = 'project-card-body';
      const titleEl = document.createElement('div');
      titleEl.className = 'project-card-title';
      titleEl.textContent = p.title || (t('projectUntitled') || '無題');
      titleEl.title = t('projectRenameTip') || 'ダブルクリックで名前変更';
      const metaEl = document.createElement('div');
      metaEl.className = 'project-card-meta';
      const sizeText = (p.sheetW && p.sheetH) ? `${p.sheetW}×${p.sheetH}` : '';
      const layerText = Number.isFinite(p.layerCount) ? `${p.layerCount}層` : '';
      const metaText = [formatProjectDate(p.updatedAt), sizeText, layerText].filter(Boolean).join(' · ');
      metaEl.textContent = metaText;
      body.appendChild(titleEl);
      body.appendChild(metaEl);

      const actions = document.createElement('div');
      actions.className = 'project-card-actions';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'project-act-btn';
      openBtn.textContent = t('projectOpen') || '開く';

      const right = document.createElement('div');
      right.className = 'project-card-actions-right';

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'project-act-btn';
      dupBtn.textContent = t('projectDuplicate') || '複製';

      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'project-act-btn';
      expBtn.textContent = '↓';
      expBtn.title = t('projectExportOne') || 'ファイル保存';
      expBtn.setAttribute('aria-label', t('projectExportOne') || 'ファイル保存');

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'project-act-btn is-danger' + (armedDeleteProjectId === p.id ? ' armed' : '');
      delBtn.textContent = armedDeleteProjectId === p.id ? (t('projectDeleteConfirmShort') || '確認') : (t('projectDelete') || '削除');

      const openThisProject = async () => {
        const rec = await idbGetProject(p.id);
        if (!rec || !rec.workspace) {
          showToast(t('toastProjectLoadFailed') || 'プロジェクトを読み込めませんでした', 2600);
          return;
        }
        setActiveProject(rec.id, rec.title);
        if (el.projectTitleInput) el.projectTitleInput.value = rec.title;
        applyRestoredWorkspace(rec.workspace, {
          resetHistory: true,
          autosave: true,
          toastText: (t('toastProjectOpened', { title: rec.title }) || `「${rec.title}」を開きました`)
        });
        closeProjectsModal();
      };

      const previewThisProject = (ev) => {
        if (ev) ev.stopPropagation();
        if (!p.thumbnail) {
          openThisProject();
          return;
        }
        openProjectPreview(p, metaText, openThisProject);
      };
      thumb.title = t('projectPreview') || '簡易プレビュー';
      thumb.onclick = previewThisProject;
      previewBtn.onclick = previewThisProject;
      openBtn.onclick = openThisProject;

      titleEl.ondblclick = () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.value = p.title || '';
        input.maxLength = 80;
        input.className = 'projects-title-input';
        input.style.height = '24px';
        input.style.fontSize = '12px';
        input.style.padding = '0 6px';
        let committed = false;
        const commit = async () => {
          if (committed) return;
          committed = true;
          const nextTitle = input.value.trim().slice(0, 80);
          if (nextTitle && nextTitle !== p.title) {
            const rec = await idbGetProject(p.id);
            if (rec) {
              rec.title = nextTitle;
              rec.updatedAt = Date.now();
              await idbPutProject(rec);
              if (activeProjectMeta && activeProjectMeta.id === p.id) {
                setActiveProject(rec.id, rec.title);
                if (el.projectTitleInput) el.projectTitleInput.value = rec.title;
              }
              showToast(t('toastProjectRenamed') || '作品名を変更しました', 1800);
            }
          }
          renderProjectsList();
        };
        input.onblur = commit;
        input.onkeydown = (ev) => {
          if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
          else if (ev.key === 'Escape') { committed = true; renderProjectsList(); }
        };
        titleEl.replaceWith(input);
        input.focus();
        input.select();
      };

      dupBtn.onclick = async () => {
        const rec = await idbGetProject(p.id);
        if (!rec) return;
        const now = Date.now();
        const copy = {
          ...rec,
          id: 'proj_' + now + '_' + Math.random().toString(36).slice(2, 7),
          title: `${rec.title || (t('projectUntitled') || '無題')} ${t('projectCopySuffix') || '(コピー)'}`.slice(0, 80),
          createdAt: now,
          updatedAt: now
        };
        const ok = await idbPutProject(copy);
        if (ok) {
          showToast(t('toastProjectDuplicated') || 'プロジェクトを複製しました', 2000);
          renderProjectsList();
        }
      };

      expBtn.onclick = async () => {
        const rec = await idbGetProject(p.id);
        if (!rec) return;
        try {
          downloadProjectFile(rec);
          showToast(t('toastProjectExported') || 'プロジェクトファイルを保存しました', 2200);
        } catch (_) {
          showToast(t('toastProjectSaveFailed') || '保存に失敗しました', 2400);
        }
      };

      delBtn.onclick = async () => {
        if (armedDeleteProjectId !== p.id) {
          clearArmedDelete();
          armedDeleteProjectId = p.id;
          delBtn.classList.add('armed');
          delBtn.textContent = t('projectDeleteConfirmShort') || '確認';
          showToast(t('toastProjectDeleteConfirm') || 'もう一度押すと削除します', 2400);
          armedDeleteProjectTimer = setTimeout(() => {
            clearArmedDelete();
            renderProjectsList();
          }, 3500);
          return;
        }
        clearArmedDelete();
        await idbDeleteProject(p.id);
        if (activeProjectMeta && activeProjectMeta.id === p.id) {
          setActiveProject(null);
        }
        showToast(t('toastProjectDeleted') || 'プロジェクトを削除しました', 2000);
        renderProjectsList();
      };

      right.appendChild(dupBtn);
      right.appendChild(expBtn);
      right.appendChild(delBtn);
      actions.appendChild(openBtn);
      actions.appendChild(right);

      card.appendChild(thumb);
      card.appendChild(body);
      card.appendChild(actions);
      listEl.appendChild(card);
    });
  };

  const openProjectsModal = async () => {
    if (!el.projectsModal) return;
    if (el.projectTitleInput) {
      el.projectTitleInput.value = (activeProjectMeta && activeProjectMeta.title) ? activeProjectMeta.title : '';
    }
    syncActiveProjectUI();
    el.projectsModal.hidden = false;
    await renderProjectsList();
  };

  if (el.btnProjects) el.btnProjects.onclick = openProjectsModal;
  if (el.btnProjectsClose) el.btnProjectsClose.onclick = closeProjectsModal;
  if (el.projectsModal) {
    el.projectsModal.addEventListener('click', (e) => {
      if (e.target === el.projectsModal) closeProjectsModal();
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.projectPreviewOverlay && !el.projectPreviewOverlay.hidden) {
      closeProjectPreview();
      return;
    }
    if (e.key === 'Escape' && el.projectsModal && !el.projectsModal.hidden) {
      closeProjectsModal();
    }
  });

  if (el.btnProjectSaveNew) {
    el.btnProjectSaveNew.onclick = async () => {
      const titleInput = el.projectTitleInput ? el.projectTitleInput.value.trim() : '';
      const id = 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const rec = buildCurrentProjectRecord(id, titleInput || makeDefaultProjectTitle());
      const ok = await idbPutProject(rec);
      if (ok) {
        setActiveProject(rec.id, rec.title);
        if (el.projectTitleInput) el.projectTitleInput.value = rec.title;
        await saveWorkspaceNow();
        showToast(t('toastProjectSaved', { title: rec.title }) || `「${rec.title}」を保存しました`, 2400);
        await renderProjectsList();
      } else {
        showToast(t('toastProjectSaveFailed') || '保存に失敗しました（容量不足の可能性があります）', 2800);
      }
    };
  }

  if (el.btnProjectSaveOverwrite) {
    el.btnProjectSaveOverwrite.onclick = async () => {
      if (!activeProjectMeta) return;
      const existing = await idbGetProject(activeProjectMeta.id);
      const titleInput = el.projectTitleInput ? el.projectTitleInput.value.trim() : '';
      const rec = buildCurrentProjectRecord(
        activeProjectMeta.id,
        titleInput || (existing && existing.title) || activeProjectMeta.title || makeDefaultProjectTitle(),
        existing ? existing.createdAt : null
      );
      const ok = await idbPutProject(rec);
      if (ok) {
        setActiveProject(rec.id, rec.title);
        if (el.projectTitleInput) el.projectTitleInput.value = rec.title;
        await saveWorkspaceNow();
        showToast(t('toastProjectOverwritten', { title: rec.title }) || `「${rec.title}」を上書き保存しました`, 2400);
        await renderProjectsList();
      } else {
        showToast(t('toastProjectSaveFailed') || '保存に失敗しました（容量不足の可能性があります）', 2800);
      }
    };
  }

  if (el.btnProjectExportFile) {
    el.btnProjectExportFile.onclick = () => {
      try {
        const titleInput = el.projectTitleInput ? el.projectTitleInput.value.trim() : '';
        const rec = buildCurrentProjectRecord(
          (activeProjectMeta && activeProjectMeta.id) || ('proj_' + Date.now()),
          titleInput || (activeProjectMeta && activeProjectMeta.title) || makeDefaultProjectTitle()
        );
        downloadProjectFile(rec);
        showToast(t('toastProjectExported') || 'プロジェクトファイルを保存しました', 2400);
      } catch (_) {
        showToast(t('toastProjectSaveFailed') || '保存に失敗しました', 2600);
      }
    };
  }

  if (el.btnProjectImportFile && el.projectFileInput) {
    el.btnProjectImportFile.onclick = () => el.projectFileInput.click();
    el.projectFileInput.onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      el.projectFileInput.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = parseProjectFile(String(reader.result || ''));
          const fallbackName = file.name.replace(/\.bokuseki\.json$/i, '').replace(/\.(json|bokuseki)$/i, '');
          const title = (parsed.title && parsed.title !== 'Untitled') ? parsed.title : (fallbackName || makeDefaultProjectTitle());
          const now = Date.now();
          const rec = {
            id: 'proj_' + now + '_' + Math.random().toString(36).slice(2, 7),
            title: title.slice(0, 80),
            createdAt: parsed.createdAt || now,
            updatedAt: now,
            sheetW: parsed.workspace.sheetW || state.sheetW,
            sheetH: parsed.workspace.sheetH || state.sheetH,
            paperId: parsed.workspace.paperId || state.paperId,
            layerCount: parsed.workspace.layers.length,
            thumbnail: parsed.thumbnail || null,
            workspace: parsed.workspace
          };
          await idbPutProject(rec);
          setActiveProject(rec.id, rec.title);
          if (el.projectTitleInput) el.projectTitleInput.value = rec.title;
          applyRestoredWorkspace(rec.workspace, {
            resetHistory: true,
            autosave: true,
            toastText: t('toastProjectImported', { title: rec.title }) || `「${rec.title}」を読み込みました`
          });
          closeProjectsModal();
        } catch (_) {
          showToast(t('toastProjectImportInvalid') || '対応していないプロジェクトファイルです', 2800);
        }
      };
      reader.onerror = () => {
        showToast(t('toastProjectLoadFailed') || 'ファイルの読み込みに失敗しました', 2600);
      };
      reader.readAsText(file, 'utf-8');
    };
  }

  const tryRestoreAutosave = async () => {
    try {
      let d = await idbGetWorkspace();
      if (!d) {
        const raw = localStorage.getItem(LEGACY_LS_KEY);
        if (raw) d = JSON.parse(raw);
      }
      if (d) applyRestoredWorkspace(d);
    } catch (_) {}
  };
  setTimeout(tryRestoreAutosave, 120);

  // リロード時の設定揮発防止（筆・墨・水量・落款などの現在設定を localStorage に軽量保存）
  const SESSION_PREFS_KEY = 'bokuseki_session_prefs_v1';
  let sessionPrefsTimer = null;
  const saveSessionPrefsNow = () => {
    if (sessionPrefsTimer) {
      clearTimeout(sessionPrefsTimer);
      sessionPrefsTimer = null;
    }
    try {
      const prefs = {
        brushSize: state.brushSize,
        inkDensity: state.inkDensity,
        waterAmount: state.waterAmount,
        infiniteInk: !!state.infiniteInk,
        metallic: !!state.metallic,
        hairSoftness: state.hairSoftness,
        tipLengthRatio: state.tipLengthRatio,
        tipLength: state.tipLength,
        splitStrength: state.splitStrength,
        sheenStrength: state.sheenStrength,
        inkCapacity: state.inkCapacity,
        dryStrength: state.dryStrength,
        splatterStrength: state.splatterStrength,
        smoothLevel: state.smoothLevel,
        tiltSens: state.tiltSens,
        twistSens: state.twistSens,
        entryStyle: state.entryStyle,
        curvePreset: state.curvePreset,
        pressureCurve: Array.isArray(state.pressureCurve)
          ? state.pressureCurve.map(pt => ({ x: Number(pt.x), y: Number(pt.y) }))
          : undefined,
        sealText: state.sealText,
        sealShape: state.sealShape,
        sealStyle: state.sealStyle,
        sealSize: state.sealSize,
        sealChip: state.sealChip,
        showBrush3D: !!state.showBrush3D
      };
      localStorage.setItem(SESSION_PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  };
  const scheduleSessionPrefsSave = () => {
    if (sessionPrefsTimer) clearTimeout(sessionPrefsTimer);
    sessionPrefsTimer = setTimeout(saveSessionPrefsNow, 220);
  };
  const loadSessionPrefs = () => {
    // 共有URLハッシュ（#brush=）が開かれている場合は URL 側の設定を優先
    if (location.hash && location.hash.startsWith('#brush=')) return;
    try {
      const raw = localStorage.getItem(SESSION_PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return;
      if (Number.isFinite(p.brushSize)) {
        state.brushSize = clamp(p.brushSize, 1, 500);
        if (el.brushSize) el.brushSize.value = String(clamp(state.brushSize, 6, 240));
      }
      if (Number.isFinite(p.inkDensity)) {
        state.inkDensity = clamp(p.inkDensity, 0.01, 1);
        if (el.inkDensity) el.inkDensity.value = String(clamp(Math.round(state.inkDensity * 100), 20, 100));
        if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(state.inkDensity * 100) + '%';
      }
      if (Number.isFinite(p.waterAmount)) {
        state.waterAmount = clamp(p.waterAmount, 0, 3.0);
        if (el.waterAmount) el.waterAmount.value = String(clamp(Math.round(state.waterAmount * 100), 0, 100));
        if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(state.waterAmount * 100) + '%';
      }
      if (typeof p.infiniteInk === 'boolean') {
        state.infiniteInk = p.infiniteInk;
        if (el.infiniteInk) el.infiniteInk.checked = state.infiniteInk;
      }
      if (typeof p.metallic === 'boolean') {
        state.metallic = p.metallic;
        if (el.metallicToggle) el.metallicToggle.checked = state.metallic;
        if (el.inkFoilBadge) el.inkFoilBadge.hidden = !state.metallic;
      }
      if (Number.isFinite(p.hairSoftness)) {
        state.hairSoftness = clamp(p.hairSoftness, 0, 1);
        if (el.hairSlider) el.hairSlider.value = String(Math.round(state.hairSoftness * 100));
      }
      if (Number.isFinite(p.tipLengthRatio)) {
        state.tipLengthRatio = clamp(p.tipLengthRatio, 0, 1);
        state.tipLength = p.tipLength || (state.tipLengthRatio < 0.34 ? 'short' : state.tipLengthRatio < 0.67 ? 'medium' : 'long');
        if (el.tipSlider) el.tipSlider.value = String(Math.round(state.tipLengthRatio * 100));
      }
      if (Number.isFinite(p.splitStrength)) {
        state.splitStrength = clamp(p.splitStrength, 0, 1);
        if (el.splitSlider) el.splitSlider.value = String(Math.round(state.splitStrength * 100));
        if (el.splitStrengthVal) el.splitStrengthVal.textContent = Math.round(state.splitStrength * 100) + '%';
      }
      if (Number.isFinite(p.sheenStrength)) {
        state.sheenStrength = clamp(p.sheenStrength, 0, 1);
        if (el.sheenSlider) el.sheenSlider.value = String(Math.round(state.sheenStrength * 100));
        if (el.sheenStrengthVal) el.sheenStrengthVal.textContent = Math.round(state.sheenStrength * 100) + '%';
        if (typeof window._syncSheenTip === 'function') window._syncSheenTip(Math.round(state.sheenStrength * 100));
      }
      if (Number.isFinite(p.inkCapacity)) {
        state.inkCapacity = clamp(p.inkCapacity, 0.2, 3);
        if (el.inkCap) el.inkCap.value = String(Math.round(state.inkCapacity * 100));
        if (el.inkCapVal) el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
      }
      if (Number.isFinite(p.dryStrength)) {
        state.dryStrength = clamp(p.dryStrength, 0, 1);
        if (el.dryStrength) el.dryStrength.value = String(Math.round(state.dryStrength * 100));
        if (el.dryStrengthVal) el.dryStrengthVal.textContent = Math.round(state.dryStrength * 100) + '%';
      }
      if (Number.isFinite(p.splatterStrength)) {
        state.splatterStrength = clamp(p.splatterStrength, 0, 1);
        if (el.splatterStrength) el.splatterStrength.value = String(Math.round(state.splatterStrength * 100));
        if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = Math.round(state.splatterStrength * 100) + '%';
      }
      if (Number.isFinite(p.smoothLevel)) state.smoothLevel = clamp(p.smoothLevel, 0, 1);
      if (Number.isFinite(p.tiltSens)) state.tiltSens = clamp(p.tiltSens, 0, 2);
      if (Number.isFinite(p.twistSens)) state.twistSens = clamp(p.twistSens, 0, 2);
      if (typeof p.entryStyle === 'string') state.entryStyle = p.entryStyle;
      if (typeof p.curvePreset === 'string') state.curvePreset = p.curvePreset;
      if (Array.isArray(p.pressureCurve) && p.pressureCurve.length >= 2) {
        state.pressureCurve = p.pressureCurve
          .filter(pt => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y))
          .map(pt => ({ x: clamp(pt.x, 0, 1), y: clamp(pt.y, 0, 1) }));
      }
      if (typeof p.sealText === 'string') { state.sealText = p.sealText.slice(0, 4); if (el.sealText) el.sealText.value = state.sealText; }
      if (p.sealShape === 'square' || p.sealShape === 'circle') { state.sealShape = p.sealShape; if (el.sealShape) el.sealShape.value = state.sealShape; }
      if (p.sealStyle === 'hakubun' || p.sealStyle === 'shubun') { state.sealStyle = p.sealStyle; if (el.sealStyle) el.sealStyle.value = state.sealStyle; }
      if (Number.isFinite(p.sealSize)) {
        state.sealSize = clamp(Math.round(p.sealSize), 36, 240);
        if (el.sealSize) el.sealSize.value = String(state.sealSize);
        if (el.sealSizeVal) el.sealSizeVal.textContent = state.sealSize + 'px';
      }
      if (Number.isFinite(p.sealChip)) {
        state.sealChip = clamp(p.sealChip, 0, 1);
        if (el.sealChip) el.sealChip.value = String(Math.round(state.sealChip * 100));
        if (el.sealChipVal) el.sealChipVal.textContent = Math.round(state.sealChip * 100) + '%';
      }
      if (typeof p.showBrush3D === 'boolean') state.showBrush3D = p.showBrush3D;

      updateBrushSizeDot();
      updateInkUI();
      drawPressureCurve();
      renderBrush3D();
      bus.emit('prefs:restored');
    } catch (_) {}
  };
  bus.on('brush:changed', scheduleSessionPrefsSave);
  window.addEventListener('pointerup', scheduleSessionPrefsSave);
  window.addEventListener('change', scheduleSessionPrefsSave);
  window.addEventListener('input', scheduleSessionPrefsSave);
  window.addEventListener('beforeunload', saveSessionPrefsNow);
  setTimeout(loadSessionPrefs, 60);

  // Paper bleed (absorbency) slider & quick chips
  const paperBleedSliderEl = el.paperBleedSlider;
  if (paperBleedSliderEl) {
    paperBleedSliderEl.oninput = () => {
      state.paperBleed = clamp(parseFloat(paperBleedSliderEl.value) || 0, 0, 3);
      syncPaperBleedUI();
      scheduleAutosave();
    };
  }
  syncPaperBleedUI();

  // Two-click inline arming for New Blank Canvas (no blocked confirm() dialog)
  var newDocArmed = false;
  var newDocArmTimer = null;
  var btnNewDocEl = el.btnNewDoc;
  function disarmNewDoc() {
    newDocArmed = false;
    if (newDocArmTimer) { clearTimeout(newDocArmTimer); newDocArmTimer = null; }
    if (btnNewDocEl) {
      btnNewDocEl.classList.remove('armed');
    }
  }
  if (btnNewDocEl) {
    btnNewDocEl.onclick = async () => {
      if (!newDocArmed) {
        newDocArmed = true;
        btnNewDocEl.classList.add('armed');
        showToast(t('btnNewDocConfirm') || 'もう一度押すとキャンバス全体を削除して新規作成します', 2800);
        if (newDocArmTimer) clearTimeout(newDocArmTimer);
        newDocArmTimer = setTimeout(disarmNewDoc, 3500);
        return;
      }
      disarmNewDoc();
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      setActiveProject(null);
      pushHistory(true);
      stopAllWetDiffusion();
      const prevLayer = getActiveLayer();
      const prevPaletteIdx = (prevLayer && !prevLayer.isSeal && Number.isFinite(prevLayer.paletteIdx)) ? prevLayer.paletteIdx : 0;
      const prevPaletteColor = (prevLayer && !prevLayer.isSeal && prevLayer.paletteColor) ? prevLayer.paletteColor : null;
      const freshLayer = createLayer('墨層 1');
      freshLayer.paletteIdx = prevPaletteIdx;
      freshLayer.paletteColor = prevPaletteColor;
      state.layers = [freshLayer];
      state.activeLayerId = freshLayer.id;
      state.newLayerArmed = true;
      state.customBg = null;
      updateHistoryUI();
      renderPaper();
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      showToast(`${t('toastNewDocDone')}（Ctrl+Zで戻せます）`, 3200);
    };
  }

  // Canvas zoom & pan controls (GPU transform, cursor/pinch anchored, Space/middle drag, 2-finger touch, wheel pan)
  const zoomStep = (dir) => {
    const z = state.zoom;
    const factor = dir > 0 ? 1.25 : 1 / 1.25;
    zoomTo(z * factor, null, null, true);
  };
  const btnZoomInEl = el.btnZoomIn;
  const btnZoomOutEl = el.btnZoomOut;
  const btnZoomResetEl = el.btnZoomReset;
  if (btnZoomInEl) btnZoomInEl.onclick = () => zoomStep(1);
  if (btnZoomOutEl) btnZoomOutEl.onclick = () => zoomStep(-1);
  if (btnZoomResetEl) btnZoomResetEl.onclick = () => resetView();

  const normalizeWheelDelta = (e, val) => {
    if (e.deltaMode === 1) return val * 16;
    if (e.deltaMode === 2) return val * window.innerHeight;
    return val;
  };

  if (el.stage) {
    // Wheel / trackpad pinch zoom & 2-finger scroll pan
    el.stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const dy = normalizeWheelDelta(e, e.deltaY);
      const dx = normalizeWheelDelta(e, e.deltaX);
      if (e.ctrlKey || e.metaKey) {
        // Smooth exponential zoom anchored at cursor (works for both mouse notches and trackpad pinch)
        const clampedDy = clamp(dy, -220, 220);
        const factor = Math.exp(-clampedDy * 0.0045);
        zoomTo(state.zoom * factor, e.clientX, e.clientY, false);
      } else {
        // Natural pan (Shift+wheel scrolls horizontally when deltaX is 0)
        const moveX = (e.shiftKey && Math.abs(dx) < 0.01) ? dy : dx;
        const moveY = (e.shiftKey && Math.abs(dx) < 0.01) ? 0 : dy;
        state.panX -= moveX;
        state.panY -= moveY;
        applyViewTransform(false);
      }
    }, { passive: false });

    // Space+drag and middle-mouse drag panning + 2-finger touch pinch/pan (start-anchored for zero drift)
    let panPointerId = null;
    let panStartX = 0;
    let panStartY = 0;
    let panOriginX = 0;
    let panOriginY = 0;
    const activeTouches = new Map();
    let pinchStartDist = 0;
    let pinchStartMidX = 0;
    let pinchStartMidY = 0;
    let pinchStartZoom = 1.0;
    let pinchStartPanX = 0;
    let pinchStartPanY = 0;

    const getTouchPair = () => {
      const vals = Array.from(activeTouches.values());
      if (vals.length < 2) return null;
      return [vals[0], vals[1]];
    };

    const initPinchAnchor = () => {
      const pair = getTouchPair();
      if (!pair) return false;
      pinchStartDist = Math.max(12, Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y));
      pinchStartMidX = (pair[0].x + pair[1].x) * 0.5;
      pinchStartMidY = (pair[0].y + pair[1].y) * 0.5;
      pinchStartZoom = clamp(Number.isFinite(state.zoom) ? state.zoom : 1.0, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
      pinchStartPanX = state.panX;
      pinchStartPanY = state.panY;
      return true;
    };

    const startMousePan = (e) => {
      isPanning = true;
      panPointerId = e.pointerId;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panOriginX = state.panX;
      panOriginY = state.panY;
      el.stage.classList.add('panning');
      try { el.stage.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
      e.stopPropagation();
    };

    const endMousePan = (e) => {
      if (!isPanning || (e && e.pointerId !== panPointerId)) return;
      isPanning = false;
      panPointerId = null;
      el.stage.classList.remove('panning');
      try { if (e) el.stage.releasePointerCapture(e.pointerId); } catch (_) {}
      scheduleCrispRedraw();
    };

    el.stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        if (drawing && activePointerType === 'pen') {
          return;
        }
        if (e.isPrimary) {
          activeTouches.clear();
          isPinching = false;
          pinchStartDist = 0;
        }
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size >= 2) {
          cancelActiveStroke();
          isPinching = true;
          initPinchAnchor();
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (isPinching) {
        activeTouches.clear();
        isPinching = false;
        pinchStartDist = 0;
      }
      if (isPanning && e.pointerId !== panPointerId) {
        endMousePan();
      }
      if (e.button === 1 || (isSpaceDown && e.button === 0)) {
        startMousePan(e);
      }
    }, true);

    const onStagePointerMove = (e) => {
      if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (isPinching && activeTouches.size >= 2) {
          e.preventDefault();
          const pair = getTouchPair();
          if (pair && pinchStartDist >= 12) {
            const dist = Math.max(12, Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y));
            const midX = (pair[0].x + pair[1].x) * 0.5;
            const midY = (pair[0].y + pair[1].y) * 0.5;
            const newZ = clamp(pinchStartZoom * (dist / pinchStartDist), VIEW_ZOOM_MIN, VIEW_ZOOM_MAX);
            const rect = el.stage.getBoundingClientRect();
            const cx = rect.left + rect.width * 0.5;
            const cy = rect.top + rect.height * 0.5;
            // アンカー点（ピンチ開始時の中点）が現在の指の中点に追従するよう直接計算
            const startDx = pinchStartMidX - cx;
            const startDy = pinchStartMidY - cy;
            const ratio = newZ / pinchStartZoom;
            const curDx = midX - cx;
            const curDy = midY - cy;
            state.zoom = newZ;
            state.panX = curDx - (startDx - pinchStartPanX) * ratio;
            state.panY = curDy - (startDy - pinchStartPanY) * ratio;
            applyViewTransform(false);
          }
        }
        return;
      }
      if (isPanning && e.pointerId === panPointerId) {
        if (e.pointerType === 'mouse' && e.buttons === 0) {
          endMousePan(e);
          return;
        }
        e.preventDefault();
        state.panX = panOriginX + (e.clientX - panStartX);
        state.panY = panOriginY + (e.clientY - panStartY);
        applyViewTransform(false);
      }
    };

    const endTouch = (e) => {
      if (!e || e.pointerType !== 'touch') return;
      if (!activeTouches.has(e.pointerId)) return;
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2 && isPinching) {
        isPinching = false;
        pinchStartDist = 0;
        scheduleCrispRedraw();
      } else if (activeTouches.size >= 2 && isPinching) {
        initPinchAnchor();
      }
    };

    window.addEventListener('pointermove', onStagePointerMove, true);
    window.addEventListener('pointerup', (e) => {
      endTouch(e);
      endMousePan(e);
    }, true);
    window.addEventListener('pointercancel', (e) => {
      endTouch(e);
      endMousePan(e);
    }, true);
    const resetTouchAndStrokeState = () => {
      activeTouches.clear();
      isPinching = false;
      pinchStartDist = 0;
      if (drawing) finishStroke();
    };
    window.addEventListener('blur', resetTouchAndStrokeState);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) resetTouchAndStrokeState();
    });
    el.stage.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });
  }

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!isSpaceDown) {
        isSpaceDown = true;
        if (el.stage) el.stage.classList.add('pan-ready');
      }
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomStep(1); }
    else if (e.key === '-') { e.preventDefault(); zoomStep(-1); }
    else if (e.key === '0') { e.preventDefault(); resetView(); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      isSpaceDown = false;
      if (el.stage) el.stage.classList.remove('pan-ready');
    }
  });
  window.addEventListener('blur', () => {
    isSpaceDown = false;
    isPanning = false;
    isPinching = false;
    if (el.stage) {
      el.stage.classList.remove('pan-ready');
      el.stage.classList.remove('panning');
    }
  });

  // Keep zoom pill clear of right drawer
  const zoomPillEl = el.zoomPill;
  const syncZoomPillOffset = () => {
    if (!zoomPillEl || window.innerWidth <= 720) return;
    zoomPillEl.style.right = (el.drawer && el.drawer.classList.contains('open')) ? '278px' : '14px';
  };
  if (el.drawer && typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncZoomPillOffset).observe(el.drawer, { attributes: true, attributeFilter: ['class'] });
  }
  window.addEventListener('resize', syncZoomPillOffset);
  syncZoomPillOffset();

  // Boot
  const baseLayer = createLayer('墨層 1');
  state.layers.push(baseLayer);
  state.activeLayerId = baseLayer.id;
  renderPaper();
  initControls();
  drawPressureCurve();
  // 3段階筆圧キャリブレーション（軽い入り・普通の圧・強い押さえ）
  (function initPressureCalibrationUI() {
    const modal = el.pressureCalModal;
    const btnOpen = el.btnOpenPressureCal;
    const btnClose = el.btnCalClose;
    const btnRetry = el.btnCalRetry;
    const btnClear = el.btnCalClear;
    const btnApply = el.btnCalApply;
    const pad = el.calPadCanvas;
    const instEl = el.calInstruction;
    const stepEls = Array.from(document.querySelectorAll('[data-cal-step]'));
    if (!modal || !pad) return;

    const STROKES_PER_STEP = 3;
    const STEP_LABELS = ['1/3 軽く引く', '2/3 普通に引く', '3/3 強く引く'];
    let step = 0; // 0:軽, 1:普通, 2:強, 3:確認
    let strokeSamples = [[], [], []]; // 各ステップごとに配列（1本ぶんの生値配列）を3本蓄積
    let curStrokeRaw = [];
    let draftCal = null;
    let calDrawing = false;
    let lastPt = null;

    function mean(arr) {
      if (!arr.length) return 0;
      let sum = 0;
      for (let k = 0; k < arr.length; k++) sum += arr[k];
      return sum / arr.length;
    }
    function median(arr) {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) * 0.5;
    }
    function percentile(arr, q) {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      const pos = clamp(Math.floor((s.length - 1) * q), 0, s.length - 1);
      return s[pos];
    }
    function clearPad() {
      const rect = pad.getBoundingClientRect();
      const cw = Math.max(240, Math.round(rect.width || 520));
      const ch = Math.max(160, Math.round(rect.height || 220));
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      pad.width = Math.round(cw * dpr);
      pad.height = Math.round(ch * dpr);
      const ctx = pad.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(120, 110, 96, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, ch * 0.5);
      ctx.lineTo(cw - 14, ch * 0.5);
      ctx.stroke();
    }
    function renderStepUI() {
      stepEls.forEach((elS, idx) => {
        elS.classList.toggle('active', idx === step);
        elS.classList.toggle('done', idx < step);
      });
      if (instEl) {
        const dd = (typeof I18N !== 'undefined' && I18N[currentLang]) ? I18N[currentLang] : null;
        const lbls = dd ? [dd.calStepLight, dd.calStepMid, dd.calStepHeavy] : STEP_LABELS;
        if (step < 3) {
          const doneCount = strokeSamples[step].length;
          instEl.textContent = `${lbls[step] || STEP_LABELS[step]} (${doneCount}/${STROKES_PER_STEP})`;
        } else {
          instEl.textContent = (dd && dd.calStepDone) || '試し書きして確認';
        }
      }
      if (btnApply) btnApply.disabled = !draftCal;
    }
    function resetWizard() {
      step = 0;
      strokeSamples = [[], [], []];
      curStrokeRaw = [];
      draftCal = null;
      calDrawing = false;
      lastPt = null;
      clearPad();
      renderStepUI();
    }
    const tabBar = el.calTabBar;
    const tabP = el.calTabPressure;
    const tabT = el.calTabTilt;
    const paneP = el.calPanePressure;
    const paneT = el.calPaneTilt;
    function setCalTab(which) {
      const showTilt = which === 'tilt';
      if (tabP) tabP.classList.toggle('active', !showTilt);
      if (tabT) tabT.classList.toggle('active', showTilt);
      if (paneP) paneP.hidden = showTilt;
      if (paneT) paneT.hidden = !showTilt;
      if (!showTilt) requestAnimationFrame(clearPad);
    }
    if (tabP) tabP.onclick = () => setCalTab('pressure');
    if (tabT) tabT.onclick = () => setCalTab('tilt');
    function openModal() {
      modal.hidden = false;
      const hasP = hwCaps.pressure === true;
      const hasT = hwCaps.tilt === true;
      if (tabBar) tabBar.hidden = !(hasP && hasT);
      if (btnClear) btnClear.hidden = !state.pressureCal;
      resetWizard();
      setCalTab(hasP ? 'pressure' : 'tilt');
    }
    function closeModal() {
      modal.hidden = true;
      calDrawing = false;
      lastPt = null;
    }

    pad.onpointerdown = (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      calDrawing = true;
      curStrokeRaw = [];
      const r = pad.getBoundingClientRect();
      lastPt = { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    pad.onpointermove = (e) => {
      if (!calDrawing) return;
      const r = pad.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const raw = typeof e.pressure === 'number' ? clamp(e.pressure, 0, 1) : 0.5;
      if (step < 3 && raw > 0) curStrokeRaw.push(raw);

      let eff = raw;
      if (step === 3 && draftCal) {
        const span = Math.max(0.08, draftCal.pMax - draftCal.pMin);
        const t = clamp((raw - draftCal.pMin) / span, 0, 1);
        const midNorm = clamp((draftCal.pMid - draftCal.pMin) / span, 0.12, 0.88);
        const gamma = clamp(Math.log(0.5) / Math.log(midNorm), 0.35, 2.8);
        eff = Math.pow(t, gamma);
      }
      if (lastPt) {
        const ctx = pad.getContext('2d');
        ctx.strokeStyle = step === 3 ? '#1F1D1B' : 'rgba(87, 79, 70, 0.72)';
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, 2 + eff * 24);
        ctx.beginPath();
        ctx.moveTo(lastPt.x, lastPt.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      lastPt = { x, y };
    };
    function endCalStroke() {
      if (!calDrawing) return;
      calDrawing = false;
      lastPt = null;
      if (step < 3 && curStrokeRaw.length >= 4) {
        strokeSamples[step].push(curStrokeRaw);
        if (strokeSamples[step].length >= STROKES_PER_STEP) {
          step += 1;
          clearPad();
          if (step === 3) {
            // 各ステップ3本ぶんの代表値の平均を採用（外れ値を抑えて安定化）
            const pMin = mean(strokeSamples[0].map((a) => percentile(a, 0.25)));
            const pMid = mean(strokeSamples[1].map((a) => median(a)));
            const pMax = mean(strokeSamples[2].map((a) => percentile(a, 0.85)));
            draftCal = sanitizePressureCal({ pMin, pMid, pMax });
            if (!draftCal) {
              showToast('差が小さすぎます。強弱を変えてやり直してください');
              resetWizard();
              return;
            }
          }
        }
        renderStepUI();
      }
      curStrokeRaw = [];
    }
    pad.onpointerup = endCalStroke;
    pad.onpointercancel = endCalStroke;

    if (btnOpen) btnOpen.onclick = openModal;
    if (btnClose) btnClose.onclick = closeModal;
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
    if (btnRetry) btnRetry.onclick = resetWizard;
    if (btnApply) btnApply.onclick = () => {
      if (!draftCal) return;
      state.pressureCal = draftCal;
      savePressureCal();
      applyCalibrationToCurve(draftCal);
      updateHardwareAdaptiveUI();
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      closeModal();
      showToast('筆圧キャリブレーションを筆圧曲線へ反映しました');
    };
    const clearCal = () => {
      state.pressureCal = null;
      savePressureCal();
      drawPressureCurve();
      renderBrush3D();
      updateHardwareAdaptiveUI();
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
      if (!modal.hidden) closeModal();
      showToast('筆圧キャリブレーションを解除しました');
    };
    if (btnClear) btnClear.onclick = clearCal;
  })();
  loadPressureCal();
  if (state.pressureCal) applyCalibrationToCurve(state.pressureCal);
  detectInitialHardwareHints();
  updateHardwareAdaptiveUI();
  (function attachHardwarePreDetect() {
    const probe = (e) => {
      let changed = false;
      const pt = e.pointerType || '';
      if (pt) hwCaps.pointerType = pt;
      if (pt === 'pen') {
        if (hwCaps.pressure !== true) {
          const pVal = typeof e.pressure === 'number' ? e.pressure : 0;
          if (pVal > 0 && Math.abs(pVal - 0.5) > 0.015) {
            hwCaps.pressure = true;
            changed = true;
          }
        }
        const tx = typeof e.tiltX === 'number' ? e.tiltX : 0;
        const ty = typeof e.tiltY === 'number' ? e.tiltY : 0;
        if ((Math.abs(tx) > 0.5 || Math.abs(ty) > 0.5) && hwCaps.tilt !== true) {
          hwCaps.tilt = true;
          changed = true;
        }
      } else if (hwCaps.pressure === null) {
        hwCaps.pressure = false;
        if (hwCaps.tilt === null) hwCaps.tilt = false;
        changed = true;
      }
      if (changed) updateHardwareAdaptiveUI();
    };
    window.addEventListener('pointermove', probe, { passive: true });
    window.addEventListener('pointerdown', probe, { passive: true });
  })();
  if (el.pressureCurveCanvas && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => drawPressureCurve()).observe(el.pressureCurveCanvas);
  } else {
    window.addEventListener('resize', () => drawPressureCurve());
  }
  // URLハッシュ（#brush=...）で筆設定のみをサーバーレス共有
  (function initBrushUrlShare() {
    const btnShareBrush = el.btnShareBrushUrl;
    const r2 = (v) => Math.round(Number(v) * 100) / 100;
    const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

    function resolveCurrentBrushName() {
      if (activeCustomBrushId) {
        const hit = loadCustomBrushes().find(x => x.id === activeCustomBrushId);
        if (hit && hit.name) return hit.name.slice(0, 20);
      }
      const rackBtn = document.querySelector('.brush-rack-btn.active');
      if (rackBtn && rackBtn.textContent && rackBtn.textContent.trim()) {
        return rackBtn.textContent.trim().slice(0, 20);
      }
      return '';
    }

    function buildBrushSharePayload(overrideData, overrideName) {
      if (overrideData && typeof overrideData === 'object') {
        const pc = Array.isArray(overrideData.pressureCurve)
          ? overrideData.pressureCurve.map((pt) => [r3(pt.x), r3(pt.y)])
          : undefined;
        const p = {
          bs: Math.round(Number.isFinite(overrideData.size) ? overrideData.size : state.brushSize),
          id: r2(Number.isFinite(overrideData.density) ? overrideData.density : state.inkDensity),
          wa: r2(Number.isFinite(overrideData.water) ? overrideData.water : state.waterAmount),
          hs: r2(Number.isFinite(overrideData.hair) ? overrideData.hair : state.hairSoftness),
          tl: r2(Number.isFinite(overrideData.tip) ? overrideData.tip : state.tipLengthRatio),
          sp: r2(Number.isFinite(overrideData.split) ? overrideData.split : state.splitStrength),
          sh: r2(Number.isFinite(overrideData.sheen) ? overrideData.sheen : state.sheenStrength),
          mt: overrideData.metallic ? 1 : 0,
          ic: r2(Number.isFinite(overrideData.inkCapacity) ? overrideData.inkCapacity : state.inkCapacity),
          dr: r2(Number.isFinite(overrideData.dryStrength) ? overrideData.dryStrength : state.dryStrength),
          sl: r2(Number.isFinite(overrideData.splatterStrength) ? overrideData.splatterStrength : state.splatterStrength),
          sm: r2(state.smoothLevel),
          ts: r2(state.tiltSens),
          tw: r2(state.twistSens),
          es: typeof overrideData.entryStyle === 'string' ? overrideData.entryStyle : 'auto',
          inf: overrideData.infiniteInk ? 1 : 0,
          cp: typeof overrideData.curvePreset === 'string' ? overrideData.curvePreset : 'jianhao',
          pc
        };
        if (overrideName && String(overrideName).trim()) {
          p.n = String(overrideName).trim().slice(0, 20);
        }
        return p;
      }
      const pts = (typeof ensureSplineCurve === 'function') ? ensureSplineCurve() : state.pressureCurve;
      const p = {
        bs: Math.round(state.brushSize),
        id: r2(state.inkDensity),
        wa: r2(state.waterAmount),
        hs: r2(state.hairSoftness),
        tl: r2(state.tipLengthRatio),
        sp: r2(state.splitStrength),
        sh: r2(state.sheenStrength),
        mt: state.metallic ? 1 : 0,
        ic: r2(state.inkCapacity),
        dr: r2(state.dryStrength),
        sl: r2(state.splatterStrength),
        sm: r2(state.smoothLevel),
        ts: r2(state.tiltSens),
        tw: r2(state.twistSens),
        es: typeof state.entryStyle === 'string' ? state.entryStyle : 'auto',
        inf: state.infiniteInk ? 1 : 0,
        cp: typeof state.curvePreset === 'string' ? state.curvePreset : 'jianhao',
        pc: Array.isArray(pts) ? pts.map((pt) => [r3(pt.x), r3(pt.y)]) : undefined
      };
      const curName = resolveCurrentBrushName();
      if (curName) p.n = curName;
      return p;
    }

    function applyBrushSharePayload(d) {
      if (!d || typeof d !== 'object') return false;
      if (Number.isFinite(d.bs)) state.brushSize = clamp(d.bs, 1, 500);
      if (Number.isFinite(d.id)) state.inkDensity = clamp(d.id, 0.01, 1.0);
      if (Number.isFinite(d.wa)) state.waterAmount = clamp(d.wa, 0, 3.0);
      if (Number.isFinite(d.hs)) state.hairSoftness = clamp(d.hs, 0, 1);
      if (Number.isFinite(d.tl)) state.tipLengthRatio = clamp(d.tl, 0, 1);
      if (Number.isFinite(d.sp)) state.splitStrength = clamp(d.sp, 0, 1);
      if (Number.isFinite(d.sh)) state.sheenStrength = clamp(d.sh, 0, 1);
      if (d.mt === 0 || d.mt === 1 || typeof d.mt === 'boolean') state.metallic = Boolean(d.mt);
      if (Number.isFinite(d.ic)) state.inkCapacity = clamp(d.ic, 0.3, 2.5);
      if (Number.isFinite(d.dr)) state.dryStrength = clamp(d.dr, 0, 1);
      if (Number.isFinite(d.sl)) state.splatterStrength = clamp(d.sl, 0, 1);
      if (Number.isFinite(d.sm)) state.smoothLevel = clamp(d.sm, 0, 1);
      if (Number.isFinite(d.ts)) state.tiltSens = clamp(d.ts, 0, 1);
      if (Number.isFinite(d.tw)) state.twistSens = clamp(d.tw, 0, 1);
      if (typeof d.es === 'string') state.entryStyle = d.es;
      if (d.inf === 0 || d.inf === 1 || typeof d.inf === 'boolean') state.infiniteInk = Boolean(d.inf);
      if (typeof d.cp === 'string') state.curvePreset = d.cp;
      if (Array.isArray(d.pc) && d.pc.length >= 2 && d.pc.length <= 9) {
        const parsed = d.pc
          .filter((pair) => Array.isArray(pair) && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
          .map((pair) => ({ x: clamp(pair[0], 0, 1), y: clamp(pair[1], 0, 1) }));
        if (parsed.length >= 2) state.pressureCurve = parsed;
      }

      if (el.brushSize) el.brushSize.value = String(clamp(state.brushSize, 6, 240));
      if (typeof updateBrushSizeDot === 'function') updateBrushSizeDot();
      if (el.inkDensity) el.inkDensity.value = String(clamp(Math.round(state.inkDensity * 100), 20, 100));
      if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(state.inkDensity * 100) + '%';
      if (el.waterAmount) el.waterAmount.value = String(clamp(Math.round(state.waterAmount * 100), 0, 100));
      if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(state.waterAmount * 100) + '%';
      if (el.splitSlider) el.splitSlider.value = String(Math.round(state.splitStrength * 100));
      if (el.splitStrengthVal) el.splitStrengthVal.textContent = Math.round(state.splitStrength * 100) + '%';
      if (el.sheenSlider) el.sheenSlider.value = String(Math.round(state.sheenStrength * 100));
      if (el.sheenStrengthVal) el.sheenStrengthVal.textContent = Math.round(state.sheenStrength * 100) + '%';
      if (typeof window._syncSheenTip === 'function') window._syncSheenTip(Math.round(state.sheenStrength * 100));
      if (el.metallicToggle) el.metallicToggle.checked = !!state.metallic;
      if (el.inkFoilBadge) el.inkFoilBadge.hidden = !state.metallic;
      if (el.hairSlider) el.hairSlider.value = String(Math.round(state.hairSoftness * 100));
      if (el.hairSoftnessVal) el.hairSoftnessVal.textContent = Math.round(state.hairSoftness * 100) + '%';
      if (el.tipSlider) el.tipSlider.value = String(Math.round(state.tipLengthRatio * 100));
      if (el.tipLengthVal) el.tipLengthVal.textContent = Math.round(state.tipLengthRatio * 100) + '%';
      if (el.inkCap) el.inkCap.value = String(Math.round(state.inkCapacity * 100));
      if (el.inkCapVal) el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
      if (el.dryStrength) el.dryStrength.value = String(Math.round(state.dryStrength * 100));
      if (el.dryStrengthVal) el.dryStrengthVal.textContent = Math.round(state.dryStrength * 100) + '%';
      if (el.splatterStrength) el.splatterStrength.value = String(Math.round(state.splatterStrength * 100));
      if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = Math.round(state.splatterStrength * 100) + '%';
      if (el.smoothLevel) el.smoothLevel.value = String(Math.round(state.smoothLevel * 100));
      if (el.smoothLevelVal) el.smoothLevelVal.textContent = Math.round(state.smoothLevel * 100) + '%';
      if (el.tiltSens) el.tiltSens.value = String(Math.round(state.tiltSens * 100));
      if (el.tiltSensVal) el.tiltSensVal.textContent = Math.round(state.tiltSens * 100) + '%';
      if (el.twistSens) el.twistSens.value = String(Math.round(state.twistSens * 100));
      if (el.twistSensVal) el.twistSensVal.textContent = Math.round(state.twistSens * 100) + '%';

      document.querySelectorAll('.ink-shade-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(parseFloat(b.dataset.density) - state.inkDensity) < 0.005);
      });
      document.querySelectorAll('.water-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(parseFloat(b.dataset.water) - state.waterAmount) < 0.005);
      });
      document.querySelectorAll('[data-curve]').forEach(btn => {
        const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
        btn.classList.toggle('active', state.curvePreset !== 'custom' && Math.abs(state.hairSoftness - target) <= 0.08);
      });
      document.querySelectorAll('.brush-rack-btn').forEach(b => b.classList.remove('active'));
      if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
      if (typeof drawPressureCurve === 'function') drawPressureCurve();
      if (typeof renderBrush3D === 'function') renderBrush3D();
      bus.emit('brush:changed');
      return true;
    }

    function buildPaletteSharePayload() {
      return {
        c: COLORS.map(c => c.hex),
        n: COLORS.map(c => c.name || ''),
        a: Number.isFinite(state.activePaletteIdx) ? state.activePaletteIdx : 0
      };
    }

    function applyPaletteSharePayload(d) {
      if (!d || typeof d !== 'object' || !Array.isArray(d.c)) return false;
      let applied = false;
      d.c.forEach((hex, idx) => {
        if (idx >= COLORS.length || typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return;
        if (Array.isArray(d.n) && typeof d.n[idx] === 'string' && d.n[idx].trim()) {
          COLORS[idx].name = d.n[idx].trim().slice(0, 24);
        }
        applyPaletteSlotColor(idx, hex);
        applied = true;
      });
      if (applied && Number.isFinite(d.a)) {
        selectPaletteSlot(clamp(Math.round(d.a), 0, COLORS.length - 1), false);
      }
      return applied;
    }

    async function writeHashAndCopy(hash, toastOk) {
      try { history.replaceState(null, '', hash); } catch (_) { location.hash = hash; }
      const url = location.href.split('#')[0] + hash;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(url);
        } else {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        showToast(toastOk);
      } catch (_) {
        showToast('URLを更新しました（アドレスバーからコピーしてください）');
      }
    }

    const copyBrushShareUrl = () => {
      const payload = buildBrushSharePayload();
      const label = payload.n ? `「${payload.n}」の` : '筆の';
      return writeHashAndCopy(
        encodeBrushHash(payload),
        `${label}共有リンクをコピーしました`
      );
    };
    copyCustomBrushShareUrl = (item) => {
      if (!item || !item.data) return;
      const payload = buildBrushSharePayload(item.data, item.name);
      return writeHashAndCopy(
        encodeBrushHash(payload),
        `「${item.name}」の共有リンクをコピーしました`
      );
    };
    const copyPaletteShareUrl = () => writeHashAndCopy(
      encodePaletteHash(buildPaletteSharePayload()),
      'パレットの共有リンクをコピーしました'
    );

    if (btnShareBrush) btnShareBrush.onclick = copyBrushShareUrl;
    const btnSharePalette = el.btnSharePaletteUrl;
    if (btnSharePalette) btnSharePalette.onclick = copyPaletteShareUrl;

    const showSharedBrushSaveBar = (sharedName) => {
      const bar = document.getElementById('sharedBrushToast');
      const msgEl = document.getElementById('sharedBrushToastMsg');
      const btnSave = document.getElementById('btnSharedBrushSave');
      const btnDismiss = document.getElementById('btnSharedBrushDismiss');
      if (!bar || !btnSave) {
        showToast(sharedName ? `共有筆「${sharedName}」を読み込みました` : '共有された筆設定を読み込みました');
        return;
      }
      const displayName = sharedName ? `「${sharedName}」` : '共有された筆';
      if (msgEl) msgEl.textContent = `${displayName}を読み込みました`;
      bar.classList.add('show');
      const closeBar = () => bar.classList.remove('show');
      if (btnDismiss) btnDismiss.onclick = closeBar;
      btnSave.onclick = () => {
        const list = loadCustomBrushes();
        const name = (sharedName && sharedName.trim()) ? sharedName.trim().slice(0, 20) : `共有筆 ${list.length + 1}`;
        const data = captureCurrentBrushPreset();
        const sig = `${name}|${JSON.stringify(data)}`;
        const existing = list.find(it => `${it.name}|${JSON.stringify(it.data)}` === sig);
        if (existing) {
          activeCustomBrushId = existing.id;
          renderCustomBrushList();
          showToast(`「${existing.name}」はすでにマイ筆にあります`);
        } else {
          const entry = { id: 'cb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name, data };
          list.push(entry);
          saveCustomBrushes(list);
          activeCustomBrushId = entry.id;
          renderCustomBrushList();
          showToast(`マイ筆に「${name}」を追加しました`);
        }
        closeBar();
      };
    };

    // 起動時に共有ハッシュ（#brush=... または #palette=...）があれば自動復元
    if (location.hash && location.hash.startsWith('#brush=')) {
      try {
        const parsed = decodeBrushHash(location.hash);
        if (parsed && applyBrushSharePayload(parsed)) {
          const sharedName = (typeof parsed.n === 'string' && parsed.n.trim()) ? parsed.n.trim().slice(0, 20) : '';
          showSharedBrushSaveBar(sharedName);
        }
      } catch (_) {}
    } else if (location.hash && location.hash.startsWith('#palette=')) {
      try {
        const parsed = decodePaletteHash(location.hash);
        if (parsed && applyPaletteSharePayload(parsed)) {
          showToast('共有されたパレットを読み込みました');
        }
      } catch (_) {}
    }
  })();
  updateInkUI();
  updateHistoryUI();
  renderLayerList();
  fitCanvas();
  renderBrush3D();
  compositeDisplay(false);

  // Service Worker 登録＆更新通知トースト（再読み込み前に自動保存をフラッシュ）
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    const updateToast = document.getElementById('updateToast');
    const btnUpdateReload = document.getElementById('btnUpdateReload');
    const btnUpdateDismiss = document.getElementById('btnUpdateDismiss');
    let waitingWorker = null;
    let reloadingForSw = false;

    const showUpdateToast = (worker) => {
      if (!worker) return;
      waitingWorker = worker;
      if (updateToast) updateToast.classList.add('show');
    };

    if (btnUpdateDismiss) {
      btnUpdateDismiss.onclick = () => {
        if (updateToast) updateToast.classList.remove('show');
      };
    }

    if (btnUpdateReload) {
      btnUpdateReload.onclick = async () => {
        btnUpdateReload.disabled = true;
        try {
          if (typeof flushPendingSvgTraces === 'function') flushPendingSvgTraces();
          await saveWorkspaceNow();
        } catch (_) {}
        if (waitingWorker) {
          reloadingForSw = true;
          waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        } else {
          location.reload();
        }
      };
    }

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadingForSw) {
        reloadingForSw = false;
        location.reload();
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) {
            showUpdateToast(reg.waiting);
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                showUpdateToast(installing);
              }
            });
          });
          // 起動時・タブ復帰時に更新チェック
          reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') reg.update().catch(() => {});
          });
        })
        .catch(() => {});
    });
  }

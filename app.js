/* 墨跡（Bokuseki）描画エンジン
 * 構成: 1.状態・オフスクリーンバッファ → 2.用紙/合成キャッシュ → 3.筆圧スプライン/キャリブレーション
 *       4.毛筆スタンプ/滲み/かすれ → 5.純粋関数:擬似筆圧(stepPseudoPressure) → 6.入力/rAF描画
 *       7.ペン補正モーダル → 8.URL共有コーデック → 9.多言語(i18n.js連携)
 */
(function () {
  'use strict';

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAngle = (a, b, t) => {
    const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    return a + diff * t;
  };
  const hexLuminance = (hex) => {
    const h = (hex || '#000000').replace('#', '');
    const v = h.length === 3
      ? [h[0] + h[0], h[1] + h[1], h[2] + h[2]]
      : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
    const [r, g, b] = v.map(x => parseInt(x, 16) / 255 || 0);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  // Global error guard
  window.addEventListener('error', (e) => {
    const b = document.getElementById('errorBanner');
    if (b) {
      b.textContent = 'エラー: ' + (e.message || '描画の初期化に失敗しました');
      b.style.display = 'block';
    }
  });

  class OneEuroFilter {
    constructor(minCutoff = 1.6, beta = 0.02, dCutoff = 1.0) {
      this.minCutoff = minCutoff;
      this.beta = beta;
      this.dCutoff = dCutoff;
      this.xPrev = null;
      this.dxPrev = 0;
      this.tPrev = null;
    }
    reset() {
      this.xPrev = null;
      this.dxPrev = 0;
      this.tPrev = null;
    }
    alpha(cutoff, dt) {
      const r = 2 * Math.PI * cutoff * dt;
      return r / (r + 1);
    }
    filter(x, tSec) {
      if (this.xPrev === null || this.tPrev === null) {
        this.xPrev = x;
        this.tPrev = tSec;
        return x;
      }
      const dt = clamp(tSec - this.tPrev, 0.001, 0.1);
      const dx = (x - this.xPrev) / dt;
      const edx = this.dxPrev + this.alpha(this.dCutoff, dt) * (dx - this.dxPrev);
      const cutoff = this.minCutoff + this.beta * Math.abs(edx);
      const ex = this.xPrev + this.alpha(cutoff, dt) * (x - this.xPrev);
      this.xPrev = ex;
      this.dxPrev = edx;
      this.tPrev = tSec;
      return ex;
    }
  }

  const PRESETS = {
    large:  { size: 68, cap: 1.4, dry: 0.55 },
    medium: { size: 38, cap: 1.0, dry: 0.65 },
    small:  { size: 18, cap: 1.15, dry: 0.45 },
    dry:    { size: 46, cap: 0.42, dry: 0.92 }
  };

  const DEFAULT_COLORS = [
    { name: '油煙', hex: '#141210' },
    { name: '青墨', hex: '#1D2C3A' },
    { name: '朱墨', hex: '#C63B2D' },
    { name: '黄土', hex: '#C9953B' },
    { name: '藍',   hex: '#21466E' },
    { name: '緑青', hex: '#2D6E59' },
    { name: '代赭', hex: '#8A452C' },
    { name: '胡粉', hex: '#F4EFE4' }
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
    brushSize: 38,
    inkDensity: 1.0,
    color: '#0D0C0B',
    entryStyle: 'auto',
    inkCapacity: 1.0,
    infiniteInk: false,
    waterAmount: 0.45,
    showBrush3D: true,
    dryStrength: 0.65,
    splatterStrength: 0.55,
    smoothLevel: 0.58,
    tiltSens: 0.70,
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
    activePaletteIdx: 0,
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
  const strokeMaskCanvas = document.createElement('canvas');
  const strokeMaskCtx = strokeMaskCanvas.getContext('2d');
  const strokeCrossCanvas = document.createElement('canvas');
  const strokeCrossCtx = strokeCrossCanvas.getContext('2d');
  const baseCompCanvas = document.createElement('canvas');
  const baseCompCtx = baseCompCanvas.getContext('2d');
  let baseCompDirty = true;
  let strokeHasCross = false;
  const wetPatchCanvas = document.createElement('canvas');
  const wetPatchCtx = wetPatchCanvas.getContext('2d');

  const el = {
    stage: document.getElementById('stage'),
    frame: document.getElementById('canvasFrame'),
    displayCanvas: document.getElementById('displayCanvas'),
    btnOrient: document.getElementById('btnOrient'),
    orientRect: document.getElementById('orientRect'),
    btnUndo: document.getElementById('btnUndo'),
    btnRedo: document.getElementById('btnRedo'),
    btnClear: document.getElementById('btnClear'),
    btnSettings: document.getElementById('btnSettings'),
    btnExport: document.getElementById('btnExport'),
    exportPopover: document.getElementById('exportPopover'),
    btnExportPNG: document.getElementById('btnExportPNG'),
    btnExportSVG: document.getElementById('btnExportSVG'),
    btnExportSplitSVG: document.getElementById('btnExportSplitSVG'),
    drawer: document.getElementById('drawer'),
    tabSettings: document.getElementById('tabSettings'),
    drawerLayers: document.getElementById('drawerLayers'),
    drawerSettings: document.getElementById('drawerSettings'),
    btnAddLayer: document.getElementById('btnAddLayer'),
    btnDupLayer: document.getElementById('btnDupLayer'),
    btnMergeLayer: document.getElementById('btnMergeLayer'),
    btnDelLayer: document.getElementById('btnDelLayer'),
    layerList: document.getElementById('layerList'),
    layerOpacity: document.getElementById('layerOpacity'),
    layerOpacityVal: document.getElementById('layerOpacityVal'),
    layerBlend: document.getElementById('layerBlend'),
    toolBrush: document.getElementById('toolBrush'),
    toolEraser: document.getElementById('toolEraser'),
    toolWaterBrush: document.getElementById('toolWaterBrush'),
    colorDot: document.getElementById('colorDot'),
    inkRingArc: document.getElementById('inkRingArc'),
    toolPaper: document.getElementById('toolPaper'),
    paperPopover: document.getElementById('paperPopover'),
    toolPenOnly: document.getElementById('toolPenOnly'),
    swatchGrid: document.getElementById('swatchGrid'),
    customColor: document.getElementById('customColor'),
    brushSize: document.getElementById('brushSize'),
    btnBrushSize: document.getElementById('btnBrushSize'),
    sizePopover: document.getElementById('sizePopover'),
    brushSizeDot: document.getElementById('brushSizeDot'),
    sizePopVal: document.getElementById('sizePopVal'),
    inkDensity: document.getElementById('inkDensity'),
    inkDensityVal: document.getElementById('inkDensityVal'),
    inkCap: document.getElementById('inkCap'),
    inkCapVal: document.getElementById('inkCapVal'),
    infiniteInk: document.getElementById('infiniteInk'),
    btnBrush3D: document.getElementById('btnBrush3D'),
    brush3dCanvas: document.getElementById('brush3dOverlayCanvas'),
    waterAmount: document.getElementById('waterAmount'),
    waterAmountVal: document.getElementById('waterAmountVal'),
    inkstoneBtn: document.getElementById('inkstoneBtn'),
    inkstoneVal: document.getElementById('inkstoneVal'),
    inkPoolFill: document.getElementById('inkPoolFill'),
    btnInkShade: document.getElementById('btnInkShade'),
    inkShadeSwatch: document.getElementById('inkShadeSwatch'),
    inkPopover: document.getElementById('inkPopover'),
    btnHairTip: document.getElementById('btnHairTip'),
    hairTipPopover: document.getElementById('hairTipPopover'),
    hairPopover: document.getElementById('hairPopover'),
    hairIconPath: document.getElementById('hairIconPath'),
    tipPopover: document.getElementById('tipPopover'),
    dryStrength: document.getElementById('dryStrength'),
    dryStrengthVal: document.getElementById('dryStrengthVal'),
    splatterStrength: document.getElementById('splatterStrength'),
    splatterStrengthVal: document.getElementById('splatterStrengthVal'),
    smoothLevel: document.getElementById('smoothLevel'),
    smoothLevelVal: document.getElementById('smoothLevelVal'),
    tiltSens: document.getElementById('tiltSens'),
    tiltSensVal: document.getElementById('tiltSensVal'),
    pressureCurveCanvas: document.getElementById('pressureCurveCanvas'),
    btnCurveReset: document.getElementById('btnCurveReset'),
    paperGrid: document.getElementById('paperGrid'),
    paperSizePreset: document.getElementById('paperSizePreset'),
    customSheetSizeRow: document.getElementById('customSheetSizeRow'),
    customSheetW: document.getElementById('customSheetW'),
    customSheetH: document.getElementById('customSheetH'),
    btnApplySheetSize: document.getElementById('btnApplySheetSize'),
    guideMode: document.getElementById('guideMode'),
    guideOptionsBox: document.getElementById('guideOptionsBox'),
    guideGridRow: document.getElementById('guideGridRow'),
    guideCols: document.getElementById('guideCols'),
    guideRows: document.getElementById('guideRows'),
    guideMargin: document.getElementById('guideMargin'),
    guideMarginVal: document.getElementById('guideMarginVal'),
    guideOpacity: document.getElementById('guideOpacity'),
    guideOpacityVal: document.getElementById('guideOpacityVal'),
    guideColorMode: document.getElementById('guideColorMode'),
    btnLoadGuideImg: document.getElementById('btnLoadGuideImg'),
    btnClearGuideImg: document.getElementById('btnClearGuideImg'),
    guideImgInput: document.getElementById('guideImgInput'),
    guideImgOpacityRow: document.getElementById('guideImgOpacityRow'),
    guideImgOpacity: document.getElementById('guideImgOpacity'),
    guideImgOpacityVal: document.getElementById('guideImgOpacityVal'),
    customPaperBg: document.getElementById('customPaperBg'),
    btnResetPaperBg: document.getElementById('btnResetPaperBg'),
    btnLoadPaperTex: document.getElementById('btnLoadPaperTex'),
    btnClearPaperTex: document.getElementById('btnClearPaperTex'),
    paperTexInput: document.getElementById('paperTexInput'),
    diagTilt: document.getElementById('diagTilt'),
    diagTiltCal: document.getElementById('diagTiltCal'),
    btnCalTilt: document.getElementById('btnCalTilt'),
    btnResetTilt: document.getElementById('btnResetTilt'),
    toast: document.getElementById('toast'),
    sizeBarFill: document.getElementById('sizeBarFill'),
    inkShadeCore: document.getElementById('inkShadeCore'),
    inkWaterHalo: document.getElementById('inkWaterHalo'),
    inkBarFill: document.getElementById('inkBarFill'),
    waterBarFill: document.getElementById('waterBarFill'),
    paperBleedSlider: document.getElementById('paperBleedSlider'),
    paperBleedVal: document.getElementById('paperBleedVal'),
    btnZoomReset: document.getElementById('btnZoomReset'),
    zoomPill: document.getElementById('zoomPill')
  };

  const displayCtx = el.displayCanvas.getContext('2d', { desynchronized: true }) || el.displayCanvas.getContext('2d');
  let toastTimer = null;

  function showToast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1800);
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
    if (strokeMaskCanvas.width !== state.sheetW || strokeMaskCanvas.height !== state.sheetH) {
      strokeMaskCanvas.width = state.sheetW;
      strokeMaskCanvas.height = state.sheetH;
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
      const baseTip = (typeof I18N !== 'undefined' && I18N[currentLang] && I18N[currentLang].paperTip)
        ? I18N[currentLang].paperTip : '用紙・サイズ・補助線';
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
    const water = clamp(state.waterAmount != null ? state.waterAmount : 0.45, 0, 1.5);
    const strokeAlpha = clamp(state.inkDensity, 0.14, 1.0);
    const absorbScale = clamp(getPaperAbsorb() / 0.90, 0, 2.0);
    const richInk = clamp((state.inkDensity - 0.78) / 0.22, 0, 1);
    const glueTighten = lerp(1.0, 0.62, richInk * (1.0 - clamp((water - 0.90) / 0.60, 0, 0.85)));
    const bleedGain = clamp((water - 0.28) / 0.72, 0, 1.70) * glueTighten;
    const bleedRelAlpha = (bleedGain <= 0 || absorbScale <= 0.01) ? 0 : clamp((0.02 + bleedGain * 0.20) * absorbScale, 0, 0.40);
    return { strokeAlpha, bleedRelAlpha };
  }

  // 滲みバッファから主線領域(strokeMaskCanvas)を完全くり抜き(destination-out)してから主線を重ねる
  // → 淡墨・薄墨でも水量を増やして線の芯が濃くなることは数学的にゼロになる
  function composeActiveStrokeBuffer() {
    const { strokeAlpha, bleedRelAlpha } = getStrokeCompositeAlphas();
    strokeCompCtx.save();
    strokeCompCtx.setTransform(1, 0, 0, 1, 0, 0);
    strokeCompCtx.clearRect(0, 0, strokeCompCanvas.width, strokeCompCanvas.height);

    if (bleedRelAlpha > 0.001) {
      strokeCompCtx.globalCompositeOperation = 'source-over';
      strokeCompCtx.globalAlpha = bleedRelAlpha;
      strokeCompCtx.drawImage(bleedCanvas, 0, 0);
      // 粗い楕円マスクではなく実ストロークのアルファでくり抜き、輪郭の白フチを防ぐ
      strokeCompCtx.globalCompositeOperation = 'destination-out';
      strokeCompCtx.globalAlpha = 1.0;
      strokeCompCtx.drawImage(strokeCanvas, 0, 0);
    }

    strokeCompCtx.globalCompositeOperation = 'source-over';
    strokeCompCtx.globalAlpha = 1.0;
    strokeCompCtx.drawImage(strokeCanvas, 0, 0);

    // 同一ストローク内の自己交差をBeer-Lambert則（二重減衰なし）で自然に重ねて濃くする
    // 例: 淡墨(0.24)→交差部で実効約0.42、中墨(0.62)→約0.85、濃墨は過度なベタ黒化を抑えて重みを出す
    const paper = getCurrentPaper();
    const lightInk = paper.dark || hexLuminance(state.color) > 0.55;
    const dBase = clamp(state.inkDensity, 0.14, 1.0);
    const wFactor = lerp(0.88, 1.18, clamp(state.waterAmount / 1.5, 0, 1));
    const crossAlpha = clamp((1.0 - (1.0 - dBase) * (1.0 - dBase)) * wFactor * 0.72, 0.22, 0.68);
    if (strokeHasCross) {
      strokeCompCtx.globalCompositeOperation = lightInk ? 'source-over' : 'multiply';
      strokeCompCtx.globalAlpha = crossAlpha;
      strokeCompCtx.drawImage(strokeCrossCanvas, 0, 0);
    }
    strokeCompCtx.restore();
    return strokeAlpha;
  }

  function compositeDisplay(includeActiveStroke) {
    if (!displayCtx) return;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const cssW = parseFloat(el.displayCanvas.style.width) || state.sheetW;
    const cssH = parseFloat(el.displayCanvas.style.height) || state.sheetH;
    const scaleX = (cssW > 0 ? cssW : state.sheetW) / state.sheetW;
    const scaleY = (cssH > 0 ? cssH : state.sheetH) / state.sheetH;
    displayCtx.setTransform(dpr * scaleX, 0, 0, dpr * scaleY, 0, 0);
    displayCtx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in displayCtx) displayCtx.imageSmoothingQuality = includeActiveStroke ? 'low' : 'high';
    displayCtx.globalCompositeOperation = 'source-over';
    displayCtx.globalAlpha = 1.0;

    const compPaper = getCurrentPaper();
    if (includeActiveStroke) {
      if (baseCompDirty || baseCompCanvas.width !== state.sheetW || baseCompCanvas.height !== state.sheetH) {
        if (baseCompCanvas.width !== state.sheetW || baseCompCanvas.height !== state.sheetH) {
          baseCompCanvas.width = state.sheetW;
          baseCompCanvas.height = state.sheetH;
        }
        baseCompCtx.setTransform(1, 0, 0, 1, 0, 0);
        baseCompCtx.globalCompositeOperation = 'source-over';
        baseCompCtx.globalAlpha = 1.0;
        baseCompCtx.drawImage(paperCanvas, 0, 0);
        for (const l of state.layers) {
          if (!l.visible) continue;
          const slotHex = (COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color;
          const chosenBlend = l.blend || 'multiply';
          const isLightLayerInk = (chosenBlend === 'multiply') && (compPaper.dark || hexLuminance(slotHex) > 0.55);
          baseCompCtx.globalCompositeOperation = isLightLayerInk ? 'source-over' : chosenBlend;
          baseCompCtx.globalAlpha = clamp(l.opacity, 0, 1);
          baseCompCtx.drawImage(l.canvas, 0, 0);
        }
        baseCompCtx.globalCompositeOperation = 'source-over';
        baseCompCtx.globalAlpha = 1.0;
        baseCompDirty = false;
      }
      displayCtx.drawImage(baseCompCanvas, 0, 0);
    } else {
      baseCompDirty = true;
      displayCtx.drawImage(paperCanvas, 0, 0);
      for (const l of state.layers) {
        if (!l.visible) continue;
        const slotHex = (COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color;
        const chosenBlend = l.blend || 'multiply';
        const isLightLayerInk = (chosenBlend === 'multiply') && (compPaper.dark || hexLuminance(slotHex) > 0.55);
        displayCtx.globalCompositeOperation = isLightLayerInk ? 'source-over' : chosenBlend;
        displayCtx.globalAlpha = clamp(l.opacity, 0, 1);
        displayCtx.drawImage(l.canvas, 0, 0);
      }
    }

    if (includeActiveStroke) {
      const useLightBleed = compPaper.dark || hexLuminance(state.color) > 0.55;
      const strokeAlpha = composeActiveStrokeBuffer();
      displayCtx.globalCompositeOperation = useLightBleed ? 'source-over' : 'multiply';
      displayCtx.globalAlpha = strokeAlpha;
      displayCtx.drawImage(strokeCompCanvas, 0, 0);
    }
    displayCtx.globalCompositeOperation = 'source-over';
    displayCtx.globalAlpha = 1.0;
  }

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

  function getGuideStrokeColor(paper, mode) {
    const cm = state.guideColorMode || 'auto';
    const op = clamp(state.guideOpacity != null ? state.guideOpacity : 0.50, 0.08, 1.0);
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

  function drawPaperGuides(paper) {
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
    const strokeMain = getGuideStrokeColor(paper, mode);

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
  let paperHeightW = 0;
  let paperHeightH = 0;
  let paperHeightData = null;
  let paperCapData = null;

  function hexToRgbTuple(hex) {
    const h = (hex || '#0D0C0B').replace('#', '');
    const v = h.length === 3
      ? [h[0] + h[0], h[1] + h[1], h[2] + h[2]]
      : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
    return [
      parseInt(v[0], 16) || 0,
      parseInt(v[1], 16) || 0,
      parseInt(v[2], 16) || 0
    ];
  }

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



  // 毛質プリセット（筆圧曲線＋腰の返り・墨含み特性）
  const CURVE_PRESETS = {
    langhao: [{ x: 0.48, y: 0.14 }, { x: 0.82, y: 0.64 }], // 狼毫：腰が強く細線から押さえで鋭く太る
    jianhao: [{ x: 0.30, y: 0.30 }, { x: 0.68, y: 0.72 }], // 兼毫：筆圧に素直な万能バランス
    yanghao: [{ x: 0.16, y: 0.46 }, { x: 0.56, y: 0.92 }]  // 羊毫：柔らかく軽い筆圧から豊かに膨らむ
  };

  const HAIR_PHYSICS = {
    langhao: { snap: 1.85, inkHold: 0.68, minW: 0.08, maxW: 1.10 },
    jianhao: { snap: 1.00, inkHold: 1.00, minW: 0.14, maxW: 1.48 },
    yanghao: { snap: 0.38, inkHold: 1.95, minW: 0.24, maxW: 2.05 }
  };

  // 穂の長さ（短鋒・中鋒・長鋒）の物理特性
  const TIP_LENGTHS = {
    short:  { dragScale: 0.38, elongScale: 0.68, inkHold: 0.72, rangeScale: 0.72 },
    medium: { dragScale: 1.00, elongScale: 1.00, inkHold: 1.00, rangeScale: 1.00 },
    long:   { dragScale: 2.25, elongScale: 1.68, inkHold: 1.55, rangeScale: 1.42 }
  };

  function lerpNum(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpSpec(low, mid, high, ratio) {
    const t = clamp(Number.isFinite(ratio) ? ratio : 0.5, 0, 1);
    const a = t <= 0.5 ? low : mid;
    const b = t <= 0.5 ? mid : high;
    const k = t <= 0.5 ? t * 2 : (t - 0.5) * 2;
    const out = {};
    for (const key of Object.keys(mid)) {
      out[key] = lerpNum(a[key], b[key], k);
    }
    return out;
  }

  function getHairSpec() {
    return lerpSpec(HAIR_PHYSICS.langhao, HAIR_PHYSICS.jianhao, HAIR_PHYSICS.yanghao, state.hairSoftness);
  }

  function getTipSpec() {
    return lerpSpec(TIP_LENGTHS.short, TIP_LENGTHS.medium, TIP_LENGTHS.long, state.tipLengthRatio);
  }

  function cubicBezier1D(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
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

  function buildMonotoneTangents(pts) {
    const n = pts.length;
    const d = new Array(n - 1);
    const m = new Array(n).fill(0);
    for (let k = 0; k < n - 1; k++) {
      const dx = Math.max(1e-5, pts[k + 1].x - pts[k].x);
      d[k] = (pts[k + 1].y - pts[k].y) / dx;
    }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let k = 1; k < n - 1; k++) {
      if (d[k - 1] * d[k] <= 0) {
        m[k] = 0;
      } else {
        m[k] = (d[k - 1] + d[k]) * 0.5;
      }
    }
    for (let k = 0; k < n - 1; k++) {
      if (Math.abs(d[k]) < 1e-6) {
        m[k] = 0;
        m[k + 1] = 0;
      } else {
        const a = m[k] / d[k];
        const b = m[k + 1] / d[k];
        const s = a * a + b * b;
        if (s > 9) {
          const t = 3 / Math.sqrt(s);
          m[k] = t * a * d[k];
          m[k + 1] = t * b * d[k];
        }
      }
    }
    return m;
  }

  function evalMonotoneSpline(pts, tangents, x) {
    const n = pts.length;
    if (x <= pts[0].x) return pts[0].y;
    if (x >= pts[n - 1].x) return pts[n - 1].y;
    let k = 0;
    for (let j = 0; j < n - 1; j++) {
      if (x <= pts[j + 1].x) { k = j; break; }
    }
    const h = Math.max(1e-5, pts[k + 1].x - pts[k].x);
    const t = clamp((x - pts[k].x) / h, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return clamp(h00 * pts[k].y + h10 * h * tangents[k] + h01 * pts[k + 1].y + h11 * h * tangents[k + 1], 0, 1);
  }

  const PRESSURE_CAL_KEY = 'bokuseki_pressure_cal_v1';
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
  function applyPressureCalibration(rawP) {
    const x = clamp(rawP, 0, 1);
    const cal = state.pressureCal;
    if (!cal) return x;
    const span = Math.max(0.08, cal.pMax - cal.pMin);
    const t = clamp((x - cal.pMin) / span, 0, 1);
    const midNorm = clamp((cal.pMid - cal.pMin) / span, 0.12, 0.88);
    const gamma = clamp(Math.log(0.5) / Math.log(midNorm), 0.35, 2.8);
    return Math.pow(t, gamma);
  }
  function evalPressureCurve(x) {
    const calX = applyPressureCalibration(x);
    const pts = ensureSplineCurve();
    const tangents = buildMonotoneTangents(pts);
    return clamp(evalMonotoneSpline(pts, tangents, calX), 0.05, 1.0);
  }

  let draggingCurveIdx = -1;
  let lastCurveTapTime = 0;
  let lastCurveTapIdx = -1;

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

    // 曲線本体
    ctx.strokeStyle = '#1F1D1B';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    const steps = Math.max(48, Math.round(iw * 0.6));
    for (let s = 0; s <= steps; s++) {
      const sx = s / steps;
      const sy = evalMonotoneSpline(pts, tangents, sx);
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
      b.classList.toggle('active', Math.abs(s - state.brushSize) <= Math.max(6, s * 0.18));
    });
  }

  function updateInkUI() {
    const pct = state.infiniteInk ? 100 : Math.round(state.bellyInk * 100);
    if (el.inkRingArc) {
      const circum = 106.8;
      el.inkRingArc.style.strokeDashoffset = String(circum * (1 - pct / 100));
    }
    updateDeskToolsUI();
  }

  let _lastDeskUiKey = '';
  function updateDeskToolsUI() {
    const inkPct = Math.round(clamp(state.bellyInk, 0, 1) * 100);
    const denPct = Math.round(clamp(state.inkDensity, 0, 1) * 100);
    const watPct = Math.round(clamp(state.waterAmount, 0, 1.5) * 100);
    const _deskKey = `${inkPct}|${denPct}|${watPct}|${state.color}|${state.infiniteInk ? 1 : 0}`;
    if (_deskKey === _lastDeskUiKey) return;
    _lastDeskUiKey = _deskKey;

    if (el.inkstoneVal) {
      el.inkstoneVal.textContent = state.infiniteInk ? '常潤 ∞' : `墨残量 ${inkPct}%`;
    }

    if (el.inkPoolFill) {
      el.inkPoolFill.setAttribute('fill', state.color);
      const poolAlpha = clamp(0.18 + state.bellyInk * 0.62 * (0.45 + state.inkDensity * 0.55) * lerp(1.0, 0.72, state.waterAmount), 0.14, 0.96);
      el.inkPoolFill.setAttribute('opacity', poolAlpha.toFixed(2));
      const poolScale = state.infiniteInk ? 1.0 : clamp(state.bellyInk, 0, 1);
      el.inkPoolFill.setAttribute('rx', (4.2 * Math.sqrt(poolScale)).toFixed(2));
      el.inkPoolFill.setAttribute('ry', (2.8 * Math.sqrt(poolScale)).toFixed(2));
    }
    const isLowInk = !state.infiniteInk && state.bellyInk <= 0.20 && state.bellyInk > 0.03;
    const isEmptyInk = !state.infiniteInk && state.bellyInk <= 0.03;
    if (el.inkstoneBtn) {
      el.inkstoneBtn.classList.toggle('ink-low', isLowInk);
      el.inkstoneBtn.classList.toggle('ink-empty', isEmptyInk);
      el.inkstoneBtn.title = isEmptyInk ? '墨切れ — クリックまたは R で墨つぎ' : '墨つぎ (R)';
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
    const wNorm = clamp(state.waterAmount / 1.5, 0, 1);
    if (watHaloEl) {
      watHaloEl.setAttribute('fill-opacity', (wNorm < 0.04 ? 0.04 : lerp(0.12, 0.86, wNorm)).toFixed(2));
      watHaloEl.setAttribute('stroke-opacity', (wNorm < 0.04 ? 0.32 : lerp(0.48, 0.96, wNorm)).toFixed(2));
    }
    const inkFillEl = el.inkBarFill;
    if (inkFillEl) {
      inkFillEl.style.width = Math.round(clamp(state.inkDensity, 0, 1) * 100) + '%';
      inkFillEl.style.background = state.color;
    }
    const watFillEl = el.waterBarFill;
    if (watFillEl) {
      watFillEl.style.width = Math.round(wNorm * 100) + '%';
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
      btn.classList.toggle('active', Math.abs(d - state.inkDensity) < 0.08);
      const dot = btn.querySelector('.ink-shade-dot');
      if (dot) dot.style.background = state.color;
    });
    document.querySelectorAll('.water-btn[data-water]').forEach(btn => {
      const w = Number(btn.dataset.water);
      btn.classList.toggle('active', Math.abs(w - state.waterAmount) < 0.06);
    });
    document.querySelectorAll('.q-shade-btn[data-density]').forEach(btn => {
      const d = Number(btn.dataset.density);
      btn.classList.toggle('active', Math.abs(d - state.inkDensity) < 0.08);
      const dot = btn.querySelector('.q-dot');
      if (dot) dot.style.background = state.color;
    });
    document.querySelectorAll('.q-water-btn[data-water]').forEach(btn => {
      const w = Number(btn.dataset.water);
      btn.classList.toggle('active', Math.abs(w - state.waterAmount) < 0.06);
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

  // Memory-efficient history: store single layer canvas when only drawing/erasing, full snapshot only on structural ops
  function createFullSnapshot() {
    return {
      kind: 'full',
      orientation: state.orientation,
      sheetW: state.sheetW,
      sheetH: state.sheetH,
      activeLayerId: state.activeLayerId,
      layerSeq: state.layerSeq,
      layers: state.layers.map(l => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        opacity: l.opacity,
        blend: l.blend,
        canvas: cloneCanvas(l.canvas),
        vectorStrokes: (l.vectorStrokes || []).slice(),
        paletteColor: l.paletteColor || null,
        paletteIdx: l.paletteIdx != null ? l.paletteIdx : 0
      }))
    };
  }

  function createLayerSnapshot(layer) {
    return {
      kind: 'layer',
      layerId: layer.id,
      sheetW: state.sheetW,
      sheetH: state.sheetH,
      canvas: cloneCanvas(layer.canvas),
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
      target.ctx.drawImage(entry.canvas, 0, 0, target.canvas.width, target.canvas.height);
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
    state.layerSeq = entry.layerSeq;
    state.activeLayerId = entry.activeLayerId;
    updateOrientIcon();
    state.layers = entry.layers.map(s => {
      const c = cloneCanvas(s.canvas);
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
        paletteIdx: s.paletteIdx != null ? s.paletteIdx : 0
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
    if (state.history.length > state.maxHistory) {
      state.history.shift();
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

  function moveLayerBy(layerId, delta) {
    const idx = state.layers.findIndex(l => l.id === layerId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= state.layers.length) return;
    pushHistory(true);
    const [moved] = state.layers.splice(idx, 1);
    state.layers.splice(target, 0, moved);
    renderLayerList();
    compositeDisplay(false);
    if (typeof scheduleAutosave === 'function') scheduleAutosave();
  }

  function renderLayerList() {
    if (!el.layerList) return;
    el.layerList.innerHTML = '';
    const paper = getCurrentPaper();
    const total = state.layers.length;

    const clearDropMarks = () => {
      el.layerList.querySelectorAll('.drag-over-top,.drag-over-bottom,.dragging').forEach(n => {
        n.classList.remove('drag-over-top', 'drag-over-bottom', 'dragging');
      });
    };

    for (let i = total - 1; i >= 0; i--) {
      const l = state.layers[i];
      const slotHexForRow = (COLORS[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || state.color;
      const item = document.createElement('div');
      item.className = 'layer-item'
        + (l.id === state.activeLayerId ? ' active' : '')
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
        const onMove = (ev) => {
          if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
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
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          item.classList.remove('dragging');
          clearDropMarks();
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
            if (state.activeLayerId !== l.id) {
              state.activeLayerId = l.id;
              selectPaletteSlot(l.paletteIdx != null ? l.paletteIdx : 0, false);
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
      eyeBtn.title = l.visible ? '表示中（クリックで非表示）' : '非表示（クリックで表示）';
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
      thumb.width = 40;
      thumb.height = 28;
      const tctx = thumb.getContext('2d');
      tctx.fillStyle = paper.bg;
      tctx.fillRect(0, 0, 40, 28);
      tctx.drawImage(l.canvas, 0, 0, 40, 28);

      const textCol = document.createElement('div');
      textCol.className = 'layer-text-col';

      const name = document.createElement('span');
      name.className = 'layer-name';
      name.textContent = l.name;
      name.title = 'ダブルクリックで名前変更';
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
      colorDot.className = 'layer-color-dot';
      colorDot.style.background = slotHexForRow;
      item.append(eyeBtn, thumb, colorDot, textCol);
      el.layerList.appendChild(item);
    }

    const active = getActiveLayer();
    const activeIdx = state.layers.findIndex(l => l.id === state.activeLayerId);
    if (active) {
      el.layerOpacity.value = Math.round(active.opacity * 100);
      el.layerOpacityVal.textContent = Math.round(active.opacity * 100) + '%';
      el.layerBlend.value = active.blend || 'multiply';
    }
    if (el.btnMergeLayer) el.btnMergeLayer.disabled = (activeIdx <= 0);
    if (el.btnDelLayer) el.btnDelLayer.disabled = (total <= 1);
    renderPlateBar();
  }

  function renderPlateBar() {
    const stack = document.getElementById('railPlateStack');
    if (!stack) return;
    stack.innerHTML = '';
    // 上のレイヤーが上に来るように逆順表示（ドラッグ＆ドロップで即並び替え）
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i];
      const slotIdx = l.paletteIdx != null ? l.paletteIdx : 0;
      const slotDef = COLORS[slotIdx];
      const hex = (slotDef && slotDef.hex) || l.paletteColor || state.color;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rail-plate-dot'
        + (l.id === state.activeLayerId ? ' active' : '')
        + (!l.visible ? ' is-hidden' : '');
      btn.style.background = hex;
      btn.title = `${l.name}（クリックで切替 / 右クリックで表示切替 / ドラッグで並び替え）`;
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
            if (state.activeLayerId === l.id) {
              const pop = document.getElementById('platePopover');
              if (pop) {
                const next = !pop.classList.contains('open');
                pop.classList.toggle('open', next);
                const lb = document.getElementById('railLayersBtn');
                if (lb) lb.classList.toggle('active', next);
              }
            } else {
              state.activeLayerId = l.id;
              selectPaletteSlot(slotIdx, false);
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

  function fitCanvas() {
    const rect = el.stage ? el.stage.getBoundingClientRect() : { width: 800, height: 600 };
    const availW = Math.max(240, rect.width - 32);
    const availH = Math.max(200, rect.height - 32);
    const baseScale = Math.min(availW / state.sheetW, availH / state.sheetH, 1.25);
    const z = clamp(Number.isFinite(state.zoom) ? state.zoom : 1.0, 0.5, 4.0);
    state.zoom = z;
    const scale = baseScale * z;
    const zLbl = el.btnZoomReset;
    if (zLbl) zLbl.textContent = Math.round(z * 100) + '%';
    const zPill = el.zoomPill;
    if (zPill) zPill.classList.toggle('active-zoom', Math.abs(z - 1.0) > 0.005);
    const cssW = Math.max(120, Math.round(state.sheetW * scale));
    const cssH = Math.max(90, Math.round(state.sheetH * scale));
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);

    el.frame.style.width = cssW + 'px';
    el.frame.style.height = cssH + 'px';
    el.displayCanvas.style.width = cssW + 'px';
    el.displayCanvas.style.height = cssH + 'px';
    el.displayCanvas.width = Math.max(1, Math.round(cssW * dpr));
    el.displayCanvas.height = Math.max(1, Math.round(cssH * dpr));
    displayCtx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    compositeDisplay(typeof drawing !== 'undefined' && drawing && state.tool === 'brush');
  }

  function getCanvasCoords(e) {
    const rect = el.displayCanvas.getBoundingClientRect();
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
    // 速度補正は控えめにして、ユーザーの「押さえ（筆圧）」を主役にする
    const speedFactor = clamp(1.10 - speed / 3600, 0.68, 1.10);
    // 大筆でも弱筆圧では鋭い穂先（細い線）を保ち、押し込むほど非線形に筆腹が開く
    const sizeNorm = clamp((state.brushSize - 20) / 140, 0, 1);
    const tipFloor = clamp((1.2 + Math.pow(state.brushSize / 36, 0.42) * 1.9) * lerp(0.75, 1.55, state.hairSoftness), 1.0, 8.5);
    const bellyExp = lerp(0.88, 1.48, sizeNorm) * lerp(0.82, 1.32, state.hairSoftness);
    const pResp = Math.pow(pCurve, bellyExp);
    const maxWidth = state.brushSize * hair.maxW * tip.rangeScale;
    let w = lerp(tipFloor, Math.max(tipFloor + 2, maxWidth), pResp) * speedFactor;

    // 起筆（入り）：蔵鋒は滑らかに収めて入り、通常は軽い入筆のみごく控えめに馴染ませる（強い打ち込みは潰さない）
    if (state.entryStyle === 'zangfeng') {
      const entryLen = Math.max(18, state.brushSize * 0.72);
      if (dist < entryLen) {
        const t = clamp(dist / entryLen, 0, 1);
        w *= lerp(0.62, 1.0, t * t * (3 - 2 * t));
      }
    } else if (pressure < 0.55) {
      const entryLen = Math.max(10, state.brushSize * 0.36);
      if (dist < entryLen) {
        const t = clamp(dist / entryLen, 0, 1);
        const lightBias = clamp((0.55 - pressure) / 0.40, 0, 1);
        w *= lerp(1.0 - 0.16 * lightBias, 1.0, t * t * (3 - 2 * t));
      }
    }

    // 終筆（抜き）：閾値の段差（650/820）を廃止し、速度と「ゆっくり筆を浮かせる圧抜け」の両方を連続的に反映
    const refSpeed = exitSpeed != null ? exitSpeed : speed;
    const sRaw = clamp((refSpeed - 420) / 630, 0, 1);
    const exitSpeedBlend = sRaw * sRaw * (3 - 2 * sRaw);
    const exitLiftBlend = clamp(exitLift, 0, 1);
    const exitBlend = Math.max(exitSpeedBlend, exitLiftBlend * 0.85);
    if (exitBlend > 0.01) {
      const exitLen = Math.max(24, state.brushSize * lerp(0.95, 1.55, exitBlend) * tip.elongScale);
      if (distToEnd < exitLen) {
        const t = clamp(distToEnd / exitLen, 0, 1);
        const minTipScale = lerp(1.0, 0.08, exitBlend);
        const curveExp = lerp(1.12, 1.62, exitBlend);
        w *= lerp(minTipScale, 1.0, Math.pow(t, curveExp));
      }
    }
    return Math.max(1.2, w);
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
  const TIP_TEX_SIZE = 160;
  let brushTipAtlas = { color: null, stages: [] };

  // 4段階（0:潤筆 1:中潤 2:渇筆 3:極渇飛白）のティアドロップ毛束チップを事前生成
  function buildBrushTipAtlas(color) {
    if (brushTipAtlas.color === color && brushTipAtlas.stages.length === 4) {
      return brushTipAtlas.stages;
    }
    const stages = [];
    const dryLevels = [0.0, 0.34, 0.70, 0.94];

    for (let st = 0; st < 4; st++) {
      const dry = dryLevels[st];
      const c = document.createElement('canvas');
      c.width = TIP_TEX_SIZE;
      c.height = TIP_TEX_SIZE;
      const ctx = c.getContext('2d');
      const cx = TIP_TEX_SIZE * 0.54; // 筆腹の中心（やや前方）
      const cy = TIP_TEX_SIZE * 0.50;
      const baseR = TIP_TEX_SIZE * 0.36;

      const rnd = (n) => {
        const s = Math.sin(n * 127.1 + st * 31.7 + 19.3) * 43758.5453;
        return s - Math.floor(s);
      };

      ctx.fillStyle = color;

      // A) 潤筆〜中潤のコア（水滴型：+X側が丸い筆腹、-X側が尖った穂先・内部に濃淡を残す）
      if (dry < 0.75) {
        ctx.save();
        ctx.globalAlpha = clamp(0.76 - dry * 0.88, 0.10, 0.78);
        ctx.beginPath();
        const steps = 48;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          // +X（筆腹）はふっくら丸く、-X（穂先）は滑らかに細く尖る本物の毛筆ティアドロップ
          const tailStretch = ca < 0 ? (1.0 + Math.pow(-ca, 1.25) * 0.72) : 0.90;
          const sideTaper = ca < 0 ? (1.0 - Math.pow(-ca, 1.12) * 0.50) : (1.0 - Math.pow(Math.abs(sa), 2.2) * 0.04);
          const edgeNoise = 1.0 + (rnd(i * 4.3 + 1.1) - 0.5) * (0.06 + dry * 0.13);
          const px = cx + ca * baseR * tailStretch * edgeNoise;
          const py = cy + sa * baseR * sideTaper * edgeNoise;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // B) 独立した毛束の塊（96本の毛束粒子がティアドロップ内に分布し、乾くほど束に割れる）
      const clusterCount = 7;
      const clusterCenters = [];
      for (let cl = 0; cl < clusterCount; cl++) {
        const u = ((cl + 0.5) / clusterCount) * 2 - 1;
        clusterCenters.push(u + (rnd(cl * 9.1) - 0.5) * 0.14);
      }

      const hairCount = dry < 0.4 ? 120 : dry < 0.8 ? 88 : 54;
      for (let h = 0; h < hairCount; h++) {
        const r1 = rnd(h * 2.7 + 3.1);
        const r2 = rnd(h * 5.9 + 7.3);
        const r3 = rnd(h * 11.3 + 2.9);

        // 横位置：乾くほどクラスタ（毛束）に凝集させ、間に白い飛白の谷を作る
        const clIdx = Math.floor(r1 * clusterCount);
        const clU = clusterCenters[clIdx];
        const spread = lerp(0.28, 0.065, dry);
        const u = clamp(clU + (r2 - 0.5) * 2 * spread, -0.96, 0.96);
        const absU = Math.abs(u);

        // 極渇時は外側の毛束から抜け落ちる
        if (dry > 0.55 && (absU * 0.55 + r3 * 0.65) > (1.32 - dry * 0.55)) {
          continue;
        }

        // 縦（前後）位置：中央ほど後ろの穂先まで長く伸びる
        const maxBack = (1.0 - Math.pow(absU, 1.45) * 0.52) * baseR * 1.48;
        const maxFront = Math.sqrt(Math.max(0.05, 1.0 - absU * absU)) * baseR * 0.90;
        const xLocal = lerp(-maxBack, maxFront, Math.pow(r3, 0.85));
        const widthAtX = xLocal < 0
          ? clamp(1.0 - (-xLocal / (baseR * 1.55)) * 0.68, 0.18, 1.0)
          : Math.sqrt(Math.max(0.08, 1.0 - Math.pow(xLocal / (baseR * 0.96), 2)));

        const px = cx + xLocal;
        const py = cy + u * baseR * 0.94 * widthAtX;

        const rx = lerp(baseR * 0.16, baseR * 0.08, dry) * (0.65 + r2 * 0.85);
        const ry = lerp(baseR * 0.11, baseR * 0.042, dry) * (0.65 + r1 * 0.75);

        ctx.globalAlpha = clamp((0.55 + (1 - absU) * 0.40) * (1.0 - dry * 0.22), 0.28, 0.98);
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, (r2 - 0.5) * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }

      // B2) 穂先のまとまりと微細なほつれ（筆腹の輪郭に自然な毛並みを与える）
      if (dry < 0.72) {
        ctx.save();
        ctx.globalAlpha = clamp(0.32 - dry * 0.24, 0.08, 0.32);
        const tipHairs = 22;
        for (let th = 0; th < tipHairs; th++) {
          const frac = (th / (tipHairs - 1)) * 2 - 1;
          const yOff = frac * baseR * 0.62;
          const xBack = baseR * (1.28 + (1 - Math.abs(frac)) * 0.42 + (rnd(th * 5.3) - 0.5) * 0.14);
          const len = baseR * (0.45 + (1 - Math.abs(frac)) * 0.48);
          ctx.lineWidth = Math.max(1.1, baseR * (0.032 + rnd(th * 3.1) * 0.025));
          ctx.lineCap = 'round';
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(cx - xBack, cy + yOff * 0.32);
          ctx.quadraticCurveTo(cx - xBack + len * 0.55, cy + yOff * 0.68, cx - xBack + len, cy + yOff * 0.90);
          ctx.stroke();
        }
        ctx.restore();
      }

      // C) 乾いた段階では不均一な幅・湾曲の飛白スリットを刻み、櫛状の人工感をなくして自然な毛割れを作る
      if (dry > 0.22) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const gapCount = dry > 0.8 ? 11 : 7;
        for (let g = 0; g < gapCount; g++) {
          const gu = ((g + 0.5) / gapCount) * 2 - 1 + (rnd(g * 17.3) - 0.5) * 0.22;
          const gy = cy + gu * baseR * 0.86;
          const gw = baseR * (0.028 + dry * 0.088) * (0.45 + Math.pow(rnd(g * 6.1), 1.3) * 1.15);
          const startX = cx - baseR * (1.58 - rnd(g * 4.7) * 0.35);
          const endX = cx + baseR * (0.98 - rnd(g * 8.3) * 0.45);
          const midY = gy + (rnd(g * 13.1) - 0.5) * baseR * 0.16;
          ctx.globalAlpha = clamp(0.32 + dry * 0.64, 0.32, 0.96);
          ctx.lineWidth = gw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(startX, gy);
          ctx.quadraticCurveTo((startX + endX) * 0.5, midY, endX, gy + (rnd(g * 3.7) - 0.5) * 5);
          ctx.stroke();
        }
        ctx.restore();
      }

      // D) 墨の微細粒子（煤の粒状感：輪郭や毛隙に細かな粒子を散らしベタ塗り感を消す）
      ctx.save();
      ctx.fillStyle = color;
      const grainCount = 46;
      for (let gr = 0; gr < grainCount; gr++) {
        const ga = rnd(gr * 9.7 + 2.3) * Math.PI * 2;
        const grDist = baseR * (0.52 + Math.pow(rnd(gr * 4.1 + 6.7), 0.75) * 0.64);
        const gx = cx + Math.cos(ga) * grDist * (Math.cos(ga) < 0 ? 1.38 : 0.96);
        const gy = cy + Math.sin(ga) * grDist * 0.92;
        const gSize = 0.8 + rnd(gr * 15.3 + 1.9) * 1.8;
        ctx.globalAlpha = clamp((0.18 + rnd(gr * 7.1) * 0.42) * (1.0 - dry * 0.25), 0.08, 0.56);
        ctx.beginPath();
        ctx.arc(gx, gy, gSize, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      stages.push(c);
    }

    brushTipAtlas = { color, stages };
    return stages;
  }

  // 穂先の物理状態（筆軸に対して穂先が後ろに引きずられる）
  let bristleTailX = null;
  let bristleTailY = null;
  let bristleAngle = -Math.PI * 0.24; // 書道の起筆角（約43°）
  let prevStampDist = 0;
  let strokePastPts = [];
  let lastSavedCrossDist = -999;
  let bristleSplit = 0; // 0:まとまった穂先 → 1:2〜3束に割れた双筆・枯筆
  let bristleTwist = 0; // 転折時のねじれ方向(-1..1)

  function resetStrokeGeometry() {
    bristleTailX = null;
    bristleTailY = null;
    bristleAngle = -Math.PI * 0.24;
    prevStampDist = 0;
    strokePastPts = [];
    lastSavedCrossDist = -999;
    bristleSplit = 0;
    bristleTwist = 0;
  }

  function initBristleAt(pt, w) {
    // 起筆は書道の基本角（左上→右下の打ち込み方向）に穂先を寝かせて開始
    const initAng = state.entryStyle === 'zangfeng'
      ? Math.PI * 0.76
      : -Math.PI * 0.24;
    const len = Math.max(8, w * 0.52);
    bristleAngle = initAng;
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

      // 筆の割れ・ねじれ物理（急な転折／低水量での強押／墨切れで穂先が2〜3束に分かれる）
      const angDiff = Math.atan2(Math.sin(bristleAngle - prevAng), Math.cos(bristleAngle - prevAng));
      const absTurn = Math.abs(angDiff);
      const water = clamp(state.waterAmount != null ? state.waterAmount : 0.45, 0, 1.5);
      // 通常の含水量で押し込んだときは筆割れさせず、まとまった綺麗な押さえを保つ
      const dryPressFactor = clamp((0.28 - water) / 0.28, 0, 1) * clamp((press - 0.48) / 0.52, 0, 1);
      const lowInkFactor = state.infiniteInk ? 0 : clamp((0.56 - state.bellyInk) / 0.56, 0, 1);
      const turnImpulse = absTurn > 0.08 ? clamp((absTurn - 0.08) * 2.4, 0, 0.65) : 0;
      // 柔らかい羊毫・長鋒ほどねじれて割れやすい
      const flexMul = lerp(0.45, 1.65, state.hairSoftness) * lerp(0.65, 1.45, state.tipLengthRatio);
      const targetSplit = clamp((turnImpulse + dryPressFactor * 0.85 + lowInkFactor * 0.62) * flexMul, 0, 1);
      if (targetSplit > bristleSplit) {
        bristleSplit = lerp(bristleSplit, targetSplit, 0.36);
      } else {
        // 潤筆時は素早くまとまり直し、渇筆時は割れが粘る
        bristleSplit = lerp(bristleSplit, targetSplit, lerp(0.05, 0.16, water));
      }
      if (absTurn > 0.06) {
        bristleTwist = clamp(bristleTwist * 0.72 + Math.sign(angDiff) * Math.min(1, absTurn * 3.5) * 0.38, -1, 1);
      } else {
        bristleTwist *= 0.90;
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
  function getDwellPoolRing(color) {
    let c = dwellPoolRingCache.get(color);
    if (c) return c;
    if (dwellPoolRingCache.size > 16) dwellPoolRingCache.clear();
    const sz = 64;
    c = document.createElement('canvas');
    c.width = sz;
    c.height = sz;
    const g = c.getContext('2d');
    const half = sz * 0.5;
    const grad = g.createRadialGradient(half, half, half * 0.35, half, half, half);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.72, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, sz, sz);
    dwellPoolRingCache.set(color, c);
    return c;
  }

  function stampFootprint(sCtx, bCtx, x, y, w, angle, inkVal, speed, press, distFromStart, distToEnd, exitSpeed, isFastExit, tiltXDeg, tiltYDeg) {
    const stages = buildBrushTipAtlas(state.color);
    const radius = Math.max(1.1, w * 0.5);

    // 乾燥度の計算：潤筆時は0（真っ黒）、墨が減るか高速の払いで1へ
    const safeEntryDist = Math.max(22, state.brushSize * 1.05);
    const entryMask = distFromStart < safeEntryDist
      ? clamp((distFromStart - safeEntryDist * 0.3) / (safeEntryDist * 0.7), 0, 1)
      : 1.0;

    const exitLen = Math.max(40, state.brushSize * 1.85);
    const exitBoost = (isFastExit && distToEnd < exitLen)
      ? (1.0 - clamp(distToEnd / exitLen, 0, 1)) * 0.65
      : 0.0;

    const water = clamp(state.waterAmount != null ? state.waterAmount : 0.45, 0, 1.5);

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

    const inkDeficit = Math.max(0, (0.42 - effInk) / 0.42);
    const speedDry = clamp((speed - 1080) / 1500, 0, 0.75);
    // 残墨がある間の押し込みはしっかり渇きを抑え、残墨ゼロ付近では押し込んでも乾いたまま
    const pressHold = state.infiniteInk
      ? clamp(1.0 - (press - 0.50) * 0.72, 0.42, 1.32)
      : clamp(1.0 - (press - 0.46) * (0.35 + 0.92 * reserveFactor), 0.30, 1.36);

    // 和紙の凹凸（谷＝paperHが低い場所ほど乾燥時に掠れが強く出る）
    const paperH = samplePaperHeight(x, y);
    const toothMod = lerp(1.38, 0.72, paperH);

    const waterDryBias = Math.pow(clamp((0.36 - water) / 0.36, 0, 1), 1.2) * 0.60;
    const dryWaterMod = lerp(1.92, 0.22, water);
    const dryEntryFloor = water < 0.35 ? lerp(0.42, 0.0, water / 0.35) : 0.0;
    const effEntryMask = Math.max(entryMask, dryEntryFloor);
    const rawDry = state.infiniteInk
      ? (waterDryBias * 0.72 + speedDry * lerp(0.55, 0.12, water) + exitBoost * lerp(0.85, 0.30, water))
      : (waterDryBias + Math.pow(inkDeficit, 1.0) * 1.28 + (effInk < 0.80 || water < 0.35 ? speedDry * 0.72 : speedDry * 0.14) + exitBoost);
    const dry = clamp(rawDry * pressHold * Math.max(0.25, state.dryStrength) * dryWaterMod * effEntryMask * toothMod, 0, 1.0);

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
    const skipThresh = lerp(0.46, 0.70, water) * lerp(0.55, 1.0, exhaustFade);
    if (dry > skipThresh && paperH < (dry - 0.34 + (1.0 - exhaustFade) * 0.42)) {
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
      ? clamp(targetOpacity * lerp(0.92, 1.0, richInk), 0.0, 0.98)
      : clamp(1.0 - Math.pow(1.0 - targetOpacity, overlapExp), 0.0, 0.98);
    if (baseAlpha < 0.008) {
      return;
    }

    // 和紙の凹凸に応じた微細な毛先の揺らぎ（湿った押さえ時は抑えて輪郭を整える）
    const jitCalm = lerp(1.0, 0.35, pressSettle * (1.0 - dry));
    const fiberJitLat = (paperH - 0.5) * radius * (0.045 + dry * 0.09) * jitCalm;
    const fiberJitRot = ((absorbNoise - 0.5) * (0.045 + dry * 0.065) + bristleTwist * 0.025) * jitCalm;

    sCtx.save();
    sCtx.translate(x + sideShiftX, y + sideShiftY);
    sCtx.rotate(angle);
    sCtx.globalCompositeOperation = 'source-over';

    const splitMul = clamp((state.splitStrength != null ? state.splitStrength : 0.50) * 2.0, 0, 2.0);
    const splitAmt = clamp(bristleSplit * splitMul * lerp(1.15, 0.45, water), 0, 1);
    const canSplit = splitAmt > 0.22 && radius >= 4.8;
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
      const sNorm = clamp((splitAmt - 0.22) / 0.78, 0, 1);
      const sep = radius * (0.28 + sNorm * 0.44);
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
    for (let i = 0; i < strokePastPts.length; i++) {
      const pp = strokePastPts[i];
      if (distFromStart - pp.dist < minArcGap) continue;
      const hitR = (w + pp.w) * 0.48;
      const dxC = x - pp.x;
      const dyC = y - pp.y;
      if (dxC * dxC + dyC * dyC <= hitR * hitR) {
        isCrossing = true;
        break;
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
      strokePastPts.push({ x, y, w, dist: distFromStart });
      if (strokePastPts.length > 420) strokePastPts.shift();
      lastSavedCrossDist = distFromStart;
    }

    // 毛細管滲み（にじみ）：水量が多いほど淡く広く外へ拡散する水暈（中心を濃くしない）
    const paperAbsorb = getPaperAbsorb(state.paperId);
    if (bCtx && water > 0.14 && paperAbsorb > 0.02) {
      const waterGain = clamp((water - 0.14) / 0.86, 0, 1);
      const dwellRaw = clamp(1.0 - speed / (640 + waterGain * 1150), 0.0, 1.0);
      const dwell = dwellRaw * dwellRaw;
      const wet = clamp(effInk * exhaustFade * (1.0 - dry * 0.92) * (0.18 + waterGain * 1.15) * (0.38 + dwell * 1.05) * paperAbsorb, 0.0, 1.8);

      if (wet > 0.04) {
        // 水量が増えるほど遠くまで淡く広く滲む（strokeMaskCanvasが主線内部を遮断するため芯は濃くならない）
        const br = Math.max(radius * 1.30, radius * (1.24 + waterGain * 1.65 * wet) + waterGain * 26.0 * wet);
        const alpha = clamp((0.005 + Math.pow(waterGain, 1.15) * 0.025) * wet * (0.80 + (1 - paperH) * 0.42), 0.003, 0.032);

        // ストローク中は極薄の湿り気プレビューのみ（中心から連続的に減衰させて白フチを防ぐ）
        bCtx.save();
        const g = bCtx.createRadialGradient(x, y, 0, x, y, br * 0.78);
        g.addColorStop(0, state.color);
        g.addColorStop(0.55, state.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        bCtx.fillStyle = g;
        bCtx.globalAlpha = alpha * 0.52;
        bCtx.beginPath();
        bCtx.arc(x, y, br * 0.78, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();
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
          sCtx.globalAlpha = clamp((0.14 + rS * 0.26) * inkVal * (1 - rD * 0.5), 0.06, 0.42);
          sCtx.beginPath();
          sCtx.ellipse(fx, fy, frx, fry, fang, 0, Math.PI * 2);
          sCtx.fill();
        }
        sCtx.restore();
      }
    }

    // 濃墨・低水量の照り（膠・油煙の光沢：筆圧が乗り遅く置かれた芯にだけ青紫／温白の艶ハイライトが乗る）
    const sheenInk = clamp((state.inkDensity - 0.62) / 0.38, 0, 1);
    const sheenDry = clamp((0.52 - water) / 0.52, 0, 1);
    const sheenMul = clamp((state.sheenStrength != null ? state.sheenStrength : 0.50) * 2.0, 0, 2.0);
    const sheenStrength = sheenInk * sheenDry * sheenMul * clamp(effInk, 0, 1) * exhaustFade * (1.0 - dry * 0.55);
    if (sheenStrength > 0.14 && radius >= 4.0) {
      const slowBoost = lerp(1.22, 0.62, clamp(speed / 900, 0, 1));
      const pressBoost = clamp(0.55 + press * 0.75, 0.4, 1.3);
      const sAlpha = clamp(0.08 + sheenStrength * 0.17 * slowBoost * pressBoost, 0.04, 0.28);
      // 左上45°からの斜光を想定した細長い光沢リッジ（油煙墨らしい微かな青紫〜銀光）
      const sx = x + sideShiftX - radius * 0.16;
      const sy = y + sideShiftY - radius * 0.18;
      const sr = Math.max(2.0, radius * 0.56);
      const [cr, cg, cb] = hexToRgbTuple(state.color);
      const isWarmColor = (cr > cb + 35);
      const sheenRgb = isWarmColor ? '255,244,225' : '188,198,224';
      sCtx.save();
      sCtx.globalCompositeOperation = 'screen';
      const sg = sCtx.createRadialGradient(sx, sy, 0.2, sx, sy, sr);
      sg.addColorStop(0, `rgba(${sheenRgb},${sAlpha.toFixed(3)})`);
      sg.addColorStop(0.48, `rgba(${sheenRgb},${(sAlpha * 0.42).toFixed(3)})`);
      sg.addColorStop(1, `rgba(${sheenRgb},0)`);
      sCtx.fillStyle = sg;
      sCtx.translate(sx, sy);
      sCtx.rotate(angle);
      sCtx.scale(1.35, 0.58);
      sCtx.beginPath();
      sCtx.arc(0, 0, sr, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.restore();
    }

    // 墨溜まり（筆を止めた／遅い入筆・転折・収筆箇所に濃い基墨がわずかに溜まる）
    if (speed < 240 && inkVal > 0.25 && radius >= 3.0) {
      const dwell = Math.pow(clamp(1.0 - speed / 240, 0, 1), 1.6);
      const poolAlpha = clamp(dwell * 0.065 * (0.65 + state.inkDensity * 0.55) * (1.0 - dry * 0.7), 0.015, 0.095);
      sCtx.save();
      const pg = sCtx.createRadialGradient(x + sideShiftX, y + sideShiftY, 0.4, x + sideShiftX, y + sideShiftY, radius * 0.82);
      pg.addColorStop(0, state.color);
      pg.addColorStop(0.65, state.color);
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      sCtx.fillStyle = pg;
      sCtx.globalAlpha = poolAlpha;
      sCtx.beginPath();
      sCtx.arc(x + sideShiftX, y + sideShiftY, radius * 0.82, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.restore();
    }
  }

  // 起筆の打ち込み（斜め43°で紙面に当てたティアドロップ）
  function drawEntryDab(sCtx, bCtx, pt, w, inkT) {
    initBristleAt(pt, w);
    stampFootprint(
      sCtx, bCtx,
      pt.x, pt.y,
      w * 0.96,
      bristleAngle,
      inkT,
      0,
      pt.p != null ? pt.p : 0.6,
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
    const stepPx = clamp(avgW * lerp(0.11, 0.18, dryEst), 1.2, 12.0);
    const steps = Math.max(1, Math.min(48, Math.ceil(dist / stepPx)));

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

      const ang = updateBristlePhysics({ x, y, p, tx: p1.tx, ty: p1.ty }, w);
      stampFootprint(sCtx, bCtx, x, y, w, ang, ink, sp, p, curDist, curToEnd, exitSpeed, isFastExit, p1.tx, p1.ty);
    }

    // 飛白の連続毛筋：低水量または乾き始めた区間では細い毛束ラインを連続描画し、本物の掠れ筋にする
    const water = clamp(state.waterAmount != null ? state.waterAmount : 0.45, 0, 1.5);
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

  function catmullRom1D(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      (2 * p1) +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  }

  function smoothResampleSpline(points, stepPx = 2.0) {
    if (!points || points.length <= 2) return points ? points.slice() : [];
    const dense = [];
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const steps = Math.max(1, Math.min(28, Math.ceil(segLen / stepPx)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        dense.push({
          x: catmullRom1D(p0.x, p1.x, p2.x, p3.x, t),
          y: catmullRom1D(p0.y, p1.y, p2.y, p3.y, t),
          p: clamp(lerp(p1.p, p2.p, t), 0.02, 1.0),
          tx: lerp(p1.tx || 0, p2.tx || 0, t),
          ty: lerp(p1.ty || 0, p2.ty || 0, t),
          speed: lerp(p1.speed || 0, p2.speed || 0, t),
          inkStart: lerp(p1.inkStart != null ? p1.inkStart : strokeStartInk, p2.inkStart != null ? p2.inkStart : strokeStartInk, t),
          inkEnd: lerp(p1.inkEnd != null ? p1.inkEnd : state.bellyInk, p2.inkEnd != null ? p2.inkEnd : state.bellyInk, t),
          dist: 0
        });
      }
    }
    dense.push({ ...points[points.length - 1], dist: 0 });
    for (let i = 1; i < dense.length; i++) {
      dense[i].dist = dense[i - 1].dist + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y);
    }
    return dense;
  }

  // 確定時の整筆：描画中と全く同じティアドロップ・チップエンジンでリプレイし、
  // 終筆の「払い」テーパーと曲線だけを自然に整える（見た目のギャップゼロ）
  function replayStrokeWithExitShaping(points) {
    if (!points || points.length < 2) return;

    const tailStart = Math.max(1, points.length - Math.min(6, Math.max(2, Math.floor(points.length * 0.25))));
    let sumSpeed = 0;
    let count = 0;
    for (let i = tailStart; i < points.length; i++) {
      sumSpeed += points[i].speed || 0;
      count++;
    }
    const exitSpeed = count > 0 ? sumSpeed / count : 0;
    const isFastExit = exitSpeed > 600;

    const pts = smoothResampleSpline(points, 2.0);
    const totalDist = pts[pts.length - 1].dist || 1;

    const lastP = pts[pts.length - 1].p != null ? pts[pts.length - 1].p : 0.5;
    const liftWinStart = Math.max(0, pts.length - Math.min(18, Math.max(4, Math.floor(pts.length * 0.30))));
    let tailPeakP = lastP;
    for (let i = liftWinStart; i < pts.length; i++) {
      const pv = pts[i].p != null ? pts[i].p : 0.5;
      if (pv > tailPeakP) tailPeakP = pv;
    }
    const exitLift = clamp((tailPeakP - lastP - 0.09) / 0.44, 0, 1);

    const widths = pts.map((p, idx) => {
      const distToEnd = Math.max(0, totalDist - p.dist);
      return computeWidth(p.p, p.speed || 0, p.dist, distToEnd, idx === pts.length - 1, exitSpeed, exitLift);
    });
    // 押さえの筆圧ピークを潰さないよう、移動平均は行わず生の幅変化をそのまま活かす

    strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    bleedCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeMaskCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    resetStrokeGeometry();

    drawEntryDab(strokeCtx, bleedCtx, pts[0], widths[0], pts[0].inkStart != null ? pts[0].inkStart : strokeStartInk);

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const w = widths[i];
      const distToEnd = Math.max(0, totalDist - p.dist);
      const ink = p.inkEnd != null ? p.inkEnd : state.bellyInk;
      const ang = updateBristlePhysics(p, w);
      stampFootprint(strokeCtx, bleedCtx, p.x, p.y, w, ang, ink, p.speed || 0, p.p != null ? p.p : 0.5, p.dist, distToEnd, exitSpeed, isFastExit, p.tx, p.ty);
    }
  }

  // Pointer & stroke state
  let drawing = false;
  let activePointerId = null;
  let rawPoints = [];
  let lastPoint = null;
  let lastErased = null;
  let smoothedSpeed = 0;
  let strokeStartInk = 1.0;
  let tipLagX = null;
  let tipLagY = null;
  let rafPending = false;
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
    if (!layer || !points || points.length === 0 || !paperCapData) return;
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
      const hy = clamp((wy * 0.5) | 0, 0, paperHeightH - 1);
      const hRow = hy * paperHeightW;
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
        const hx = clamp((wx * 0.5) | 0, 0, paperHeightW - 1);
        capLocal[idx] = paperCapData[hRow + hx];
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
      compositeDisplay(drawing && state.tool === 'brush');
    }
    if (activeWetJobs.length > 0) {
      wetRafId = requestAnimationFrame(stepWetDiffusion);
    }
  }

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

  const HAIR_COLORS = {
    langhao: [142, 92, 46],   // 狼毫：赤茶〜琥珀色
    jianhao: [112, 94, 72],   // 兼毫：混毛
    yanghao: [232, 224, 206]  // 羊毫：白〜生成り
  };

  function hexToRgbTuple(hex) {
    const h = (hex || '#0D0C0B').replace('#', '');
    const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const n = parseInt(v, 16);
    if (Number.isNaN(n)) return [13, 12, 11];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return `rgb(${Math.round(lerp(a[0], b[0], k))},${Math.round(lerp(a[1], b[1], k))},${Math.round(lerp(a[2], b[2], k))})`;
  }

  function resizeBrush3DOverlay() {
    const c = el.brush3dCanvas;
    if (!c || !el.stage) return null;
    const rect = el.stage.getBoundingClientRect();
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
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
    showToast(
      currentLang === 'en' ? `Tilt calibrated (X ${_tx}° / Y ${_ty}°)`
      : currentLang === 'zh-Hant' ? `已校準垂直（X ${_tx}° / Y ${_ty}°）`
      : currentLang === 'zh-Hans' ? `已校准垂直（X ${_tx}° / Y ${_ty}°）`
      : `垂直を補正しました（X ${_tx}° / Y ${_ty}°）`
    );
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
    const sRect = el.stage.getBoundingClientRect();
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
      if (el.diagTilt) el.diagTilt.textContent = `${Math.round(calTX)}° / ${Math.round(calTY)}°`;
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
    ctx.clearRect(0, 0, c.width, c.height);

    if (!state.showBrush3D || !brush3dState.visible || state.tool !== 'brush') {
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
    const waterNorm = clamp(state.waterAmount != null ? state.waterAmount : 0.45, 0, 1.5) / 1.5;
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
    tilt: null      // null=未検出, true=傾き対応, false=非対応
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
      } else if (coarse) {
        hwCaps.pointerType = 'touch';
        hwCaps.pressure = false;
        hwCaps.tilt = false;
      }
    }
  }
  function updateHardwareAdaptiveUI() {
    const elP = document.getElementById('hwItemPressure');
    const elT = document.getElementById('hwItemTilt');
    const elPs = document.getElementById('hwItemPseudo');
    const btnCal = document.getElementById('btnOpenPressureCal');
    const rowTilt = document.getElementById('rowTiltSens');
    const curveBox = document.getElementById('curveBox');
    const pseudoNote = document.getElementById('pseudoCurveNote');

    const hasP = hwCaps.pressure === true;
    const hasT = hwCaps.tilt === true;
    if (elP) {
      elP.hidden = !hasP;
      elP.classList.toggle('is-on', hasP);
      elP.title = '実筆圧モード';
    }
    if (elPs) {
      elPs.hidden = hasP;
      elPs.classList.toggle('is-pseudo', !hasP);
      elPs.title = '速度・転折ベースの擬似筆圧モード';
    }
    if (elT) {
      elT.hidden = !hasT;
      elT.classList.toggle('is-on', hasT);
      elT.title = '傾きセンサー対応';
    }
    if (btnCal) {
      const canCal = hwCaps.pressure === true || hwCaps.tilt === true;
      const hasTiltCal = Math.abs(state.tiltOffsetX || 0) > 0.5 || Math.abs(state.tiltOffsetY || 0) > 0.5;
      btnCal.hidden = !canCal;
      const calLbl = document.getElementById('btnOpenPressureCalLabel');
      if (calLbl) {
        const dd = (typeof I18N !== 'undefined' && I18N[currentLang]) ? I18N[currentLang] : null;
        calLbl.textContent = (state.pressureCal || hasTiltCal)
          ? (dd && dd.hwCalBtnDone || '補正 (済)')
          : (dd && dd.hwCalBtn || '補正');
      }
    }
    if (rowTilt) rowTilt.hidden = hwCaps.tilt !== true;
    if (curveBox) curveBox.classList.toggle('is-pseudo', hwCaps.pressure === false);
    if (pseudoNote) pseudoNote.hidden = hwCaps.pressure !== false;
  }
  let strokeHasRealPressure = false;
  let pseudoFirstHwP = null;
  let pseudoState = null;

  // 純粋関数：擬似筆圧の初期状態を生成
  function createPseudoState(x, y, tSec, isMouse) {
    return {
      lastX: x, lastY: y, lastT: tSec, startT: tSec,
      smoothP: isMouse ? 0.50 : 0.58,
      smoothSpeed: 0, prevSpeed: 0,
      prevUx: 0, prevUy: 0, hasDir: false,
      turnBoost: 0
    };
  }

  // 純粋関数：前回状態と入力サンプルから次状態と擬似筆圧を算出（副作用なし）
  function stepPseudoPressure(prev, sample) {
    const { x, y, tSec, viewScale, isMouse } = sample;
    const rawDt = prev.lastT != null ? Math.max(0, tSec - prev.lastT) : 0.016;
    const dxRaw = prev.lastX != null ? (x - prev.lastX) : 0;
    const dyRaw = prev.lastY != null ? (y - prev.lastY) : 0;
    const dist = Math.hypot(dxRaw, dyRaw);
    const instSpeed = (dist * viewScale) / Math.max(rawDt, 0.008);
    const speedAlpha = 1 - Math.exp(-rawDt / 0.048);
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

    const speedFloor = isMouse ? 90 : 80;
    const speedCeil = isMouse ? 1400 : 1150;
    const pHigh = isMouse ? 0.86 : 0.84;
    const pLow = isMouse ? 0.14 : 0.22;
    const sLin = clamp((smoothSpeed - speedFloor) / (speedCeil - speedFloor), 0, 1);
    const sCurve = sLin * sLin * (3 - 2 * sLin);
    let targetP = lerp(pHigh, pLow, Math.pow(sCurve, isMouse ? 0.96 : 1.00));

    const accel = (smoothSpeed - prevSpeed) / Math.max(rawDt, 0.012);
    const accelBias = clamp(-accel / 5200, -0.18, 0.09);
    targetP = clamp(targetP + accelBias + turnBoost, pLow, pHigh);

    const heldSec = prev.startT != null ? Math.max(0, tSec - prev.startT) : 0;
    const dwT = clamp((240 - smoothSpeed) / (240 - 70), 0, 1);
    const dwellGate = dwT * dwT * (3 - 2 * dwT);
    if (dwellGate > 0 && heldSec > 0.05) {
      const dwellBoost = clamp((heldSec - 0.05) / 0.26, 0, 1);
      const dwellTarget = lerp(0.60, isMouse ? 0.86 : 0.80, dwellBoost);
      targetP = lerp(targetP, Math.max(targetP, dwellTarget), dwellGate);
    }

    const entryP = isMouse ? 0.50 : 0.58;
    if (heldSec < 0.085) {
      const entryEase = heldSec / 0.085;
      targetP = lerp(entryP, targetP, entryEase * entryEase * (3 - 2 * entryEase));
    }

    const pTau = targetP < prev.smoothP
      ? (isMouse ? 0.036 : 0.050)
      : (isMouse ? 0.080 : 0.105);
    const alpha = 1 - Math.exp(-rawDt / pTau);
    const smoothP = lerp(prev.smoothP, targetP, alpha);
    const pressure = clamp(smoothP, pLow, pHigh);

    return {
      pressure,
      next: {
        lastX: x, lastY: y, lastT: tSec, startT: prev.startT,
        smoothP, smoothSpeed, prevSpeed, prevUx, prevUy, hasDir, turnBoost
      }
    };
  }

  function sampleToPoint(e, tSec) {
    const coords = getCanvasCoords(e);
    const hwP = typeof e.pressure === 'number' ? e.pressure : 0;
    const isMouse = e.pointerType === 'mouse';
    const isPen = e.pointerType === 'pen';
    if (!drawing || rawPoints.length === 0) {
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
      updateHardwareAdaptiveUI();
      pseudoFirstHwP = hwP;
      pseudoState = createPseudoState(coords.x, coords.y, tSec, isMouse);
    } else if (!isMouse && hwP > 0) {
      if (isPen && Math.abs(hwP - 0.5) > 0.015) {
        strokeHasRealPressure = true;
        if (hwCaps.pressure !== true) { hwCaps.pressure = true; updateHardwareAdaptiveUI(); }
      } else if (pseudoFirstHwP != null && Math.abs(hwP - pseudoFirstHwP) > 0.04) {
        // タッチでも実際に筆圧が連続変化した端末（Force Touch等）だけ実筆圧へ切り替え
        strokeHasRealPressure = true;
        if (hwCaps.pressure !== true) { hwCaps.pressure = true; updateHardwareAdaptiveUI(); }
      }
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

    const smoothFactor = clamp(state.smoothLevel, 0, 1);
    fX.minCutoff = lerp(8.0, 1.8, smoothFactor);
    fY.minCutoff = lerp(8.0, 1.8, smoothFactor);

    const fx = fX.filter(coords.x, tSec);
    const fy = fY.filter(coords.y, tSec);
    const fpFiltered = fP.filter(rawP, tSec);
    const fp = strokeHasRealPressure
      ? (rawP > fpFiltered ? rawP : lerp(rawP, fpFiltered, 0.35))
      : rawP;
    const ftx = fTX.filter(rawTX, tSec);
    const fty = fTY.filter(rawTY, tSec);

    const targetX = lerp(coords.x, fx, clamp(0.22 + smoothFactor * 0.52, 0.22, 0.74));
    const targetY = lerp(coords.y, fy, clamp(0.22 + smoothFactor * 0.52, 0.22, 0.74));

    // 穂先のしなり（遅れを抑えてペン先に追従させる）
    if (tipLagX === null || tipLagY === null) {
      tipLagX = targetX;
      tipLagY = targetY;
    } else {
      const follow = clamp(0.84 - fp * 0.16, 0.62, 0.86);
      tipLagX = lerp(tipLagX, targetX, follow);
      tipLagY = lerp(tipLagY, targetY, follow);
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
    return { x: tipLagX, y: tipLagY, p: fp, tx: ftx, ty: fty, t: tSec, speed: 0, dist: 0 };
  }

  // 吸い取り紙：和紙の凹凸（凸部から先に吸収）と筆圧に応じて墨を柔らかく吸い取る
  function eraseSegment(layer, p0, p1) {
    if (!layer || !p1) return;
    const r = Math.max(16, state.brushSize * 0.85);
    const press = clamp(p1.p != null ? p1.p : 0.55, 0.15, 1.0);
    const strength = clamp(0.11 + press * 0.24, 0.08, 0.40);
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

    const wGain = 0.22 + clamp(state.waterAmount, 0, 1.5) * 0.60;
    const step = Math.max(1, Math.round(1.0 + wGain * 1.4));
    const blendBase = clamp(0.18 + wGain * 0.22, 0.14, 0.42);
    const cx = pt.x - sx;
    const cy = pt.y - sy;
    const rSq = r * r;

    const out = new Uint8ClampedArray(src);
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

  function stampRakkanSeal(layer, cx, cy) {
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

        function onPointerDown(e) {
    if (state.penOnly && e.pointerType !== 'pen') return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();

    if (typeof closeAllPopovers === 'function') {
      closeAllPopovers();
    } else {
      if (!window._platePopPinned) { const _pp = document.getElementById('platePopover'); if (_pp) _pp.classList.remove('open'); }
    }

    drawing = true;
    activePointerId = e.pointerId;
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
      strokeMaskCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
    strokeHasCross = false;
    baseCompDirty = true;

    const pt = sampleToPoint(e, tSec);
    pt.inkStart = strokeStartInk;
    pt.inkEnd = state.bellyInk;
    pt.tipsSnap = state.tips.slice();
    rawPoints.push(pt);

    if (state.tool === 'eraser') {
      pushHistory(false);
      lastErased = pt;
      eraseSegment(getActiveLayer(), null, pt);
      scheduleDisplay(false);
    } else if (state.tool === 'waterBrush') {
      pushHistory(false);
      lastErased = pt;
      applyWaterBrush(getActiveLayer(), pt);
      scheduleDisplay(false);
    } else if (state.tool === 'seal') {
      pushHistory(false);
      stampRakkanSeal(getActiveLayer(), pt.x, pt.y);
      renderLayerList();
      compositeDisplay(false);
      drawing = false;
      activePointerId = null;
      showToast('落款を押印しました');
    } else {
      if (!state.infiniteInk && state.bellyInk <= 0.02) {
        showToast('墨が切れました（R / 硯ボタンで墨つぎ）');
      }
      lastPoint = pt;
      renderSegmentToBuffers(strokeCtx, bleedCtx, pt, pt, strokeStartInk, state.bellyInk, state.tips, true, false, 9999, 0);
      scheduleDisplay(true);
    }
  }

  function onPointerMove(e) {
    if (!drawing || e.pointerId !== activePointerId) return;
    e.preventDefault();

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

      if (dist < 1.2) continue;

      const startInkAtSeg = state.bellyInk;
      consumeInk(dist, pt.p);
      pt.inkStart = startInkAtSeg;
      pt.inkEnd = state.bellyInk;
      pt.tipsSnap = state.tips.slice();

      const isFirst = rawPoints.length === 1;
      const prevPt = lastPoint;
      rawPoints.push(pt);

      // 高速移動時はサブステップ補間でリアルタイムプレビューの折れ線を防ぐ
      const subSteps = dist > 7 ? Math.min(8, Math.ceil(dist / 5)) : 1;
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

  function finishStroke(e) {
    if (!drawing || (e && e.pointerId !== activePointerId)) return;
    drawing = false;
    activePointerId = null;
    try { if (e) el.displayCanvas.releasePointerCapture(e.pointerId); } catch (_) {}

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
      }

      const layer = getActiveLayer();
      const paper = getCurrentPaper();
      const useLightBleed = paper.dark || hexLuminance(state.color) > 0.55;

      const strokeAlpha = composeActiveStrokeBuffer();
      layer.ctx.save();
      layer.ctx.globalCompositeOperation = useLightBleed ? 'source-over' : 'multiply';
      layer.ctx.globalAlpha = strokeAlpha;
      layer.ctx.drawImage(strokeCompCanvas, 0, 0);
      layer.ctx.restore();

      // SVG書き出し用に可変幅アウトライン用ストロークを記録
      if (!layer.vectorStrokes) layer.vectorStrokes = [];
      const vPts = [];
      const stepKeep = Math.max(1, Math.floor(rawPoints.length / 260));
      for (let i = 0; i < rawPoints.length; i++) {
        if (i !== 0 && i !== rawPoints.length - 1 && (i % stepKeep) !== 0) continue;
        const p = rawPoints[i];
        const distToEnd = Math.max(0, (rawPoints[rawPoints.length - 1].dist || 0) - (p.dist || 0));
        const w = Math.max(1.2, computeWidth(p.p != null ? p.p : 0.5, p.speed || 0, p.dist || 0, distToEnd, i === rawPoints.length - 1, p.speed || 0));
        vPts.push({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), w: Number(w.toFixed(2)) });
      }
      if (vPts.length >= 1) {
        layer.vectorStrokes.push({
          color: state.color,
          opacity: Number(clamp(strokeAlpha, 0.05, 1.0).toFixed(3)),
          points: vPts
        });
      }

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
      strokeMaskCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCrossCtx.clearRect(0, 0, state.sheetW, state.sheetH);
      strokeCtx.clearRect(0, 0, state.sheetW, state.sheetH);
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
    state.tool = tool;
    el.toolBrush.classList.toggle('active', tool === 'brush');
    el.toolEraser.classList.toggle('active', tool === 'eraser');
    if (el.toolWaterBrush) el.toolWaterBrush.classList.toggle('active', tool === 'waterBrush');
    const tsEl = document.getElementById('toolSeal');
    if (tsEl) tsEl.classList.toggle('active', tool === 'seal');
    el.displayCanvas.style.cursor = tool === 'eraser' ? 'cell' : (tool === 'waterBrush' ? 'grab' : (tool === 'seal' ? 'pointer' : 'crosshair'));
  }

  function refillInk() {
    state.bellyInk = 1.0;
    state.tips.fill(1.0);
    bristleSplit = 0;
    bristleTwist = 0;
    updateInkUI();
    renderBrush3D();
    showToast('墨をつぎました');
  }

  function getColorMeta(hex) {
    const lower = hex.toLowerCase();
    return COLORS.find(c => c.hex.toLowerCase() === lower) || { name: '自由色', hex };
  }

  function updateColorHeader(hex, nameOverride) {
    const meta = getColorMeta(hex);
    if (el.colorPopPreview) el.colorPopPreview.style.background = hex;
    if (el.colorPopName) el.colorPopName.textContent = nameOverride || meta.name;
    if (el.colorPopHex) el.colorPopHex.textContent = hex.toUpperCase();
  }

  function recolorLayerCanvas(layer, newHex) {
    if (!layer || !layer.canvas) return;
    const c = document.createElement('canvas');
    c.width = layer.canvas.width;
    c.height = layer.canvas.height;
    const cx = c.getContext('2d');
    cx.drawImage(layer.canvas, 0, 0);
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = newHex;
    cx.fillRect(0, 0, c.width, c.height);
    layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    layer.ctx.drawImage(c, 0, 0);
    layer.paletteColor = newHex;
    if (layer.vectorStrokes) {
      layer.vectorStrokes = layer.vectorStrokes.map(s => ({ ...s, color: newHex }));
    }
  }

  function syncSwatchGridUI() {
    if (!el.swatchGrid) return;
    const btns = el.swatchGrid.querySelectorAll('.swatch');
    btns.forEach((btn, idx) => {
      const slot = COLORS[idx];
      if (!slot) return;
      btn.style.background = slot.hex;
      btn.dataset.hex = slot.hex;
      btn.classList.toggle('active', idx === state.activePaletteIdx);
    });
  }

  function applyPaletteSlotColor(idx, newHex) {
    if (idx < 0 || idx >= COLORS.length) return;
    COLORS[idx].hex = newHex;
    syncSwatchGridUI();
    for (const l of state.layers) {
      const lp = l.paletteIdx != null ? l.paletteIdx : 0;
      if (lp === idx) {
        recolorLayerCanvas(l, newHex);
      }
    }
    if (state.activePaletteIdx === idx) {
      state.color = newHex;
      buildBrushTipAtlas(newHex);
      el.colorDot.style.background = newHex;
      el.customColor.value = newHex;
      updateColorHeader(newHex, COLORS[idx].name);
      updateDeskToolsUI();
      renderBrush3D();
    }
    compositeDisplay(false);
    renderLayerList();
  }

  function selectPaletteSlot(idx, fromUser = true) {
    if (idx < 0 || idx >= COLORS.length) return;
    state.activePaletteIdx = idx;
    const hex = COLORS[idx].hex;
    state.color = hex;
    buildBrushTipAtlas(hex);
    el.colorDot.style.background = hex;
    el.customColor.value = hex;
    syncSwatchGridUI();
    updateColorHeader(hex, COLORS[idx].name);
    if (fromUser) {
      if (state.linkedPalette) {
        // パレット選択は「今からこの色で上に描く」操作：
        // 最上位に同じ色があればそこへ。間に別色が挟まっていれば（赤→青→赤など）
        // 自動で同色の新規レイヤーを最上位に作成（既存の下の層へ戻る場合は左バーの色版ドットをクリック）
        const topLayer = state.layers[state.layers.length - 1];
        const topSlot = topLayer ? (topLayer.paletteIdx != null ? topLayer.paletteIdx : 0) : -1;
        const sameLayers = state.layers.filter(l => (l.paletteIdx != null ? l.paletteIdx : 0) === idx);
        const hasEmptySame = sameLayers.find(l => (!l.vectorStrokes || l.vectorStrokes.length === 0));
        let target = null;
        if (topLayer && topSlot === idx) {
          target = topLayer;
        } else if (hasEmptySame && state.layers.length >= 8) {
          target = hasEmptySame;
        } else if (sameLayers.length === 0 || state.layers.length < 8) {
          pushHistory(true);
          const baseName = (COLORS[idx] && COLORS[idx].name) ? COLORS[idx].name : `色 ${idx + 1}`;
          const nextNum = sameLayers.length + 1;
          const slotName = sameLayers.length > 0 ? `${baseName} ${nextNum}` : baseName;
          target = createLayer(slotName);
          target.paletteIdx = idx;
          target.paletteColor = hex;
          state.layers.push(target);
        } else {
          target = sameLayers[sameLayers.length - 1];
        }
        state.activeLayerId = target.id;
        compositeDisplay(false);
        renderLayerList();
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      } else {
        const active = getActiveLayer();
        if (active) {
          active.paletteIdx = idx;
          recolorLayerCanvas(active, hex);
          compositeDisplay(false);
          renderLayerList();
        }
      }
    }
    updateDeskToolsUI();
    renderBrush3D();
  }

  function setColor(hex, fromUser = true) {
    const lower = String(hex || '').toLowerCase();
    const matchIdx = COLORS.findIndex(c => c.hex.toLowerCase() === lower);
    if (matchIdx !== -1 && fromUser) {
      selectPaletteSlot(matchIdx, true);
      return;
    }
    applyPaletteSlotColor(state.activePaletteIdx, hex);
  }

  function initControls() {
    // Curated 8-Color Swatches
    COLORS.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.className = 'swatch' + (idx === state.activePaletteIdx ? ' active' : '');
      btn.style.background = c.hex;
      btn.title = c.name + '（右クリックで色変更）';
      btn.setAttribute('aria-label', c.name);
      btn.dataset.hex = c.hex;
      btn.dataset.idx = String(idx);
      btn.onclick = () => selectPaletteSlot(idx, true);
      btn.oncontextmenu = (e) => {
        e.preventDefault();
        selectPaletteSlot(idx, true);
        if (el.customColor) el.customColor.click();
      };
      btn.onmouseenter = () => updateColorHeader(COLORS[idx].hex, COLORS[idx].name);
      btn.onmouseleave = () => updateColorHeader(COLORS[state.activePaletteIdx].hex, COLORS[state.activePaletteIdx].name);
      el.swatchGrid.appendChild(btn);
    });
    updateOrientIcon();
    updateBrushSizeDot();
    updateColorHeader(state.color);
    el.customColor.oninput = (e) => applyPaletteSlotColor(state.activePaletteIdx, e.target.value);
    const btnResetPaletteEl = document.getElementById('btnResetPalette');
    if (btnResetPaletteEl) {
      btnResetPaletteEl.onclick = () => {
        DEFAULT_COLORS.forEach((def, idx) => {
          applyPaletteSlotColor(idx, def.hex);
        });
        showToast('パレットを初期色に戻しました');
      };
    }
    const splitSliderEl = document.getElementById('splitSlider');
    const splitStrengthValEl = document.getElementById('splitStrengthVal');
    if (splitSliderEl) {
      splitSliderEl.oninput = (e) => {
        const pct = clamp(Math.round(Number(e.target.value)), 0, 100);
        state.splitStrength = pct / 100;
        if (splitStrengthValEl) splitStrengthValEl.textContent = pct + '%';
      };
    }
    const sheenSliderEl = document.getElementById('sheenSlider');
    const sheenStrengthValEl = document.getElementById('sheenStrengthVal');
    if (sheenSliderEl) {
      sheenSliderEl.oninput = (e) => {
        const pct = clamp(Math.round(Number(e.target.value)), 0, 100);
        state.sheenStrength = pct / 100;
        if (sheenStrengthValEl) sheenStrengthValEl.textContent = pct + '%';
      };
    }

    // Paper grid
    PAPERS.forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'paper-chip' + (p.id === state.paperId ? ' active' : '');
      btn.textContent = p.name;
      btn.style.background = p.bg;
      btn.style.color = p.dark ? '#F0ECE4' : '#1F1D1B';
      btn.onclick = () => {
        state.paperId = p.id;
        state.paperBleed = Number.isFinite(p.absorb) ? p.absorb : 0.90;
        syncPaperBleedUI();
        state.customBg = null;
        if (el.customPaperBg) el.customPaperBg.value = p.bg;
        el.paperGrid.querySelectorAll('.paper-chip').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
      };
      el.paperGrid.appendChild(btn);
    });
    if (el.customPaperBg) {
      el.customPaperBg.oninput = (e) => {
        state.customBg = e.target.value;
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
      };
    }
    if (el.btnLoadPaperTex && el.paperTexInput) {
      el.btnLoadPaperTex.onclick = () => el.paperTexInput.click();
      el.paperTexInput.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            state.customPaperImg = img;
            if (el.btnClearPaperTex) el.btnClearPaperTex.style.display = 'inline-flex';
            renderPaper();
            compositeDisplay(false);
            showToast('紙画像を読み込みました');
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      };
    }
    if (el.btnClearPaperTex) {
      el.btnClearPaperTex.onclick = () => {
        state.customPaperImg = null;
        el.btnClearPaperTex.style.display = 'none';
        renderPaper();
        compositeDisplay(false);
        showToast('標準の和紙に戻しました');
      };
    }
    if (el.btnResetPaperBg) {
      el.btnResetPaperBg.onclick = () => {
        state.customBg = null;
        const base = PAPERS.find(p => p.id === state.paperId) || PAPERS[0];
        if (el.customPaperBg) el.customPaperBg.value = base.bg;
        renderPaper();
        renderLayerList();
        drawPressureCurve();
        renderBrush3D();
        compositeDisplay(false);
      };
    }

    // 毛質（硬さ・柔らかさ 連続アナログ＋プリセット同期）
    const hairSliderEl = document.getElementById('hairSlider');
    const hairSoftnessValEl = document.getElementById('hairSoftnessVal');
    const tipSliderEl = document.getElementById('tipSlider');
    const tipLengthValEl = document.getElementById('tipLengthVal');

    const updateHairTipRailUI = () => {
      const hs = clamp(state.hairSoftness, 0, 1);
      const tl = clamp(state.tipLengthRatio, 0, 1);

      if (el.hairIconPath) {
        const x0 = lerpNum(12, 7, hs).toFixed(1);
        const qx = lerpNum(12, 7, hs).toFixed(1);
        const qy = lerpNum(11.3, 16.5, hs).toFixed(1);
        const ex = lerpNum(12, 18.5, hs).toFixed(1);
        el.hairIconPath.setAttribute('d', `M${x0} 4.5 Q ${qx} ${qy} ${ex} 18.2`);
      }
      if (el.hairBars) {
        const lv = hs < 0.34 ? 1 : hs < 0.67 ? 2 : 3;
        el.hairBars.querySelectorAll('.rail-seg').forEach((seg, i) => {
          seg.style.background = i < lv ? 'var(--fg-main)' : 'var(--border)';
          seg.style.opacity = i < lv ? '0.85' : '0.45';
        });
      }
      if (hairSliderEl) hairSliderEl.value = String(Math.round(hs * 100));
      if (hairSoftnessValEl) hairSoftnessValEl.textContent = Math.round(hs * 100) + '%';

      if (el.tipIconPath) {
        const tipY = lerpNum(14.2, 21.4, tl).toFixed(1);
        const midY = lerpNum(11.5, 17.5, tl).toFixed(1);
        const ctrlY = lerpNum(9.5, 12.0, tl).toFixed(1);
        const halfW = lerpNum(2.5, 2.3, tl);
        const xL = (10 - halfW).toFixed(1);
        const xR = (10 + halfW).toFixed(1);
        const bulge = lerpNum(3.6, 3.0, tl);
        const bxL = (10 - bulge).toFixed(1);
        const bxR = (10 + bulge).toFixed(1);
        el.tipIconPath.setAttribute(
          'd',
          `M${xL} 6.5 L${xR} 6.5 C${bxR} ${ctrlY} ${(10 + halfW * 0.95).toFixed(1)} ${midY} 10 ${tipY} C${(10 - halfW * 0.95).toFixed(1)} ${midY} ${bxL} ${ctrlY} ${xL} 6.5 Z`
        );
        const mEl = document.getElementById('tipMeasurePath');
        const mEnd = lerpNum(14.0, 21.0, tl).toFixed(1);
        if (mEl) mEl.setAttribute('d', `M17.5 6.5 V${mEnd} M16 6.5 H19 M16 ${mEnd} H19`);
      }
      if (el.tipBars) {
        const lv = tl < 0.34 ? 1 : tl < 0.67 ? 2 : 3;
        el.tipBars.querySelectorAll('.rail-seg').forEach((seg, i) => {
          seg.style.background = i < lv ? 'var(--fg-main)' : 'var(--border)';
          seg.style.opacity = i < lv ? '0.85' : '0.45';
        });
      }
      if (tipSliderEl) tipSliderEl.value = String(Math.round(tl * 100));
      if (tipLengthValEl) tipLengthValEl.textContent = Math.round(tl * 100) + '%';
    };

    const applyHairSoftness = (ratio) => {
      const hs = clamp(Number(ratio), 0, 1);
      if (!Number.isFinite(hs)) return;
      state.hairSoftness = hs;
      const a = hs <= 0.5 ? CURVE_PRESETS.langhao : CURVE_PRESETS.jianhao;
      const b = hs <= 0.5 ? CURVE_PRESETS.jianhao : CURVE_PRESETS.yanghao;
      const k = hs <= 0.5 ? hs * 2 : (hs - 0.5) * 2;
      state.pressureCurve = [
        { x: lerpNum(a[0].x, b[0].x, k), y: lerpNum(a[0].y, b[0].y, k) },
        { x: lerpNum(a[1].x, b[1].x, k), y: lerpNum(a[1].y, b[1].y, k) }
      ];
      state.curvePreset = hs < 0.34 ? 'langhao' : hs < 0.67 ? 'jianhao' : 'yanghao';
      document.querySelectorAll('[data-curve]').forEach(btn => {
        const target = btn.dataset.curve === 'langhao' ? 0 : btn.dataset.curve === 'jianhao' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(hs - target) <= 0.08);
      });
      updateHairTipRailUI();
      drawPressureCurve();
      renderBrush3D();
    };

    const applyHairPreset = (key) => {
      const rMap = { langhao: 0, jianhao: 0.5, yanghao: 1 };
      if (!(key in rMap)) return;
      applyHairSoftness(rMap[key]);
    };

    document.querySelectorAll('[data-curve]').forEach(btn => {
      btn.onclick = () => applyHairPreset(btn.dataset.curve);
    });
    if (hairSliderEl) {
      hairSliderEl.oninput = (e) => applyHairSoftness(Number(e.target.value) / 100);
    }

    // 穂の長さ（連続アナログ＋短鋒・中鋒・長鋒プリセット同期）
    const applyTipLengthRatio = (ratio) => {
      const tl = clamp(Number(ratio), 0, 1);
      if (!Number.isFinite(tl)) return;
      state.tipLengthRatio = tl;
      state.tipLength = tl < 0.34 ? 'short' : tl < 0.67 ? 'medium' : 'long';
      document.querySelectorAll('.tip-len-btn').forEach(btn => {
        const target = btn.dataset.tiplen === 'short' ? 0 : btn.dataset.tiplen === 'medium' ? 0.5 : 1;
        btn.classList.toggle('active', Math.abs(tl - target) <= 0.08);
      });
      updateHairTipRailUI();
      renderBrush3D();
    };

    const applyTipLength = (lenKey) => {
      const rMap = { short: 0, medium: 0.5, long: 1 };
      if (!(lenKey in rMap)) return;
      applyTipLengthRatio(rMap[lenKey]);
    };

    document.querySelectorAll('.tip-len-btn').forEach(btn => {
      btn.onclick = () => applyTipLength(btn.dataset.tiplen);
    });
    if (tipSliderEl) {
      tipSliderEl.oninput = (e) => applyTipLengthRatio(Number(e.target.value) / 100);
    }

    el.btnCurveReset.onclick = () => applyHairPreset('jianhao');

    const curveToNorm = (e) => {
      const rect = el.pressureCurveCanvas.getBoundingClientRect();
      const pad = 10;
      const x = clamp(((e.clientX - rect.left) - pad) / Math.max(1, rect.width - pad * 2), 0, 1);
      const y = clamp(1 - ((e.clientY - rect.top) - pad) / Math.max(1, rect.height - pad * 2), 0, 1);
      return { x, y };
    };

    const findNearestCurvePt = (e, hitPx) => {
      const pts = ensureSplineCurve();
      const rect = el.pressureCurveCanvas.getBoundingClientRect();
      const pad = 10;
      const iw = Math.max(1, rect.width - pad * 2);
      const ih = Math.max(1, rect.height - pad * 2);
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let bestIdx = -1;
      let bestDist = hitPx;
      pts.forEach((p, idx) => {
        const px = pad + p.x * iw;
        const py = pad + (1 - p.y) * ih;
        const d = Math.hypot(mx - px, my - py);
        if (d <= bestDist) { bestDist = d; bestIdx = idx; }
      });
      return bestIdx;
    };

    el.pressureCurveCanvas.onpointerdown = (e) => {
      e.preventDefault();
      const pts = ensureSplineCurve();
      const hitIdx = findNearestCurvePt(e, 18);
      const now = performance.now();
      if (hitIdx > 0 && hitIdx < pts.length - 1 && hitIdx === lastCurveTapIdx && now - lastCurveTapTime < 340) {
        // 中間点をダブルタップで削除
        pts.splice(hitIdx, 1);
        lastCurveTapIdx = -1;
        draggingCurveIdx = -1;
        drawPressureCurve();
        return;
      }
      lastCurveTapTime = now;
      lastCurveTapIdx = hitIdx;
      el.pressureCurveCanvas.setPointerCapture(e.pointerId);
      if (hitIdx >= 0) {
        draggingCurveIdx = hitIdx;
      } else if (pts.length < 9) {
        // 空き領域タップで新しい制御点を追加（最大9点）
        const np = curveToNorm(e);
        np.x = clamp(np.x, 0.04, 0.96);
        pts.push(np);
        pts.sort((a, b) => a.x - b.x);
        draggingCurveIdx = pts.indexOf(np);
      } else {
        draggingCurveIdx = -1;
      }
      drawPressureCurve();
    };
    el.pressureCurveCanvas.onpointermove = (e) => {
      if (draggingCurveIdx < 0) return;
      const pts = ensureSplineCurve();
      const np = curveToNorm(e);
      if (draggingCurveIdx === 0) {
        pts[0].x = 0;
        pts[0].y = clamp(np.y, 0, 0.98);
      } else if (draggingCurveIdx === pts.length - 1) {
        pts[pts.length - 1].x = 1;
        pts[pts.length - 1].y = clamp(np.y, 0.05, 1);
      } else {
        const minX = pts[draggingCurveIdx - 1].x + 0.03;
        const maxX = pts[draggingCurveIdx + 1].x - 0.03;
        pts[draggingCurveIdx].x = clamp(np.x, minX, maxX);
        pts[draggingCurveIdx].y = clamp(np.y, 0, 1);
      }
      drawPressureCurve();
    };
    el.pressureCurveCanvas.onpointerup = () => { draggingCurveIdx = -1; };
    el.pressureCurveCanvas.onpointercancel = () => { draggingCurveIdx = -1; };
    el.pressureCurveCanvas.oncontextmenu = (e) => {
      e.preventDefault();
      const pts = ensureSplineCurve();
      const hitIdx = findNearestCurvePt(e, 18);
      if (hitIdx > 0 && hitIdx < pts.length - 1) {
        pts.splice(hitIdx, 1);
        drawPressureCurve();
      }
    };

    // Sliders & toggles
    el.brushSize.oninput = (e) => {
      state.brushSize = Number(e.target.value);
      updateBrushSizeDot();
      renderBrush3D();
    };
    el.inkDensity.oninput = (e) => {
      state.inkDensity = Number(e.target.value) / 100;
      el.inkDensityVal.textContent = e.target.value + '%';
      updateDeskToolsUI();
    };
    el.inkCap.oninput = (e) => {
      state.inkCapacity = Number(e.target.value) / 100;
      el.inkCapVal.textContent = state.inkCapacity.toFixed(1) + 'x';
    };
    el.infiniteInk.onchange = (e) => {
      state.infiniteInk = e.target.checked;
      updateInkUI();
    };
    const applyWaterAmount = (val) => {
      const w = clamp(Number(val), 0, 1.5);
      state.waterAmount = w;
      const pct = Math.round(w * 100);
      if (el.waterAmount) el.waterAmount.value = String(pct);
      if (el.waterAmountVal) el.waterAmountVal.textContent = pct + '%';
      updateDeskToolsUI();
      document.querySelectorAll('.water-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(Number(b.dataset.water) - w) < 0.04);
      });
      renderBrush3D();
    };
    if (el.waterAmount) {
      el.waterAmount.oninput = (e) => applyWaterAmount(Number(e.target.value) / 100);
    }
    // 硯・墨つぎ（純粋な墨つぎアクションボタン）
    if (el.inkstoneBtn) {
      el.inkstoneBtn.onclick = () => {
        refillInk();
        el.inkstoneBtn.classList.remove('pulse');
        void el.inkstoneBtn.offsetWidth;
        el.inkstoneBtn.classList.add('pulse');
      };
    }

    if (el.btnHairType) {
      el.btnHairType.onwheel = (e) => {
        e.preventDefault();
        applyHairSoftness(clamp(state.hairSoftness + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1));
      };
    }
    if (el.btnTipLength) {
      el.btnTipLength.onwheel = (e) => {
        e.preventDefault();
        applyTipLengthRatio(clamp(state.tipLengthRatio + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1));
      };
    }
    document.querySelectorAll('.water-btn[data-water]').forEach(btn => {
      btn.onclick = () => {
        applyWaterAmount(btn.dataset.water);
          };
    });

    const toggleBrush3D = (show) => {
      state.showBrush3D = show;
      if (el.btnBrush3D) el.btnBrush3D.classList.toggle('active', show);
      renderBrush3D();
    };
    if (el.btnBrush3D) {
      el.btnBrush3D.onclick = () => toggleBrush3D(!state.showBrush3D);
    }

    el.dryStrength.oninput = (e) => {
      state.dryStrength = Number(e.target.value) / 100;
      el.dryStrengthVal.textContent = e.target.value + '%';
    };
    if (el.splatterStrength) {
      el.splatterStrength.oninput = (e) => {
        state.splatterStrength = Number(e.target.value) / 100;
        if (el.splatterStrengthVal) el.splatterStrengthVal.textContent = e.target.value + '%';
      };
    }
    el.smoothLevel.oninput = (e) => {
      state.smoothLevel = Number(e.target.value) / 100;
      el.smoothLevelVal.textContent = e.target.value + '%';
    };
    el.tiltSens.oninput = (e) => {
      state.tiltSens = Number(e.target.value) / 100;
      el.tiltSensVal.textContent = e.target.value + '%';
    };
    if (el.btnCalTilt) el.btnCalTilt.onclick = calibrateTiltNow;
    if (el.btnResetTilt) el.btnResetTilt.onclick = resetTiltCal;
    loadTiltCal();
    const PAPER_SIZE_PRESETS = {
      default: [1600, 1131],
      hanshi: [1350, 1800],
      hansetsu: [700, 2400],
      tanzaku: [420, 2040],
      shikishi: [1440, 1620],
      square: [1500, 1500]
    };
    const syncSheetSizeInputs = () => {
      if (el.customSheetW) el.customSheetW.value = String(state.sheetW);
      if (el.customSheetH) el.customSheetH.value = String(state.sheetH);
    };
    const applySheetDimensions = (nw, nh, presetKey = 'custom') => {
      const w = clamp(Math.round(Number(nw)), 200, 4000);
      const h = clamp(Math.round(Number(nh)), 200, 4000);
      if (!Number.isFinite(w) || !Number.isFinite(h)) return;
      pushHistory(true);
      stopAllWetDiffusion();
      const prevW = state.sheetW;
      const prevH = state.sheetH;
      const prevOrient = state.orientation;
      state.paperSizePreset = presetKey;
      state.sheetW = w;
      state.sheetH = h;
      state.orientation = w >= h ? 'landscape' : 'portrait';
      if (prevOrient !== state.orientation) {
        const tmpCols = state.guideCols;
        state.guideCols = state.guideRows;
        state.guideRows = tmpCols;
        if (state.guideMode === 'keishi-v') state.guideMode = 'keishi-h';
        else if (state.guideMode === 'keishi-h') state.guideMode = 'keishi-v';
        if (el.guideMode) el.guideMode.value = state.guideMode;
        if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
      }
      updateOrientIcon();
      ensureBufferSizes();
      for (const l of state.layers) {
        const c = document.createElement('canvas');
        c.width = state.sheetW;
        c.height = state.sheetH;
        const cx = c.getContext('2d');
        const ox = Math.round((state.sheetW - prevW) / 2);
        const oy = Math.round((state.sheetH - prevH) / 2);
        cx.drawImage(l.canvas, ox, oy);
        l.canvas = c;
        l.ctx = cx;
        if (l.vectorStrokes) {
          l.vectorStrokes = l.vectorStrokes.map(s => ({
            ...s,
            points: s.points.map(p => ({ ...p, x: Number((p.x + ox).toFixed(2)), y: Number((p.y + oy).toFixed(2)) }))
          }));
        }
      }
      if (el.paperSizePreset) el.paperSizePreset.value = presetKey;
      if (typeof syncCustomSizeRow === 'function') syncCustomSizeRow();
      syncSheetSizeInputs();
    if (typeof syncCustomSizeRow === 'function') syncCustomSizeRow();
      renderPaper();
      fitCanvas();
      renderLayerList();
      compositeDisplay(false);
      showToast(
        currentLang === 'en' ? `Canvas resized (${state.sheetW}×${state.sheetH})`
        : currentLang === 'zh-Hant' ? `紙張尺寸已變更 (${state.sheetW}×${state.sheetH})`
        : currentLang === 'zh-Hans' ? `纸张尺寸已变更 (${state.sheetW}×${state.sheetH})`
        : `用紙サイズ変更 (${state.sheetW}×${state.sheetH})`
      );
    };
    const syncCustomSizeRow = () => {
      if (!el.customSheetSizeRow) return;
      el.customSheetSizeRow.style.display = state.paperSizePreset === 'custom' ? 'flex' : 'none';
    };
    const applyPaperSizePreset = (presetKey) => {
      if (presetKey === 'custom') {
        state.paperSizePreset = 'custom';
        syncCustomSizeRow();
        return;
      }
      const base = PAPER_SIZE_PRESETS[presetKey];
      if (!base) return;
      let nw = base[0], nh = base[1];
      if (presetKey !== 'square') {
        const isBaseLandscape = nw > nh;
        if ((state.orientation === 'landscape') !== isBaseLandscape) {
          const tmp = nw; nw = nh; nh = tmp;
        }
      }
      applySheetDimensions(nw, nh, presetKey);
    };
    if (el.paperSizePreset) {
      el.paperSizePreset.onchange = (e) => applyPaperSizePreset(e.target.value);
    }
    if (el.btnApplySheetSize && el.customSheetW && el.customSheetH) {
      const commitCustomSize = () => applySheetDimensions(el.customSheetW.value, el.customSheetH.value, 'custom');
      el.btnApplySheetSize.onclick = commitCustomSize;
      [el.customSheetW, el.customSheetH].forEach(inp => {
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitCustomSize();
          }
        });
      });
    }
    syncSheetSizeInputs();
    if (el.btnLoadGuideImg && el.guideImgInput) {
      el.btnLoadGuideImg.onclick = () => el.guideImgInput.click();
      el.guideImgInput.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            state.guideImg = img;
            if (el.btnClearGuideImg) el.btnClearGuideImg.style.display = '';
            if (el.guideImgOpacityRow) el.guideImgOpacityRow.style.display = '';
            renderPaper();
            compositeDisplay(false);
            showToast('罫紙画像を読み込みました');
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
        e.target.value = '';
      };
    }
    if (el.btnClearGuideImg) {
      el.btnClearGuideImg.onclick = () => {
        state.guideImg = null;
        el.btnClearGuideImg.style.display = 'none';
        if (el.guideImgOpacityRow) el.guideImgOpacityRow.style.display = 'none';
        renderPaper();
        compositeDisplay(false);
        showToast('罫紙画像を解除しました');
      };
    }
    if (el.guideImgOpacity) {
      el.guideImgOpacity.oninput = (e) => {
        const pct = clamp(Number(e.target.value), 10, 100);
        state.guideImgOpacity = pct / 100;
        if (el.guideImgOpacityVal) el.guideImgOpacityVal.textContent = pct + '%';
        renderPaper();
        compositeDisplay(false);
      };
    }
    const syncGuideOptionsUI = () => {
      const mode = state.guideMode || 'none';
      if (el.guideOptionsBox) {
        el.guideOptionsBox.style.display = mode === 'none' ? 'none' : 'flex';
      }
      if (el.guideGridRow) {
        const hasGrid = ['keishi-v', 'keishi-h', 'mizige', 'jiugong'].includes(mode);
        el.guideGridRow.style.display = hasGrid ? 'flex' : 'none';
      }
      if (el.guideCols) {
        el.guideCols.value = state.guideCols;
        el.guideCols.disabled = (mode === 'keishi-h');
      }
      if (el.guideRows) {
        el.guideRows.value = state.guideRows;
        el.guideRows.disabled = (mode === 'keishi-v');
      }
      if (el.guideMargin) {
        const pct = Math.round((state.guideMargin != null ? state.guideMargin : 0.06) * 100);
        el.guideMargin.value = pct;
        if (el.guideMarginVal) el.guideMarginVal.textContent = pct + '%';
      }
      if (el.guideOpacity) {
        const op = Math.round((state.guideOpacity != null ? state.guideOpacity : 0.50) * 100);
        el.guideOpacity.value = op;
        if (el.guideOpacityVal) el.guideOpacityVal.textContent = op + '%';
      }
      if (el.guideColorMode) el.guideColorMode.value = state.guideColorMode || 'auto';
    };
    const applyGuideRedraw = () => { renderPaper(); compositeDisplay(false); };
    el.guideMode.onchange = (e) => {
      state.guideMode = e.target.value;
      // モードに応じた自然な初期列×行
      if (state.guideMode === 'keishi-v' && state.guideCols < 4) state.guideCols = 8;
      if (state.guideMode === 'keishi-h' && state.guideRows < 4) state.guideRows = 6;
      syncGuideOptionsUI();
      applyGuideRedraw();
    };
    if (el.guideCols) {
      el.guideCols.onchange = () => {
        state.guideCols = clamp(parseInt(el.guideCols.value, 10) || 1, 1, 24);
        el.guideCols.value = state.guideCols;
        applyGuideRedraw();
      };
    }
    if (el.guideRows) {
      el.guideRows.onchange = () => {
        state.guideRows = clamp(parseInt(el.guideRows.value, 10) || 1, 1, 24);
        el.guideRows.value = state.guideRows;
        applyGuideRedraw();
      };
    }
    if (el.guideMargin) {
      el.guideMargin.oninput = () => {
        const pct = clamp(parseInt(el.guideMargin.value, 10) || 0, 0, 20);
        state.guideMargin = pct / 100;
        if (el.guideMarginVal) el.guideMarginVal.textContent = pct + '%';
        applyGuideRedraw();
      };
    }
    if (el.guideOpacity) {
      el.guideOpacity.oninput = () => {
        const op = clamp(parseInt(el.guideOpacity.value, 10) || 50, 10, 100);
        state.guideOpacity = op / 100;
        if (el.guideOpacityVal) el.guideOpacityVal.textContent = op + '%';
        applyGuideRedraw();
      };
    }
    if (el.guideColorMode) {
      el.guideColorMode.onchange = () => {
        state.guideColorMode = el.guideColorMode.value;
        applyGuideRedraw();
      };
    }
    syncGuideOptionsUI();

    // Unified dynamic popover positioning & toggle
    const positionPopover = (popEl, anchorEl) => {
      if (!popEl || !anchorEl || window.innerWidth <= 720) return;
      const aRect = anchorEl.getBoundingClientRect();
      const pRect = popEl.getBoundingClientRect();
      popEl.style.bottom = 'auto';
      if (anchorEl.closest('.top-bar')) {
        const targetLeft = clamp(aRect.right - pRect.width, 8, Math.max(8, window.innerWidth - pRect.width - 8));
        popEl.style.left = Math.round(targetLeft) + 'px';
        popEl.style.top = Math.round(aRect.bottom + 6) + 'px';
        return;
      }
      popEl.style.left = Math.round(aRect.right + 10) + 'px';
      const maxTop = Math.max(46, window.innerHeight - pRect.height - 10);
      const targetTop = clamp(aRect.top, 46, maxTop);
      popEl.style.top = Math.round(targetTop) + 'px';
    };

    let activePopEl = null;
    let activePopAnchor = null;
    const togglePopover = (popEl, anchorEl) => {
      if (!popEl) return;
      const willOpen = !popEl.classList.contains('open');
      closeAllPopovers();
      if (willOpen) {
        popEl.classList.add('open');
        if (anchorEl) anchorEl.classList.add('open');
        activePopEl = popEl;
        activePopAnchor = anchorEl || null;
        positionPopover(popEl, anchorEl);
      }
    };
    window.addEventListener('resize', () => {
      if (activePopEl && activePopEl.classList.contains('open') && activePopAnchor) {
        positionPopover(activePopEl, activePopAnchor);
      }
    });

    // Rail & popovers
    el.toolBrush.onclick = () => {
      closeAllPopovers();
      setTool('brush');
    };
    el.toolEraser.onclick = () => {
      closeAllPopovers();
      setTool('eraser');
    };
    if (el.toolWaterBrush) {
      el.toolWaterBrush.onclick = () => {
        closeAllPopovers();
        setTool('waterBrush');
      };
    }
    const toolSealEl = document.getElementById('toolSeal');
    const sealPopEl = document.getElementById('sealPopover');
    if (toolSealEl && sealPopEl) {
      toolSealEl.onclick = (e) => {
        e.stopPropagation();
        if (state.tool === 'seal') {
          togglePopover(sealPopEl, toolSealEl);
        } else {
          setTool('seal');
          togglePopover(sealPopEl, toolSealEl);
        }
      };
      const sealTextEl = document.getElementById('sealText');
      const sealShapeEl = document.getElementById('sealShape');
      const sealStyleEl = document.getElementById('sealStyle');
      const sealSizeEl = document.getElementById('sealSize');
      const sealSizeValEl = document.getElementById('sealSizeVal');
      if (sealTextEl) sealTextEl.oninput = (e) => { state.sealText = e.target.value; };
      if (sealShapeEl) sealShapeEl.onchange = (e) => { state.sealShape = e.target.value; };
      if (sealStyleEl) sealStyleEl.onchange = (e) => { state.sealStyle = e.target.value; };
      if (sealSizeEl) sealSizeEl.oninput = (e) => {
        state.sealSize = clamp(Number(e.target.value), 36, 240);
        if (sealSizeValEl) sealSizeValEl.textContent = String(state.sealSize);
      };
      const sealChipEl = document.getElementById('sealChip');
      const sealChipValEl = document.getElementById('sealChipVal');
      if (sealChipEl) sealChipEl.oninput = (e) => {
        const pct = clamp(Number(e.target.value), 0, 100);
        state.sealChip = pct / 100;
        if (sealChipValEl) sealChipValEl.textContent = pct + '%';
      };
      const btnLoadSealImgEl = document.getElementById('btnLoadSealImg');
      const btnClearSealImgEl = document.getElementById('btnClearSealImg');
      const sealImgInputEl = document.getElementById('sealImgInput');
      const toggleSealTextRows = (hasImg) => {
        ['sealTextRow', 'sealShapeRow', 'sealStyleRow'].forEach(id => {
          const r = document.getElementById(id);
          if (r) r.style.display = hasImg ? 'none' : '';
        });
        if (btnClearSealImgEl) btnClearSealImgEl.style.display = hasImg ? '' : 'none';
      };
      if (btnLoadSealImgEl && sealImgInputEl) {
        btnLoadSealImgEl.onclick = () => sealImgInputEl.click();
        sealImgInputEl.onchange = (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            const img = new Image();
            img.onload = () => {
              state.sealImg = img;
              toggleSealTextRows(true);
              showToast('印画像を読み込みました');
            };
            img.src = reader.result;
          };
          reader.readAsDataURL(file);
          e.target.value = '';
        };
      }
      if (btnClearSealImgEl) {
        btnClearSealImgEl.onclick = () => {
          state.sealImg = null;
          toggleSealTextRows(false);
          showToast('印画像を解除しました');
        };
      }
    }
    // JSON 環境プリセット 書き出し・読込
    const btnExportPresetEl = document.getElementById('btnExportPreset');
    const btnImportPresetEl = document.getElementById('btnImportPreset');
    const presetFileInputEl = document.getElementById('presetFileInput');
    if (btnExportPresetEl) {
      btnExportPresetEl.onclick = () => {
        const preset = {
          app: 'bokuseki',
          version: 1,
          colors: COLORS.map(c => ({ name: c.name, hex: c.hex })),
          paper: {
            paperId: state.paperId,
            paperBleed: getPaperAbsorb(),
            customBg: state.customBg || null,
            paperSizePreset: state.paperSizePreset || 'default',
            sheetW: state.sheetW,
            sheetH: state.sheetH,
            orientation: state.orientation,
            guideMode: state.guideMode,
            guideCols: state.guideCols,
            guideRows: state.guideRows,
            guideMargin: state.guideMargin,
            guideOpacity: state.guideOpacity,
            guideColorMode: state.guideColorMode
          },
          brush: {
            brushSize: state.brushSize,
            inkDensity: state.inkDensity,
            waterAmount: state.waterAmount,
            hairSoftness: state.hairSoftness,
            tipLengthRatio: state.tipLengthRatio,
            splitStrength: state.splitStrength,
            sheenStrength: state.sheenStrength,
            inkCapacity: state.inkCapacity,
            dryStrength: state.dryStrength,
            splatterStrength: state.splatterStrength,
            smoothLevel: state.smoothLevel,
            tiltSens: state.tiltSens,
            pressureCurve: state.pressureCurve,
            pressureCal: state.pressureCal
          }
        };
        const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.download = 'bokuseki-preset.json';
        a.href = url;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('環境プリセット(JSON)を保存しました');
      };
    }
    if (btnImportPresetEl && presetFileInputEl) {
      btnImportPresetEl.onclick = () => presetFileInputEl.click();
      presetFileInputEl.onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(String(reader.result || '{}'));
            if (Array.isArray(data.colors)) {
              data.colors.forEach((c, idx) => {
                if (idx < COLORS.length && c && typeof c.hex === 'string') {
                  applyPaletteSlotColor(idx, c.hex);
                }
              });
            }
            if (data.brush && typeof data.brush === 'object') {
              const b = data.brush;
              if (Number.isFinite(b.brushSize)) {
                state.brushSize = clamp(b.brushSize, 6, 240);
                if (el.brushSize) el.brushSize.value = String(state.brushSize);
                updateBrushSizeDot();
              }
              if (Number.isFinite(b.inkDensity)) state.inkDensity = clamp(b.inkDensity, 0.2, 1.0);
              if (Number.isFinite(b.waterAmount)) state.waterAmount = clamp(b.waterAmount, 0, 1.5);
              if (Number.isFinite(b.hairSoftness)) state.hairSoftness = clamp(b.hairSoftness, 0, 1);
              if (Number.isFinite(b.tipLengthRatio)) state.tipLengthRatio = clamp(b.tipLengthRatio, 0, 1);
              if (Number.isFinite(b.splitStrength)) {
                state.splitStrength = clamp(b.splitStrength, 0, 1);
                const sEl = document.getElementById('splitSlider');
                const svEl = document.getElementById('splitStrengthVal');
                if (sEl) sEl.value = String(Math.round(state.splitStrength * 100));
                if (svEl) svEl.textContent = Math.round(state.splitStrength * 100) + '%';
              }
              if (Number.isFinite(b.sheenStrength)) {
                state.sheenStrength = clamp(b.sheenStrength, 0, 1);
                const gEl = document.getElementById('sheenSlider');
                const gvEl = document.getElementById('sheenStrengthVal');
                if (gEl) gEl.value = String(Math.round(state.sheenStrength * 100));
                if (gvEl) gvEl.textContent = Math.round(state.sheenStrength * 100) + '%';
              }
              if (Number.isFinite(b.inkCapacity)) state.inkCapacity = clamp(b.inkCapacity, 0.3, 2.5);
              if (Number.isFinite(b.dryStrength)) state.dryStrength = clamp(b.dryStrength, 0, 1);
              if (Number.isFinite(b.splatterStrength)) state.splatterStrength = clamp(b.splatterStrength, 0, 1);
              if (Number.isFinite(b.smoothLevel)) state.smoothLevel = clamp(b.smoothLevel, 0, 1);
              if (Number.isFinite(b.tiltSens)) state.tiltSens = clamp(b.tiltSens, 0, 1);
              if (Array.isArray(b.pressureCurve) && b.pressureCurve.length >= 2 && b.pressureCurve.length <= 9) {
                state.pressureCurve = b.pressureCurve;
                drawPressureCurve();
              }
              if (b.pressureCal !== undefined) {
                state.pressureCal = sanitizePressureCal(b.pressureCal);
                savePressureCal();
                updateHardwareAdaptiveUI();
              }
              updateDeskToolsUI();
              renderBrush3D();
            }
            if (data.paper && typeof data.paper === 'object') {
              const p = data.paper;
              if (p.paperId) state.paperId = p.paperId;
      if (Number.isFinite(p.paperBleed)) { state.paperBleed = clamp(p.paperBleed, 0, 3); syncPaperBleedUI(); }
              if (p.customBg !== undefined) state.customBg = p.customBg;
              if (p.guideMode) {
                state.guideMode = p.guideMode;
                if (el.guideMode) el.guideMode.value = p.guideMode;
              }
              if (Number.isFinite(p.guideCols)) state.guideCols = clamp(Math.round(p.guideCols), 1, 24);
              if (Number.isFinite(p.guideRows)) state.guideRows = clamp(Math.round(p.guideRows), 1, 24);
              if (Number.isFinite(p.guideMargin)) state.guideMargin = clamp(p.guideMargin, 0, 0.22);
              if (Number.isFinite(p.guideOpacity)) state.guideOpacity = clamp(p.guideOpacity, 0.08, 1.0);
              if (p.guideColorMode) state.guideColorMode = p.guideColorMode;
              if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
              if (Number.isFinite(p.sheetW) && Number.isFinite(p.sheetH)) {
                applySheetDimensions(p.sheetW, p.sheetH, p.paperSizePreset || 'custom');
              } else {
                renderPaper();
                compositeDisplay(false);
              }
            }
            showToast('環境プリセット(JSON)を読み込みました');
          } catch (err) {
            showToast('JSONの読み込みに失敗しました');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      };
    }
    el.toolPenOnly.onclick = () => {
      state.penOnly = !state.penOnly;
      el.toolPenOnly.classList.toggle('active', state.penOnly);
      showToast(state.penOnly ? 'ペン専用モード' : 'タッチ／マウス許可');
    };

    const applyInkDensity = (val) => {
      const num = Number(val);
      if (!Number.isFinite(num)) return;
      const d = clamp(num, 0.2, 1.0);
      state.inkDensity = d;
      const pct = Math.round(d * 100);
      if (el.inkDensity) el.inkDensity.value = String(pct);
      if (el.inkDensityVal) el.inkDensityVal.textContent = pct + '%';
      updateDeskToolsUI();
    };

    document.querySelectorAll('.ink-shade-btn[data-density]').forEach(btn => {
      btn.onclick = () => {
        applyInkDensity(btn.dataset.density);
        if (el.inkPopover) el.inkPopover.classList.remove('open');
        if (el.btnInkShade) el.btnInkShade.classList.remove('open');
      };
    });

    const closeAllPopovers = () => {
      [
        el.inkPopover,
        el.hairTipPopover, el.sizePopover, el.paperPopover, el.exportPopover, document.getElementById('sealPopover'), document.getElementById('langPopover'),
        el.toolBrush, el.toolEraser, el.btnInkShade,
        el.btnHairTip, el.btnBrushSize, el.toolPaper, el.btnExport, document.getElementById('toolSeal'), document.getElementById('btnLang')
      ].forEach(node => { if (node) node.classList.remove('open'); });
      activePopEl = null;
      activePopAnchor = null;
    };

    if (el.btnInkShade && el.inkPopover) {
      el.btnInkShade.onclick = (e) => { e.stopPropagation(); togglePopover(el.inkPopover, el.btnInkShade); };
      el.btnInkShade.addEventListener('wheel', (e) => {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.05 : -0.05;
        if (e.shiftKey) {
          state.waterAmount = clamp(Math.round((state.waterAmount + step) * 20) / 20, 0.0, 1.5);
          const wp = Math.round(state.waterAmount * 100);
          if (el.waterAmount) el.waterAmount.value = String(wp);
          if (el.waterAmountVal) el.waterAmountVal.textContent = wp + '%';
        } else {
          state.inkDensity = clamp(Math.round((state.inkDensity + step) * 20) / 20, 0.20, 1.0);
          const ip = Math.round(state.inkDensity * 100);
          if (el.inkDensity) el.inkDensity.value = String(ip);
          if (el.inkDensityVal) el.inkDensityVal.textContent = ip + '%';
        }
        updateInkUI();
      }, { passive: false });
    }
    if (el.btnHairTip && el.hairTipPopover) {
      el.btnHairTip.onclick = (e) => { e.stopPropagation(); togglePopover(el.hairTipPopover, el.btnHairTip); };
    }
    if (el.btnBrushSize && el.sizePopover) {
      el.btnBrushSize.onclick = (e) => { e.stopPropagation(); togglePopover(el.sizePopover, el.btnBrushSize); };
      el.btnBrushSize.onwheel = (e) => {
        e.preventDefault();
        const step = state.brushSize >= 80 ? 8 : 4;
        state.brushSize = clamp(state.brushSize + (e.deltaY < 0 ? step : -step), 6, 240);
        if (el.brushSize) el.brushSize.value = String(state.brushSize);
        updateBrushSizeDot();
        renderBrush3D();
      };
      el.sizePopover.querySelectorAll('.size-preset-btn[data-size]').forEach(btn => {
        btn.onclick = () => {
          state.brushSize = clamp(Number(btn.dataset.size), 6, 240);
          if (el.brushSize) el.brushSize.value = String(state.brushSize);
          updateBrushSizeDot();
          renderBrush3D();
          el.sizePopover.classList.remove('open');
          el.btnBrushSize.classList.remove('open');
        };
      });
    }
    if (el.toolPaper && el.paperPopover) {
      el.toolPaper.onclick = (e) => { e.stopPropagation(); togglePopover(el.paperPopover, el.toolPaper); };
    }

    // Close hair/tip popovers on selection
    if (el.hairPopover) {
      el.hairPopover.querySelectorAll('[data-curve]').forEach(btn => {
        btn.addEventListener('click', () => {
          el.hairPopover.classList.remove('open');
          if (el.btnHairType) el.btnHairType.classList.remove('open');
        });
      });
    }
    if (el.tipPopover) {
      el.tipPopover.querySelectorAll('[data-tiplen]').forEach(btn => {
        btn.addEventListener('click', () => {
          el.tipPopover.classList.remove('open');
          if (el.btnTipLength) el.btnTipLength.classList.remove('open');
        });
      });
    }
    updateHairTipRailUI();

    const BRUSH_RACK_PRESETS = {
      chufude: { label: '中筆', size: 38, density: 0.95, water: 0.45, hair: 0.46, tip: 0.50, split: 0.45, sheen: 0.50 },
      kofude:  { label: '小筆', size: 14, density: 0.98, water: 0.28, hair: 0.08, tip: 0.12, split: 0.15, sheen: 0.40 },
      kana:    { label: '仮名', size: 18, density: 0.92, water: 0.36, hair: 0.10, tip: 0.92, split: 0.22, sheen: 0.48 },
      tenrei:  { label: '篆隷', size: 44, density: 0.97, water: 0.42, hair: 0.90, tip: 0.10, split: 0.18, sheen: 0.55 }
    };
    const setRackActive = (rackId) => {
      document.querySelectorAll('.brush-rack-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.rack === rackId);
      });
    };
    const applyBrushRackPreset = (rackId, notify = false) => {
      const p = BRUSH_RACK_PRESETS[rackId];
      if (!p) return;
      state.brushSize = p.size;
      state.inkDensity = p.density;
      state.waterAmount = p.water;
      state.hairSoftness = p.hair;
      state.tipLengthRatio = p.tip;
      state.splitStrength = p.split;
      state.sheenStrength = p.sheen;
      if (el.brushSize) el.brushSize.value = String(p.size);
      updateBrushSizeDot();
      if (el.inkDensity) el.inkDensity.value = String(Math.round(p.density * 100));
      if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(p.density * 100) + '%';
      if (el.waterAmount) el.waterAmount.value = String(Math.round(p.water * 100));
      if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(p.water * 100) + '%';
      const spSlider = document.getElementById('splitSlider');
      const spVal = document.getElementById('splitStrengthVal');
      if (spSlider) spSlider.value = String(Math.round(p.split * 100));
      if (spVal) spVal.textContent = Math.round(p.split * 100) + '%';
      const shSlider = document.getElementById('sheenSlider');
      const shVal = document.getElementById('sheenStrengthVal');
      if (shSlider) shSlider.value = String(Math.round(p.sheen * 100));
      if (shVal) shVal.textContent = Math.round(p.sheen * 100) + '%';
      // Sync ink shade / water preset highlights
      document.querySelectorAll('.ink-shade-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(parseFloat(b.dataset.density) - p.density) < 0.06);
      });
      document.querySelectorAll('.water-btn').forEach(b => {
        b.classList.toggle('active', Math.abs(parseFloat(b.dataset.water) - p.water) < 0.08);
      });
      updateHairTipRailUI();
      updateDeskToolsUI();
      renderBrush3D();
      setRackActive(rackId);
      if (notify) {
        const _lbl = (I18N[currentLang] && I18N[currentLang]['rack_' + rackId]) || p.label;
        showToast(
          currentLang === 'en' ? `Switched to ${_lbl}`
          : currentLang === 'zh-Hant' ? `已切換至${_lbl}`
          : currentLang === 'zh-Hans' ? `已切换至${_lbl}`
          : `${_lbl}に切り替えました`
        );
      }
    };
    document.querySelectorAll('.brush-rack-btn').forEach(btn => {
      btn.onclick = () => applyBrushRackPreset(btn.dataset.rack, true);
    });

    // Close popovers on outside click
    document.addEventListener('pointerdown', (e) => {
      if (el.inkPopover && !el.inkPopover.contains(e.target) && !el.btnInkShade.contains(e.target)) {
        el.inkPopover.classList.remove('open');
        el.btnInkShade.classList.remove('open');
      }
      if (el.hairTipPopover && el.btnHairTip && !el.hairTipPopover.contains(e.target) && !el.btnHairTip.contains(e.target)) {
        el.hairTipPopover.classList.remove('open');
        el.btnHairTip.classList.remove('open');
      }
      if (el.exportPopover && el.btnExport && !el.exportPopover.contains(e.target) && !el.btnExport.contains(e.target)) {
        el.exportPopover.classList.remove('open');
        el.btnExport.classList.remove('open');
      }
      const sealPopChk = document.getElementById('sealPopover');
      const toolSealChk = document.getElementById('toolSeal');
      if (sealPopChk && toolSealChk && !sealPopChk.contains(e.target) && !toolSealChk.contains(e.target)) {
        sealPopChk.classList.remove('open');
        toolSealChk.classList.remove('open');
      }
      if (el.sizePopover && !el.sizePopover.contains(e.target) && !el.btnBrushSize.contains(e.target)) {
        el.sizePopover.classList.remove('open');
        el.btnBrushSize.classList.remove('open');
      }
      if (el.paperPopover && !el.paperPopover.contains(e.target) && !el.toolPaper.contains(e.target)) {
        el.paperPopover.classList.remove('open');
        el.toolPaper.classList.remove('open');
      }
    });

    // Escape key closes open popovers or drawer cleanly
    const platePopoverEl = document.getElementById('platePopover');
    const railLayersBtnEl = document.getElementById('railLayersBtn');
    const pinPlateBtnEl = document.getElementById('btnPinPlatePop');
    const togglePlatePopover = (force) => {
      if (!platePopoverEl) return;
      const next = (typeof force === 'boolean') ? force : !platePopoverEl.classList.contains('open');
      platePopoverEl.classList.toggle('open', next);
      if (railLayersBtnEl) railLayersBtnEl.classList.toggle('active', next);
    };
    const railAddColorBtnEl = document.getElementById('railAddColorBtn');
    if (railLayersBtnEl) {
      railLayersBtnEl.onclick = (e) => {
        e.stopPropagation();
        togglePlatePopover();
      };
    }
    if (railAddColorBtnEl) {
      railAddColorBtnEl.onclick = (e) => {
        e.stopPropagation();
        togglePlatePopover(true);
        const sw = document.getElementById('swatchGrid');
        if (sw && sw.scrollIntoView) sw.scrollIntoView({ block: 'nearest' });
      };
    }
    if (pinPlateBtnEl) {
      pinPlateBtnEl.onclick = (e) => {
        e.stopPropagation();
        window._platePopPinned = !window._platePopPinned;
        pinPlateBtnEl.classList.toggle('active', !!window._platePopPinned);
      };
    }
    document.addEventListener('pointerdown', (e) => {
      if (!platePopoverEl || !platePopoverEl.classList.contains('open')) return;
      if (window._platePopPinned) return;
      const stackEl = document.getElementById('railPlateStack');
      if (
        platePopoverEl.contains(e.target) ||
        (railLayersBtnEl && railLayersBtnEl.contains(e.target)) ||
        (railAddColorBtnEl && railAddColorBtnEl.contains(e.target)) ||
        (stackEl && stackEl.contains(e.target))
      ) {
        return;
      }
      togglePlatePopover(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (typeof disarmNewDoc === 'function') disarmNewDoc();
        closeAllPopovers();
        togglePlatePopover(false);
        if (el.drawer.classList.contains('open')) {
          el.drawer.classList.remove('open');
          el.btnSettings.classList.remove('active');
          fitCanvas();
        }
      }
    });

    // Right drawer is now Settings-only; Layers live in bottom-left #platePopover
    const syncDrawerTopBtns = () => {
      const isOpen = el.drawer.classList.contains('open');
      if (el.btnSettings) el.btnSettings.classList.toggle('active', isOpen);
    };
    const openDrawer = (tab) => {
      if (tab === 'layers') {
        togglePlatePopover(true);
        return;
      }
      el.drawer.classList.add('open');
      el.drawerSettings.style.display = 'flex';
      syncDrawerTopBtns();
      fitCanvas();
    };
    el.btnSettings.onclick = () => {
      if (el.drawer.classList.contains('open')) {
        el.drawer.classList.remove('open');
        syncDrawerTopBtns();
        fitCanvas();
      } else {
        openDrawer('settings');
      }
    };

    // Layers
    el.btnAddLayer.onclick = () => {
      if (state.layers.length >= 8) {
        showToast('レイヤーは最大8枚です');
        return;
      }
      pushHistory(true);
      const curIdx = state.activePaletteIdx != null ? state.activePaletteIdx : 0;
      const slotDef = COLORS[curIdx] || COLORS[0];
      const baseName = (slotDef && slotDef.name) ? slotDef.name : `色 ${curIdx + 1}`;
      const sameCount = state.layers.filter(l => (l.paletteIdx != null ? l.paletteIdx : 0) === curIdx).length;
      const l = createLayer(sameCount > 0 ? `${baseName} ${sameCount + 1}` : baseName);
      l.paletteIdx = curIdx;
      l.paletteColor = (slotDef && slotDef.hex) || state.color;
      const activeIdx = state.layers.findIndex(x => x.id === state.activeLayerId);
      const insertAt = activeIdx >= 0 ? activeIdx + 1 : state.layers.length;
      state.layers.splice(insertAt, 0, l);
      state.activeLayerId = l.id;
      renderLayerList();
      compositeDisplay(false);
      if (typeof scheduleAutosave === 'function') scheduleAutosave();
    };
    if (el.btnDupLayer) {
      el.btnDupLayer.onclick = () => {
        const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
        if (idx < 0) return;
        pushHistory(true);
        const src = state.layers[idx];
        const copy = createLayer(src.name + ' コピー');
        copy.opacity = src.opacity;
        copy.blend = src.blend;
        copy.visible = src.visible;
        copy.paletteIdx = src.paletteIdx;
        copy.paletteColor = src.paletteColor;
        copy.ctx.drawImage(src.canvas, 0, 0);
        state.layers.splice(idx + 1, 0, copy);
        state.activeLayerId = copy.id;
        renderLayerList();
        compositeDisplay(false);
        if (typeof scheduleAutosave === 'function') scheduleAutosave();
      };
    }
    el.btnMergeLayer.onclick = () => {
      const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
      if (idx <= 0) return;
      pushHistory(true);
      const upper = state.layers[idx];
      const lower = state.layers[idx - 1];
      lower.ctx.save();
      lower.ctx.globalCompositeOperation = upper.blend || 'multiply';
      lower.ctx.globalAlpha = upper.opacity;
      lower.ctx.drawImage(upper.canvas, 0, 0);
      lower.ctx.restore();
      state.layers.splice(idx, 1);
      state.activeLayerId = lower.id;
      renderLayerList();
      compositeDisplay(false);
    };
    el.btnDelLayer.onclick = () => {
      if (state.layers.length <= 1) return;
      pushHistory(true);
      const idx = state.layers.findIndex(l => l.id === state.activeLayerId);
      state.layers.splice(idx, 1);
      state.activeLayerId = state.layers[Math.max(0, idx - 1)].id;
      renderLayerList();
      compositeDisplay(false);
    };
    el.layerOpacity.oninput = (e) => {
      const l = getActiveLayer();
      if (!l) return;
      l.opacity = Number(e.target.value) / 100;
      el.layerOpacityVal.textContent = e.target.value + '%';
      compositeDisplay(false);
    };
    el.layerBlend.onchange = (e) => {
      const l = getActiveLayer();
      if (!l) return;
      l.blend = e.target.value;
      compositeDisplay(false);
    };

    // Top actions: preserve aspect ratio by centering instead of stretching
    el.btnOrient.onclick = () => {
      pushHistory(true);
      const prevW = state.sheetW;
      const prevH = state.sheetH;
      state.orientation = state.orientation === 'landscape' ? 'portrait' : 'landscape';
      state.sheetW = prevH;
      state.sheetH = prevW;
      // 紙の向きに合わせて補助線の行列（および縦横罫）を反転連動
      const tmpCols = state.guideCols;
      state.guideCols = state.guideRows;
      state.guideRows = tmpCols;
      if (state.guideMode === 'keishi-v') state.guideMode = 'keishi-h';
      else if (state.guideMode === 'keishi-h') state.guideMode = 'keishi-v';
      if (el.guideMode) el.guideMode.value = state.guideMode;
      if (typeof syncGuideOptionsUI === 'function') syncGuideOptionsUI();
      if (typeof syncSheetSizeInputs === 'function') syncSheetSizeInputs();
      updateOrientIcon();
      const oldLayers = state.layers;
      renderPaper();
      state.layers = oldLayers.map(l => {
        const c = document.createElement('canvas');
        c.width = state.sheetW;
        c.height = state.sheetH;
        const ctx = c.getContext('2d');
        const ox = Math.round((state.sheetW - prevW) / 2);
        const oy = Math.round((state.sheetH - prevH) / 2);
        ctx.drawImage(l.canvas, ox, oy);
        return { ...l, canvas: c, ctx };
      });
      fitCanvas();
      renderLayerList();
    };

    el.btnUndo.onclick = undo;
    el.btnRedo.onclick = redo;
    let clearArmTimer = null;
    el.btnClear.onclick = () => {
      const l = getActiveLayer();
      if (!l) return;
      if (!el.btnClear.classList.contains('armed')) {
        el.btnClear.classList.add('armed');
        showToast('もう一度押すと現在レイヤーを消去します', 2600);
        if (clearArmTimer) clearTimeout(clearArmTimer);
        clearArmTimer = setTimeout(() => {
          el.btnClear.classList.remove('armed');
          clearArmTimer = null;
        }, 2800);
        return;
      }
      if (clearArmTimer) { clearTimeout(clearArmTimer); clearArmTimer = null; }
      el.btnClear.classList.remove('armed');
      pushHistory(false);
      l.ctx.clearRect(0, 0, state.sheetW, state.sheetH);
      renderLayerList();
      compositeDisplay(false);
      const activeLyr = getActiveLayer();
      if (activeLyr) activeLyr.vectorStrokes = [];
      showToast('現在のレイヤーを消去しました');
    };
    const exportPNG = () => {
      const out = document.createElement('canvas');
      out.width = state.sheetW;
      out.height = state.sheetH;
      const octx = out.getContext('2d');
      octx.drawImage(paperCanvas, 0, 0);
      for (const l of state.layers) {
        if (!l.visible) continue;
        octx.save();
        octx.globalCompositeOperation = l.blend || 'multiply';
        octx.globalAlpha = l.opacity;
        octx.drawImage(l.canvas, 0, 0);
        octx.restore();
      }
      const a = document.createElement('a');
      a.download = 'bokuseki.png';
      a.href = out.toDataURL('image/png');
      a.click();
      showToast('PNGを保存しました');
    };

    const buildStrokeRibbonPath = (pts) => {
      if (!pts || !pts.length) return '';
      if (pts.length === 1) {
        const p = pts[0];
        const r = Math.max(0.6, p.w * 0.5);
        return `M ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x + r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} Z`;
      }
      const left = [];
      const right = [];
      let lastNx = 0, lastNy = -1;
      for (let i = 0; i < pts.length; i++) {
        const pPrev = pts[Math.max(0, i - 1)];
        const pNext = pts[Math.min(pts.length - 1, i + 1)];
        let tx = pNext.x - pPrev.x;
        let ty = pNext.y - pPrev.y;
        const len = Math.hypot(tx, ty);
        let nx = lastNx, ny = lastNy;
        if (len > 0.001) {
          nx = -ty / len;
          ny = tx / len;
          lastNx = nx;
          lastNy = ny;
        }
        const r = Math.max(0.5, pts[i].w * 0.5);
        left.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
        right.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
      }
      const fmt = (p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
      const p0 = pts[0], pEnd = pts[pts.length - 1];
      const r0 = Math.max(0.5, p0.w * 0.5);
      const rEnd = Math.max(0.5, pEnd.w * 0.5);
      let d = `M ${fmt(left[0])}`;
      for (let i = 1; i < left.length; i++) {
        const midX = (left[i - 1].x + left[i].x) * 0.5;
        const midY = (left[i - 1].y + left[i].y) * 0.5;
        d += ` Q ${fmt(left[i - 1])} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
      }
      d += ` L ${fmt(left[left.length - 1])}`;
      d += ` A ${rEnd.toFixed(2)} ${rEnd.toFixed(2)} 0 0 1 ${fmt(right[right.length - 1])}`;
      for (let i = right.length - 2; i >= 0; i--) {
        const midX = (right[i + 1].x + right[i].x) * 0.5;
        const midY = (right[i + 1].y + right[i].y) * 0.5;
        d += ` Q ${fmt(right[i + 1])} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
      }
      d += ` L ${fmt(right[0])}`;
      d += ` A ${r0.toFixed(2)} ${r0.toFixed(2)} 0 0 1 ${fmt(left[0])} Z`;
      return d;
    };

    const exportSVG = () => {
      const w = state.sheetW;
      const h = state.sheetH;
      let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n`;
      let totalPaths = 0;
      for (const l of state.layers) {
        if (!l.visible) continue;
        const strokes = l.vectorStrokes || [];
        if (!strokes.length) continue;
        const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
        const safeName = String(l.name || 'layer').replace(/[<>&"']/g, '');
        svg += `  <g id="${safeName}" opacity="${lOp}">\n`;
        for (const s of strokes) {
          const d = buildStrokeRibbonPath(s.points);
          if (!d) continue;
          svg += `    <path d="${d}" fill="${s.color}" fill-opacity="${s.opacity}"/>\n`;
          totalPaths++;
        }
        svg += `  </g>\n`;
      }
      svg += `</svg>\n`;
      if (totalPaths === 0) {
        showToast('書き出すストロークがありません');
        return;
      }
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.download = 'bokuseki.svg';
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(
        currentLang === 'en' ? `SVG saved (${totalPaths} strokes)`
        : currentLang === 'zh-Hant' ? `已保存 SVG（${totalPaths} 筆）`
        : currentLang === 'zh-Hans' ? `已保存 SVG（${totalPaths} 笔）`
        : `SVGを保存しました（${totalPaths}画）`
      );
    };

    el.btnExport.onclick = (e) => {
      e.stopPropagation();
      if (el.btnExportSplitSVG) {
        const activeVectorLayers = state.layers.filter(l => l.visible && l.vectorStrokes && l.vectorStrokes.length > 0).length;
        el.btnExportSplitSVG.style.display = activeVectorLayers >= 2 ? 'flex' : 'none';
      }
      togglePopover(el.exportPopover, el.btnExport);
    };
    if (el.btnExportPNG) {
      el.btnExportPNG.onclick = () => {
        closeAllPopovers();
        exportPNG();
      };
    }
    const exportSeparatedSVGs = () => {
      const w = state.sheetW;
      const h = state.sheetH;
      let fileCount = 0;
      state.layers.forEach((l, idx) => {
        if (!l.visible) return;
        const strokes = l.vectorStrokes || [];
        if (!strokes.length) return;
        const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
        const safeName = String(l.name || `layer${idx + 1}`).replace(/[<>&"'\\/:*?]/g, '_');
        let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
        svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n`;
        svg += `  <g id="${safeName}" opacity="${lOp}">\n`;
        let count = 0;
        for (const s of strokes) {
          const d = buildStrokeRibbonPath(s.points);
          if (!d) continue;
          svg += `    <path d="${d}" fill="${s.color}" fill-opacity="${s.opacity}"/>\n`;
          count++;
        }
        svg += `  </g>\n</svg>\n`;
        if (count === 0) return;
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.download = `bokuseki-${String(idx + 1).padStart(2, '0')}-${safeName}.svg`;
        a.href = url;
        setTimeout(() => {
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, fileCount * 160);
        fileCount++;
      });
      if (fileCount === 0) {
        showToast('書き出すストロークのある表示レイヤーがありません');
        return;
      }
      showToast(
        currentLang === 'en' ? `Split SVGs saved (${fileCount} plates)`
        : currentLang === 'zh-Hant' ? `已保存分版 SVG（${fileCount} 版）`
        : currentLang === 'zh-Hans' ? `已保存分版 SVG（${fileCount} 版）`
        : `分版SVGを保存しました（${fileCount}版）`
      );
    };
    if (el.btnExportSVG) {
      el.btnExportSVG.onclick = () => {
        closeAllPopovers();
        exportSVG();
      };
    }
    if (el.btnExportSplitSVG) {
      el.btnExportSplitSVG.onclick = () => {
        closeAllPopovers();
        exportSeparatedSVGs();
      };
    }

    // Keyboard shortcuts (avoid stealing Ctrl+R reload or typing inside inputs)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.metaKey || e.ctrlKey) && k === 'y') {
        e.preventDefault();
        redo();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'b') {
        closeAllPopovers();
        setTool('brush');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'w') {
        closeAllPopovers();
        setTool('water');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 's') {
        closeAllPopovers();
        setTool('seal');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'e') {
        closeAllPopovers();
        setTool('eraser');
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'r') {
        refillInk();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'c') {
        calibrateTiltNow();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '1') {
        applyBrushRackPreset('chufude', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '2') {
        applyBrushRackPreset('kofude', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '3') {
        applyBrushRackPreset('kana', true);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && k === '4') {
        applyBrushRackPreset('tenrei', true);
      } else if (k === 'escape') {
        closeAllPopovers();
        if (el.drawer && el.drawer.classList.contains('open')) {
          el.drawer.classList.remove('open');
          if (el.btnSettings) el.btnSettings.classList.remove('active');
        }
      }
    });

    // Pointer events on canvas
    el.displayCanvas.addEventListener('pointerdown', (e) => {
      updateBrush3DCursorFromEvent(e);
      onPointerDown(e);
    }, { passive: false });
    el.displayCanvas.addEventListener('pointermove', (e) => {
      updateBrush3DCursorFromEvent(e);
      onPointerMove(e);
    }, { passive: false });
    el.displayCanvas.addEventListener('pointerleave', () => {
      if (!drawing) {
        brush3dState.visible = false;
        renderBrush3D();
      }
    });
    el.displayCanvas.addEventListener('pointerup', finishStroke, { passive: false });
    el.displayCanvas.addEventListener('pointercancel', finishStroke, { passive: false });

    window.addEventListener('resize', () => {
      fitCanvas();
      renderBrush3D();
    });
  }

  // 4-Language i18n (ja / en / zh-Hant / zh-Hans)
  const I18N = window.BOKUSEKI_I18N || {};;

  function applyLanguage(lang) {
    currentLang = I18N[lang] ? lang : 'ja';
    const d = I18N[currentLang];
    document.documentElement.lang = currentLang;
    document.title = d.docTitle;

    const setTip = (id, key) => {
      const node = document.getElementById(id);
      if (node && d[key]) { node.title = d[key]; node.setAttribute('aria-label', d[key]); }
    };
    const setTxt = (id, key) => {
      const node = document.getElementById(id);
      if (node && d[key]) node.textContent = d[key];
    };
    const setSelTip = (sel, key) => {
      const node = document.querySelector(sel);
      if (node && d[key]) { node.title = d[key]; node.setAttribute('aria-label', d[key]); }
    };

    setTip('btnUndo', 'undo'); setTip('btnRedo', 'redo'); setTip('btnClear', 'clear');
    setTip('toolPenOnly', 'penOnly'); setTip('toolPaper', 'paperBtn');
    setTip('btnOrient', 'orient'); setTip('btnBrush3D', 'brush3d');
    setTip('btnSettings', 'settings'); setTip('btnExport', 'exportBtn');
    setTip('toolBrush', 'brush'); setTip('toolWaterBrush', 'waterBrush');
    setTip('toolEraser', 'eraser'); setTip('toolSeal', 'seal');
    setTip('railLayersBtn', 'color'); setTip('inkstoneBtn', 'inkstone');
    setTip('btnBrushSize', 'brushSize'); setTip('btnInkShade', 'inkShade');
    setTip('btnHairTip', 'hairTip');
    setTip('btnResetPalette', 'resetPalTip');

    ['chufude', 'kofude', 'kana', 'tenrei'].forEach(k => {
      const btn = document.querySelector(`.brush-rack-btn[data-rack="${k}"]`);
      if (btn) {
        if (d['rack_' + k]) btn.textContent = d['rack_' + k];
        if (d['rackTip_' + k]) btn.title = d['rackTip_' + k];
      }
    });
    setSelTip('#hairPopover [data-curve="langhao"]', 'hair_langhao');
    setSelTip('#hairPopover [data-curve="jianhao"]', 'hair_jianhao');
    setSelTip('#hairPopover [data-curve="yanghao"]', 'hair_yanghao');
    setSelTip('#tipPopover [data-tiplen="short"]', 'tip_short');
    setSelTip('#tipPopover [data-tiplen="medium"]', 'tip_medium');
    setSelTip('#tipPopover [data-tiplen="long"]', 'tip_long');
    setSelTip('#splitSlider', 'splitTip');
    setSelTip('#sheenSlider', 'sheenTip');
    const infLbl = document.querySelector('label[for="infiniteInk"]');
    if (infLbl && d.infInkTip) { infLbl.title = d.infInkTip; infLbl.setAttribute('aria-label', d.infInkTip); }

    ['tabLayers', 'tabSettings',
     'ttlBrushFine', 'ttlTiltCal', 'ttlPaperUnderlay', 'lblLanguage', 'lblPresetJson',
     'btnExportPreset', 'btnImportPreset', 'btnCalTilt', 'btnResetTilt',
     'btnResetPaperBg', 'btnApplySheetSize', 'btnLoadPaperTex', 'btnClearPaperTex',
     'btnLoadGuideImg', 'btnClearGuideImg', 'btnLoadSealImg', 'btnClearSealImg',
     'btnCurveReset', 'btnCustomBrushApply', 'btnCustomBrushSave', 'btnNewDoc', 'lblPaperBleed',
     'calModalTitle', 'calTabPressure', 'calTabTilt', 'btnCalRetry', 'btnCalClear', 'btnCalApply', 'pseudoCurveNote'].forEach(id => setTxt(id, id));
    const shareSpan = document.querySelector('#btnCopyShareUrl span');
    if (shareSpan && d.btnCopyShareUrl) shareSpan.textContent = d.btnCopyShareUrl;
    const cHint = document.querySelector('.curve-hint');
    if (cHint && d.curveHint) cHint.textContent = d.curveHint;
    const pSpan = document.querySelector('#hwItemPressure span');
    if (pSpan && d.hwPressure) pSpan.textContent = d.hwPressure;
    const psSpan = document.querySelector('#hwItemPseudo span');
    if (psSpan && d.hwPseudo) psSpan.textContent = d.hwPseudo;
    const tSpan = document.querySelector('#hwItemTilt span');
    if (tSpan && d.hwTilt) tSpan.textContent = d.hwTilt;
    const tiltPr = document.querySelector('#calPaneTilt .cal-instruction');
    if (tiltPr && d.calTiltPrompt) tiltPr.textContent = d.calTiltPrompt;
    if (typeof updateHardwareAdaptiveUI === 'function') updateHardwareAdaptiveUI();
    if (typeof disarmNewDoc === 'function') disarmNewDoc();

    const splitBtn = document.getElementById('btnExportSplitSVG');
    if (splitBtn && splitBtn.lastChild && splitBtn.lastChild.nodeType === 3) {
      splitBtn.lastChild.nodeValue = d.btnExportSplitSVG;
    }

    const setOpt = (selId, val, key) => {
      const sel = document.getElementById(selId);
      if (!sel) return;
      const opt = sel.querySelector(`option[value="${val}"]`);
      if (opt && d[key]) opt.textContent = d[key];
    };
    setOpt('layerBlend', 'source-over', 'optBlendNormal');
    setOpt('layerBlend', 'multiply', 'optBlendMultiply');
    setOpt('paperSizePreset', 'default', 'optSizeDefault');
    setOpt('paperSizePreset', 'hanshi', 'optSizeHanshi');
    setOpt('paperSizePreset', 'hansetsu', 'optSizeHansetsu');
    setOpt('paperSizePreset', 'tanzaku', 'optSizeTanzaku');
    setOpt('paperSizePreset', 'shikishi', 'optSizeShikishi');
    setOpt('paperSizePreset', 'square', 'optSizeSquare');
    setOpt('paperSizePreset', 'custom', 'optSizeCustom');
    setOpt('guideMode', 'none', 'optGuideNone');
    setOpt('guideMode', 'keishi-v', 'optGuideKeishiV');
    setOpt('guideMode', 'keishi-h', 'optGuideKeishiH');
    setOpt('guideMode', 'mizige', 'optGuideMizige');
    setOpt('guideMode', 'jiugong', 'optGuideJiugong');
    setOpt('guideColorMode', 'auto', 'optGcAuto');
    setOpt('guideColorMode', 'shu', 'optGcShu');
    setOpt('guideColorMode', 'ai', 'optGcAi');
    setOpt('guideColorMode', 'cha', 'optGcCha');
    setOpt('guideColorMode', 'sumi', 'optGcSumi');
    setOpt('sealShape', 'square', 'optSealSquare');
    setOpt('sealShape', 'circle', 'optSealCircle');
    setOpt('sealStyle', 'hakubun', 'optSealHakubun');
    setOpt('sealStyle', 'shubun', 'optSealShubun');

    const setRowLabel = (matchForId, key) => {
      const elTarget = document.getElementById(matchForId);
      if (!elTarget || !d[key]) return;
      const row = elTarget.closest('.row');
      if (!row) return;
      const lbl = row.querySelector('label');
      if (lbl) lbl.textContent = d[key];
    };
    setRowLabel('layerOpacity', 'lblLayerOp');
    setRowLabel('layerBlend', 'lblLayerBlend');
    setRowLabel('diagTilt', 'lblDiagTilt');
    setRowLabel('paperSizePreset', 'lblPaperSize');
    setRowLabel('guideMode', 'lblGuideMode');
    setRowLabel('guideCols', 'lblColsRows');
    setRowLabel('guideMargin', 'lblMargin');
    setRowLabel('guideOpacity', 'lblOpacity');
    setRowLabel('guideColorMode', 'lblGuideColor');
    setRowLabel('btnLoadSealImg', 'lblSealImg');
    setRowLabel('sealText', 'lblSealText');
    setRowLabel('sealShape', 'lblSealShape');
    setRowLabel('sealStyle', 'lblSealStyle');
    setRowLabel('sealChip', 'lblSealChip');
    setRowLabel('sealSize', 'lblSealSize');
    setRowLabel('inkCap', 'lblInkCap');
    setRowLabel('dryStrength', 'lblDryStr');
    setRowLabel('splatterStrength', 'lblSplatter');
    setRowLabel('smoothLevel', 'lblSmooth');
    setRowLabel('tiltSens', 'lblTiltSens');
    setRowLabel('customPaperBg', 'lblBgColor');
    setRowLabel('btnLoadPaperTex', 'lblPaperImg');
    setRowLabel('btnLoadGuideImg', 'lblGuideImg');
    setRowLabel('guideImgOpacity', 'lblUnderlayOp');

    const curveBoxLbl = document.querySelector('.curve-box .row label');
    if (curveBoxLbl && d.lblCurve) curveBoxLbl.textContent = d.lblCurve;

    document.querySelectorAll('.lang-opt-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === currentLang);
    });
    try { localStorage.setItem('bokuseki_lang', currentLang); } catch (_) {}
  }

  const btnLangEl = document.getElementById('btnLang');
  const langPopoverEl = document.getElementById('langPopover');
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
  let initialLang = 'ja';
  try {
    const saved = localStorage.getItem('bokuseki_lang');
    if (saved && I18N[saved]) initialLang = saved;
  } catch (_) {}
  applyLanguage(initialLang);

  // Custom brush preset (localStorage)
  const CUSTOM_BRUSH_KEY = 'bokuseki_custom_brush_v1';
  const btnCustomSave = document.getElementById('btnCustomBrushSave');
  const btnCustomApply = document.getElementById('btnCustomBrushApply');
  const syncCustomBrushUI = () => {
    if (!btnCustomApply) return;
    let has = false;
    try { has = !!localStorage.getItem(CUSTOM_BRUSH_KEY); } catch (_) {}
    btnCustomApply.style.display = has ? 'inline-flex' : 'none';
  };
  if (btnCustomSave) {
    btnCustomSave.onclick = () => {
      const data = {
        size: state.brushSize, density: state.inkDensity, water: state.waterAmount,
        hair: state.hairSoftness, tip: state.tipLengthRatio,
        split: state.splitStrength, sheen: state.sheenStrength
      };
      try {
        localStorage.setItem(CUSTOM_BRUSH_KEY, JSON.stringify(data));
        syncCustomBrushUI();
        showToast(
          currentLang === 'en' ? 'Custom brush saved'
          : currentLang === 'zh-Hant' ? '已保存自定義毛筆'
          : currentLang === 'zh-Hans' ? '已保存自定义毛笔'
          : 'マイ筆を保存しました'
        );
      } catch (_) {}
    };
  }
  if (btnCustomApply) {
    btnCustomApply.onclick = () => {
      try {
        const p = JSON.parse(localStorage.getItem(CUSTOM_BRUSH_KEY) || 'null');
        if (!p) return;
        state.brushSize = p.size ?? state.brushSize;
        state.inkDensity = p.density ?? state.inkDensity;
        state.waterAmount = p.water ?? state.waterAmount;
        state.hairSoftness = p.hair ?? state.hairSoftness;
        state.tipLengthRatio = p.tip ?? state.tipLengthRatio;
        state.splitStrength = p.split ?? state.splitStrength;
        state.sheenStrength = p.sheen ?? state.sheenStrength;
        if (el.brushSize) el.brushSize.value = String(state.brushSize);
        updateBrushSizeDot();
        if (el.inkDensity) el.inkDensity.value = String(Math.round(state.inkDensity * 100));
        if (el.inkDensityVal) el.inkDensityVal.textContent = Math.round(state.inkDensity * 100) + '%';
        if (el.waterAmount) el.waterAmount.value = String(Math.round(state.waterAmount * 100));
        if (el.waterAmountVal) el.waterAmountVal.textContent = Math.round(state.waterAmount * 100) + '%';
        const spS = document.getElementById('splitSlider'), spV = document.getElementById('splitStrengthVal');
        if (spS) spS.value = String(Math.round(state.splitStrength * 100));
        if (spV) spV.textContent = Math.round(state.splitStrength * 100) + '%';
        const shS = document.getElementById('sheenSlider'), shV = document.getElementById('sheenStrengthVal');
        if (shS) shS.value = String(Math.round(state.sheenStrength * 100));
        if (shV) shV.textContent = Math.round(state.sheenStrength * 100) + '%';
        const hrS = document.getElementById('hairSlider'), hrV = document.getElementById('hairSoftnessVal');
        if (hrS) hrS.value = String(Math.round(state.hairSoftness * 100));
        if (hrV) hrV.textContent = Math.round(state.hairSoftness * 100) + '%';
        const tpS = document.getElementById('tipSlider'), tpV = document.getElementById('tipLengthVal');
        if (tpS) tpS.value = String(Math.round(state.tipLengthRatio * 100));
        if (tpV) tpV.textContent = Math.round(state.tipLengthRatio * 100) + '%';
        document.querySelectorAll('.brush-rack-btn').forEach(b => b.classList.remove('active'));
        updateDeskToolsUI();
        renderBrush3D();
        showToast(
          currentLang === 'en' ? 'Custom brush loaded'
          : currentLang === 'zh-Hant' ? '已載入自定義毛筆'
          : currentLang === 'zh-Hans' ? '已载入自定义毛笔'
          : 'マイ筆を呼び出しました'
        );
      } catch (_) {}
    };
  }
  syncCustomBrushUI();

  // Debounced IndexedDB workspace autosave (preserves both raster PNG and vectorStrokes)
  const IDB_NAME = 'bokuseki_db_v1';
  const IDB_STORE = 'workspace';
  const IDB_KEY = 'current';
  const LEGACY_LS_KEY = 'bokuseki_autosave_v1';
  const openWorkspaceDB = () => new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
  const idbPutWorkspace = async (payload) => {
    const db = await openWorkspaceDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
      } catch (_) { db.close(); resolve(false); }
    });
  };
  const idbGetWorkspace = async () => {
    const db = await openWorkspaceDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => { db.close(); resolve(req.result || null); };
        req.onerror = () => { db.close(); resolve(null); };
      } catch (_) { db.close(); resolve(null); }
    });
  };
  const idbClearWorkspace = async () => {
    try { localStorage.removeItem(LEGACY_LS_KEY); } catch (_) {}
    const db = await openWorkspaceDB();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); resolve(); };
      } catch (_) { db.close(); resolve(); }
    });
  };

  let autosaveTimer = null;
  const scheduleAutosave = () => {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      if (typeof drawing !== 'undefined' && drawing) { scheduleAutosave(); return; }
      try {
        const payload = {
          sheetW: state.sheetW, sheetH: state.sheetH,
          orientation: state.orientation, paperId: state.paperId, paperBleed: getPaperAbsorb(),
          customBg: state.customBg || null,
          guideMode: state.guideMode, guideCols: state.guideCols, guideRows: state.guideRows,
          guideMargin: state.guideMargin, guideOpacity: state.guideOpacity,
          guideColorMode: state.guideColorMode,
          colors: COLORS.map(c => c.hex),
          layers: state.layers.map(l => ({
            name: l.name, visible: l.visible, opacity: l.opacity,
            blend: l.blend || 'source-over', paletteIdx: l.paletteIdx ?? 0,
            data: l.canvas.toDataURL('image/png'),
            vectorStrokes: Array.isArray(l.vectorStrokes) ? l.vectorStrokes.slice() : []
          }))
        };
        idbPutWorkspace(payload);
      } catch (_) {}
    }, 900);
  };
  window.addEventListener('pointerup', scheduleAutosave);

  const applyRestoredWorkspace = (d) => {
    if (!d || !Array.isArray(d.layers) || d.layers.length === 0) return;
    if (Array.isArray(d.colors)) {
      d.colors.forEach((hex, idx) => { if (COLORS[idx] && /^#[0-9a-fA-F]{6}$/.test(hex)) COLORS[idx].hex = hex; });
    }
    if (d.paperId) state.paperId = d.paperId;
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
    if (d.guideColorMode) state.guideColorMode = d.guideColorMode;
    if (Number.isFinite(d.sheetW) && Number.isFinite(d.sheetH)) {
      state.sheetW = clamp(Math.round(d.sheetW), 200, 4000);
      state.sheetH = clamp(Math.round(d.sheetH), 200, 4000);
      state.orientation = d.orientation || (state.sheetW >= state.sheetH ? 'landscape' : 'portrait');
      ensureBufferSizes();
    }
    const restored = [];
    let pending = d.layers.length;
    d.layers.forEach((ld, idx) => {
      const c = document.createElement('canvas');
      c.width = state.sheetW; c.height = state.sheetH;
      const cx = c.getContext('2d');
      restored[idx] = {
        id: 'restored_' + idx + '_' + Date.now(),
        name: ld.name || `レイヤー ${idx + 1}`,
        visible: ld.visible !== false,
        opacity: Number.isFinite(ld.opacity) ? ld.opacity : 1,
        blend: ld.blend || 'source-over',
        paletteIdx: Number.isFinite(ld.paletteIdx) ? ld.paletteIdx : 0,
        canvas: c, ctx: cx,
        vectorStrokes: Array.isArray(ld.vectorStrokes) ? ld.vectorStrokes.slice() : []
      };
      const done = () => {
        if (--pending === 0) {
          state.layers = restored;
          state.activeLayerId = restored[0].id;
          if (typeof updateOrientIcon === 'function') updateOrientIcon();
          renderPaper();
          renderLayerList();
          compositeDisplay(false);
          fitCanvas();
        }
      };
      const img = new Image();
      img.onload = () => { cx.drawImage(img, 0, 0); done(); };
      img.onerror = done;
      img.src = ld.data;
    });
  };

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

  // Paper bleed (absorbency) slider & quick chips
  const paperBleedSliderEl = document.getElementById('paperBleedSlider');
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
  var btnNewDocEl = document.getElementById('btnNewDoc');
  function disarmNewDoc() {
    newDocArmed = false;
    if (newDocArmTimer) { clearTimeout(newDocArmTimer); newDocArmTimer = null; }
    if (btnNewDocEl) {
      btnNewDocEl.classList.remove('armed');
      const d = I18N[currentLang] || I18N.ja;
      btnNewDocEl.textContent = d.btnNewDoc || '新規キャンバス';
    }
  }
  if (btnNewDocEl) {
    btnNewDocEl.onclick = async () => {
      if (!newDocArmed) {
        newDocArmed = true;
        btnNewDocEl.classList.add('armed');
        btnNewDocEl.textContent =
          currentLang === 'en' ? 'Click again to reset'
          : currentLang === 'zh-Hant' ? '再次點擊確認重置'
          : currentLang === 'zh-Hans' ? '再次点击确认重置'
          : 'もう一度押して確定';
        if (newDocArmTimer) clearTimeout(newDocArmTimer);
        newDocArmTimer = setTimeout(disarmNewDoc, 3500);
        return;
      }
      disarmNewDoc();
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      await idbClearWorkspace();
      stopAllWetDiffusion();
      const freshLayer = createLayer('墨層 1');
      state.layers = [freshLayer];
      state.activeLayerId = freshLayer.id;
      state.customBg = null;
      state.history.length = 0;
      state.redoStack.length = 0;
      updateHistoryUI();
      renderPaper();
      renderLayerList();
      compositeDisplay(false);
      showToast(
        currentLang === 'en' ? 'Started a new blank canvas'
        : currentLang === 'zh-Hant' ? '已重置為空白畫布'
        : currentLang === 'zh-Hans' ? '已重置为空白画布'
        : '白紙から新しく始めました'
      );
    };
  }

  // Canvas zoom controls (pill buttons, Ctrl+wheel, Ctrl+0/+/-)
  const setZoom = (next) => {
    const clamped = clamp(Math.round(next * 100) / 100, 0.5, 4.0);
    if (Math.abs(clamped - state.zoom) < 0.001) return;
    state.zoom = clamped;
    fitCanvas();
  };
  const btnZoomInEl = document.getElementById('btnZoomIn');
  const btnZoomOutEl = document.getElementById('btnZoomOut');
  const btnZoomResetEl = document.getElementById('btnZoomReset');
  if (btnZoomInEl) btnZoomInEl.onclick = () => setZoom(state.zoom + (state.zoom >= 2 ? 0.5 : 0.25));
  if (btnZoomOutEl) btnZoomOutEl.onclick = () => setZoom(state.zoom - (state.zoom > 2 ? 0.5 : 0.25));
  if (btnZoomResetEl) btnZoomResetEl.onclick = () => setZoom(1.0);
  if (el.stage) {
    el.stage.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        setZoom(state.zoom * factor);
      }
    }, { passive: false });
  }
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(state.zoom + 0.25); }
    else if (e.key === '-') { e.preventDefault(); setZoom(state.zoom - 0.25); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1.0); }
  });

  // Keep zoom pill clear of right drawer
  const zoomPillEl = document.getElementById('zoomPill');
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
    const modal = document.getElementById('pressureCalModal');
    const btnOpen = document.getElementById('btnOpenPressureCal');
    const btnClose = document.getElementById('btnCalClose');
    const btnRetry = document.getElementById('btnCalRetry');
    const btnClear = document.getElementById('btnCalClear');
    const btnApply = document.getElementById('btnCalApply');
    const pad = document.getElementById('calPadCanvas');
    const instEl = document.getElementById('calInstruction');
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
    const tabBar = document.getElementById('calTabBar');
    const tabP = document.getElementById('calTabPressure');
    const tabT = document.getElementById('calTabTilt');
    const paneP = document.getElementById('calPanePressure');
    const paneT = document.getElementById('calPaneTilt');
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
      updateHardwareAdaptiveUI();
      closeModal();
      showToast('筆圧キャリブレーションを適用しました');
    };
    const clearCal = () => {
      state.pressureCal = null;
      savePressureCal();
      updateHardwareAdaptiveUI();
      if (!modal.hidden) closeModal();
      showToast('筆圧キャリブレーションを解除しました');
    };
    if (btnClear) btnClear.onclick = clearCal;
  })();
  loadPressureCal();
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
  // URLハッシュ（#cfg=...）で筆・紙・補助線・筆圧曲線をサーバーレス共有
  (function initUrlShare() {
    const btnShare = document.getElementById('btnCopyShareUrl');
    const r2 = (v) => Math.round(Number(v) * 100) / 100;
    const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

    // 純粋関数：Base64URL エンコード / デコード（副作用なし）
    function encodeBase64Url(str) {
      const bytes = new TextEncoder().encode(str);
      let bin = '';
      for (let k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function decodeBase64Url(b64) {
      const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
      const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
      const bin = atob(norm + pad);
      const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      return new TextDecoder().decode(bytes);
    }
    function encodeShareHash(payload) {
      return '#cfg=' + encodeBase64Url(JSON.stringify(payload));
    }
    function decodeShareHash(hash) {
      if (!hash || !hash.startsWith('#cfg=')) return null;
      return JSON.parse(decodeBase64Url(hash.slice(5)));
    }
    function buildSharePayload() {
      const pts = (typeof ensureSplineCurve === 'function') ? ensureSplineCurve() : state.pressureCurve;
      const out = {
        p: state.paperId,
        b: r2(state.paperBleed),
        o: state.orientation,
        g: state.guideMode,
        gc: state.guideCols,
        gr: state.guideRows,
        bs: Math.round(state.brushSize),
        id: r2(state.inkDensity),
        wa: r2(state.waterAmount),
        hs: r2(state.hairSoftness),
        tl: r2(state.tipLengthRatio),
        sp: r2(state.splitStrength),
        sh: r2(state.sheenStrength),
        ic: r2(state.inkCapacity),
        dr: r2(state.dryStrength),
        sl: r2(state.splatterStrength),
        sm: r2(state.smoothLevel),
        ts: r2(state.tiltSens),
        pc: Array.isArray(pts) ? pts.map((pt) => [r3(pt.x), r3(pt.y)]) : undefined
      };
      if (state.customBg) out.bg = state.customBg;
      return out;
    }
    function applySharePayload(d) {
      if (!d || typeof d !== 'object') return false;
      if (typeof d.p === 'string') state.paperId = d.p;
      if (Number.isFinite(d.b)) { state.paperBleed = clamp(d.b, 0, 3); if (typeof syncPaperBleedUI === 'function') syncPaperBleedUI(); }
      if (typeof d.bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(d.bg)) state.customBg = d.bg;
      if (d.o === 'landscape' || d.o === 'portrait') state.orientation = d.o;
      if (typeof d.g === 'string') {
        state.guideMode = d.g;
        if (el.guideMode) el.guideMode.value = d.g;
      }
      if (Number.isFinite(d.gc)) state.guideCols = clamp(Math.round(d.gc), 1, 24);
      if (Number.isFinite(d.gr)) state.guideRows = clamp(Math.round(d.gr), 1, 24);
      if (Number.isFinite(d.bs)) {
        state.brushSize = clamp(d.bs, 6, 240);
        if (el.brushSize) el.brushSize.value = String(state.brushSize);
        if (typeof updateBrushSizeDot === 'function') updateBrushSizeDot();
      }
      if (Number.isFinite(d.id)) state.inkDensity = clamp(d.id, 0.2, 1.0);
      if (Number.isFinite(d.wa)) state.waterAmount = clamp(d.wa, 0, 1.5);
      if (Number.isFinite(d.hs)) state.hairSoftness = clamp(d.hs, 0, 1);
      if (Number.isFinite(d.tl)) state.tipLengthRatio = clamp(d.tl, 0, 1);
      if (Number.isFinite(d.sp)) state.splitStrength = clamp(d.sp, 0, 1);
      if (Number.isFinite(d.sh)) state.sheenStrength = clamp(d.sh, 0, 1);
      if (Number.isFinite(d.ic)) state.inkCapacity = clamp(d.ic, 0.3, 2.5);
      if (Number.isFinite(d.dr)) state.dryStrength = clamp(d.dr, 0, 1);
      if (Number.isFinite(d.sl)) state.splatterStrength = clamp(d.sl, 0, 1);
      if (Number.isFinite(d.sm)) state.smoothLevel = clamp(d.sm, 0, 1);
      if (Number.isFinite(d.ts)) state.tiltSens = clamp(d.ts, 0, 1);
      if (Array.isArray(d.pc) && d.pc.length >= 2 && d.pc.length <= 9) {
        const parsed = d.pc
          .filter((pair) => Array.isArray(pair) && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
          .map((pair) => ({ x: clamp(pair[0], 0, 1), y: clamp(pair[1], 0, 1) }));
        if (parsed.length >= 2) state.pressureCurve = parsed;
      }
      if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
      if (typeof drawPressureCurve === 'function') drawPressureCurve();
      if (typeof renderPaper === 'function') renderPaper();
      return true;
    }
    async function copyShareUrl() {
      const encoded = toBase64Url(JSON.stringify(buildSharePayload()));
      const hash = '#cfg=' + encoded;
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
        showToast((typeof I18N !== 'undefined' && I18N[currentLang] && I18N[currentLang].toastShareCopied) || '共有URLをコピーしました');
      } catch (_) {
        showToast('URLを更新しました（アドレスバーからコピーしてください）');
      }
    }
    if (btnShare) btnShare.onclick = copyShareUrl;

    // 起動時に共有ハッシュ（#cfg=...）があれば自動復元
    if (location.hash && location.hash.startsWith('#cfg=')) {
      try {
        const parsed = decodeShareHash(location.hash);
        if (parsed && applySharePayload(parsed)) {
          showToast((typeof I18N !== 'undefined' && I18N[currentLang] && I18N[currentLang].toastShareLoaded) || '共有URLの設定を読み込みました');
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
})();

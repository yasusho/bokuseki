// 専用顔料混色エンジン（16波長スペクトル CIE 1931 × D65 + Smits 7基底 + Saunderson補正 + 2定数 Kubelka-Munk）
// ・単一レイヤー内の重ね塗り / 複数レイヤー合成 / 湿潤滲み / PNG書き出しで共通利用
// ・LUT化・スクラッチ配列再利用によりホットループ内の Math.pow と GC を排除し、透過ピクセルを高速スキップする

import { clamp, hexLuminance } from './utils.js';

// 16波長バンド（400nm〜700nm, 20nm刻み）
const WL_N = 16;

// CIE 1931 2° 等色関数 (x̄, ȳ, z̄) および CIE D65 標準光源相対分光分布
const XBAR = [0.0143, 0.1344, 0.3483, 0.2908, 0.0956, 0.0049, 0.0633, 0.2904, 0.5945, 0.9163, 1.0622, 0.8544, 0.4479, 0.1649, 0.0468, 0.0114];
const YBAR = [0.0004, 0.0040, 0.0230, 0.0600, 0.1390, 0.3230, 0.7100, 0.9540, 0.9950, 0.8700, 0.6310, 0.3810, 0.1750, 0.0610, 0.0170, 0.0041];
const ZBAR = [0.0679, 0.6456, 1.7471, 1.6692, 0.8130, 0.2720, 0.0782, 0.0203, 0.0039, 0.0017, 0.0008, 0.0002, 0.0000, 0.0000, 0.0000, 0.0000];
const D65  = [82.75, 93.43, 104.86, 117.81, 115.92, 109.35, 104.79, 104.41, 100.00, 95.79, 90.01, 87.70, 83.70, 80.21, 78.28, 71.61];

// D65 重み付き等色関数 → XYZ → Linear sRGB 変換係数を事前合成
const W_R = new Float32Array(WL_N);
const W_G = new Float32Array(WL_N);
const W_B = new Float32Array(WL_N);
let _sumY = 0;
for (let k = 0; k < WL_N; k++) _sumY += YBAR[k] * D65[k];
for (let k = 0; k < WL_N; k++) {
  const wx = (XBAR[k] * D65[k]) / _sumY;
  const wy = (YBAR[k] * D65[k]) / _sumY;
  const wz = (ZBAR[k] * D65[k]) / _sumY;
  W_R[k] =  3.2406 * wx - 1.5372 * wy - 0.4986 * wz;
  W_G[k] = -0.9689 * wx + 1.8758 * wy + 0.0415 * wz;
  W_B[k] =  0.0557 * wx - 0.2040 * wy + 1.0570 * wz;
}

// Smits 7基底物理反射スペクトル（400〜700nm, 20nm刻み）
const S_W = new Float32Array([1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00, 1.00]);
const S_C = new Float32Array([0.62, 0.70, 0.74, 0.78, 0.86, 0.88, 0.72, 0.42, 0.16, 0.08, 0.05, 0.04, 0.04, 0.04, 0.04, 0.04]);
const S_M = new Float32Array([0.85, 0.88, 0.82, 0.62, 0.32, 0.12, 0.06, 0.05, 0.08, 0.22, 0.56, 0.86, 0.96, 0.98, 0.98, 0.98]);
const S_Y = new Float32Array([0.04, 0.04, 0.04, 0.04, 0.06, 0.48, 0.86, 0.98, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99]);
const S_R = new Float32Array([0.28, 0.24, 0.10, 0.03, 0.02, 0.02, 0.02, 0.02, 0.04, 0.20, 0.60, 0.92, 0.98, 0.99, 0.99, 0.99]);
const S_G = new Float32Array([0.03, 0.03, 0.04, 0.08, 0.24, 0.58, 0.88, 0.96, 0.86, 0.52, 0.20, 0.06, 0.03, 0.02, 0.02, 0.02]);
const S_B = new Float32Array([0.60, 0.74, 0.80, 0.78, 0.72, 0.60, 0.32, 0.12, 0.04, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03]);

function rgbToSpectrum(r, g, b, out) {
  if (r <= g && r <= b) {
    if (g <= b) {
      const c = g - r, bl = b - g;
      for (let k = 0; k < WL_N; k++) out[k] = r * S_W[k] + c * S_C[k] + bl * S_B[k];
    } else {
      const c = b - r, gr = g - b;
      for (let k = 0; k < WL_N; k++) out[k] = r * S_W[k] + c * S_C[k] + gr * S_G[k];
    }
  } else if (g <= r && g <= b) {
    if (r <= b) {
      const m = r - g, bl = b - r;
      for (let k = 0; k < WL_N; k++) out[k] = g * S_W[k] + m * S_M[k] + bl * S_B[k];
    } else {
      const m = b - g, rd = r - b;
      for (let k = 0; k < WL_N; k++) out[k] = g * S_W[k] + m * S_M[k] + rd * S_R[k];
    }
  } else {
    if (r <= g) {
      const y = r - b, gr = g - r;
      for (let k = 0; k < WL_N; k++) out[k] = b * S_W[k] + y * S_Y[k] + gr * S_G[k];
    } else {
      const y = g - b, rd = r - g;
      for (let k = 0; k < WL_N; k++) out[k] = b * S_W[k] + y * S_Y[k] + rd * S_R[k];
    }
  }
}

// Saunderson 補正定数 (n≈1.5 界面: 表面フレネル反射 k1=0.04, 内部拡散反射 k2=0.60)
const SAUNDERSON_K1 = 0.04;
const SAUNDERSON_K2 = 0.60;
const SAUNDERSON_ONE_MINUS_K1 = 1 - SAUNDERSON_K1;
const SAUNDERSON_INV_ONE_MINUS_K1 = 1 / SAUNDERSON_ONE_MINUS_K1;
const SAUNDERSON_SCALE = SAUNDERSON_ONE_MINUS_K1 * (1 - SAUNDERSON_K2);
const SAUNDERSON_RM_MIN = SAUNDERSON_K1 + 0.002;
const SAUNDERSON_RM_MAX = 0.998;

// sRGB <-> Linear LUT
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SRGB_TO_LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
const LIN_LUT_N = 4096;
const LIN_TO_SRGB = new Uint8Array(LIN_LUT_N + 1);
for (let i = 0; i <= LIN_LUT_N; i++) {
  const c = i / LIN_LUT_N;
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  LIN_TO_SRGB[i] = Math.round(clamp(s, 0, 1) * 255);
}

// 分光変換用スクラッチバッファ（GC抑制）
const _spec1 = new Float32Array(WL_N);
const _spec2 = new Float32Array(WL_N);

// 透過混色ではなく不透明顔料（胡粉など）として扱う輝度しきい値
export const OPAQUE_LIGHT_LUM = 0.82;

export function isOpaqueLightColor(hex, isDarkPaper = false) {
  if (isDarkPaper) return true;
  if (!hex) return false;
  return hexLuminance(hex) > OPAQUE_LIGHT_LUM;
}

/**
 * 2色の顔料を16波長スペクトル（CIE 1931 × D65 / Smits 7基底 / Saunderson補正 / 2定数 Kubelka-Munk 法）で減法混色する。
 * 例: 黄(#F2D024) + 青(#1E56A0) -> 緑 / 赤(#C82828) + 青(#1E56A0) -> 紫
 * @param {number} r1 0..255
 * @param {number} g1 0..255
 * @param {number} b1 0..255
 * @param {number} r2 0..255
 * @param {number} g2 0..255
 * @param {number} b2 0..255
 * @param {number} t  0..1 (色2の混合比率)
 * @param {number[]|Uint8Array} [out] 再利用用出力配列（省略時は新規配列を返す）
 */
export function mixPigmentRgb(r1, g1, b1, r2, g2, b2, t, out) {
  const res = out || [0, 0, 0];
  if (t <= 0.0005) {
    res[0] = r1; res[1] = g1; res[2] = b1;
    return res;
  }
  if (t >= 0.9995) {
    res[0] = r2; res[1] = g2; res[2] = b2;
    return res;
  }
  // ほぼ同色なら計算を省いて完全一致させる
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  if ((dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db) <= 4) {
    res[0] = (r1 + (r2 - r1) * t + 0.5) | 0;
    res[1] = (g1 + (g2 - g1) * t + 0.5) | 0;
    res[2] = (b1 + (b2 - b1) * t + 0.5) | 0;
    return res;
  }

  const lr1 = SRGB_TO_LIN[r1 & 255];
  const lg1 = SRGB_TO_LIN[g1 & 255];
  const lb1 = SRGB_TO_LIN[b1 & 255];
  const lr2 = SRGB_TO_LIN[r2 & 255];
  const lg2 = SRGB_TO_LIN[g2 & 255];
  const lb2 = SRGB_TO_LIN[b2 & 255];
  const it = 1 - t;

  rgbToSpectrum(lr1, lg1, lb1, _spec1);
  rgbToSpectrum(lr2, lg2, lb2, _spec2);

  // 相対輝度に基づく2定数 Kubelka-Munk 散乱重み (S1, S2) で Km/Sm を算出
  const lum1 = 0.2126 * lr1 + 0.7152 * lg1 + 0.0722 * lb1;
  const lum2 = 0.2126 * lr2 + 0.7152 * lg2 + 0.0722 * lb2;
  const ws1 = (0.30 + 0.70 * lum1) * it;
  const ws2 = (0.30 + 0.70 * lum2) * t;
  const invSm = 1 / (ws1 + ws2);

  let lr = 0, lg = 0, lb = 0;
  for (let k = 0; k < WL_N; k++) {
    const rm1 = SAUNDERSON_K1 + _spec1[k] * SAUNDERSON_ONE_MINUS_K1;
    const rm2 = SAUNDERSON_K1 + _spec2[k] * SAUNDERSON_ONE_MINUS_K1;

    const d1 = (rm1 < SAUNDERSON_RM_MIN ? SAUNDERSON_RM_MIN : (rm1 > SAUNDERSON_RM_MAX ? SAUNDERSON_RM_MAX : rm1)) - SAUNDERSON_K1;
    const d2 = (rm2 < SAUNDERSON_RM_MIN ? SAUNDERSON_RM_MIN : (rm2 > SAUNDERSON_RM_MAX ? SAUNDERSON_RM_MAX : rm2)) - SAUNDERSON_K1;
    let ri1 = d1 / (SAUNDERSON_SCALE + SAUNDERSON_K2 * d1);
    let ri2 = d2 / (SAUNDERSON_SCALE + SAUNDERSON_K2 * d2);
    if (ri1 < 0.002) ri1 = 0.002; else if (ri1 > 0.998) ri1 = 0.998;
    if (ri2 < 0.002) ri2 = 0.002; else if (ri2 > 0.998) ri2 = 0.998;

    const a1 = 1 - ri1;
    const a2 = 1 - ri2;
    const ks = (((a1 * a1) / (2 * ri1)) * ws1 + ((a2 * a2) / (2 * ri2)) * ws2) * invSm;
    const ri = 1 + ks - Math.sqrt(ks * ks + 2 * ks);
    const rm = SAUNDERSON_K1 + (SAUNDERSON_SCALE * ri) / (1 - SAUNDERSON_K2 * ri);
    const Rm = (rm - SAUNDERSON_K1) * SAUNDERSON_INV_ONE_MINUS_K1;

    lr += W_R[k] * Rm;
    lg += W_G[k] * Rm;
    lb += W_B[k] * Rm;
  }

  if (lr < 0) lr = 0; else if (lr > 1) lr = 1;
  if (lg < 0) lg = 0; else if (lg > 1) lg = 1;
  if (lb < 0) lb = 0; else if (lb > 1) lb = 1;

  res[0] = LIN_TO_SRGB[(lr * LIN_LUT_N + 0.5) | 0];
  res[1] = LIN_TO_SRGB[(lg * LIN_LUT_N + 0.5) | 0];
  res[2] = LIN_TO_SRGB[(lb * LIN_LUT_N + 0.5) | 0];
  return res;
}

// スクラッチバッファの再利用（GC抑制）
const _scratch = {
  n: 0,
  inkR: null,
  inkG: null,
  inkB: null,
  inkA: null,
  inkOpaque: null,
};

function ensureScratch(w, h) {
  const n = w * h;
  if (_scratch.n < n) {
    _scratch.inkR = new Uint8Array(n);
    _scratch.inkG = new Uint8Array(n);
    _scratch.inkB = new Uint8Array(n);
    _scratch.inkA = new Float32Array(n);
    _scratch.inkOpaque = new Uint8Array(n);
    _scratch.n = n;
  }
}

function normalizeOpacity(v, fallback = 1) {
  if (v == null) return fallback;
  return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
}

function normalizeBbox(bbox, cw, ch) {
  if (cw <= 0 || ch <= 0) return null;
  if (!bbox) return { x: 0, y: 0, w: cw, h: ch, isFull: true };
  if (
    !Number.isFinite(bbox.x) || !Number.isFinite(bbox.y) ||
    !Number.isFinite(bbox.w) || !Number.isFinite(bbox.h) ||
    bbox.w <= 0 || bbox.h <= 0
  ) {
    return null;
  }
  const x0 = clamp(Math.floor(bbox.x), 0, cw);
  const y0 = clamp(Math.floor(bbox.y), 0, ch);
  const x1 = clamp(Math.ceil(bbox.x + bbox.w), 0, cw);
  const y1 = clamp(Math.ceil(bbox.y + bbox.h), 0, ch);
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw <= 0 || bh <= 0) return null;
  return { x: x0, y: y0, w: bw, h: bh, isFull: x0 === 0 && y0 === 0 && bw === cw && bh === ch };
}

// premultiplied alpha の丸め誤差が大きい極低アルファ画素しきい値（12/255 ≈ 4.71%）
const LOW_ALPHA_NOISE_U8 = 12;

const _mixOut = [0, 0, 0];

/**
 * 1画素分の顔料合成を行う純粋ヘルパー（blendRgbaPigmentInPlace / compositePigmentBuffers 共用）。
 * 合成後アルファ (0..1) を返し、変化なしの場合は -1 を返す。
 */
export function blendPigmentPixel(
  dstR, dstG, dstB, dstA, dstAU8,
  srcR, srcG, srcB, srcA, srcAU8,
  isOpaqueSrc = false,
  hasExactSrc = false,
  out = [0, 0, 0]
) {
  if (dstAU8 === 0 || dstA <= 0.0005) {
    out[0] = srcR;
    out[1] = srcG;
    out[2] = srcB;
    return srcA;
  }

  const outA = dstA + srcA * (1 - dstA);
  if (outA <= 0.0005) return -1;

  if (isOpaqueSrc) {
    // 不透明顔料（胡粉など）は Porter-Duff source-over
    const invOut = 1 / outA;
    const wDst = dstA * (1 - srcA) * invOut;
    const wSrc = srcA * invOut;
    out[0] = (dstR * wDst + srcR * wSrc + 0.5) | 0;
    out[1] = (dstG * wDst + srcG * wSrc + 0.5) | 0;
    out[2] = (dstB * wDst + srcB * wSrc + 0.5) | 0;
    return outA;
  }

  // 同色または極低アルファ（<12/255 ≈ 4.71%）は純粋なアルファ合成で重ねる
  const dr = dstR - srcR;
  const dg = dstG - srcG;
  const db = dstB - srcB;
  const sameCol = (dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db) <= 36;
  const lowAlphaNoise = dstAU8 < LOW_ALPHA_NOISE_U8 || (!hasExactSrc && srcAU8 < LOW_ALPHA_NOISE_U8);
  if (sameCol || lowAlphaNoise) {
    // 厳密な筆色指定時は同色での丸めドリフトを防ぎ、それ以外は不透明度が高い側のRGBを採用
    if ((hasExactSrc && sameCol) || srcA >= dstA) {
      out[0] = srcR;
      out[1] = srcG;
      out[2] = srcB;
    } else {
      out[0] = dstR;
      out[1] = dstG;
      out[2] = dstB;
    }
    return outA;
  }

  // 異色のみ光学濃度比で6波長 Kubelka-Munk 減法混色
  const t = srcA / (dstA + srcA);
  mixPigmentRgb(dstR, dstG, dstB, srcR, srcG, srcB, t, out);
  return outA;
}

/**
 * 2つのキャンバスバッファ（下地 dstData に上乗せ srcData）を顔料減法混色で合成し、dstData を更新する。
 * @param {Uint8ClampedArray} dstData
 * @param {Uint8ClampedArray} srcData
 * @param {number} srcOpacity 0..1
 * @param {boolean} isOpaqueSrc 胡粉など不透明顔料か
 */
export function blendRgbaPigmentInPlace(dstData, srcData, srcOpacity = 1.0, isOpaqueSrc = false, srcRgb = null) {
  const op = normalizeOpacity(srcOpacity, 0);
  if (!(op > 0.0005)) return;
  const hasExactSrc = Array.isArray(srcRgb) && srcRgb.length === 3;
  const er = hasExactSrc ? (srcRgb[0] | 0) : 0;
  const eg = hasExactSrc ? (srcRgb[1] | 0) : 0;
  const eb = hasExactSrc ? (srcRgb[2] | 0) : 0;
  const len = Math.min(dstData.length, srcData.length) & ~3;
  for (let p = 0; p < len; p += 4) {
    const saU8 = srcData[p + 3];
    if (saU8 === 0) continue;
    const sa = (saU8 / 255) * op;
    const daU8 = dstData[p + 3];
    const sr = hasExactSrc ? er : srcData[p];
    const sg = hasExactSrc ? eg : srcData[p + 1];
    const sb = hasExactSrc ? eb : srcData[p + 2];

    const outA = blendPigmentPixel(
      dstData[p], dstData[p + 1], dstData[p + 2], daU8 / 255, daU8,
      sr, sg, sb, sa, saU8,
      isOpaqueSrc, hasExactSrc, _mixOut
    );
    if (outA < 0) continue;
    dstData[p] = _mixOut[0];
    dstData[p + 1] = _mixOut[1];
    dstData[p + 2] = _mixOut[2];
    dstData[p + 3] = Math.min(255, (outA * 255 + 0.5) | 0);
  }
}

/**
 * 同一レイヤー上にストロークを確定描画する際、既存インクとの重なりを Kubelka-Munk 減法混色で合成する。
 */
export function commitStrokePigment(layerCtx, strokeCanvas, strokeAlpha, bbox, opts = {}) {
  const { useLight = false, srcRgb = null } = opts;
  const cw = layerCtx.canvas.width;
  const ch = layerCtx.canvas.height;
  if (useLight) {
    layerCtx.save();
    layerCtx.globalCompositeOperation = 'source-over';
    layerCtx.globalAlpha = clamp(strokeAlpha, 0, 1);
    layerCtx.drawImage(strokeCanvas, 0, 0);
    layerCtx.restore();
    return;
  }

  const sx = bbox ? clamp(Math.floor(bbox.sx), 0, cw - 1) : 0;
  const sy = bbox ? clamp(Math.floor(bbox.sy), 0, ch - 1) : 0;
  const ex = bbox ? clamp(Math.ceil(bbox.ex), sx + 1, cw) : cw;
  const ey = bbox ? clamp(Math.ceil(bbox.ey), sy + 1, ch) : ch;
  const bw = ex - sx;
  const bh = ey - sy;
  if (bw <= 0 || bh <= 0) return;

  const dstImg = layerCtx.getImageData(sx, sy, bw, bh);
  const srcCtx = strokeCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = srcCtx.getImageData(sx, sy, bw, bh);
  blendRgbaPigmentInPlace(dstImg.data, srcImg.data, strokeAlpha, false, srcRgb);
  layerCtx.putImageData(dstImg, sx, sy);
}

/**
 * 上レイヤーを下レイヤーに統合する際の専用顔料混色処理。
 * opts.bbox ({ x, y, w, h }) 指定時は該当矩形のみ読み書きする。
 */
export function mergeLayersPigment(lowerCtx, upperCanvas, upperOpacity = 1.0, opts = {}) {
  const { blend = 'multiply', isOpaque = false, bbox = null } = opts;
  const w = lowerCtx.canvas.width;
  const h = lowerCtx.canvas.height;
  const rect = normalizeBbox(bbox, w, h);
  if (!rect) return;
  const op = normalizeOpacity(upperOpacity, 0);
  if (!(op > 0.0005)) return;
  if (blend !== 'multiply' || isOpaque) {
    lowerCtx.save();
    lowerCtx.globalCompositeOperation = isOpaque ? 'source-over' : blend;
    lowerCtx.globalAlpha = op;
    if (rect.isFull) {
      lowerCtx.drawImage(upperCanvas, 0, 0);
    } else {
      lowerCtx.drawImage(upperCanvas, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
    }
    lowerCtx.restore();
    return;
  }
  const dstImg = lowerCtx.getImageData(rect.x, rect.y, rect.w, rect.h);
  const srcCtx = upperCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = srcCtx.getImageData(rect.x, rect.y, rect.w, rect.h);
  blendRgbaPigmentInPlace(dstImg.data, srcImg.data, op, false);
  lowerCtx.putImageData(dstImg, rect.x, rect.y);
}

/**
 * 用紙バッファ＋複数レイヤーバッファを6波長スペクトル Kubelka-Munk 減法混色で合成する純粋関数（DOM非依存）。
 * opts.bbox ({ x, y, w, h }) 指定時はその範囲のみ合成し、範囲外は paperData をそのまま保持する。
 * opts.trustHasInk が true のときのみ layer.hasInk === false のレイヤーをスキップする。
 */
export function compositePigmentBuffers(paperData, layerDatas, w, h, opts = {}) {
  const { isDarkPaper = false, bbox = null, trustHasInk = false, inPlace = false } = opts;
  const outData = inPlace ? paperData : new Uint8ClampedArray(paperData);
  const rect = normalizeBbox(bbox, w, h);
  if (!rect || !Array.isArray(layerDatas) || layerDatas.length === 0) {
    return outData;
  }

  const rw = rect.w;
  const rh = rect.h;
  const rx0 = rect.x;
  const ry0 = rect.y;
  const n = rw * rh;
  const expectedLen = w * h * 4;

  ensureScratch(rw, rh);
  const inkR = _scratch.inkR;
  const inkG = _scratch.inkG;
  const inkB = _scratch.inkB;
  const inkA = _scratch.inkA;
  const inkOpaque = _scratch.inkOpaque;
  inkA.fill(0, 0, n);
  inkOpaque.fill(0, 0, n);

  const accumulatePixel = (idx, p, lData, op, isOpaque) => {
    const saU8 = lData[p + 3];
    if (saU8 === 0) return false;
    const sa = (saU8 / 255) * op;
    const sr = lData[p], sg = lData[p + 1], sb = lData[p + 2];
    const da = inkA[idx];
    if (da <= 0.0005) {
      inkR[idx] = sr;
      inkG[idx] = sg;
      inkB[idx] = sb;
      inkA[idx] = sa;
      inkOpaque[idx] = isOpaque ? 1 : 0;
      return true;
    }
    const daU8 = (da * 255 + 0.5) | 0;
    const outA = blendPigmentPixel(
      inkR[idx], inkG[idx], inkB[idx], da, daU8,
      sr, sg, sb, sa, saU8,
      isOpaque, false, _mixOut
    );
    if (outA < 0) return true;
    inkR[idx] = _mixOut[0];
    inkG[idx] = _mixOut[1];
    inkB[idx] = _mixOut[2];
    inkA[idx] = outA;
    // 下層が不透明顔料（胡粉など）の場合、上に重ねた半透明インクも不透明塗膜上の通常合成として紙目の透過を防ぐ
    if (isOpaque) inkOpaque[idx] = 1;
    return true;
  };

  let anyInk = false;
  for (let li = 0; li < layerDatas.length; li++) {
    const l = layerDatas[li];
    if (!l || (trustHasInk && l.hasInk === false)) continue;
    const lData = l.data;
    if (!lData || lData.length < expectedLen) continue;
    const op = normalizeOpacity(l.opacity, 1);
    if (!(op > 0.001)) continue;
    const isOpaque = Boolean(l.isOpaque);

    if (rect.isFull) {
      for (let idx = 0, p = 0; idx < n; idx++, p += 4) {
        if (accumulatePixel(idx, p, lData, op, isOpaque)) anyInk = true;
      }
    } else {
      for (let ry = 0; ry < rh; ry++) {
        const sRow = ry * rw;
        const pRow = ((ry0 + ry) * w + rx0) * 4;
        for (let rx = 0; rx < rw; rx++) {
          if (accumulatePixel(sRow + rx, pRow + rx * 4, lData, op, isOpaque)) anyInk = true;
        }
      }
    }
  }

  // 合成済み顔料を和紙の地肌に透過乗算（暗色紙・不透明顔料は通常合成）
  if (anyInk) {
    const glazePixel = (idx, p) => {
      const a = inkA[idx];
      if (a <= 0.0005) return;
      const ia = 1 - a;
      const pr = outData[p], pg = outData[p + 1], pb = outData[p + 2];
      const ir = inkR[idx], ig = inkG[idx], ib = inkB[idx];
      if (isDarkPaper || inkOpaque[idx]) {
        outData[p] = (pr * ia + ir * a + 0.5) | 0;
        outData[p + 1] = (pg * ia + ig * a + 0.5) | 0;
        outData[p + 2] = (pb * ia + ib * a + 0.5) | 0;
      } else {
        // 和紙の繊維・紙目を活かす光学グレーズ（paper * ink / 255 を alpha でブレンド）
        outData[p] = (pr * ia + ((pr * ir) / 255) * a + 0.5) | 0;
        outData[p + 1] = (pg * ia + ((pg * ig) / 255) * a + 0.5) | 0;
        outData[p + 2] = (pb * ia + ((pb * ib) / 255) * a + 0.5) | 0;
      }
    };
    if (rect.isFull) {
      for (let idx = 0, p = 0; idx < n; idx++, p += 4) glazePixel(idx, p);
    } else {
      for (let ry = 0; ry < rh; ry++) {
        const sRow = ry * rw;
        const pRow = ((ry0 + ry) * w + rx0) * 4;
        for (let rx = 0; rx < rw; rx++) glazePixel(sRow + rx, pRow + rx * 4);
      }
    }
  }
  return outData;
}

/**
 * 用紙キャンバス＋複数レイヤーを6波長スペクトル Kubelka-Munk 減法混色で合成する。
 * ・表示中レイヤーが0〜1枚のときは高速パス（Canvas 2D drawImage）を使用
 * ・2枚以上が重なるピクセルのみ専用顔料混色を実行し、最後に和紙の紙目を透過合成する
 * ・opts.bbox ({ x, y, w, h }) 指定時は該当矩形のみ読み書きする
 * ・opts.trustHasInk が true のときのみ hasInk === false のレイヤーをスキップする（既定 false）
 */
export function compositeSheetPigment(targetCtx, paperCanvas, layers, opts = {}) {
  const { isDarkPaper = false, resolveLayerHex = null, bbox = null, trustHasInk = false } = opts;
  const w = targetCtx.canvas.width;
  const h = targetCtx.canvas.height;
  const rect = normalizeBbox(bbox, w, h);
  if (!rect) return;

  const visLayers = [];
  const visOps = [];
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l || !l.visible) continue;
    const op = normalizeOpacity(l.opacity, 1);
    if (!(op > 0.001)) continue;
    if (trustHasInk && l.hasInk === false) continue;
    visLayers.push(l);
    visOps.push(op);
  }

  // 高速パス: レイヤー0〜1枚なら重なり混色不要なので直接合成
  if (visLayers.length <= 1) {
    targetCtx.save();
    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.globalAlpha = 1.0;
    if (rect.isFull) {
      targetCtx.drawImage(paperCanvas, 0, 0);
    } else {
      targetCtx.drawImage(paperCanvas, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
    }
    if (visLayers.length === 1) {
      const l = visLayers[0];
      const hex = resolveLayerHex ? resolveLayerHex(l) : (l.paletteColor || '');
      const chosenBlend = l.blend || 'multiply';
      const opaque = (chosenBlend === 'multiply') && isOpaqueLightColor(hex, isDarkPaper);
      targetCtx.globalCompositeOperation = opaque ? 'source-over' : chosenBlend;
      targetCtx.globalAlpha = visOps[0];
      if (rect.isFull) {
        targetCtx.drawImage(l.canvas, 0, 0);
      } else {
        targetCtx.drawImage(l.canvas, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
      }
    }
    targetCtx.restore();
    return;
  }

  // 複数レイヤー専用顔料混色パス
  const paperCtx = paperCanvas.getContext('2d', { willReadFrequently: true });
  const outImg = paperCtx.getImageData(rect.x, rect.y, rect.w, rect.h);
  const layerDatas = [];
  for (let li = 0; li < visLayers.length; li++) {
    const l = visLayers[li];
    const op = visOps[li];
    const hex = resolveLayerHex ? resolveLayerHex(l) : (l.paletteColor || '');
    const chosenBlend = l.blend || 'multiply';
    const isOpaque = chosenBlend !== 'multiply' || isOpaqueLightColor(hex, isDarkPaper);
    const lCtx = l.ctx || l.canvas.getContext('2d', { willReadFrequently: true });
    layerDatas.push({
      data: lCtx.getImageData(rect.x, rect.y, rect.w, rect.h).data,
      opacity: op,
      isOpaque,
      hasInk: l.hasInk,
    });
  }

  compositePigmentBuffers(outImg.data, layerDatas, rect.w, rect.h, {
    isDarkPaper,
    inPlace: true,
    trustHasInk,
  });

  targetCtx.save();
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  targetCtx.putImageData(outImg, rect.x, rect.y);
  targetCtx.restore();
}

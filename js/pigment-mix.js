// 専用顔料混色エンジン（6波長スペクトル Kubelka-Munk 減法混色）
// ・単一レイヤー内の重ね塗り / 複数レイヤー合成 / 湿潤滲み / PNG書き出しで共通利用
// ・LUT化によりホットループ内の Math.pow を排除し、透過ピクセルを高速スキップする

import { clamp, hexLuminance } from './utils.js';

// 6波長バンド（420nm紫 / 460nm青 / 510nm青緑 / 550nm緑 / 590nm黄橙 / 640nm赤）
// 各バンドで R + G + B = 1.0 を満たす基底反射スペクトル
const BASIS_R = new Float32Array([0.02, 0.01, 0.02, 0.06, 0.56, 0.98]);
const BASIS_G = new Float32Array([0.02, 0.05, 0.72, 0.90, 0.42, 0.01]);
const BASIS_B = new Float32Array([0.96, 0.94, 0.26, 0.04, 0.02, 0.01]);

// 各バンドからリニアRGBへ戻す積分重み
const W_R = new Float32Array([0.04, 0.00, 0.00, 0.02, 0.34, 0.60]);
const W_G = new Float32Array([0.00, 0.02, 0.38, 0.44, 0.16, 0.00]);
const W_B = new Float32Array([0.38, 0.62, 0.00, 0.00, 0.00, 0.00]);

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

// 往復誤差ゼロ（同色混色で完全一致）を保証する 3x3 逆行列を初期化時に算出
const _M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
const _BASES = [BASIS_R, BASIS_G, BASIS_B];
const _WS = [W_R, W_G, W_B];
for (let i = 0; i < 3; i++) {
  for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 6; k++) s += _WS[i][k] * _BASES[j][k];
    _M[i][j] = s;
  }
}
const _a = _M[0][0], _b = _M[0][1], _c = _M[0][2];
const _d = _M[1][0], _e = _M[1][1], _f = _M[1][2];
const _g = _M[2][0], _h = _M[2][1], _i = _M[2][2];
const _det = _a * (_e * _i - _f * _h) - _b * (_d * _i - _f * _g) + _c * (_d * _h - _e * _g);
const M00 = (_e * _i - _f * _h) / _det, M01 = (_c * _h - _b * _i) / _det, M02 = (_b * _f - _c * _e) / _det;
const M10 = (_f * _g - _d * _i) / _det, M11 = (_a * _i - _c * _g) / _det, M12 = (_c * _d - _a * _f) / _det;
const M20 = (_d * _h - _e * _g) / _det, M21 = (_b * _g - _a * _h) / _det, M22 = (_a * _e - _b * _d) / _det;

// 透過混色ではなく不透明顔料（胡粉など）として扱う輝度しきい値
export const OPAQUE_LIGHT_LUM = 0.82;

export function isOpaqueLightColor(hex, isDarkPaper = false) {
  if (isDarkPaper) return true;
  if (!hex) return false;
  return hexLuminance(hex) > OPAQUE_LIGHT_LUM;
}

/**
 * 2色の顔料を6波長スペクトル Kubelka-Munk 法で減法混色する。
 * 例: 黄(#F2D024) + 青(#1E56A0) -> 緑 / 黄土(#C9953B) + 藍(#21466E) -> 深緑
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

  let or = 0, og = 0, ob = 0;
  for (let k = 0; k < 6; k++) {
    const br = BASIS_R[k], bg = BASIS_G[k], bb = BASIS_B[k];
    let R1 = lr1 * br + lg1 * bg + lb1 * bb;
    let R2 = lr2 * br + lg2 * bg + lb2 * bb;
    if (R1 < 0.003) R1 = 0.003; else if (R1 > 0.997) R1 = 0.997;
    if (R2 < 0.003) R2 = 0.003; else if (R2 > 0.997) R2 = 0.997;
    const d1 = 1 - R1;
    const d2 = 1 - R2;
    const ks = ((d1 * d1) / (2 * R1)) * it + ((d2 * d2) / (2 * R2)) * t;
    const Rm = 1 + ks - Math.sqrt(ks * ks + 2 * ks);
    or += W_R[k] * Rm;
    og += W_G[k] * Rm;
    ob += W_B[k] * Rm;
  }

  let lr = M00 * or + M01 * og + M02 * ob;
  let lg = M10 * or + M11 * og + M12 * ob;
  let lb = M20 * or + M21 * og + M22 * ob;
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
  w: 0,
  h: 0,
  n: 0,
  inkR: null,
  inkG: null,
  inkB: null,
  inkA: null,
  inkOpaque: null,
  tmpC: null,
  tmpCtx: null,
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
  _scratch.w = w;
  _scratch.h = h;
  if (!_scratch.tmpC) {
    _scratch.tmpC = document.createElement('canvas');
    _scratch.tmpCtx = _scratch.tmpC.getContext('2d', { willReadFrequently: true });
  }
  if (_scratch.tmpC.width !== w || _scratch.tmpC.height !== h) {
    _scratch.tmpC.width = w;
    _scratch.tmpC.height = h;
  }
}

const _mixOut = [0, 0, 0];

/**
 * 2つのキャンバスバッファ（下地 dstData に上乗せ srcData）を顔料減法混色で合成し、dstData を更新する。
 * @param {Uint8ClampedArray} dstData
 * @param {Uint8ClampedArray} srcData
 * @param {number} srcOpacity 0..1
 * @param {boolean} isOpaqueSrc 胡粉など不透明顔料か
 */
export function blendRgbaPigmentInPlace(dstData, srcData, srcOpacity = 1.0, isOpaqueSrc = false, srcRgb = null) {
  const op = clamp(srcOpacity, 0, 1);
  if (op <= 0.0005) return;
  const hasExactSrc = Array.isArray(srcRgb) && srcRgb.length === 3;
  const er = hasExactSrc ? (srcRgb[0] | 0) : 0;
  const eg = hasExactSrc ? (srcRgb[1] | 0) : 0;
  const eb = hasExactSrc ? (srcRgb[2] | 0) : 0;
  const len = dstData.length;
  for (let p = 0; p < len; p += 4) {
    const saU8 = srcData[p + 3];
    if (saU8 === 0) continue;
    const sa = (saU8 / 255) * op;
    const daU8 = dstData[p + 3];
    const sr = hasExactSrc ? er : srcData[p];
    const sg = hasExactSrc ? eg : srcData[p + 1];
    const sb = hasExactSrc ? eb : srcData[p + 2];

    if (daU8 === 0) {
      dstData[p] = sr;
      dstData[p + 1] = sg;
      dstData[p + 2] = sb;
      dstData[p + 3] = Math.min(255, (sa * 255 + 0.5) | 0);
      continue;
    }

    const da = daU8 / 255;
    const outA = da + sa * (1 - da);
    if (outA <= 0.0005) continue;

    if (isOpaqueSrc) {
      // 不透明顔料（胡粉など）は Porter-Duff source-over
      const invOut = 1 / outA;
      const wDst = da * (1 - sa) * invOut;
      const wSrc = sa * invOut;
      dstData[p] = (dstData[p] * wDst + sr * wSrc + 0.5) | 0;
      dstData[p + 1] = (dstData[p + 1] * wDst + sg * wSrc + 0.5) | 0;
      dstData[p + 2] = (dstData[p + 2] * wDst + sb * wSrc + 0.5) | 0;
      dstData[p + 3] = Math.min(255, (outA * 255 + 0.5) | 0);
    } else {
      // 同色または極低アルファ（premultiplied丸め誤差が大きい画素: <12/255 ≈ 5%）は純粋なアルファ合成で重ねる
      const dr = dstData[p] - sr;
      const dg = dstData[p + 1] - sg;
      const db = dstData[p + 2] - sb;
      const sameCol = (dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db) <= 36;
      const lowAlphaNoise = daU8 < 12 || (!hasExactSrc && saU8 < 12);
      if (sameCol || lowAlphaNoise) {
        if (sameCol || sa >= da) {
          dstData[p] = sr;
          dstData[p + 1] = sg;
          dstData[p + 2] = sb;
        }
        dstData[p + 3] = Math.min(255, (outA * 255 + 0.5) | 0);
      } else {
        // 異色のみ光学濃度比で6波長 Kubelka-Munk 減法混色
        const t = sa / (da + sa);
        mixPigmentRgb(dstData[p], dstData[p + 1], dstData[p + 2], sr, sg, sb, t, _mixOut);
        dstData[p] = _mixOut[0];
        dstData[p + 1] = _mixOut[1];
        dstData[p + 2] = _mixOut[2];
        dstData[p + 3] = Math.min(255, (outA * 255 + 0.5) | 0);
      }
    }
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
 */
export function mergeLayersPigment(lowerCtx, upperCanvas, upperOpacity = 1.0, opts = {}) {
  const { blend = 'multiply', isOpaque = false } = opts;
  if (blend !== 'multiply' || isOpaque) {
    lowerCtx.save();
    lowerCtx.globalCompositeOperation = isOpaque ? 'source-over' : blend;
    lowerCtx.globalAlpha = clamp(upperOpacity, 0, 1);
    lowerCtx.drawImage(upperCanvas, 0, 0);
    lowerCtx.restore();
    return;
  }
  const w = lowerCtx.canvas.width;
  const h = lowerCtx.canvas.height;
  const dstImg = lowerCtx.getImageData(0, 0, w, h);
  const srcCtx = upperCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = srcCtx.getImageData(0, 0, w, h);
  blendRgbaPigmentInPlace(dstImg.data, srcImg.data, upperOpacity, false);
  lowerCtx.putImageData(dstImg, 0, 0);
}

/**
 * 用紙キャンバス＋複数レイヤーを6波長スペクトル Kubelka-Munk 減法混色で合成する。
 * ・表示中レイヤーが0〜1枚のときは高速パス（Canvas 2D drawImage）を使用
 * ・2枚以上が重なるピクセルのみ専用顔料混色を実行し、最後に和紙の紙目を透過合成する
 */
export function compositeSheetPigment(targetCtx, paperCanvas, layers, opts = {}) {
  const { isDarkPaper = false, resolveLayerHex = null } = opts;
  const w = targetCtx.canvas.width;
  const h = targetCtx.canvas.height;

  const visLayers = [];
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l && l.visible && clamp(l.opacity, 0, 1) > 0.001) {
      visLayers.push(l);
    }
  }

  // 高速パス: レイヤー0〜1枚なら重なり混色不要なので直接合成
  if (visLayers.length <= 1) {
    targetCtx.save();
    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.globalAlpha = 1.0;
    targetCtx.drawImage(paperCanvas, 0, 0);
    if (visLayers.length === 1) {
      const l = visLayers[0];
      const hex = resolveLayerHex ? resolveLayerHex(l) : (l.paletteColor || '');
      const chosenBlend = l.blend || 'multiply';
      const opaque = (chosenBlend === 'multiply') && isOpaqueLightColor(hex, isDarkPaper);
      targetCtx.globalCompositeOperation = opaque ? 'source-over' : chosenBlend;
      targetCtx.globalAlpha = clamp(l.opacity, 0, 1);
      targetCtx.drawImage(l.canvas, 0, 0);
    }
    targetCtx.restore();
    return;
  }

  // 複数レイヤー専用顔料混色パス
  ensureScratch(w, h);
  const n = w * h;
  const inkR = _scratch.inkR;
  const inkG = _scratch.inkG;
  const inkB = _scratch.inkB;
  const inkA = _scratch.inkA;
  const inkOpaque = _scratch.inkOpaque;
  inkA.fill(0, 0, n);
  inkOpaque.fill(0, 0, n);

  const paperCtx = paperCanvas.getContext('2d', { willReadFrequently: true });
  const outImg = paperCtx.getImageData(0, 0, w, h);
  const outData = outImg.data;

  let anyInk = false;
  for (let li = 0; li < visLayers.length; li++) {
    const l = visLayers[li];
    const op = clamp(l.opacity, 0, 1);
    const hex = resolveLayerHex ? resolveLayerHex(l) : (l.paletteColor || '');
    const chosenBlend = l.blend || 'multiply';
    const isOpaque = chosenBlend !== 'multiply' || isOpaqueLightColor(hex, isDarkPaper);

    const lCtx = l.ctx || l.canvas.getContext('2d', { willReadFrequently: true });
    const lData = lCtx.getImageData(0, 0, w, h).data;

    for (let idx = 0, p = 0; idx < n; idx++, p += 4) {
      const saU8 = lData[p + 3];
      if (saU8 === 0) continue;
      anyInk = true;
      const sa = (saU8 / 255) * op;
      const sr = lData[p], sg = lData[p + 1], sb = lData[p + 2];
      const da = inkA[idx];

      if (da <= 0.0005) {
        inkR[idx] = sr;
        inkG[idx] = sg;
        inkB[idx] = sb;
        inkA[idx] = sa;
        inkOpaque[idx] = isOpaque ? 1 : 0;
      } else {
        const outA = da + sa * (1 - da);
        if (isOpaque) {
          const invOut = 1 / outA;
          const wDst = da * (1 - sa) * invOut;
          const wSrc = sa * invOut;
          inkR[idx] = (inkR[idx] * wDst + sr * wSrc + 0.5) | 0;
          inkG[idx] = (inkG[idx] * wDst + sg * wSrc + 0.5) | 0;
          inkB[idx] = (inkB[idx] * wDst + sb * wSrc + 0.5) | 0;
          inkA[idx] = outA;
          inkOpaque[idx] = 1;
        } else {
          const dr = inkR[idx] - sr;
          const dg = inkG[idx] - sg;
          const db = inkB[idx] - sb;
          const sameCol = (dr < 0 ? -dr : dr) + (dg < 0 ? -dg : dg) + (db < 0 ? -db : db) <= 36;
          const lowAlphaNoise = da < 0.047 || saU8 < 12;
          if (sameCol || lowAlphaNoise) {
            if (!sameCol && sa >= da) {
              inkR[idx] = sr;
              inkG[idx] = sg;
              inkB[idx] = sb;
            }
            inkA[idx] = outA;
          } else {
            const t = sa / (da + sa);
            mixPigmentRgb(inkR[idx], inkG[idx], inkB[idx], sr, sg, sb, t, _mixOut);
            inkR[idx] = _mixOut[0];
            inkG[idx] = _mixOut[1];
            inkB[idx] = _mixOut[2];
            inkA[idx] = outA;
          }
        }
      }
    }
  }

  // 合成済み顔料を和紙の地肌に透過乗算（暗色紙・不透明顔料は通常合成）
  if (anyInk) {
    for (let idx = 0, p = 0; idx < n; idx++, p += 4) {
      const a = inkA[idx];
      if (a <= 0.0005) continue;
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
    }
  }

  targetCtx.save();
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  targetCtx.putImageData(outImg, 0, 0);
  targetCtx.restore();
}

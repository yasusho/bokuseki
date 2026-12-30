// ズーム・パン・表示フィット・解像度バケット管理モジュール
import { clamp } from './utils.js';

/**
 * ステージ外へ完全に消えないようパン量をクランプする純粋関数。
 */
export function computeClampedPan(px, py, z, stageW, stageH, viewBaseCssW, viewBaseCssH) {
  const scaledW = viewBaseCssW * z;
  const scaledH = viewBaseCssH * z;
  const minVisible = Math.min(80, Math.min(scaledW, scaledH) * 0.45);
  const maxX = Math.max(0, (stageW + scaledW) * 0.5 - minVisible);
  const maxY = Math.max(0, (stageH + scaledH) * 0.5 - minVisible);
  return {
    x: clamp(Number.isFinite(px) ? px : 0, -maxX, maxX),
    y: clamp(Number.isFinite(py) ? py : 0, -maxY, maxY),
  };
}

/**
 * 指定クライアント座標を中心にズームしたときの新しいパン量を計算する純粋関数。
 */
export function computeZoomPan(panX, panY, prevZ, newZ, anchorOffsetX = null, anchorOffsetY = null) {
  const ratio = newZ / Math.max(0.0001, prevZ);
  if (anchorOffsetX != null && anchorOffsetY != null) {
    return {
      x: anchorOffsetX - (anchorOffsetX - panX) * ratio,
      y: anchorOffsetY - (anchorOffsetY - panY) * ratio,
    };
  }
  return {
    x: panX * ratio,
    y: panY * ratio,
  };
}

/**
 * ズーム倍率に応じた表示キャンバス解像度バケットを返す。
 */
export function pickBackingResScale(z) {
  const rawScale = clamp(z, 1.0, 4.0);
  return rawScale <= 1.25 ? 1.0 : rawScale <= 2.0 ? 1.75 : rawScale <= 3.0 ? 2.5 : 3.5;
}

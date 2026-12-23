// SVGリボンパス生成およびSVG書き出しモジュール
import { clamp } from './utils.js';
import { traceCanvasToSvgPath } from './svg-trace.js';
import { downloadBlob } from './ui-helpers.js';

export function buildStrokeRibbonPath(rawPts) {
  if (!rawPts || !rawPts.length) return '';
  // 1) 重複・極近接点を間引いて法線の暴れを防ぐ
  const pts = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const nW = Number(p.w);
    const safeW = Math.max(0.8, Number.isFinite(nW) ? (nW || 2) : 2);
    if (!pts.length) {
      pts.push({ x: p.x, y: p.y, w: safeW });
    } else {
      const prev = pts[pts.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.8 || i === rawPts.length - 1) {
        pts.push({ x: p.x, y: p.y, w: safeW });
      }
    }
  }
  if (!pts.length) return '';
  if (pts.length === 1) {
    const p = pts[0];
    const r = Math.max(0.6, p.w * 0.5);
    return `M ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x + r).toFixed(2)} ${p.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(p.x - r).toFixed(2)} ${p.y.toFixed(2)} Z`;
  }

  // 2) 太さ（筆圧）の2パス平滑化（起筆・収筆の端点は保持）
  let widths = pts.map((p) => p.w);
  if (pts.length >= 3) {
    for (let pass = 0; pass < 2; pass++) {
      const nextW = widths.slice();
      for (let i = 1; i < pts.length - 1; i++) {
        nextW[i] = widths[i - 1] * 0.22 + widths[i] * 0.56 + widths[i + 1] * 0.22;
      }
      widths = nextW;
    }
  }

  // 3) 単位ベクトル平均による滑らかな接線・法線算出（転折で潰れにくい）
  const tangents = [];
  const left = [];
  const right = [];
  let lastNx = 0, lastNy = -1;
  let lastTx = 1, lastTy = 0;
  for (let i = 0; i < pts.length; i++) {
    let tx = 0, ty = 0;
    if (i > 0) {
      const dx0 = pts[i].x - pts[i - 1].x;
      const dy0 = pts[i].y - pts[i - 1].y;
      const l0 = Math.hypot(dx0, dy0);
      if (l0 > 0.001) { tx += dx0 / l0; ty += dy0 / l0; }
    }
    if (i < pts.length - 1) {
      const dx1 = pts[i + 1].x - pts[i].x;
      const dy1 = pts[i + 1].y - pts[i].y;
      const l1 = Math.hypot(dx1, dy1);
      if (l1 > 0.001) { tx += dx1 / l1; ty += dy1 / l1; }
    }
    const tLen = Math.hypot(tx, ty);
    let nx = lastNx, ny = lastNy;
    if (tLen > 0.001) {
      tx /= tLen;
      ty /= tLen;
      lastTx = tx;
      lastTy = ty;
      nx = -ty;
      ny = tx;
      lastNx = nx;
      lastNy = ny;
    } else {
      tx = lastTx;
      ty = lastTy;
    }
    tangents.push({ x: tx, y: ty });
    const r = Math.max(0.4, widths[i] * 0.5);
    left.push({ x: pts[i].x + nx * r, y: pts[i].y + ny * r });
    right.push({ x: pts[i].x - nx * r, y: pts[i].y - ny * r });
  }

  const fmt = (p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  const appendCubicChain = (arr) => {
    let seg = '';
    const n = arr.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = arr[Math.max(0, i - 1)];
      const p1 = arr[i];
      const p2 = arr[i + 1];
      const p3 = arr[Math.min(n - 1, i + 2)];
      const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
      const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
      seg += ` C ${fmt(c1)} ${fmt(c2)} ${fmt(p2)}`;
    }
    return seg;
  };

  // 4) Catmull-Rom → 3次ベジェ（C）で左右の輪郭を滑らかに接続し、細い入り抜きは鋭く収束させる
  const maxW = Math.max(...widths);
  const r0 = Math.max(0.25, widths[0] * 0.5);
  const rEnd = Math.max(0.25, widths[widths.length - 1] * 0.5);
  const t0 = tangents[0];
  const tEnd = tangents[tangents.length - 1];
  const startSharp = r0 < maxW * 0.22;
  const endSharp = rEnd < maxW * 0.22;
  const capStart = startSharp ? r0 * 0.2 : r0 * 0.65;
  const capEnd = endSharp ? rEnd * 0.2 : rEnd * 0.68;

  const rightRev = right.slice().reverse();
  let d = `M ${fmt(left[0])}`;
  d += appendCubicChain(left);
  // 収筆キャップ（細ければ鋭く尖らせ、太ければ自然な丸みに）
  const lLast = left[left.length - 1];
  const rLast = right[right.length - 1];
  if (endSharp) {
    const endTipX = pts[pts.length - 1].x + tEnd.x * Math.max(1.2, rEnd * 1.4);
    const endTipY = pts[pts.length - 1].y + tEnd.y * Math.max(1.2, rEnd * 1.4);
    d += ` L ${endTipX.toFixed(2)} ${endTipY.toFixed(2)} L ${fmt(rLast)}`;
  } else {
    d += ` C ${(lLast.x + tEnd.x * capEnd).toFixed(2)} ${(lLast.y + tEnd.y * capEnd).toFixed(2)} ${(rLast.x + tEnd.x * capEnd).toFixed(2)} ${(rLast.y + tEnd.y * capEnd).toFixed(2)} ${fmt(rLast)}`;
  }
  d += appendCubicChain(rightRev);
  // 起筆キャップ
  const rFirst = right[0];
  const lFirst = left[0];
  if (startSharp) {
    const startTipX = pts[0].x - t0.x * Math.max(1.0, r0 * 1.2);
    const startTipY = pts[0].y - t0.y * Math.max(1.0, r0 * 1.2);
    d += ` L ${startTipX.toFixed(2)} ${startTipY.toFixed(2)} L ${fmt(lFirst)} Z`;
  } else {
    d += ` C ${(rFirst.x - t0.x * capStart).toFixed(2)} ${(rFirst.y - t0.y * capStart).toFixed(2)} ${(lFirst.x - t0.x * capStart).toFixed(2)} ${(lFirst.y - t0.y * capStart).toFixed(2)} ${fmt(lFirst)} Z`;
  }
  return d;
}

const ALLOWED_SVG_BLEND_MODES = new Set([
  'multiply', 'screen', 'overlay', 'darken', 'lighten',
  'color-dodge', 'color-burn', 'hard-light', 'soft-light',
  'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
]);

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function layerGroupOpenTag(safeName, lOp, blend) {
  const id = escapeXmlAttr(String(safeName ?? '').trim() || 'layer');
  const opRaw = typeof lOp === 'string' ? lOp.trim() : lOp;
  const opNum = (opRaw == null || opRaw === '') ? NaN : Number(opRaw);
  const op = Number.isFinite(opNum) ? Number(clamp(opNum, 0, 1).toFixed(3)) : 1;
  const styleAttr = (typeof blend === 'string' && ALLOWED_SVG_BLEND_MODES.has(blend))
    ? ` style="mix-blend-mode:${blend};"`
    : '';
  return `  <g id="${id}" opacity="${op}"${styleAttr}>\n`;
}

export function resolveExportLayerColor(l, colors = [], fallbackColor = '#0D0C0B') {
  if (!l) return fallbackColor;
  if (l.isSeal) return l.paletteColor || '#CF3A2C';
  const list = Array.isArray(colors) ? colors : [];
  return (list[l.paletteIdx != null ? l.paletteIdx : 0]?.hex) || l.paletteColor || fallbackColor;
}

export function appendLayerSvgPaths(l, { colors = [], fallbackColor = '#0D0C0B', traceCanvas = traceCanvasToSvgPath } = {}) {
  const strokes = l.vectorStrokes || [];
  const layerHex = resolveExportLayerColor(l, colors, fallbackColor);
  const safeHex = escapeXmlAttr(layerHex);
  let body = '';
  let count = 0;
  const hasPerStrokeTraced = !l.isSeal && strokes.some(s => s && s.d);
  if (hasPerStrokeTraced) {
    for (const s of strokes) {
      if (!s) continue;
      const d = s.d || (s.points && s.points.length ? buildStrokeRibbonPath(s.points) : '');
      if (!d) continue;
      const op = Number.isFinite(s.opacity) ? clamp(s.opacity, 0, 1) : 1;
      body += `    <path d="${escapeXmlAttr(d)}" fill="${safeHex}" fill-opacity="${op}" fill-rule="evenodd" stroke="none"/>\n`;
      count++;
    }
    return { body, count };
  }
  const traced = traceCanvas(l.canvas);
  if (traced.d) {
    body += `    <path d="${traced.d}" fill="${safeHex}" fill-rule="evenodd" stroke="none"/>\n`;
    return { body, count: traced.loops };
  }
  if (strokes.length) {
    for (const s of strokes) {
      if (!s) continue;
      const d = buildStrokeRibbonPath(s.points);
      if (!d) continue;
      const op = Number.isFinite(s.opacity) ? clamp(s.opacity, 0, 1) : 1;
      body += `    <path d="${d}" fill="${safeHex}" fill-opacity="${op}" fill-rule="nonzero" stroke="none"/>\n`;
      count++;
    }
  }
  return { body, count };
}

export function exportSVG({ state, colors, flushPendingSvgTraces, showToast, t }) {
  if (typeof flushPendingSvgTraces === 'function') flushPendingSvgTraces();
  const w = state.sheetW;
  const h = state.sheetH;
  let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">\n`;
  let totalPaths = 0;
  for (const l of state.layers) {
    if (!l.visible) continue;
    const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
    const safeName = String(l.name || 'layer').replace(/[<>&"']/g, '');
    const res = appendLayerSvgPaths(l, { colors, fallbackColor: state.color });
    if (res.count > 0) {
      svg += layerGroupOpenTag(safeName, lOp, l.blend);
      svg += res.body;
      svg += `  </g>\n`;
      totalPaths += res.count;
    }
  }
  svg += `</svg>\n`;
  if (totalPaths === 0) {
    showToast('書き出すストロークがありません');
    return;
  }
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  downloadBlob(blob, 'bokuseki.svg', 1000);
  showToast(t('toastSvgSaved', { count: totalPaths }));
}

export function exportSeparatedSVGs({ state, colors, flushPendingSvgTraces, showToast, t }) {
  if (typeof flushPendingSvgTraces === 'function') flushPendingSvgTraces();
  const w = state.sheetW;
  const h = state.sheetH;
  let fileCount = 0;
  state.layers.forEach((l, idx) => {
    if (!l.visible) return;
    const lOp = Number(clamp(l.opacity != null ? l.opacity : 1, 0, 1).toFixed(3));
    const safeName = String(l.name || `layer${idx + 1}`).replace(/[<>&"'\\/:*?]/g, '_').trim() || 'layer';
    const res = appendLayerSvgPaths(l, { colors, fallbackColor: state.color });
    if (res.count === 0) return;
    let svg = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    svg += `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">\n`;
    svg += layerGroupOpenTag(safeName, lOp, l.blend);
    svg += res.body;
    svg += `  </g>\n</svg>\n`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const filename = `bokuseki-${String(idx + 1).padStart(2, '0')}-${safeName}.svg`;
    setTimeout(() => downloadBlob(blob, filename, 1000), fileCount * 160);
    fileCount++;
  });
  if (fileCount === 0) {
    showToast('書き出すストロークのある表示レイヤーがありません');
    return;
  }
  showToast(t('toastSplitSvgSaved', { count: fileCount }));
}

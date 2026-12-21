// レンダリング済みキャンバスのアルファチャンネルからサブピクセル等高線（Marching Squares）で
// 高品質な3次ベジェSVGパスを生成するユーティリティ（ストローク単位BBoxクロップ対応）
import { clamp } from './utils.js';

const MS_SEGS = {
  1: [[3, 2]],
  2: [[2, 1]],
  3: [[3, 1]],
  4: [[1, 0]],
  5: [[3, 0], [1, 2]],
  6: [[2, 0]],
  7: [[3, 0]],
  8: [[0, 3]],
  9: [[0, 2]],
  10: [[0, 1], [2, 3]],
  11: [[0, 1]],
  12: [[1, 3]],
  13: [[1, 2]],
  14: [[2, 3]],
};

function rdpSimplify(pts, epsilon) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const epsSq = epsilon * epsilon;
  while (stack.length) {
    const [s, e] = stack.pop();
    if (e - s <= 1) continue;
    const ps = pts[s];
    const pe = pts[e];
    const dx = pe.x - ps.x;
    const dy = pe.y - ps.y;
    const lenSq = dx * dx + dy * dy;
    let maxD = 0;
    let maxI = -1;
    for (let i = s + 1; i < e; i++) {
      const p = pts[i];
      let dSq;
      if (lenSq < 1e-6) {
        dSq = (p.x - ps.x) * (p.x - ps.x) + (p.y - ps.y) * (p.y - ps.y);
      } else {
        const t = clamp(((p.x - ps.x) * dx + (p.y - ps.y) * dy) / lenSq, 0, 1);
        const px = ps.x + t * dx;
        const py = ps.y + t * dy;
        dSq = (p.x - px) * (p.x - px) + (p.y - py) * (p.y - py);
      }
      if (dSq > maxD) { maxD = dSq; maxI = i; }
    }
    if (maxD > epsSq && maxI !== -1) {
      keep[maxI] = 1;
      stack.push([s, maxI], [maxI, e]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

export function traceCanvasToSvgPath(canvas, opts = {}) {
  if (!canvas || !canvas.width || !canvas.height) return { d: '', loops: 0 };
  const cw = canvas.width;
  const ch = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { d: '', loops: 0 };

  let sx = 0;
  let sy = 0;
  let sw = cw;
  let sh = ch;
  if (opts.bbox && Number.isFinite(opts.bbox.sx) && Number.isFinite(opts.bbox.sy) && Number.isFinite(opts.bbox.ex) && Number.isFinite(opts.bbox.ey)) {
    sx = Math.max(0, Math.floor(opts.bbox.sx));
    sy = Math.max(0, Math.floor(opts.bbox.sy));
    const ex = Math.min(cw, Math.ceil(opts.bbox.ex));
    const ey = Math.min(ch, Math.ceil(opts.bbox.ey));
    sw = ex - sx;
    sh = ey - sy;
    if (sw <= 1 || sh <= 1) return { d: '', loops: 0 };
  }

  let img;
  try {
    img = ctx.getImageData(sx, sy, sw, sh);
  } catch (_) {
    return { d: '', loops: 0 };
  }
  const data = img.data;
  const longEdge = Math.max(sw, sh);
  const step = opts.step || Math.max(1, Math.ceil(longEdge / (opts.maxGrid || 900)));
  const thresh = opts.alphaThresh != null ? opts.alphaThresh : 72;
  const tol = opts.simplifyTol != null ? opts.simplifyTol : Math.max(0.65, step * 0.45);

  const gw = Math.ceil(sw / step) + 1;
  const gh = Math.ceil(sh / step) + 1;
  const alpha = new Uint8Array(gw * gh);
  let anyInk = false;
  for (let gy = 0; gy < gh; gy++) {
    const py = Math.min(sh - 1, gy * step);
    const rowOff = py * sw * 4;
    const gOff = gy * gw;
    for (let gx = 0; gx < gw; gx++) {
      const px = Math.min(sw - 1, gx * step);
      const a = data[rowOff + px * 4 + 3];
      alpha[gOff + gx] = a;
      if (a >= thresh) anyInk = true;
    }
  }
  if (!anyInk) return { d: '', loops: 0 };

  const interp = (a1, a2) => {
    const diff = a2 - a1;
    if (Math.abs(diff) < 1e-3) return 0.5;
    return clamp((thresh - a1) / diff, 0.02, 0.98);
  };

  const keyPt = (x, y) => `${Math.round(x * 8)},${Math.round(y * 8)}`;
  const segs = [];
  const startMap = new Map();

  const addSeg = (x1, y1, x2, y2) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.05) return;
    const idx = segs.length;
    const k1 = keyPt(x1, y1);
    segs.push({ x1, y1, x2, y2, k1, k2: keyPt(x2, y2), used: false });
    let arr = startMap.get(k1);
    if (!arr) { arr = []; startMap.set(k1, arr); }
    arr.push(idx);
  };

  for (let gy = 0; gy < gh - 1; gy++) {
    const y0 = gy * step;
    const y1 = Math.min(sh, (gy + 1) * step);
    const r0 = gy * gw;
    const r1 = (gy + 1) * gw;
    for (let gx = 0; gx < gw - 1; gx++) {
      const tl = alpha[r0 + gx];
      const tr = alpha[r0 + gx + 1];
      const br = alpha[r1 + gx + 1];
      const bl = alpha[r1 + gx];
      const code = (tl >= thresh ? 8 : 0) | (tr >= thresh ? 4 : 0) | (br >= thresh ? 2 : 0) | (bl >= thresh ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const x0 = gx * step;
      const x1 = Math.min(sw, (gx + 1) * step);
      const pairs = MS_SEGS[code];
      const ptFor = (edge) => {
        if (edge === 0) return [x0 + (x1 - x0) * interp(tl, tr), y0];
        if (edge === 1) return [x1, y0 + (y1 - y0) * interp(tr, br)];
        if (edge === 2) return [x0 + (x1 - x0) * interp(bl, br), y1];
        return [x0, y0 + (y1 - y0) * interp(tl, bl)];
      };
      for (let p = 0; p < pairs.length; p++) {
        const a = ptFor(pairs[p][0]);
        const b = ptFor(pairs[p][1]);
        addSeg(a[0], a[1], b[0], b[1]);
      }
    }
  }

  const dParts = [];
  let loopCount = 0;
  const fmt = (v) => v.toFixed(1);

  const ox = Number.isFinite(opts.offsetX) ? opts.offsetX : sx;
  const oy = Number.isFinite(opts.offsetY) ? opts.offsetY : sy;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].used) continue;
    segs[i].used = true;
    const loop = [{ x: segs[i].x1 + ox, y: segs[i].y1 + oy }, { x: segs[i].x2 + ox, y: segs[i].y2 + oy }];
    let curKey = segs[i].k2;
    const startKey = segs[i].k1;
    let guard = segs.length + 2;
    while (curKey !== startKey && guard-- > 0) {
      const cand = startMap.get(curKey);
      if (!cand) break;
      let nextIdx = -1;
      for (let j = 0; j < cand.length; j++) {
        if (!segs[cand[j]].used) { nextIdx = cand[j]; break; }
      }
      if (nextIdx === -1) break;
      segs[nextIdx].used = true;
      loop.push({ x: segs[nextIdx].x2 + sx, y: segs[nextIdx].y2 + sy });
      curKey = segs[nextIdx].k2;
    }
    if (loop.length < 4) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < loop.length; k++) {
      const p = loop[k];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (maxX - minX < 1.5 && maxY - minY < 1.5) continue;
    if (loop[loop.length - 1].x === loop[0].x && loop[loop.length - 1].y === loop[0].y) {
      loop.pop();
    }
    const simp = rdpSimplify(loop, tol);
    if (simp.length < 3) continue;
    const n = simp.length;
    let sub = `M ${fmt(simp[0].x)} ${fmt(simp[0].y)}`;
    for (let k = 0; k < n; k++) {
      const p0 = simp[(k - 1 + n) % n];
      const p1 = simp[k];
      const p2 = simp[(k + 1) % n];
      const p3 = simp[(k + 2) % n];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      sub += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2.x)} ${fmt(p2.y)}`;
    }
    sub += ' Z';
    dParts.push(sub);
    loopCount++;
  }
  return { d: dParts.join(' '), loops: loopCount };
}

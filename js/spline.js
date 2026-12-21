// 曲線・単調3次スプライン・Catmull-Rom補間の純粋関数群
(function (global) {
  'use strict';

  const { clamp, lerp } = global.BokusekiUtils;

  function cubicBezier1D(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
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

  function smoothResampleSpline(points, stepPx = 2.0, fallbackInkStart = 1, fallbackInkEnd = 1) {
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
          inkStart: lerp(p1.inkStart != null ? p1.inkStart : fallbackInkStart, p2.inkStart != null ? p2.inkStart : fallbackInkStart, t),
          inkEnd: lerp(p1.inkEnd != null ? p1.inkEnd : fallbackInkEnd, p2.inkEnd != null ? p2.inkEnd : fallbackInkEnd, t),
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

  global.BokusekiSpline = {
    cubicBezier1D,
    catmullRom1D,
    buildMonotoneTangents,
    evalMonotoneSpline,
    smoothResampleSpline
  };
})(window);

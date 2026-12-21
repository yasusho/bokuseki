// 汎用数値・色・フィルタユーティリティ
(function (global) {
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

  const lerpSpec = (low, mid, high, ratio) => {
    const t = clamp(Number.isFinite(ratio) ? ratio : 0.5, 0, 1);
    const a = t <= 0.5 ? low : mid;
    const b = t <= 0.5 ? mid : high;
    const k = t <= 0.5 ? t * 2 : (t - 0.5) * 2;
    const out = {};
    for (const key of Object.keys(mid)) {
      out[key] = lerp(a[key], b[key], k);
    }
    return out;
  };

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

  const hexToRgbTuple = (hex) => {
    const h = (hex || '#0D0C0B').replace('#', '');
    const v = h.length === 3
      ? [h[0] + h[0], h[1] + h[1], h[2] + h[2]]
      : [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)];
    return [
      parseInt(v[0], 16) || 0,
      parseInt(v[1], 16) || 0,
      parseInt(v[2], 16) || 0
    ];
  };

  const mixRgb = (a, b, t) => {
    const k = clamp(t, 0, 1);
    return `rgb(${Math.round(lerp(a[0], b[0], k))},${Math.round(lerp(a[1], b[1], k))},${Math.round(lerp(a[2], b[2], k))})`;
  };


  // 軽量イベントバス（状態更新→UI再描画・自動保存の疎結合通知用）
  function createEventBus() {
    const listeners = Object.create(null);
    return {
      on(event, fn) {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(fn);
        return () => this.off(event, fn);
      },
      off(event, fn) {
        const list = listeners[event];
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      emit(event, payload) {
        const list = listeners[event];
        if (!list) return;
        const snap = list.slice();
        for (let i = 0; i < snap.length; i++) snap[i](payload);
      }
    };
  }

  global.BokusekiUtils = {
    clamp,
    lerp,
    lerpAngle,
    hexLuminance,
    hexToRgbTuple,
    mixRgb,
    lerpSpec,
    OneEuroFilter,
    createEventBus
  };
})(window);

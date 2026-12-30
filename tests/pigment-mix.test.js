import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPAQUE_LIGHT_LUM,
  isOpaqueLightColor,
  mixPigmentRgb,
  blendPigmentPixel,
  blendRgbaPigmentInPlace,
  mergeLayersPigment,
  compositePigmentBuffers,
  compositeSheetPigment,
} from '../js/pigment-mix.js';

test('isOpaqueLightColor treats all colors as opaque on dark paper and respects luminance threshold', () => {
  assert.ok(OPAQUE_LIGHT_LUM > 0.7 && OPAQUE_LIGHT_LUM < 0.95);
  assert.equal(isOpaqueLightColor('#ffffff', true), true);
  assert.equal(isOpaqueLightColor('#111111', true), true);
  assert.equal(isOpaqueLightColor('#ffffff', false), true);
  assert.equal(isOpaqueLightColor('#000000', false), false);
});

test('mixPigmentRgb interpolates endpoints and subtractive midpoint', () => {
  const start = mixPigmentRgb(20, 40, 200, 220, 200, 30, 0);
  assert.deepEqual(start, [20, 40, 200]);

  const end = mixPigmentRgb(20, 40, 200, 220, 200, 30, 1);
  assert.deepEqual(end, [220, 200, 30]);

  const out = [0, 0, 0];
  const mid = mixPigmentRgb(20, 40, 200, 220, 200, 30, 0.5, out);
  assert.equal(mid, out);
  assert.ok(mid.every((v) => Number.isFinite(v) && v >= 0 && v <= 255));
  // Subtractive mix of blue + yellow should lean greenish (g >= r && g >= b)
  assert.ok(mid[1] >= mid[0] && mid[1] >= mid[2], `Expected greenish midpoint, got ${mid}`);

  // Subtractive mix of red + blue should lean purplish (r > g && b > g)
  const purple = mixPigmentRgb(200, 40, 40, 30, 86, 160, 0.5);
  assert.ok(purple[0] > purple[1] && purple[2] > purple[1], `Expected purplish midpoint, got ${purple}`);
});

test('blendRgbaPigmentInPlace blends opaque source onto transparent destination', () => {
  const dst = new Uint8ClampedArray([0, 0, 0, 0]);
  const src = new Uint8ClampedArray([200, 100, 50, 255]);
  blendRgbaPigmentInPlace(dst, src, 1.0, false);
  assert.equal(dst[3], 255);
  assert.equal(dst[0], 200);
  assert.equal(dst[1], 100);
  assert.equal(dst[2], 50);
});

test('blendRgbaPigmentInPlace ignores zero-alpha source pixels', () => {
  const dst = new Uint8ClampedArray([10, 20, 30, 200]);
  const src = new Uint8ClampedArray([255, 0, 0, 0]);
  blendRgbaPigmentInPlace(dst, src, 1.0, false);
  assert.deepEqual(Array.from(dst), [10, 20, 30, 200]);
});

test('blendRgbaPigmentInPlace opaque-over-opaque uses Porter-Duff source-over', () => {
  const dst = new Uint8ClampedArray([20, 40, 200, 255]);
  const src = new Uint8ClampedArray([220, 200, 30, 255]);
  blendRgbaPigmentInPlace(dst, src, 1.0, true);
  assert.deepEqual(Array.from(dst), [220, 200, 30, 255]);

  // Semi-transparent opaque pigment source-over blends linearly (not subtractive)
  const dstHalf = new Uint8ClampedArray([200, 0, 0, 255]);
  const srcHalf = new Uint8ClampedArray([0, 0, 200, 255]);
  blendRgbaPigmentInPlace(dstHalf, srcHalf, 0.5, true);
  assert.deepEqual(Array.from(dstHalf), [100, 0, 100, 255]);
});

test('blendRgbaPigmentInPlace handles sameCol with and without exact srcRgb', () => {
  // Without srcRgb, faint overlay (sa < da) preserves stronger dst RGB
  const dstStrong = new Uint8ClampedArray([100, 100, 100, 200]);
  const srcWeak = new Uint8ClampedArray([110, 100, 100, 40]); // Manhattan diff 10 <= 36
  blendRgbaPigmentInPlace(dstStrong, srcWeak, 1.0, false);
  assert.deepEqual(Array.from(dstStrong.slice(0, 3)), [100, 100, 100]);
  assert.ok(dstStrong[3] > 200);

  // Without srcRgb, stronger overlay (sa >= da) adopts src RGB
  const dstWeak = new Uint8ClampedArray([100, 100, 100, 80]);
  const srcStrong = new Uint8ClampedArray([110, 100, 100, 180]);
  blendRgbaPigmentInPlace(dstWeak, srcStrong, 1.0, false);
  assert.deepEqual(Array.from(dstWeak.slice(0, 3)), [110, 100, 100]);

  // With exact srcRgb, sameCol snaps to exact srcRgb even when sa < da
  const dstDrift = new Uint8ClampedArray([100, 100, 100, 200]);
  const srcNoisy = new Uint8ClampedArray([0, 0, 0, 40]);
  blendRgbaPigmentInPlace(dstDrift, srcNoisy, 1.0, false, [108, 100, 100]);
  assert.deepEqual(Array.from(dstDrift.slice(0, 3)), [108, 100, 100]);
});

test('blendRgbaPigmentInPlace applies lowAlphaNoise threshold consistently at u8 < 12', () => {
  // dst u8=11 (<12) with stronger contrasting src takes src RGB without KM mix
  const dstLow = new Uint8ClampedArray([240, 210, 30, 11]);
  const srcHi = new Uint8ClampedArray([20, 80, 190, 200]);
  blendRgbaPigmentInPlace(dstLow, srcHi, 1.0, false);
  assert.deepEqual(Array.from(dstLow.slice(0, 3)), [20, 80, 190]);

  // src u8=11 (<12) without srcRgb keeps stronger dst RGB
  const dstHi = new Uint8ClampedArray([240, 210, 30, 200]);
  const srcLow = new Uint8ClampedArray([20, 80, 190, 11]);
  blendRgbaPigmentInPlace(dstHi, srcLow, 1.0, false);
  assert.deepEqual(Array.from(dstHi.slice(0, 3)), [240, 210, 30]);

  // With exact srcRgb, saU8=11 is NOT bypassed as lowAlphaNoise so KM mix runs
  const dstExact = new Uint8ClampedArray([240, 210, 30, 200]);
  const srcExact = new Uint8ClampedArray([0, 0, 0, 11]);
  blendRgbaPigmentInPlace(dstExact, srcExact, 1.0, false, [20, 80, 190]);
  assert.notDeepEqual(Array.from(dstExact.slice(0, 3)), [240, 210, 30]);

  // Direct blendPigmentPixel check at boundary: u8=12 uses KM mixing (yellow + blue -> green-ish)
  const out = [0, 0, 0];
  const outA = blendPigmentPixel(242, 208, 36, 12 / 255, 12, 30, 86, 160, 12 / 255, 12, false, false, out);
  assert.ok(outA > 12 / 255);
  assert.ok(out[1] > out[0] && out[1] > out[2], `Expected KM greenish mix at u8=12, got ${out}`);
});

test('blendRgbaPigmentInPlace srcRgb overrides source buffer RGB channels', () => {
  const dst = new Uint8ClampedArray([0, 0, 0, 0]);
  const src = new Uint8ClampedArray([1, 2, 3, 255]);
  blendRgbaPigmentInPlace(dst, src, 1.0, false, [180, 45, 30]);
  assert.deepEqual(Array.from(dst), [180, 45, 30, 255]);
});

test('compositePigmentBuffers handles empty/missing layers safely without mutating paperData', () => {
  const paper = new Uint8ClampedArray([240, 235, 220, 255, 240, 235, 220, 255]);
  const snap = Array.from(paper);
  const out = compositePigmentBuffers(paper, [null, {}, { data: new Uint8ClampedArray(4), opacity: 1 }], 2, 1);
  assert.notEqual(out, paper);
  assert.deepEqual(Array.from(out), snap);
  assert.deepEqual(Array.from(paper), snap);
});

test('compositePigmentBuffers applies paper glaze on light paper and normal blend on dark paper', () => {
  const paper = new Uint8ClampedArray([200, 180, 160, 255]);
  const layer = { data: new Uint8ClampedArray([100, 100, 100, 255]), opacity: 1.0, isOpaque: false };

  const lightOut = compositePigmentBuffers(paper, [layer], 1, 1, { isDarkPaper: false });
  assert.deepEqual(Array.from(lightOut), [
    ((200 * 100) / 255 + 0.5) | 0,
    ((180 * 100) / 255 + 0.5) | 0,
    ((160 * 100) / 255 + 0.5) | 0,
    255,
  ]);

  const darkOut = compositePigmentBuffers(paper, [layer], 1, 1, { isDarkPaper: true });
  assert.deepEqual(Array.from(darkOut), [100, 100, 100, 255]);
});

test('compositePigmentBuffers mixes multiple translucent layers with KM and preserves sticky inkOpaque', () => {
  const paper = new Uint8ClampedArray([200, 200, 200, 255]);
  const yellow = { data: new Uint8ClampedArray([242, 208, 36, 220]), opacity: 1.0, isOpaque: false };
  const blue = { data: new Uint8ClampedArray([30, 86, 160, 220]), opacity: 1.0, isOpaque: false };
  const kmOut = compositePigmentBuffers(paper, [yellow, blue], 1, 1);
  assert.ok(kmOut[1] > kmOut[0] && kmOut[1] > kmOut[2], `Expected greenish multi-layer mix, got ${Array.from(kmOut)}`);

  // Opaque white underlayer followed by translucent color keeps inkOpaque=1 (normal blend over paper, not paper*ink)
  const opaqueWhite = { data: new Uint8ClampedArray([255, 255, 255, 255]), opacity: 1.0, isOpaque: true };
  const glazeInk = { data: new Uint8ClampedArray([200, 40, 40, 128]), opacity: 1.0, isOpaque: false };
  const expectedMix = [0, 0, 0];
  const mixA = blendPigmentPixel(255, 255, 255, 1.0, 255, 200, 40, 40, 128 / 255, 128, false, false, expectedMix);
  assert.equal(mixA, 1.0);
  const opaquePaper = new Uint8ClampedArray([100, 100, 100, 255]);
  const stickyOut = compositePigmentBuffers(opaquePaper, [opaqueWhite, glazeInk], 1, 1, { isDarkPaper: false });
  assert.deepEqual(Array.from(stickyOut.slice(0, 3)), expectedMix);
});

test('compositePigmentBuffers bbox matches full-canvas pixels inside rect and leaves outside untouched', () => {
  const w = 4;
  const h = 4;
  const paper = new Uint8ClampedArray(w * h * 4);
  const l1 = new Uint8ClampedArray(w * h * 4);
  const l2 = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    paper[p] = 240 - i;
    paper[p + 1] = 230 - i;
    paper[p + 2] = 215 - i;
    paper[p + 3] = 255;
    l1[p] = 242; l1[p + 1] = 208; l1[p + 2] = 36; l1[p + 3] = 200;
    l2[p] = 30; l2[p + 1] = 86; l2[p + 2] = 160; l2[p + 3] = 180;
  }
  const layers = [
    { data: l1, opacity: 0.9, isOpaque: false },
    { data: l2, opacity: 0.85, isOpaque: false },
  ];
  const full = compositePigmentBuffers(paper, layers, w, h);
  const bbox = { x: 1, y: 1, w: 2, h: 2 };
  const partial = compositePigmentBuffers(paper, layers, w, h, { bbox });

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const inside = x >= bbox.x && x < bbox.x + bbox.w && y >= bbox.y && y < bbox.y + bbox.h;
      const ref = inside ? full : paper;
      assert.deepEqual(
        Array.from(partial.slice(p, p + 4)),
        Array.from(ref.slice(p, p + 4)),
        `Mismatch at (${x},${y}), inside=${inside}`
      );
    }
  }

  // Out-of-bounds bbox leaves paper untouched
  const oob = compositePigmentBuffers(paper, layers, w, h, { bbox: { x: 10, y: 10, w: 2, h: 2 } });
  assert.deepEqual(Array.from(oob), Array.from(paper));

  // Negative/oversized bbox clamps cleanly and matches full canvas
  const clamped = compositePigmentBuffers(paper, layers, w, h, { bbox: { x: -2, y: -3, w: 20, h: 20 } });
  assert.deepEqual(Array.from(clamped), Array.from(full));
});

test('compositePigmentBuffers skips hasInk:false only when trustHasInk is true', () => {
  const paper = new Uint8ClampedArray([250, 250, 250, 255]);
  const mislabeled = { data: new Uint8ClampedArray([20, 40, 200, 255]), opacity: 1.0, isOpaque: false, hasInk: false };

  const defaultOut = compositePigmentBuffers(paper, [mislabeled], 1, 1);
  assert.notDeepEqual(Array.from(defaultOut), Array.from(paper));

  const trustedOut = compositePigmentBuffers(paper, [mislabeled], 1, 1, { trustHasInk: true });
  assert.deepEqual(Array.from(trustedOut), Array.from(paper));
});

function createMockCanvas(rgba, w = 1, h = 1) {
  const data = new Uint8ClampedArray(rgba);
  let lastAlpha = 1;
  const ctx = {
    canvas: null,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    save() {},
    restore() {},
    setTransform() {},
    drawImage(src) {
      if (w <= 0 || h <= 0) throw new Error('IndexSizeError: zero dim');
      lastAlpha = ctx.globalAlpha;
      const srcData = src._data;
      const a = ctx.globalAlpha;
      for (let i = 0; i < data.length; i += 4) {
        const sa = (srcData[i + 3] / 255) * a;
        if (sa <= 0) continue;
        data[i] = Math.round(data[i] * (1 - sa) + srcData[i] * sa);
        data[i + 1] = Math.round(data[i + 1] * (1 - sa) + srcData[i + 1] * sa);
        data[i + 2] = Math.round(data[i + 2] * (1 - sa) + srcData[i + 2] * sa);
        data[i + 3] = 255;
      }
    },
    getImageData(_x, _y, rw, rh) {
      if (rw <= 0 || rh <= 0) throw new Error('IndexSizeError: zero dim');
      return { data: new Uint8ClampedArray(data), width: rw, height: rh };
    },
    putImageData(img) { data.set(img.data); },
  };
  ctx.canvas = { width: w, height: h, _data: data, getContext: () => ctx };
  return { canvas: ctx.canvas, ctx, data, getLastAlpha: () => lastAlpha };
}

test('opacity NaN/undefined/null are normalized consistently across all pigment compositors', () => {
  const paper = new Uint8ClampedArray([250, 245, 235, 255]);
  const l0 = new Uint8ClampedArray([200, 50, 50, 255]);
  const l1 = new Uint8ClampedArray([30, 80, 200, 255]);

  // compositePigmentBuffers: NaN skipped, undefined/null treated as 1
  const bufNaN = compositePigmentBuffers(paper, [{ data: l0, opacity: NaN }], 1, 1);
  assert.deepEqual(Array.from(bufNaN), Array.from(paper));
  const bufUndef = compositePigmentBuffers(paper, [{ data: l0, opacity: undefined }], 1, 1);
  const bufNull = compositePigmentBuffers(paper, [{ data: l0, opacity: null }], 1, 1);
  const bufOne = compositePigmentBuffers(paper, [{ data: l0, opacity: 1 }], 1, 1);
  assert.deepEqual(Array.from(bufUndef), Array.from(bufOne));
  assert.deepEqual(Array.from(bufNull), Array.from(bufOne));

  // blendRgbaPigmentInPlace: NaN/null are no-ops (never wipe to [0,0,0,0]), undefined defaults to 1
  const dstNaN = new Uint8ClampedArray([200, 180, 50, 180]);
  blendRgbaPigmentInPlace(dstNaN, l1, NaN);
  assert.deepEqual(Array.from(dstNaN), [200, 180, 50, 180]);
  const dstNull = new Uint8ClampedArray([200, 180, 50, 180]);
  blendRgbaPigmentInPlace(dstNull, l1, null);
  assert.deepEqual(Array.from(dstNull), [200, 180, 50, 180]);
  const dstUndef = new Uint8ClampedArray([0, 0, 0, 0]);
  blendRgbaPigmentInPlace(dstUndef, l1, undefined);
  assert.deepEqual(Array.from(dstUndef), Array.from(l1));

  // mergeLayersPigment: NaN is no-op for both multiply and opaque/source-over paths
  const mDst = createMockCanvas([200, 180, 50, 180]);
  const mSrc = createMockCanvas(l1);
  mergeLayersPigment(mDst.ctx, mSrc.canvas, NaN);
  assert.deepEqual(Array.from(mDst.data), [200, 180, 50, 180]);
  mergeLayersPigment(mDst.ctx, mSrc.canvas, NaN, { isOpaque: true });
  assert.deepEqual(Array.from(mDst.data), [200, 180, 50, 180]);

  // compositeSheetPigment: 1-layer fast path and 2-layer path match for undefined/null/NaN
  for (const op of [undefined, null]) {
    const t1 = createMockCanvas([0, 0, 0, 255]);
    const p1 = createMockCanvas(paper);
    const c0 = createMockCanvas(l0);
    compositeSheetPigment(t1.ctx, p1.canvas, [{ visible: true, opacity: op, canvas: c0.canvas, ctx: c0.ctx }]);
    assert.equal(t1.getLastAlpha(), 1);
  }
  const tSkip = createMockCanvas([0, 0, 0, 255]);
  const pSkip = createMockCanvas(paper);
  const cSkip = createMockCanvas(l0);
  compositeSheetPigment(tSkip.ctx, pSkip.canvas, [{ visible: true, opacity: NaN, canvas: cSkip.canvas, ctx: cSkip.ctx }]);
  assert.deepEqual(Array.from(tSkip.data), Array.from(paper));

  const t2Ref = createMockCanvas([0, 0, 0, 255]);
  const t2Undef = createMockCanvas([0, 0, 0, 255]);
  const t2Null = createMockCanvas([0, 0, 0, 255]);
  const t2NaN = createMockCanvas([0, 0, 0, 255]);
  const p2 = createMockCanvas(paper);
  const cA = createMockCanvas(l0);
  const cB = createMockCanvas(l1);
  compositeSheetPigment(t2Ref.ctx, p2.canvas, [
    { visible: true, opacity: 1, canvas: cA.canvas, ctx: cA.ctx },
    { visible: true, opacity: 1, canvas: cB.canvas, ctx: cB.ctx },
  ]);
  compositeSheetPigment(t2Undef.ctx, p2.canvas, [
    { visible: true, opacity: 1, canvas: cA.canvas, ctx: cA.ctx },
    { visible: true, opacity: undefined, canvas: cB.canvas, ctx: cB.ctx },
  ]);
  compositeSheetPigment(t2Null.ctx, p2.canvas, [
    { visible: true, opacity: 1, canvas: cA.canvas, ctx: cA.ctx },
    { visible: true, opacity: null, canvas: cB.canvas, ctx: cB.ctx },
  ]);
  compositeSheetPigment(t2NaN.ctx, p2.canvas, [
    { visible: true, opacity: 1, canvas: cA.canvas, ctx: cA.ctx },
    { visible: true, opacity: NaN, canvas: cB.canvas, ctx: cB.ctx },
  ]);
  assert.deepEqual(Array.from(t2Undef.data), Array.from(t2Ref.data));
  assert.deepEqual(Array.from(t2Null.data), Array.from(t2Ref.data));
  assert.notDeepEqual(Array.from(t2Undef.data), [0, 0, 0, 255]);
  assert.notDeepEqual(Array.from(t2NaN.data), [0, 0, 0, 255]);
});

test('0x0 canvas and non-positive bbox return cleanly without throwing or mutating', () => {
  const empty = new Uint8ClampedArray(0);
  assert.deepEqual(Array.from(compositePigmentBuffers(empty, [{ data: empty, opacity: 1 }], 0, 0)), []);
  assert.deepEqual(Array.from(compositePigmentBuffers(empty, [{ data: empty, opacity: 1 }], -4, 4)), []);

  const t0 = createMockCanvas([], 0, 0);
  const p0 = createMockCanvas([], 0, 0);
  const l0 = createMockCanvas([], 0, 0);
  const l1 = createMockCanvas([], 0, 0);
  assert.doesNotThrow(() => compositeSheetPigment(t0.ctx, p0.canvas, [
    { visible: true, opacity: 1, canvas: l0.canvas, ctx: l0.ctx },
    { visible: true, opacity: 1, canvas: l1.canvas, ctx: l1.ctx },
  ]));
  assert.doesNotThrow(() => mergeLayersPigment(t0.ctx, l0.canvas, 1));

  // Non-positive bbox width/height should be a no-op even on fractional x/y
  const paper = new Uint8ClampedArray([250, 250, 250, 255, 250, 250, 250, 255]);
  const ink = { data: new Uint8ClampedArray([200, 0, 0, 255, 200, 0, 0, 255]), opacity: 1 };
  assert.deepEqual(Array.from(compositePigmentBuffers(paper, [ink], 2, 1, { bbox: { x: 1.5, y: 0, w: 0, h: 1 } })), Array.from(paper));
});

test('blendRgbaPigmentInPlace preserves tail pixels when srcData is shorter than dstData', () => {
  const dst = new Uint8ClampedArray([0, 0, 0, 0, 110, 160, 210, 255]);
  blendRgbaPigmentInPlace(dst, new Uint8ClampedArray([10, 20, 30, 255]), 1);
  assert.deepEqual(Array.from(dst), [10, 20, 30, 255, 110, 160, 210, 255]);

  const dstOdd = new Uint8ClampedArray([0, 0, 0, 0, 110, 160, 210, 255]);
  blendRgbaPigmentInPlace(dstOdd, new Uint8ClampedArray([10, 20, 30, 255, 99, 99, 99]), 1);
  assert.deepEqual(Array.from(dstOdd), [10, 20, 30, 255, 110, 160, 210, 255]);
});

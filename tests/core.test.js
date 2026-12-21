// コア純粋関数（utils / spline / pressure）の軽量スモークテスト
// 実行: node tests/core.test.js
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const ctx = { window: {}, Math, Number, Array, Object, Float32Array, Uint8Array };
ctx.globalThis = ctx;
vm.createContext(ctx);

for (const rel of ['js/utils.js', 'js/spline.js', 'js/pressure.js']) {
  const code = fs.readFileSync(path.join(root, rel), 'utf8');
  vm.runInContext(code, ctx, { filename: rel });
}

const U = ctx.window.BokusekiUtils;
const S = ctx.window.BokusekiSpline;
const P = ctx.window.BokusekiPressure;

// utils
assert.strictEqual(U.clamp(1.5, 0, 1), 1);
assert.strictEqual(U.clamp(-2, 0, 1), 0);
assert.strictEqual(U.lerp(10, 20, 0.25), 12.5);
assert.deepStrictEqual(Array.from(U.hexToRgbTuple('#112233')), [17, 34, 51]);

// spline
const pts = [
  { x: 0, y: 0, p: 0.3 },
  { x: 50, y: 20, p: 0.6 },
  { x: 100, y: 0, p: 0.4 },
];
const resampled = S.smoothResampleSpline(pts, 4);
assert.ok(resampled.length >= pts.length, 'resampled should not shrink');
assert.ok(resampled.every(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y)), 'all spline points finite');

// pressure exports check
assert.strictEqual(typeof P.stepPseudoPressure, 'function');
const ps = P.createPseudoState ? P.createPseudoState() : { p: 0.5, v: 0 };
assert.ok(ps && typeof ps === 'object');


// event bus
const bus = U.createEventBus();
const seen = [];
const unsub = bus.on('ping', (v) => seen.push(v));
bus.emit('ping', 1);
unsub();
bus.emit('ping', 2);
assert.deepStrictEqual(seen, [1]);

console.log('core.test.js PASS (utils / spline / pressure)');

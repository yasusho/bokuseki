// コア純粋関数（utils / spline / pressure）の軽量スモークテスト
// 実行: node tests/core.test.js
import assert from 'assert';
import * as U from '../js/utils.js';
import * as S from '../js/spline.js';
import * as P from '../js/pressure.js';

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


// Kubelka-Munk subtractive pigment mixing (Yellow + Blue -> Green)
const [gr, gg, gb] = U.mixPigmentRgb(201, 149, 59, 33, 70, 110, 0.5); // 黄土 + 藍
assert.ok(gg > gr && gg > gb, `expected green-dominant mix, got rgb(${gr},${gg},${gb})`);

console.log('core.test.js PASS (utils / spline / pressure)');

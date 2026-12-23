import test from 'node:test';
import assert from 'node:assert/strict';
import { HAIR_PHYSICS, TIP_LENGTHS, computeInkDrainRate } from '../js/pressure.js';

const pxToEmpty = (opts) => 1 / computeInkDrainRate({ dist: 1, pressure: 0.5, paperBleed: 0.90, speed: 350, ...opts });

test('computeInkDrainRate balances kofude, kana, chufude, and tenrei realistically', () => {
  const kofudeEmpty = pxToEmpty({
    brushSize: 10,
    pressure: 0.45,
    hairSoftness: 0.0,
    inkCapacity: 1.15,
    waterAmount: 0.28,
    hairInkHold: HAIR_PHYSICS.langhao.inkHold,
    tipInkHold: TIP_LENGTHS.short.inkHold,
  });
  const kanaEmpty = pxToEmpty({
    brushSize: 22,
    pressure: 0.35,
    hairSoftness: 0.0,
    inkCapacity: 0.72,
    waterAmount: 0.45,
    hairInkHold: HAIR_PHYSICS.langhao.inkHold,
    tipInkHold: TIP_LENGTHS.long.inkHold,
  });
  const chufudeEmpty = pxToEmpty({
    brushSize: 38,
    pressure: 0.50,
    hairSoftness: 0.5,
    inkCapacity: 1.0,
    waterAmount: 0.45,
    hairInkHold: HAIR_PHYSICS.jianhao.inkHold,
    tipInkHold: TIP_LENGTHS.medium.inkHold,
  });
  const tenreiEmpty = pxToEmpty({
    brushSize: 84,
    pressure: 0.70,
    hairSoftness: 1.0,
    inkCapacity: 0.9,
    waterAmount: 0.45,
    hairInkHold: HAIR_PHYSICS.yanghao.inkHold,
    tipInkHold: TIP_LENGTHS.short.inkHold,
  });

  // 小楷(10px)は 35% 掠れ開始まで ~5,600px（全量 ~8,700px）、仮名(22px)は ~7,400px、大筆(84px)は素早く減る
  assert.ok(kofudeEmpty >= 7500 && kofudeEmpty <= 10500, `kofudeEmpty=${Math.round(kofudeEmpty)}`);
  assert.ok(kanaEmpty >= 6200 && kanaEmpty <= 9000, `kanaEmpty=${Math.round(kanaEmpty)}`);
  assert.ok(tenreiEmpty >= 2500 && tenreiEmpty <= 4500, `tenreiEmpty=${Math.round(tenreiEmpty)}`);
  assert.ok(tenreiEmpty < chufudeEmpty && chufudeEmpty < kanaEmpty && kanaEmpty < kofudeEmpty,
    `expected tenrei (${Math.round(tenreiEmpty)}) < chufude (${Math.round(chufudeEmpty)}) < kana (${Math.round(kanaEmpty)}) < kofude (${Math.round(kofudeEmpty)})`);
});

test('computeInkDrainRate responds to paper absorbency and stroke speed', () => {
  const torinoko = computeInkDrainRate({ dist: 100, paperBleed: 0.25 });
  const hanshi = computeInkDrainRate({ dist: 100, paperBleed: 0.90 });
  const xuan = computeInkDrainRate({ dist: 100, paperBleed: 1.45 });
  assert.ok(torinoko < hanshi && hanshi < xuan, `expected ${torinoko} < ${hanshi} < ${xuan}`);

  const slow = computeInkDrainRate({ dist: 100, speed: 80 });
  const normal = computeInkDrainRate({ dist: 100, speed: 350 });
  const fast = computeInkDrainRate({ dist: 100, speed: 1000 });
  assert.ok(slow > normal && normal > fast, `expected ${slow} > ${normal} > ${fast}`);
});

test('computeInkDrainRate increases monotonically with brush size when other params are equal', () => {
  const sizes = [4, 10, 22, 38, 60, 84, 140];
  const rates = sizes.map((brushSize) => computeInkDrainRate({ dist: 100, pressure: 0.5, brushSize }));
  for (let i = 1; i < rates.length; i++) {
    assert.ok(rates[i] > rates[i - 1], `rate(${sizes[i]})=${rates[i]} should exceed rate(${sizes[i - 1]})=${rates[i - 1]}`);
  }
});

test('computeInkDrainRate handles zero/invalid inputs safely', () => {
  assert.equal(computeInkDrainRate({ dist: 0 }), 0);
  assert.equal(computeInkDrainRate({ dist: -5 }), 0);
  assert.equal(computeInkDrainRate({ dist: NaN }), 0);
  const safe = computeInkDrainRate({
    dist: 50,
    pressure: NaN,
    brushSize: NaN,
    waterAmount: NaN,
    inkCapacity: NaN,
    paperBleed: NaN,
    speed: NaN,
  });
  assert.ok(Number.isFinite(safe) && safe > 0);
});

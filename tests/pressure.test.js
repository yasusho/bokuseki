import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAIR_PHYSICS,
  TIP_LENGTHS,
  INK_THRESHOLDS,
  computeWaterHold,
  computeInkCapacity,
  classifyInkState,
  transitionInk,
  computeInkDrainRate,
  computeDwellInkDrain,
} from '../js/pressure.js';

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

  // 案B: 小楷(10px)は 35% 掠れ開始まで ~6,900px（全量 ~10,600px）、仮名(22px)は ~10,650px、条幅(38px)は ~9,200px、大筆(84px)は ~6,400px
  assert.ok(kofudeEmpty >= 9500 && kofudeEmpty <= 12500, `kofudeEmpty=${Math.round(kofudeEmpty)}`);
  assert.ok(kanaEmpty >= 9500 && kanaEmpty <= 12500, `kanaEmpty=${Math.round(kanaEmpty)}`);
  assert.ok(chufudeEmpty >= 8000 && chufudeEmpty <= 10500, `chufudeEmpty=${Math.round(chufudeEmpty)}`);
  assert.ok(tenreiEmpty >= 5500 && tenreiEmpty <= 7500, `tenreiEmpty=${Math.round(tenreiEmpty)}`);
  assert.ok(tenreiEmpty < chufudeEmpty && chufudeEmpty < kanaEmpty && kofudeEmpty > tenreiEmpty,
    `expected tenrei (${Math.round(tenreiEmpty)}) < chufude (${Math.round(chufudeEmpty)}) < kana (${Math.round(kanaEmpty)}) and kofude (${Math.round(kofudeEmpty)}) > tenrei`);
});

test('computeInkDrainRate clamps waterNorm so extreme water values do not extrapolate', () => {
  const atMaxNorm = computeInkDrainRate({ dist: 100, waterAmount: 1.2 });
  const overMax = computeInkDrainRate({ dist: 100, waterAmount: 2.0 });
  assert.equal(atMaxNorm, overMax);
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

test('classifyInkState maps continuous ink levels to discrete phases', () => {
  assert.equal(classifyInkState(0.0, true), 'infinite');
  assert.equal(classifyInkState(0.02, false), 'empty');
  assert.equal(classifyInkState(INK_THRESHOLDS.EMPTY, false), 'empty');
  assert.equal(classifyInkState(INK_THRESHOLDS.LOW, false), 'low');
  assert.equal(classifyInkState(0.30, false), 'dry');
  assert.equal(classifyInkState(INK_THRESHOLDS.DRY_START, false), 'wet');
  assert.equal(classifyInkState(1.0, false), 'wet');
});

test('transitionInk handles refill, drain, dwell, wipe, and infiniteInk purely', () => {
  assert.deepEqual(transitionInk(0.2, { type: 'refill' }, false), {
    bellyInk: 1.0,
    phase: 'wet',
    changed: true,
    reason: 'refilled',
  });
  const drained = transitionInk(0.5, { type: 'drain', amount: 0.35 }, false);
  assert.ok(Math.abs(drained.bellyInk - 0.15) < 1e-9);
  assert.equal(drained.phase, 'low');
  assert.equal(drained.changed, true);

  const dwelled = transitionInk(0.03, { type: 'dwell', amount: 0.05, minFloor: 0.02 }, false);
  assert.equal(dwelled.bellyInk, 0.02);
  assert.equal(dwelled.phase, 'empty');

  const wipedWet = transitionInk(0.50, { type: 'wipe', minFloor: 0.12 }, false);
  assert.ok(Math.abs(wipedWet.bellyInk - 0.28) < 1e-9);
  assert.equal(wipedWet.phase, 'dry');
  assert.equal(wipedWet.changed, true);

  const wipedFloor = transitionInk(0.12, { type: 'wipe', minFloor: 0.12 }, false);
  assert.equal(wipedFloor.changed, false);
  assert.equal(wipedFloor.reason, 'floor');

  const inf = transitionInk(0.4, { type: 'drain', amount: 0.3 }, true);
  assert.equal(inf.bellyInk, 1.0);
  assert.equal(inf.phase, 'infinite');
});

test('computeWaterHold, computeInkCapacity, and computeDwellInkDrain are monotonic and bounded', () => {
  assert.ok(computeWaterHold(0.0) < computeWaterHold(0.45) && computeWaterHold(0.45) < computeWaterHold(1.0));
  assert.equal(computeWaterHold(1.2), computeWaterHold(2.0));
  assert.ok(computeInkCapacity({ inkCapacity: 0.1, hairInkHold: 0.5, tipInkHold: 0.5, waterAmount: 0 }) >= 0.28);
  const smallDwell = computeDwellInkDrain({ brushSize: 10, paperBleed: 0.90, waterAmount: 0.45 });
  const largeDwell = computeDwellInkDrain({ brushSize: 84, paperBleed: 0.90, waterAmount: 0.45 });
  assert.ok(smallDwell > 0 && largeDwell > smallDwell);
});

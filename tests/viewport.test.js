import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClampedPan, computeZoomPan, pickBackingResScale } from '../js/viewport.js';

test('computeClampedPan keeps canvas partially visible on stage and sanitizes NaN', () => {
  const clamped = computeClampedPan(9999, -9999, 1.0, 800, 600, 400, 300);
  // maxX = (800 + 400) * 0.5 - 80 = 520, maxY = (600 + 300) * 0.5 - 80 = 370
  assert.equal(clamped.x, 520);
  assert.equal(clamped.y, -370);

  const safe = computeClampedPan(NaN, Infinity, 1.0, 800, 600, 400, 300);
  assert.equal(safe.x, 0);
  assert.equal(safe.y, 0);
});

test('computeZoomPan scales pan around center or anchor point', () => {
  assert.deepEqual(computeZoomPan(10, -20, 1.0, 2.0), { x: 20, y: -40 });
  assert.deepEqual(computeZoomPan(0, 0, 1.0, 2.0, 100, -50), { x: -100, y: 50 });
});

test('pickBackingResScale returns expected resolution buckets', () => {
  assert.equal(pickBackingResScale(0.5), 1.0);
  assert.equal(pickBackingResScale(1.25), 1.0);
  assert.equal(pickBackingResScale(1.5), 1.75);
  assert.equal(pickBackingResScale(2.5), 2.5);
  assert.equal(pickBackingResScale(4.0), 3.5);
});

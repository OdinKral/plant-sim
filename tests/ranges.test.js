// Slider range editing: parse, validate, clamp, unit round-trip. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/ranges.js');
const S = require('../src/ground-sim.js');

test('parseBound reads plain numbers, commas, trailing units, rejects junk', () => {
  assert.equal(R.parseBound('12'), 12);
  assert.equal(R.parseBound(' 1,200 '), 1200);
  assert.equal(R.parseBound('4.5 in'), 4.5);
  assert.equal(R.parseBound('-3'), -3);
  assert.equal(R.parseBound('.5'), 0.5);
  assert.ok(Number.isNaN(R.parseBound('')));
  assert.ok(Number.isNaN(R.parseBound('abc')));
  assert.ok(Number.isNaN(R.parseBound(null)));
});

test('applyBound: min < max or it is refused', () => {
  const r = { min: 150, max: 650, step: 10 };
  assert.equal(R.applyBound(r, 'min', '650', 300).ok, false);
  assert.equal(R.applyBound(r, 'max', '100', 300).ok, false);
  assert.equal(R.applyBound(r, 'max', 'x', 300).ok, false);
  const ok = R.applyBound(r, 'max', '1000', 300);
  assert.ok(ok.ok); assert.equal(ok.max, 1000); assert.equal(ok.min, 150);
});

test('applyBound clamps the current value into the new range', () => {
  const r = { min: 0, max: 100, step: 5 };
  assert.equal(R.applyBound(r, 'min', '40', 10).value, 40);
  assert.equal(R.applyBound(r, 'max', '30', 70).value, 30);
  assert.equal(R.applyBound(r, 'max', '300', 70).value, 70);
});

test('niceStep keeps a good step, shrinks one that is too coarse, stays 1/2/5', () => {
  assert.equal(R.niceStep(0, 100, 5), 5);
  assert.equal(R.niceStep(0, 4, 5), 0.05);
  const s = R.niceStep(10, 12, 10);
  assert.ok([1, 2, 5].includes(+(s / Math.pow(10, Math.floor(Math.log10(s)))).toFixed(6)));
  assert.ok((12 - 10) / s >= 10);
});

test('display units round-trip: feet typed -> metres stored -> feet shown', () => {
  const ft = S.U.ft, m = S.U.m;
  const typed = 800; // ft
  const stored = m(typed);
  assert.ok(Math.abs(ft(stored) - typed) < 1e-9);
  // percent-shown control (scale 100)
  assert.equal(R.toShown(0.8, 100), 80);
  assert.ok(Math.abs(R.fromShown(30, 100) - 0.3) < 1e-12);
  const r = R.applyBound({ min: 0.3, max: 0.8, step: 0.01 }, 'max', String(R.fromShown(95, 100)), 0.7);
  assert.ok(r.ok && Math.abs(r.max - 0.95) < 1e-12);
});

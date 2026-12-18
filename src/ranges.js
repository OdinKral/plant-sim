/* Slider range editing: pure helpers (parse, validate, clamp, convert). Used by ground-app.js; tested in tests/ranges.test.js. */
(function (root) {
  'use strict';
  // Typed text -> number in the slider's display units (accepts "1,200", "5 ft", "80%"); NaN if not a number.
  function parseBound(text) {
    const m = String(text == null ? '' : text).trim().replace(/,/g, '').match(/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i);
    return m ? parseFloat(m[0]) : NaN;
  }
  // A sensible step for a new range: keep the old one if it still gives >= 10 stops, else shrink to a 1/2/5 x 10^n step for ~100 stops.
  function niceStep(min, max, oldStep) {
    const span = max - min;
    if (!(span > 0)) return oldStep;
    if (oldStep && span / oldStep >= 10 && span / oldStep <= 2000) return oldStep;
    const raw = span / 100, e = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / e;
    const s = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * e;
    return +s.toPrecision(6);
  }
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  // Try to set one end. Input/output in display units. which = 'min' | 'max'.
  // Returns { ok, min, max, step, value } (value = current slider value clamped into the new range) or { ok:false, reason }.
  function applyBound(range, which, text, value) {
    const n = parseBound(text);
    if (!isFinite(n)) return { ok: false, reason: 'not a number' };
    const min = which === 'min' ? n : range.min, max = which === 'max' ? n : range.max;
    if (!(min < max)) return { ok: false, reason: 'min must be below max' };
    return { ok: true, min, max, step: niceStep(min, max, range.step), value: clamp(value, min, max) };
  }
  // Display scale (e.g. 100 for a fraction shown as %): stored/slider units <-> shown text.
  const toShown = (v, scale) => v * (scale || 1);
  const fromShown = (v, scale) => v / (scale || 1);
  const api = { parseBound, niceStep, clamp, applyBound, toShown, fromShown };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ranges = api;
})(typeof window !== 'undefined' ? window : this);

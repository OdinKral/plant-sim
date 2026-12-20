/* scenarios-worker.js: runs one scenario headless off the main thread. Message in: { id, settings, opts }.
 * Message out: { id, result } or { id, error }. The page falls back to running on the main thread if workers are unavailable. */
importScripts('units.js', 'config.js', 'engine/psychro.js', 'engine/contract.js', 'engine/weather.js', 'engine/loads.js', 'engine/controls.js', 'engine/chiller.js',
  'engine/heatpump.js', 'engine/boiler.js', 'engine/ahu.js', 'engine/pump.js', 'engine/campus.js', 'sim.js', 'engine/trends.js', 'engine/trends-points.js', 'engine/kpi.js', 'engine/scenarios.js');
self.onmessage = (e) => {
  const { id, settings, opts } = e.data;
  try { self.postMessage({ id, result: self.Engine.scenarios.runOne(settings, opts) }); }
  catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};

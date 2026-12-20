/* campus-worker.js: runs the whole made-up year through the full campus chain (real air handlers included) off the page's
 * main thread, so the Campus screen stays responsive for the 10 to 30 seconds it takes. Message in: { oat, demandLimitKW };
 * message out: { summary } (engine/campus.js summary: per-hour OAT and loop loads, load lines, totals) or { error }.
 * Same scripts as campus.html, same relative paths. Everything is invented.
 */
/* global importScripts, self */
importScripts('units.js', 'config.js', 'engine/psychro.js', 'engine/contract.js', 'engine/weather.js', 'engine/loads.js', 'engine/controls.js',
  'engine/chiller.js', 'engine/heatpump.js', 'engine/boiler.js', 'engine/ahu.js', 'engine/pump.js', 'engine/campus.js',
  'sim.js', 'engine/trends.js', 'engine/trends-points.js', 'engine/scenarios.js', 'engine/meters.js', 'engine/exports.js', 'engine/export-campus.js');
let campus = null, year = null;
self.onmessage = (e) => {
  try {
    const C = self.Engine.campus;
    if (!campus) { campus = C.build(); year = self.Engine.weather.year(); }
    const o = e.data || {};
    if (o.type === 'csv') { // "Download all (year, hourly)": the same year run, then every trend point as one CSV text (engine/export-campus.js)
      const run = C.run(campus, year, { oat: o.oat || null, demandLimitKW: o.demandLimitKW || 0, warm: year.slice(-24 * 14) });
      const meters = self.Engine.meters.run(self.Engine.meters.fromCampusConfig(self.CampusConfig));
      const r = self.Engine.exports.make('campus', 'year', { hours: run.hours, meters, units: 'IP', noRows: true });
      self.postMessage({ id: o.id, filename: r.filename, text: r.text });
      return;
    }
    const run = C.run(campus, year, { oat: o.oat || null, demandLimitKW: o.demandLimitKW || 0, warm: year.slice(-24 * 14) });
    self.postMessage({ id: o.id, summary: C.summary(run) });
  } catch (err) {
    self.postMessage({ id: e.data && e.data.id, error: String(err && err.message || err) });
  }
};

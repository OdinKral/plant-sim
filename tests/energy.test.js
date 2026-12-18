// Energy balance: heat made by the plant = heat taken by the coils ± heat stored in the loop water,
// and each building's heat in = its losses ± heat stored in its mass. Run: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/sim.js');

const sum = (a) => a.reduce((s, v) => s + v, 0);

for (const preset of Object.keys(S.PRESETS)) {
  test(`energy balance holds: ${preset}`, () => {
    const pr = S.PRESETS[preset];
    const res = S.run({ preset, meanF: pr.meanF, swingF: pr.swingF });
    const { rec, dtH } = res;

    // plant side
    const produced = (sum(rec.hp[0]) + sum(rec.hp[1]) + sum(rec.boiler[0]) + sum(rec.boiler[1])) * dtH;
    const delivered = sum(rec.load) * dtH;
    const loopStored = res.loopMass * (res.final.tSup - res.initial.tSup);
    assert.ok(produced > 0, 'plant made some heat');
    const plantErr = Math.abs(produced - delivered - loopStored) / produced;
    assert.ok(plantErr < 1e-9, `plant balance off by ${(100 * plantErr).toFixed(4)} %`);

    // building side: losses from an independent trapezoid of UA·(room − outdoor)
    res.buildings.forEach((b, j) => {
      const z = rec.zone[j];
      const n = z.length;
      let lossTrap = 0;
      for (let i = 0; i < n; i++) {
        const zNext = i + 1 < n ? z[i + 1] : res.final.tz[j];
        const oNext = i + 1 < n ? rec.oat[i + 1] : rec.oat[i];
        lossTrap += b.UA * ((z[i] + zNext) / 2 - (rec.oat[i] + oNext) / 2) * dtH;
      }
      const heatIn = (sum(rec.zoneHeat[j]) + sum(rec.zoneGain[j])) * dtH;
      const stored = b.UA * b.tauH * (res.final.tz[j] - res.initial.tz[j]);
      const err = Math.abs(heatIn - lossTrap - stored) / heatIn;
      assert.ok(err < 0.02, `${b.name}: heat in ${heatIn.toExponential(3)} vs losses+stored ${(lossTrap + stored).toExponential(3)} (${(100 * err).toFixed(2)} %)`);
    });

    // the reported fuel and electricity follow from the heat
    const s = S.summarize(res);
    assert.ok(s.seasonalCop > 1.3 && s.seasonalCop < 6.5, `COP ${s.seasonalCop}`);
    assert.ok(s.boilerSeasonalEff > 0.85 && s.boilerSeasonalEff < 0.98, `boiler eff ${s.boilerSeasonalEff}`);
  });
}

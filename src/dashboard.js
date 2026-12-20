/* Campus dashboard: plays the simulated week like a live feed. Gauges, building orbs, a ranking,
 * plain-language sentences. Idea credit: Oberlin College's Environmental Dashboard (with Lucid).
 * Units (polish r5 2026-12-19): the model runs in IP (°F, Btu/h); the words go through units.js, so the shell's IP/SI
 * switch reaches them (a switch reloads the page). "$", kWh and the "home furnaces" comparison stay as they are. */
(function () {
  'use strict';
  const S = window.PlantSim;
  const p = S.defaultParams();
  try { Object.assign(p, JSON.parse(localStorage.getItem('plant-sim-params') || '{}')); } catch (e) { /* ignore */ }
  const U = window.Units, IP = U.mode() === 'IP';
  const si = (kind, ipV) => U.KINDS[kind].fromIP(ipV); // an IP display number (°F, MBH, kBtu/ft² ...) -> the kind's engine SI
  // number + symbol; in IP exactly the old words (with the old symbol where the screen had its own, e.g. "sq ft")
  const uq = (kind, ipV, d, ipSym) => (IP ? fmt(ipV, d) + ' ' + (ipSym || U.sym(kind)) : U.q(kind, si(kind, ipV), d));
  const res = S.run(p);
  const r = res.rec;
  const B = res.buildings;
  const N = res.nSteps;
  const PER_DAY = Math.round(24 / res.dtH);
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const fmt = (v, d = 0) => (isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
  const BCOLOR = ['--s1', '--s2', '--s3', '--s4'];

  // a building's "usual" heat for each time of day = the average over the days of this week
  const typical = B.map((b, j) => {
    const t = new Float64Array(PER_DAY);
    const days = N / PER_DAY;
    for (let i = 0; i < N; i++) t[i % PER_DAY] += r.zoneHeat[j][i] / days;
    return t;
  });
  // running totals for the ranking
  const cumHeat = B.map((b, j) => { let s = 0; return Array.from(r.zoneHeat[j], (v) => (s += v * res.dtH)); });

  // one small thing: everyone 1 °F cooler, day and night
  const base = S.summarize(res);
  const cooler = S.summarize(S.run(Object.assign({}, p, { occSetF: p.occSetF - 1, unoccSetF: p.unoccSetF - 1 })));
  document.getElementById('small').innerHTML =
    `If every building ran <b>${IP ? '1 °F' : 'about 0.6 K (1 °F)'} cooler</b> (${uq('T', p.occSetF - 1, 1)} instead of ${uq('T', p.occSetF, 1)}), this week would cost ` +
    `<b>$${fmt(base.cost - cooler.cost)}</b> less and put out <b>${uq('tonne', (base.co2Lb - cooler.co2Lb) / 2000, 1)}</b> less CO₂ ` +
    `(${fmt((100 * (base.cost - cooler.cost)) / base.cost, 1)} % of the heating bill). A sweater's worth of change, campus-wide.`;

  // ---------- gauges ----------
  const capMax = p.hpCount * p.hpNomMBH * 1.15 + p.boilerCount * p.boilerMBH;
  const GAUGES = [
    { id: 'g-out', label: 'Heat the plant is making', unit: 'MBH', kind: 'P', max: capMax, color: '--s2', v: (i) => (r.hp[0][i] + r.hp[1][i] + r.boiler[0][i] + r.boiler[1][i]) / 1000 },
    { id: 'g-hp', label: 'Share from heat pumps', unit: '%', max: 100, color: '--s3', v: (i) => { const t = r.hp[0][i] + r.hp[1][i] + r.boiler[0][i] + r.boiler[1][i]; return t > 0 ? (100 * (r.hp[0][i] + r.hp[1][i])) / t : 0; } },
    { id: 'g-oat', label: 'Outdoor air', unit: '°F', kind: 'T', min: -10, max: 60, color: '--s1', v: (i) => r.oat[i] },
    { id: 'g-cost', label: 'Spending on heat right now', unit: '$/h', max: 60, color: '--s7', v: (i) => ((r.boilerGas[0][i] + r.boilerGas[1][i]) / S.BTU_PER_THERM) * p.gasPerTherm + (r.hpKw[0][i] + r.hpKw[1][i]) * p.elecPerKWh },
  ];
  const arc = (frac) => {
    const a = Math.PI * (1 - Math.max(0, Math.min(1, frac)));
    const x = 100 + 80 * Math.cos(a), y = 100 - 80 * Math.sin(a);
    return `M20,100 A80,80 0 0 1 ${x.toFixed(2)},${y.toFixed(2)}`;
  };
  document.getElementById('gauges').innerHTML = GAUGES.map((g) =>
    `<div class="gauge"><svg viewBox="0 0 200 112" role="img" aria-label="${g.label}">
      <path d="M20,100 A80,80 0 0 1 180,100" fill="none" stroke="${css('--grid')}" stroke-width="14" stroke-linecap="round"/>
      <path id="${g.id}" d="${arc(0)}" fill="none" stroke="${css(g.color)}" stroke-width="14" stroke-linecap="round"/>
    </svg><div class="gv" id="${g.id}-v">–</div><div class="gk">${g.label}</div></div>`).join('');

  // ---------- building cards ----------
  document.getElementById('bldgs').innerHTML = B.map((b, j) =>
    `<div class="bcard"><div class="orb" id="orb-${j}" aria-hidden="true"></div><div><div class="bn">${b.name}</div><div class="bs">${b.use}, ${uq('area', b.areaSf, 0, 'sq ft')}</div>` +
    `<div class="bt" id="orbt-${j}"></div><div class="bs" id="orbs-${j}"></div></div></div>`).join('');

  if (!IP) for (const h of document.querySelectorAll('h2.sec')) h.textContent = h.textContent.replace('per square foot', 'per square metre'); // the ranking's head

  function orbState(j, i) {
    const now = r.zoneHeat[j][i], usual = typical[j][i % PER_DAY];
    const small = B[j].coilMBH * 1000 * 0.04;
    if (now < small && usual < small) return { t: 'Resting: no heat needed', c: css('--grid') };
    const ratio = now / Math.max(usual, small);
    if (ratio < 0.8) return { t: 'Using less than usual', c: css('--s6') };
    if (ratio <= 1.25) return { t: 'About usual for this hour', c: css('--s4') };
    return { t: 'Using more than usual', c: css('--s8') };
  }

  // ---------- the moment ----------
  function when(i) {
    const h = i * res.dtH;
    const hod = h % 24;
    const hh = Math.floor(hod), mm = Math.round((hod - hh) * 60);
    return { day: DAYS[Math.floor(h / 24) % 7], clock: `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`, h };
  }

  function story(i) {
    const w = when(i);
    const out = GAUGES[0].v(i);
    const hp = (r.hp[0][i] + r.hp[1][i]) / 1000;
    const parts = [`<b>${w.day}, ${w.clock}.</b> It is ${uq('T', r.oat[i])} outside.`];
    if (!isFinite(r.swtSp[i])) {
      parts.push('Warm enough that the plant is switched off. The buildings coast on their own warmth.');
    } else {
      parts.push(`The plant is sending out ${uq('P', out)} of heat, about what ${fmt(out / 60)} home furnaces would make.`);
      if (hp > 0) parts.push(`The heat pumps make ${fmt((100 * hp) / Math.max(out, 1e-9))} % of it at a COP of ${fmt(r.hpCop[i], 1)}: each kWh of electricity brings ${fmt(r.hpCop[i], 1)} kWh of heat in from the cold air.`);
      else if (r.oat[i] < p.hpChangeoverF) parts.push(`The heat pumps are resting: below ${uq('T', p.hpChangeoverF)} the boilers carry the campus on their own.`);
      else parts.push('The heat pumps are idle right now.');
    }
    // one building worth a sentence
    let note = '';
    for (let j = 0; j < B.length && !note; j++) {
      const occNow = r.zoneOcc[j][i] === 1;
      const warming = !occNow && r.zoneSp[j][i] === p.occSetF && r.zoneHeat[j][i] > 0;
      if (warming) note = `${B[j].name} is warming up before people arrive.`;
    }
    for (let j = 0; j < B.length && !note; j++) {
      if (r.zoneOcc[j][i] && r.zone[j][i] < r.zoneSp[j][i] - 1) note = `${B[j].name} is running cold (${uq('T', r.zone[j][i], 1)}): try an earlier warm-up or warmer water on the simulator page.`;
    }
    if (!note) {
      const empty = B.filter((b, j) => !r.zoneOcc[j][i]).map((b) => b.name);
      if (empty.length) note = `${empty.join(' and ')} ${empty.length > 1 ? 'are' : 'is'} empty and set back to ${uq('T', p.unoccSetF)}.`;
    }
    if (note) parts.push(note);
    return parts.join(' ');
  }

  let lastStory = -1;
  function show(i) {
    const w = when(i);
    document.getElementById('when').textContent = `${w.day.slice(0, 3)} ${w.clock}`;
    for (const g of GAUGES) {
      const v = g.v(i);
      const lo = g.min || 0;
      document.getElementById(g.id).setAttribute('d', arc((v - lo) / (g.max - lo)));
      document.getElementById(g.id + '-v').textContent = g.unit === '$/h' ? `$${fmt(v)}/h` : g.kind ? uq(g.kind, v) : `${fmt(v)} ${g.unit}`;
    }
    B.forEach((b, j) => {
      const s = orbState(j, i);
      const orb = document.getElementById('orb-' + j);
      orb.style.backgroundColor = s.c;
      orb.style.boxShadow = `0 0 18px 4px ${s.c}`;
      document.getElementById('orbt-' + j).textContent = s.t;
      document.getElementById('orbs-' + j).textContent = `${uq('T', r.zone[j][i], 1)} inside · ${r.zoneOcc[j][i] ? 'occupied' : 'empty'} · ${uq('P', r.zoneHeat[j][i] / 1000)}`;
    });
    const rows = B.map((b, j) => ({ b, j, v: cumHeat[j][i] / 1000 / b.areaSf })).sort((a, b2) => a.v - b2.v);
    const top = Math.max(...rows.map((x) => x.v), 1e-9);
    document.getElementById('rank').innerHTML = rows.map((x, k) =>
      `<div class="rrow"><b>${k + 1}</b><span>${x.b.name}</span><div class="rbar" style="width:${(100 * x.v) / top}%;background:${css(BCOLOR[x.j])}"></div><span>${uq('eui', x.v, 2, 'kBtu/sq ft')}</span></div>`).join('');
    // the sentence changes once a simulated half hour, so people can read it
    const slot = Math.floor(i / 6);
    if (slot !== lastStory) { lastStory = slot; document.getElementById('story').innerHTML = story(i); }
    document.getElementById('scrub').value = i;
  }

  // ---------- clock ----------
  let pos = PER_DAY * 2 + Math.round(5 / res.dtH); // Wednesday 5 am: the morning warm-up
  let playing = !/[?&]still/.test(location.search);
  const scrub = document.getElementById('scrub');
  scrub.max = N - 1;
  const playBtn = document.getElementById('play');
  const setPlay = (on) => { playing = on; playBtn.textContent = on ? '⏸ Pause' : '▶ Play'; };
  setPlay(playing);
  playBtn.addEventListener('click', () => setPlay(!playing));
  scrub.addEventListener('input', () => { pos = +scrub.value; show(pos); });
  let lastT = null;
  function tick(t) {
    if (playing && lastT !== null) {
      const daysPerSec = +document.getElementById('speed').value / 6;
      pos = (pos + ((t - lastT) / 1000) * daysPerSec * PER_DAY) % N;
      show(Math.floor(pos));
    }
    lastT = t;
    requestAnimationFrame(tick);
  }
  show(Math.floor(pos));
  setTimeout(() => document.querySelectorAll('.orb').forEach((o) => { o.classList.add('live'); }), 50);
  window.DashApp = { state: { res, p } }; // the CSV export reads the run being played
  document.body.dataset.ready = '1';
  requestAnimationFrame(tick);
})();

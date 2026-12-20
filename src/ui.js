/* ui.js: small shared pieces for campus-sim screens: controls, tiles that open to show their math, unit formatting.
 * Every number on a screen is a tile (or a row) whose math is { eq: [[label, text], ...], plain: 'one sentence' }.
 * Browser only: window.UI.
 */
(function (root) {
  'use strict';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (v, d) => (Number.isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–');

  // Units path (polish r4 2026-12-19): a slider with `kind` (a units.js kind) is still written, stored and handed back in
  // IP display units (min/max/step/value/state as before, so saved settings and links keep working); in SI the reader
  // sees and drags it in SI (Units.slider), and the readout is the reader's symbol. Without `kind` nothing changes.
  function unitsOf(c) {
    const X = root.Units;
    if (!c.kind || !X || X.mode() === 'IP') return null;
    const k = X.KINDS[c.kind], s = X.slider(c.kind, c.min, c.max, c.step), d = (String(s.step).split('.')[1] || '').length;
    return { s, d, sym: X.sym(c.kind), show: (ipV) => +s.ui(k.fromIP(ipV)).toFixed(d + 2), state: (shown) => +k.toIP(s.back(shown)).toFixed(4) };
  }

  // Controls. spec: [{ group }, { id, label, min, max, step, unit, value, fmt?(v), kind? }, { id, label, type:'check', value },
  //   { id, label, type:'select', options:[[value, text]], value }]. onChange(state, id) fires on input.
  function controls(host, spec, state, onChange) {
    host.innerHTML = '';
    for (const c of spec) {
      if (c.group) { const h = document.createElement('h2'); h.textContent = c.group; host.appendChild(h); continue; }
      if (!(c.id in state)) state[c.id] = c.value;
      const row = document.createElement('div');
      row.className = 'ctl';
      const u = c.type ? null : unitsOf(c);
      const show = () => (u ? (c.pre || '') + fmt(u.show(state[c.id]), u.d) + ' ' + u.sym : c.fmt ? c.fmt(state[c.id]) : fmt(state[c.id], c.digits || 0) + (c.unit ? ' ' + c.unit : ''));
      if (c.type === 'check') {
        row.innerHTML = `<label><span>${esc(c.label)}</span><input type="checkbox" id="c-${c.id}"${state[c.id] ? ' checked' : ''}></label>`;
        row.querySelector('input').addEventListener('change', (e) => { state[c.id] = e.target.checked; onChange(state, c.id); });
      } else if (c.type === 'select') {
        row.innerHTML = `<label for="c-${c.id}">${esc(c.label)}</label><select id="c-${c.id}">${c.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(state[c.id]) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
        row.querySelector('select').addEventListener('change', (e) => { state[c.id] = e.target.value; onChange(state, c.id); });
      } else {
        row.innerHTML = `<label for="c-${c.id}"><span>${esc(c.label)}</span><output>${esc(show())}</output></label>` +
          (u ? `<input type="range" id="c-${c.id}" min="${u.s.min}" max="${u.s.max}" step="${u.s.step}" value="${u.show(state[c.id])}">`
            : `<input type="range" id="c-${c.id}" min="${c.min}" max="${c.max}" step="${c.step}" value="${state[c.id]}">`);
        const out = row.querySelector('output');
        row.querySelector('input').addEventListener('input', (e) => { state[c.id] = u ? u.state(+e.target.value) : +e.target.value; out.textContent = show(); onChange(state, c.id); });
      }
      if (c.hint) { const p = document.createElement('div'); p.className = 'muted hint'; p.textContent = c.hint; row.appendChild(p); }
      host.appendChild(row);
    }
  }
  // Put a new value in a control (after code changes state), without firing onChange.
  function setControl(id, value, text) {
    const el = document.getElementById('c-' + id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!value; else el.value = value;
    const out = el.parentElement && el.parentElement.querySelector('output');
    if (out && text !== undefined) out.textContent = text;
  }

  // Tiles. items: [{ key, label, value (string), sub?, math: { title?, eq: [[k, v]], plain } }].
  // mathHost shows the open tile's math; the open key survives redraws.
  function tiles(host, items, mathHost, openState) {
    const st = openState || { key: null };
    host.innerHTML = items.map((t) => `<button type="button" class="tile${st.key === t.key ? ' open' : ''}" data-k="${esc(t.key)}">` +
      `<div class="k">${esc(t.label)}</div><div class="v">${t.value}</div>${t.sub ? `<small>${t.sub}</small>` : ''}</button>`).join('');
    const show = (t) => {
      if (!mathHost) return;
      if (!t) { mathHost.innerHTML = `<b>Open any number</b><p class="muted">Click a tile to see its formula, the numbers that went in, and what it means.</p>`; return; }
      mathHost.innerHTML = `<b>${esc(t.math.title || t.label)}</b>` + t.math.eq.map(([k, v]) => `<div class="eq"><span class="muted">${k}</span> ${v}</div>`).join('') +
        `<p>${t.math.plain}</p>`;
    };
    for (const btn of host.querySelectorAll('button.tile')) btn.addEventListener('click', () => {
      st.key = st.key === btn.dataset.k ? null : btn.dataset.k;
      for (const b of host.querySelectorAll('button.tile')) b.classList.toggle('open', b.dataset.k === st.key);
      show(items.find((t) => t.key === st.key));
    });
    show(items.find((t) => t.key === st.key));
    return st;
  }

  root.UI = { esc, fmt, controls, setControl, tiles };
})(window);

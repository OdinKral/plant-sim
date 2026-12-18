/* export.js: a small "Export CSV" pattern any screen can reuse. Browser only. Relative URLs only.
 *
 *   <script src="engine/trends.js"></script><script src="export.js"></script>
 *
 *   // 1. a button that exports rows you build when it is clicked:
 *   Export.button(document.getElementById('tools'), {
 *     label: 'Export CSV',
 *     get: () => ({ filename: 'chiller_curve.csv', rows: [['Load [%]', 'kW/ton'], [50, 0.62], [100, 0.55]] }),
 *   });
 *
 *   // 2. or turn an HTML table into rows:   Export.tableRows(document.querySelector('table'))
 *   // 3. or hand it ready CSV text:         Export.download('name.csv', text)
 *
 * Put the unit in each header cell like "Supply temp [degF]" so the file explains itself (docs/POINTS.md).
 * Text is RFC 4180 (CRLF, quoted when needed). A UTF-8 byte-order mark is added by default so Excel reads
 * characters like the degree sign correctly; pass { bom: false } for strict ASCII data files.
 */
(function (root) {
  'use strict';
  const T = root.Engine && root.Engine.trends;

  function download(filename, text, o) {
    const bom = !o || o.bom !== false;
    const blob = new Blob([bom ? '\ufeff' : '', text], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function tableRows(table) {
    return [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim().replace(/\s+/g, ' ')));
  }

  /** o: { label, title, get: () => ({ filename, rows } | { filename, text }), bom } -> the button element */
  function button(container, o) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'export-csv';
    b.textContent = o.label || 'Export CSV';
    if (o.title) b.title = o.title;
    b.addEventListener('click', () => {
      let r;
      try { r = o.get(); } catch (e) { alert('Could not export: ' + e.message); return; }
      if (!r) return;
      const done = (x) => { if (x) { root.__lastExport = { filename: x.filename, text: x.text !== undefined ? x.text : T.writeCSV(x.rows) }; download(x.filename || 'export.csv', root.__lastExport.text, { bom: o.bom }); } };
      if (r && typeof r.then === 'function') r.then(done, (e) => alert('Could not export: ' + e.message)); else done(r);
    });
    container.appendChild(b);
    return b;
  }

  /** The same button on every screen (2026-12-18): Export.screen({ id: 'chiller', opts: () => ({...what the page holds}), extra: [{ label, kind: 'sweep' }] })
   *  adds a bar under the page title (or at the top of <main>) with "Export CSV" and one button per extra table. The page's builders live in
   *  engine/export-<id>.js and are called through Engine.exports.make. opts() runs at click time, so the file is what the screen shows now. */
  function screen(o) {
    const X = root.Engine && root.Engine.exports;
    const bar = document.createElement('div');
    bar.className = 'export-bar';
    bar.dataset.screen = o.id;
    const add = (label, kind, title) => button(bar, { label, title, bom: false, get: () => X.make(o.id, kind, o.opts ? o.opts() : {}) });
    add(o.label || 'Export CSV', 'build', o.title || 'Download what this screen shows, hour by hour, as a CSV file (units in the header)');
    (o.extra || []).forEach((x) => add(x.label, x.kind || 'sweep', x.title));
    const host = (o.container && document.querySelector(o.container)) || document.querySelector('header') || document.querySelector('main') || document.body;
    host.appendChild(bar);
    return bar;
  }

  root.Export = { download, button, screen, tableRows, writeCSV: (rows) => T.writeCSV(rows) };
})(typeof self !== 'undefined' ? self : this);

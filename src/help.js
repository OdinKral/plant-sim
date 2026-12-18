/* help.js: shows docs/help/<id>.md as a page (help.html?s=<id>). Polish 2026-12-18.
 * A small markdown subset, enough for our help files: # headings, paragraphs, - and 1. lists, | tables |,
 * **bold**, *italic*, `code`, [text](url). Text is escaped first, so a help file can never inject HTML.
 */
(function () {
  'use strict';
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => (/^(https?:|[\w./?=#-]+$)/.test(u) && !/^javascript:/i.test(u) ? `<a href="${u}">${t}</a>` : t));
  }
  function render(md) {
    const lines = md.replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      const m = /^(#{1,4})\s+(.*)$/.exec(l);
      if (m) { const n = Math.min(m[1].length + 1, 4); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
      if (/^\|/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
        const cells = (r) => r.replace(/^\||\|\s*$/g, '').split('|').map((c) => inline(c.trim()));
        const body = rows.filter((r, k) => !(k === 1 && /^[|\s:-]+$/.test(r)));
        out.push('<div class="tablewrap"><table class="sheet"><thead><tr>' + cells(body[0]).map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
          body.slice(1).map((r) => '<tr>' + cells(r).map((c) => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
        const ordered = /^\s*\d+\./.test(l);
        const items = [];
        while (i < lines.length && lines[i].trim() && !/^#/.test(lines[i]) && !/^\|/.test(lines[i])) {
          if (/^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''));
          else items[items.length - 1] += ' ' + lines[i].trim();
          i++;
        }
        out.push(`<${ordered ? 'ol' : 'ul'}>` + items.map((t) => `<li>${inline(t)}</li>`).join('') + `</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }
      if (/^```/.test(l)) {
        const code = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
        i++; out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#|\||```|\s*([-*]|\d+\.)\s)/.test(lines[i])) { para.push(lines[i].trim()); i++; }
      out.push('<p>' + inline(para.join(' ')) + '</p>');
    }
    return out.join('\n');
  }
  window.HelpPage = { render };
  if (typeof document === 'undefined' || !document.getElementById('help-body')) return;
  const id = (new URLSearchParams(location.search).get('s') || 'start').replace(/[^a-z0-9-]/g, '');
  const box = document.getElementById('help-body');
  const screen = (window.CampusShell.SCREENS || []).find((s) => s.help === id);
  if (screen) { const b = document.getElementById('help-back'); b.href = screen.href; b.textContent = '← back to ' + screen.label; }
  fetch('../docs/help/' + id + '.md').then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then((md) => {
    box.innerHTML = render(md);
    const h = box.querySelector('h2');
    if (h) document.title = h.textContent + ' (plant-sim)';
    document.body.dataset.ready = '1';
  }).catch(() => {
    box.innerHTML = '<p>No help page by that name. <a href="help.html?s=start">Start here</a> instead.</p>';
    document.body.dataset.ready = '1';
  });
})();

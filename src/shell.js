/* shell.js: the shared side menu for every campus-sim screen. Include with ONE line, first thing in <body>:
 *   <script src="shell.js"></script>
 * It loads shell.css itself. To add a screen, edit SCREENS below (docs/ENGINE.md, "Screens").
 * built: false links to soon.html?s=<id>, a placeholder that shows the note.
 */
(function () {
  'use strict';
  const SCREENS = [
    { id: 'campus', label: 'Campus', href: 'campus.html', built: true, group: 'Campus' },
    { id: 'scenarios', label: 'Scenarios', href: 'scenarios.html', built: true, group: 'Campus' },
    { id: 'meters', label: 'Electric meters', href: 'meters.html', built: true, group: 'Campus' },
    { id: 'weather', label: 'Weather', href: 'weather.html', built: true, group: 'Campus' },
    { id: 'buildings', label: 'Buildings', href: 'buildings.html', built: true, group: 'Loads' },
    { id: 'ahu', label: 'Air handlers', href: 'ahu.html', built: true, group: 'Loads' },
    { id: 'chiller', label: 'Chiller plant', href: 'chiller.html', built: true, group: 'Machines' },
    { id: 'boiler', label: 'Boiler', href: 'boiler.html', built: true, group: 'Machines' },
    { id: 'heatpump', label: 'Heat pump', href: 'heatpump.html', built: true, group: 'Machines' },
    { id: 'ground', label: 'Ground loop', href: 'ground.html', built: true, group: 'Machines' },
    { id: 'plant', label: 'Plant', href: 'index.html', built: true, group: 'Plant' },
    { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', built: true, group: 'Plant' },
    { id: 'assumptions', label: 'Assumptions', href: 'assumptions.html', built: true, group: 'Plant' },
    { id: 'controls', label: 'Controls', href: 'controls.html', built: true, group: 'Plant' },
    { id: 'trends', label: 'Trend logs', href: 'trends.html', built: true, group: 'Data' },
  ];
  const KEY = 'campus-shell-collapsed';
  const here = (location.pathname.split('/').pop() || 'index.html');
  const soonId = here === 'soon.html' ? new URLSearchParams(location.search).get('s') : null;

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'shell.css';
  document.head.appendChild(css);

  const nav = document.createElement('nav');
  nav.className = 'shell-nav';
  nav.id = 'shell-nav';
  nav.setAttribute('aria-label', 'Screens');
  let html = '<div class="shell-top"><b>Campus sim</b><button type="button" class="shell-hide" aria-label="Hide menu" title="Hide menu">\u00ab</button></div><ul>';
  let group = null;
  for (const s of SCREENS) {
    if (s.group !== group) { group = s.group; html += `<li class="shell-group">${group}</li>`; }
    const href = s.built ? s.href : `soon.html?s=${s.id}`;
    const cur = s.built ? s.href === here : s.id === soonId;
    html += `<li><a href="${href}"${cur ? ' aria-current="page"' : ''}${s.built ? '' : ' class="soon"'}>${s.label}${s.built ? '' : ' <small>soon</small>'}</a></li>`;
  }
  html += '</ul><p class="shell-foot">Everything here is invented.</p>';
  nav.innerHTML = html;

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'shell-open';
  open.setAttribute('aria-label', 'Show menu');
  open.setAttribute('aria-controls', 'shell-nav');
  open.textContent = '\u2630';
  const scrim = document.createElement('div');
  scrim.className = 'shell-scrim';

  const body = document.body;
  body.classList.add('has-shell');
  body.insertBefore(scrim, body.firstChild);
  body.insertBefore(open, body.firstChild);
  body.insertBefore(nav, body.firstChild);

  const phone = () => window.matchMedia('(max-width: 860px)').matches;
  try { if (localStorage.getItem(KEY) === '1') body.classList.add('shell-collapsed'); } catch (e) { /* private window */ }
  function setCollapsed(c) {
    body.classList.toggle('shell-collapsed', c);
    try { localStorage.setItem(KEY, c ? '1' : '0'); } catch (e) { /* ignore */ }
    window.dispatchEvent(new Event('resize')); // charts redraw to the new width
  }
  open.addEventListener('click', () => (phone() ? body.classList.add('shell-drawer') : setCollapsed(false)));
  nav.querySelector('.shell-hide').addEventListener('click', () => (phone() ? body.classList.remove('shell-drawer') : setCollapsed(true)));
  scrim.addEventListener('click', () => body.classList.remove('shell-drawer'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') body.classList.remove('shell-drawer'); });

  // The campus name lives in config.js only (2026-12-18). A page writes a fallback inside <span data-campus-name>,
  // and may give <title data-campus-title="%s ..."> ; with config.js loaded, both take the configured name.
  function campusName() {
    const c = window.CampusConfig;
    const name = c && c.instance && c.instance.campus;
    if (!name) return;
    document.querySelectorAll('[data-campus-name]').forEach((e) => { e.textContent = name; });
    const t = document.querySelector('title[data-campus-title]');
    if (t) document.title = t.getAttribute('data-campus-title').replace('%s', name);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', campusName); else campusName();

  window.CampusShell = { SCREENS, campusName };
})();

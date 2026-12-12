// Christmas decoration for theharnesslab.com: a string of lights under the masthead and a light snowfall over the
// first screen. Temporary. It is up through December 31, 2026 (Central time) and does nothing at all afterwards.
//
// The site is static files, so the visitor's own clock decides. To take it out for good, delete this file and
// season.css, and remove the season tag from scripts/instrument-pages.mjs and the check from package.json.
//
// Everything is hung on <body>, outside the page's own markup, so the prerendered page is never changed under React.
(() => {
  const ENDS_AT = Date.UTC(2027, 0, 1, 6, 0, 0); // 2027-01-01 00:00 Central (UTC-6)
  if (Date.now() >= ENDS_AT || !document.body || document.querySelector('.season-lights')) return;

  const TONES = ['a', 'b', 'c', 'd', 'a', 'b'];
  const POINTS = [[8, 12], [28, 17], [48, 19], [68, 19], [88, 17], [108, 12]];
  const bulb = ([x, y], i) =>
    `<g class="season-bulb season-bulb-${TONES[i]}"><ellipse class="season-glow" cx="${x}" cy="${y + 3}" rx="6.5" ry="7.5"/>` +
    `<rect class="season-cap" x="${x - 2}" y="${y - 5}" width="4" height="4" rx="1"/>` +
    `<ellipse class="season-glass" cx="${x}" cy="${y + 3}" rx="3.4" ry="4.6"/></g>`;
  const string =
    '<svg class="season-string" viewBox="0 0 120 30" width="120" height="30" aria-hidden="true" focusable="false">' +
    `<path class="season-wire" d="M0 4 Q60 26 120 4" fill="none"/>${POINTS.map(bulb).join('')}</svg>`;

  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = '/season.css';
  document.head.appendChild(sheet);

  const lights = document.createElement('div');
  lights.className = 'season-lights';
  lights.setAttribute('aria-hidden', 'true');
  lights.innerHTML = string.repeat(34);

  const snow = document.createElement('div');
  snow.className = 'season-snow';
  snow.setAttribute('aria-hidden', 'true');
  snow.innerHTML = '<i class="season-flake"></i>'.repeat(18);
  // Nothing drifts across a form someone is typing in: on the contact page the snow keeps to a short band on top.
  if (document.querySelector('.contact-form')) snow.classList.add('is-short');

  // The lights hang from the bottom edge of the masthead, whatever its height on this page and screen. The home
  // page's masthead has no rule under it and its first line sits close below, so there the string is lifted to
  // straddle the edge; it is drawn behind the masthead's own buttons.
  const masthead = document.querySelector('header');
  const lift = masthead && masthead.classList.contains('site-header') ? 10 : 0;
  const hang = () => { lights.style.top = `${Math.max(0, (masthead ? masthead.offsetHeight : 0) - lift)}px`; };
  hang();
  if (masthead && typeof ResizeObserver === 'function') new ResizeObserver(hang).observe(masthead);
  else window.addEventListener('resize', hang, { passive: true });

  document.documentElement.classList.add('season-christmas');
  document.body.append(lights, snow);

  // The snow rests while it is off screen, and both come down if the page is still open when the season ends.
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => snow.classList.toggle('is-resting', !entry.isIntersecting)).observe(snow);
  }
  const left = ENDS_AT - Date.now();
  if (left < 2 ** 31 - 1) {
    setTimeout(() => {
      lights.remove();
      snow.remove();
      sheet.remove();
      document.documentElement.classList.remove('season-christmas');
    }, left);
  }
})();

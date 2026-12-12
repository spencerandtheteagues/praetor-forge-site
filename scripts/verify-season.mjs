// Checks the temporary Christmas decoration (public/season.js) against the built site in dist/:
// it is on every page, it goes up before the end of December 31, 2026 Central, and it does nothing from that moment on.
// The script is run here against a stand-in page with the clock set, since the live site has only the visitor's clock.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import vm from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const END = Date.parse('2027-01-01T00:00:00-06:00');
const failures = [];
const check = (name, fn) => { try { fn(); } catch (error) { failures.push(`${name}: ${error.message}`); } };

/** A stand-in page: just enough of a document to see what the script hangs on it. */
function page({ at, reducedHeader = false, home = false, form = false } = {}) {
  const made = [];
  const element = tag => {
    const classes = new Set();
    const node = {
      tag, attrs: {}, style: {}, html: '', gone: false, className: '',
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), has: c => classes.has(c) },
      setAttribute(k, v) { node.attrs[k] = v; },
      set innerHTML(v) { node.html = v; },
      get innerHTML() { return node.html; },
      remove() { node.gone = true; },
    };
    made.push(node);
    return node;
  };
  const html = element('html');
  const body = { hung: [], append: (...nodes) => body.hung.push(...nodes) };
  const head = { hung: [], appendChild: node => head.hung.push(node) };
  const timers = [];
  const masthead = reducedHeader ? null : { offsetHeight: 68, classList: { contains: name => home && name === 'site-header' } };
  const document = {
    body, head, documentElement: html,
    createElement: element,
    querySelector: selector => (selector === 'header' ? masthead : selector === '.contact-form' ? (form ? {} : null) : selector === '.season-lights' ? body.hung.find(n => n.className === 'season-lights') ?? null : null),
  };
  class FakeDate extends Date { static now() { return at; } }
  const window = { addEventListener() {} };
  const context = vm.createContext({ document, window, Date: FakeDate, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } });
  vm.runInContext(readFileSync(join(dist, 'season.js'), 'utf8'), context, { filename: 'season.js' });
  return { body, head, html, timers };
}

check('the built site carries the script and its stylesheet', () => {
  assert.ok(readFileSync(join(dist, 'season.js'), 'utf8').includes('Date.UTC(2027, 0, 1, 6, 0, 0)'), 'season.js ends at midnight Central after December 31, 2026');
  assert.equal(Date.UTC(2027, 0, 1, 6, 0, 0), END);
  assert.ok(readFileSync(join(dist, 'season.css'), 'utf8').includes('prefers-reduced-motion: reduce'), 'season.css holds still on request');
});

check('one moment before the end the decoration goes up', () => {
  const { body, head, html, timers } = page({ at: END - 1 });
  assert.deepEqual(body.hung.map(n => n.className), ['season-lights', 'season-snow']);
  assert.ok(body.hung.every(n => n.attrs['aria-hidden'] === 'true'), 'hidden from screen readers');
  assert.equal(body.hung[0].style.top, '68px', 'the lights hang from the bottom edge of the masthead');
  assert.equal(page({ at: END - 1, home: true }).body.hung[0].style.top, '58px', 'on the home page they straddle that edge, clear of the first line');
  assert.equal(body.hung[0].html.split('<svg').length - 1, 34);
  assert.equal(body.hung[1].html.split('season-flake').length - 1, 18);
  assert.deepEqual(head.hung.map(n => [n.rel, n.href]), [['stylesheet', '/season.css']]);
  assert.ok(html.classList.has('season-christmas'));
  assert.ok(!body.hung[1].classList.has('is-short'), 'full snowfall on a page without the contact form');
  assert.ok(page({ at: END - 1, form: true }).body.hung[1].classList.has('is-short'), 'a short band of snow above the contact form');
  assert.deepEqual(timers.map(t => t.ms), [1], 'a page left open takes it down at the end');
  timers[0].fn();
  assert.ok(body.hung.every(n => n.gone) && head.hung[0].gone && !html.classList.has('season-christmas'), 'taken down at the end');
});

check('at the end, and after it, nothing is added', () => {
  for (const at of [END, END + 1, END + 30 * 864e5]) {
    const { body, head, html, timers } = page({ at });
    assert.deepEqual([body.hung.length, head.hung.length, timers.length, html.classList.has('season-christmas')], [0, 0, 0, false], new Date(at).toISOString());
  }
});

check('today it is up, and a page with no masthead still gets it', () => {
  const { body } = page({ at: Date.parse('2026-12-12T00:00:00-06:00'), reducedHeader: true });
  assert.equal(body.hung.length, 2);
  assert.equal(body.hung[0].style.top, '0px');
});

check('every page of the built site loads it exactly once', () => {
  const pages = [];
  (function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (full.endsWith('.html') && readFileSync(full, 'utf8').includes('</head>')) pages.push(full);
    }
  })(dist);
  assert.ok(pages.length >= 8, `expected the site's pages, found ${pages.length}`);
  for (const file of pages) {
    const count = readFileSync(file, 'utf8').split('<script defer src="/season.js" data-harness-season></script>').length - 1;
    assert.equal(count, 1, `${relative(dist, file)} loads season.js ${count} times`);
  }
});

if (failures.length > 0) {
  console.error('Season verification failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('Season verification passed: the Christmas decoration is on every page and ends with December 31, 2026 Central.');

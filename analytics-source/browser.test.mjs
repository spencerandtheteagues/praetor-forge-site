import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as privacy from './privacy.mjs';

const source = readFileSync(new URL('./browser.mjs', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
async function browser({ url = 'https://title-desk.com/app?utm_source=test&token=private', consent = 'allow', identity = 'titledesk-web:u-fixture', gpc = false, dnt = '0', expired = false } = {}) {
  const events = [], listeners = new Map(), elements = [], classes = new Set();
  const element = () => {
    const e = { dataset: {}, setAttribute() {}, append() {}, remove() {}, addEventListener(name, fn) { this[name] = fn; } };
    elements.push(e); return e;
  };
  const document = { currentScript: { dataset: {}, src: 'https://title-desk.com/analytics.js' }, referrer: 'https://source.example/?token=private', readyState: 'complete', cookie: `hl_analytics_consent=${consent}`,
    createElement: element, getElementById: () => null, head: element(), body: { append() {}, classList: { toggle(name, value) { value ? classes.add(name) : classes.delete(name); }, add: name => classes.add(name) } },
    addEventListener(name, fn) { listeners.set(`document:${name}`, fn); } };
  let options, recording = false;
  const posthog = { init(token, config) { options = config; config.loaded(); }, opt_in_capturing() {}, opt_out_capturing() {}, identify() {}, register() {}, reset() {}, get_property() {},
    startSessionRecording() { recording = true; }, stopSessionRecording() { recording = false; },
    capture(event, properties) { const value = options.before_send({event,properties}); if (value) events.push(value); } };
  const context = { ...privacy, posthog, document, URL, Event, queueMicrotask, console,
    location: new URL(url), navigator: { globalPrivacyControl: gpc, doNotTrack: dnt }, sessionStorage: { getItem: () => '', setItem() {} }, localStorage: { getItem: () => '' },
    Date: expired ? class extends Date { static now() { return privacy.CREDIT_CAPTURE_DEADLINE; } } : Date,
    addEventListener(name, fn) { listeners.set(name, fn); }, dispatchEvent(event) { listeners.get(event.type)?.(event); },
    fetch: async () => ({ok:true,json:async()=>({token:'phc_public_fixture_token',host:'https://us.i.posthog.com',identity_known:true,identity,environment:'production'})}),
  };
  context.window = context;
  context.history = { pushState(a,b,to) { context.location = new URL(to, context.location); }, replaceState(a,b,to) { context.location = new URL(to, context.location); } };
  vm.runInNewContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  return { context, events, elements, classes, get options() { return options; }, get recording() { return recording; } };
}

test('consented signed-in app with query parameters records masked replay and typed events', async () => {
  const b = await browser();
  assert.equal(b.recording, true);
  assert.equal(b.options.save_referrer, true); assert.equal(b.options.save_campaign_params, true);
  const replay = b.options.session_recording;
  assert.equal(replay.maskAllInputs, true); assert.equal(replay.maskTextSelector, '*');
  assert.equal(replay.blockSelector, 'body.hl-analytics-private, .ph-no-capture, input, textarea, select, [contenteditable], iframe, canvas, img, video, audio, .monaco-editor, .xterm');
  for (const key of ['recordCrossOriginIframes','recordCanvas','collectFonts','recordHeaders','recordBody','captureJsonLd']) assert.equal(replay[key], false);
  assert.equal(b.options.enable_recording_console_log, false);
  b.context.HarnessAnalytics.capture('upload_completed', { file_count: 2, filename: 'secret.pdf' });
  const event = b.events.at(-1);
  for (const key of ['site_id','site_domain','product','environment','event_source','analytics_version','is_internal','is_test']) assert.ok(key in event.properties, key);
  assert.equal(event.properties.utm_source, 'test');
  assert.ok(!JSON.stringify(event).includes('secret.pdf'));
  b.context.HarnessAnalytics.capture('run_started', {});
  assert.equal(b.events.length, 1);
});

test('consent, GPC, DNT and credit deadline fail closed; later consent starts once permitted', async () => {
  for (const args of [{consent:'deny'},{gpc:true},{dnt:'1'},{expired:true}]) {
    const b = await browser(args);
    assert.equal(b.recording, false); assert.equal(b.options, undefined);
    b.context.HarnessAnalytics.capture('upload_started'); assert.equal(b.events.length, 0);
  }
  const b = await browser({consent:'deny'});
  b.context.HarnessAnalytics.choices();
  b.elements.find(e => e.textContent === 'Allow analytics').click();
  assert.equal(b.recording, true);
});

test('SPA route changes stop private recording and preserve query-bearing public replay', async () => {
  const b = await browser();
  b.context.history.pushState({}, '', '/app/admin?utm_source=test');
  assert.equal(b.recording, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(b.classes.has('hl-analytics-private'));
  b.context.history.pushState({}, '', '/app?utm_campaign=walkthrough');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(b.recording, true);
  for (const host of ['apex-build.dev','brandstream.my','ailandman.io','artificiallandman.io']) {
    const other = await browser({url:`https://${host}/app?utm_source=test`,identity:null});
    assert.equal(other.recording,false);
  }
});

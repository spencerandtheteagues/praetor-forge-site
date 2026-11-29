import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEvent, safeUrl, safePath, privatePage, attribution } from './privacy.mjs';

test('auth tokens, emails and query strings cannot reach analytics URLs', () => {
  assert.equal(safeUrl('https://title-desk.com/auth/callback?code=secret#token'), 'https://title-desk.com/auth/callback');
  assert.equal(safePath('/runs/r-0123456789abcdef/person%40example.com'), '/runs/:id/:id');
  assert.equal(safeUrl('https://user:secret@example.com/'), '');
});
test('payload allowlist excludes documents, forms, person data and arbitrary text', () => {
  const e=cleanEvent({event:'checkout_started',properties:{prompt:'private deed',email:'a@b.com',password:'secret',body:{value:'private'},plan_id:'hybrid',is_test:false,$current_url:'https://title-desk.com/app?token=secret'}},{site_id:'titledesk-web',is_test:true});
  assert.equal(e.properties.plan_id,'hybrid');assert.equal(e.properties.is_test,true);
  assert.ok(!JSON.stringify(e).includes('secret'));assert.ok(!JSON.stringify(e).includes('private'));
  assert.equal(e.properties.$current_url,'https://title-desk.com/app');
});
test('checkout browser cannot invent a verified payment event',()=>{
  assert.equal(cleanEvent({event:'payment_succeeded',properties:{$revenue:1000}},{}),null);
});
test('errors retain source locations without raw messages or source snippets',()=>{
  const e=cleanEvent({event:'$exception',properties:{$exception_list:[{type:'Error',value:'customer@email.com secret',stacktrace:{frames:[{filename:'https://brandstream.my/app.js?token=secret',function:'render',lineno:12,context_line:'private prompt'}]}}]}},{});
  assert.equal(e.properties.$exception_list[0].stacktrace.frames[0].lineno,12);
  assert.ok(!JSON.stringify(e).includes('secret'));assert.ok(!JSON.stringify(e).includes('private prompt'));
});
test('private workflows and sign-in are excluded from replay',()=>{
  for(const p of ['/app','/admin/runs/1','/auth/google/callback','/editor','/projects/123','/feedback/abc','/billing','/create-image','/library','/checkout-return','/verify-email']) assert.equal(privatePage(p),true,p);
  assert.equal(privatePage('/pricing'),false);
});

test('attribution preserves campaign tags and domain only without authentication parameters',()=>{
  assert.deepEqual(attribution('https://brandstream.my/?utm_source=newsletter&utm_medium=email&token=private', 'https://example.com/customer/name?secret=private'),{utm_source:'newsletter',utm_medium:'email',$referring_domain:'example.com'});
  assert.deepEqual(attribution('https://brandstream.my/?utm_campaign=person%40example.com',''),{});
});
test('SDK ingestion retains the trusted public project token without accepting caller tokens',()=>{
  const expected='phc_public_capture_fixture';
  const e=cleanEvent({event:'$pageview',properties:{token:'private-caller-token',email:'secret@example.com'}},{site_id:'titledesk-web'},expected);
  assert.equal(e.properties.token,expected);
  assert.ok(!JSON.stringify(e).includes('private-caller-token'));
  assert.ok(!JSON.stringify(e).includes('secret@example.com'));
});

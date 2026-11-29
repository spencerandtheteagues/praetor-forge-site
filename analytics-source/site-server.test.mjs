import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentEvent,eventUuid,runEvents } from './site-server.mjs';
test('revenue comes from confirmed integer-cent Stripe ledger rows only',()=>{
  const p={id:'pay-123',provider:'stripe',amount_cents:34900,kind:'run',created_at:1234567890000,email:'private@example.com',note:'secret'};
  const e=paymentEvent(p,'titledesk-web','title-desk.com');
  assert.equal(e.properties.$revenue,349);assert.equal(e.properties.revenue_category,'one_time');
  assert.ok(!JSON.stringify(e).includes('private'));assert.ok(!JSON.stringify(e).includes('secret'));
  assert.equal(paymentEvent({...p,provider:'simulated'},'a','b'),null);
  assert.equal(paymentEvent({...p,amount_cents:0},'a','b'),null);
  assert.equal(paymentEvent({...p,amount_cents:1.5},'a','b'),null);
});
test('refunds are negative, subscriptions separate, replay IDs stable and cross-product isolated',()=>{
  const p={id:'pay-123',provider:'stripe',amount_cents:-500,kind:'refund',created_at:1234567890000};
  const e=paymentEvent(p,'titledesk-web','title-desk.com');
  assert.equal(e.event,'payment_refunded');assert.equal(e.properties.$revenue,-5);
  assert.equal(e.uuid,paymentEvent(p,'titledesk-web','title-desk.com').uuid);
  assert.notEqual(e.uuid,paymentEvent(p,'ailandman','ailandman.io').uuid);
  assert.equal(paymentEvent({...p,amount_cents:19900,kind:'plan'},'a','b').properties.revenue_category,'subscription');
  assert.match(eventUuid('test'),/^[\da-f]{8}-[\da-f]{4}-5[\da-f]{3}-a[\da-f]{3}-[\da-f]{12}$/);
});

test('held workbooks are not delivered runs and operational payloads exclude customer content',()=>{
  const run={id:'r-123',status:'finished',started_at:1000,finished_at:2000,workbook_released_at:null,workbook_hold:'review',run_type:'hybrid',email:'private@example.com',result:'private deed'};
  assert.deepEqual(runEvents(run,'a','a.test').map(e=>e.event),['run_started']);
  const delivered=runEvents({...run,workbook_hold:null,workbook_released_at:3000},'a','a.test',true);
  assert.equal(delivered[1].event,'run_completed');assert.equal(delivered[1].properties.duration_ms,2000);assert.equal(delivered[1].properties.is_internal,true);
  assert.ok(!JSON.stringify(delivered).includes('private'));
});

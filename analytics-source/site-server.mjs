import { CREDIT_CAPTURE_DEADLINE } from './privacy.mjs';
import { PostHog } from 'posthog-node';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';

export function eventUuid(value) {
  const h=createHash('sha256').update(value).digest('hex');
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
export function paymentEvent(payment,siteId,domain) {
  if(payment.provider!=='stripe' || /^(?:cs|sk)_test_/.test(payment.provider_ref || '') || /^(?:cs|sk)_test_/.test(payment.order_ref || '') || !Number.isSafeInteger(payment.amount_cents) || !payment.amount_cents) return null;
  const refund=payment.amount_cents<0;
  return {
    distinctId:`${siteId}:payment:${payment.id}`,
    event:refund?'payment_refunded':'payment_succeeded',
    uuid:eventUuid(`${siteId}:payment:${payment.id}`),timestamp:new Date(payment.created_at),
    properties:{site_id:siteId,site_domain:domain,environment:'production',analytics_version:'2026-11-29.1',event_source:'server',is_test:false,is_internal:false,
      payment_id:payment.id,amount_cents:payment.amount_cents,$revenue:payment.amount_cents/100,currency:'USD',
      revenue_category:refund?'refund':['plan','plan_renewal'].includes(payment.kind)?'subscription':payment.kind==='document_copies'?'document_copies':'one_time',
      data_source:'confirmed_payment_ledger',$process_person_profile:false,$geoip_disable:true},
  };
}

export function runEvents(run,siteId,domain,internal=false) {
  const states=[];
  if(run.started_at) states.push(['run_started',run.started_at]);
  // Finishing research while a workbook is held is not customer delivery.
  if(run.status==='finished' && !run.workbook_hold && run.workbook_released_at) states.push(['run_completed',run.workbook_released_at]);
  if(run.status==='failed' && run.finished_at) states.push(['run_failed',run.finished_at]);
  return states.map(([event,at])=>({event,distinctId:`${siteId}:run:${run.id}`,uuid:eventUuid(`${siteId}:${run.id}:${event}`),timestamp:new Date(at),
    properties:{site_id:siteId,site_domain:domain,environment:'production',analytics_version:'2026-11-29.1',event_source:'server',is_test:false,is_internal:internal,
      run_id:run.id,run_type:run.run_type,status:run.status,...(event!=='run_started'&&run.started_at?{duration_ms:Math.max(0,at-run.started_at)}:{}),data_source:'production_run_ledger',$process_person_profile:false,$geoip_disable:true}}));
}

export function createSiteAnalytics(options) {
  try { return initializeAnalytics(options); }
  catch { console.warn('[analytics] Optional analytics unavailable; site service continues.'); return {publicConfig:()=>({}),capture:()=>{},sweep:async()=>{},close:async()=>{}}; }
}
function initializeAnalytics({config,db}) {
  const noop={publicConfig:()=>({}),capture:()=>{},sweep:async()=>{},close:async()=>{}};
  if(Date.now()>=CREDIT_CAPTURE_DEADLINE || !config.production || !config.posthogToken || config.posthogHost!=='https://us.i.posthog.com') return noop;
  const domain=new URL(config.baseUrl).hostname;
  if(!['title-desk.com','artificiallandman.io','ailandman.io'].includes(domain)) return noop;
  const siteId=domain==='title-desk.com'?'titledesk-web':domain==='artificiallandman.io'?'artificiallandman':'ailandman';
  const client=new PostHog(config.posthogToken,{host:config.posthogHost,disableGeoip:true,privacyMode:true,
    flushAt:10,flushInterval:5000,maxQueueSize:200,requestTimeout:3000,captureMaxRetries:1,enableExceptionAutocapture:false});
  client.on('error',()=>console.warn('[analytics] Event delivery failed; financial export will retry.'));
  let store=null,timer=null,busy=false,closed=false;
  const ready=config.production && config.payments==='stripe' && /^(?:sk|rk)_live_/.test(config.stripeKey || '');
  if(ready) {
    const file=join(config.dataDir,'analytics-exports.sqlite');store=new DatabaseSync(file);chmodSync(file,0o600);
    store.exec('CREATE TABLE IF NOT EXISTS exports (event_key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL)');
  }
  async function sweep() {
    if(Date.now()>=CREDIT_CAPTURE_DEADLINE || !store || busy || closed) return;
    busy=true;
    try {
      // The application's signed-payment ledger is authoritative. No click or success URL is treated as payment.
      const payments=db.all("SELECT pay.id,pay.kind,pay.amount_cents,pay.provider,pay.provider_ref,pay.created_at,o.provider_ref AS order_ref,u.email FROM payments pay LEFT JOIN orders o ON o.id=pay.order_id LEFT JOIN users u ON u.id=pay.user_id WHERE pay.provider='stripe' ORDER BY pay.created_at,pay.id");
      let emitted=0;
      for(const row of payments) {
        if(closed || emitted>=50) break;
        const key=`payment:${row.id}`;
        if(store.prepare('SELECT 1 FROM exports WHERE event_key=?').get(key)) continue;
        const event=paymentEvent(row,siteId,domain);if(!event) continue;
        event.properties.is_internal=config.adminEmails.has(row.email);
        await client.captureImmediate(event);
        store.prepare('INSERT OR IGNORE INTO exports VALUES (?,?)').run(key,Date.now());emitted++;
      }
      const completed=db.all("SELECT r.id,r.status,r.started_at,r.finished_at,r.workbook_hold,r.workbook_released_at,p.run_type,u.email FROM runs r JOIN projects p ON p.id=r.project_id JOIN users u ON u.id=r.user_id WHERE r.started_at IS NOT NULL OR r.finished_at IS NOT NULL ORDER BY r.created_at,r.id");
      for(const row of completed) {
        if(closed || emitted>=100) break;
        for(const event of runEvents(row,siteId,domain,config.adminEmails.has(row.email))) {
          const key=`run:${row.id}:${event.event}`;
          if(store.prepare('SELECT 1 FROM exports WHERE event_key=?').get(key)) continue;
          await client.captureImmediate(event);
          store.prepare('INSERT OR IGNORE INTO exports VALUES (?,?)').run(key,Date.now());emitted++;
        }
      }
    } catch { console.warn('[analytics] Financial export paused; unchanged source records will be retried.'); }
    finally { busy=false; }
  }
  if(store) { timer=setInterval(sweep,30000);timer.unref();setTimeout(sweep,5000).unref(); }
  function capture(name,ctx,properties={}) {
    if(Date.now()>=CREDIT_CAPTURE_DEADLINE || closed || !ctx?.session?.user || !/(?:^|;\s*)hl_analytics_consent=allow(?:;|$)/.test(ctx.req.headers.cookie || '') || ctx.req.headers['sec-gpc']==='1' || ctx.req.headers.dnt==='1') return;
    const user=ctx.session.user;
    const allowed={};for(const key of ['run_type','plan_id','status','reason','duration_ms'])if(['string','number','boolean'].includes(typeof properties[key]))allowed[key]=properties[key];
    try {client.capture({distinctId:`${siteId}:${user.id}`,event:name,properties:{...allowed,site_id:siteId,site_domain:domain,environment:config.production?'production':'development',analytics_version:'2026-11-29.1',event_source:'server',is_internal:Boolean(user.isAdmin),is_test:!config.production,$geoip_disable:true}});}catch{}
  }
  return {
    publicConfig(session,host=domain) {
      const user=session?.user;
      if(Date.now()>=CREDIT_CAPTURE_DEADLINE) return {};
      return {token:config.posthogToken,host:config.posthogHost,environment:config.production?'production':'development',identity_known:true,
        ...(host===domain && user?{identity:`${siteId}:${user.id}`,is_internal:Boolean(user.isAdmin)}:{identity:null})};
    },capture,sweep,
    async close() {closed=true;if(timer)clearInterval(timer);try{await client.shutdown(3500);}catch{};if(!busy)store?.close();},
  };
}

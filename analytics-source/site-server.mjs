import { CREDIT_CAPTURE_DEADLINE, VERSION, SITES } from './privacy.mjs';
import { PostHog } from 'posthog-node';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';

export function eventUuid(value) {
  const h=createHash('sha256').update(value).digest('hex');
  return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value);
function ledgerIdentity(row, siteId, fallback) {
  return validId(row.user_id) ? `${siteId}:${row.user_id}` : `${siteId}:${fallback}:${row.id}`;
}
export function ledgerProperties(row) {
  const props = {};
  if (validId(row.run_id)) props.run_id = row.run_id;
  if (['upload', 'hybrid', 'full'].includes(row.run_type)) props.run_type = row.run_type;
  // Order metadata and billed price keys are historical evidence. Do not infer a
  // past plan from the customer's current subscription or parse payment notes.
  try {
    const meta = JSON.parse(row.order_meta || '{}');
    const lines = JSON.parse(row.billing_lines || '[]');
    const billedPlan = lines.map(line => /(?:^|_)extra_(solo|pro|enterprise)(?:_|$)/.exec(line.key)?.[1]).find(Boolean);
    const plan = meta.plan || billedPlan;
    if (['solo', 'pro', 'enterprise'].includes(plan)) props.plan_id = plan;
    else if (['free', 'credit'].includes(row.order_kind)) props.plan_id = row.order_kind;
    else if (row.order_kind === 'card' && lines.some(line => /(?:^|_)run_(upload|hybrid|full)(?:_|$)/.test(line.key))) props.plan_id = 'pay_per_run';
  } catch { /* Optional metadata must not stop the ledger exporter. */ }
  return props;
}
export function ledgerPayments(db) {
  return db.all("SELECT pay.id,pay.user_id,pay.kind,pay.amount_cents,pay.provider,pay.provider_ref,pay.created_at,o.provider_ref AS order_ref,o.kind AS order_kind,o.meta AS order_meta,o.billing_lines,r.id AS run_id,p.run_type,u.email FROM payments pay LEFT JOIN orders o ON o.id=pay.order_id LEFT JOIN runs r ON r.id=COALESCE((SELECT id FROM runs WHERE order_id=o.id LIMIT 1),(SELECT run_id FROM document_holds WHERE capture_ref=pay.provider_ref LIMIT 1),(SELECT run_id FROM document_purchases WHERE payment_ref=pay.provider_ref LIMIT 1),(SELECT run_id FROM document_budgets WHERE capture_ref=pay.provider_ref LIMIT 1)) LEFT JOIN projects p ON p.id=COALESCE(o.project_id,r.project_id) LEFT JOIN users u ON u.id=pay.user_id WHERE pay.provider='stripe' ORDER BY pay.created_at,pay.id");
}
export function ledgerRuns(db) {
  return db.all("SELECT r.id,r.user_id,r.created_at,r.status,r.started_at,r.finished_at,r.workbook_hold,r.workbook_released_at,p.run_type,o.kind AS order_kind,o.meta AS order_meta,o.billing_lines,u.email FROM runs r JOIN projects p ON p.id=r.project_id JOIN users u ON u.id=r.user_id LEFT JOIN orders o ON o.id=r.order_id WHERE r.started_at IS NOT NULL OR r.finished_at IS NOT NULL ORDER BY r.created_at,r.id");
}
export function paymentEvent(payment,siteId,domain) {
  if(payment.provider!=='stripe' || /^(?:cs|sk)_test_/.test(payment.provider_ref || '') || /^(?:cs|sk)_test_/.test(payment.order_ref || '') || !Number.isSafeInteger(payment.amount_cents) || !payment.amount_cents) return null;
  const refund=payment.amount_cents<0;
  return {
    distinctId:ledgerIdentity(payment,siteId,'payment'),
    event:refund?'payment_refunded':'payment_succeeded',
    uuid:eventUuid(`${siteId}:payment:${payment.id}`),timestamp:new Date(payment.created_at),
    properties:{site_id:siteId,site_domain:domain,product:SITES[domain]?.name || siteId,environment:'production',analytics_version:VERSION,event_source:'server',is_test:false,is_internal:false,
      ...ledgerProperties(payment),payment_id:payment.id,amount_cents:payment.amount_cents,$revenue:payment.amount_cents/100,currency:'USD',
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
  return states.map(([event,at])=>({event,distinctId:ledgerIdentity(run,siteId,'run'),uuid:eventUuid(`${siteId}:${run.id}:${event}`),timestamp:new Date(at),
    properties:{site_id:siteId,site_domain:domain,product:SITES[domain]?.name || siteId,environment:'production',analytics_version:VERSION,event_source:'server',is_test:false,is_internal:internal,
      ...ledgerProperties(run),run_id:run.id,run_type:run.run_type,status:run.status,...(event!=='run_started'&&run.started_at?{duration_ms:Math.max(0,at-run.started_at)}:{}),data_source:'production_run_ledger',$process_person_profile:false,$geoip_disable:true}}));
}

export function createSiteAnalytics(options) {
  try { return initializeAnalytics(options); }
  catch { console.warn('[analytics] Optional analytics unavailable; site service continues.'); return {publicConfig:()=>({}),capture:()=>{},sweep:async()=>{},close:async()=>{}}; }
}
function initializeAnalytics({config,db,clientFactory=(token,options)=>new PostHog(token,options)}) {
  const noop={publicConfig:()=>({}),capture:()=>{},sweep:async()=>{},close:async()=>{}};
  if(Date.now()>=CREDIT_CAPTURE_DEADLINE || !config.production || !config.posthogToken || config.posthogHost!=='https://us.i.posthog.com') return noop;
  const domain=new URL(config.baseUrl).hostname;
  if(!['title-desk.com','artificiallandman.io','ailandman.io'].includes(domain)) return noop;
  const siteId=domain==='title-desk.com'?'titledesk-web':domain==='artificiallandman.io'?'artificiallandman':'ailandman';
  const client=clientFactory(config.posthogToken,{host:config.posthogHost,disableGeoip:true,privacyMode:true,
    flushAt:10,flushInterval:5000,maxQueueSize:200,requestTimeout:3000,captureMaxRetries:1,enableExceptionAutocapture:false});
  client.on('error',()=>console.warn('[analytics] Event delivery failed; financial export will retry.'));
  let store=null,timer=null,busy=false,closed=false;
  const ready=config.production && config.payments==='stripe' && /^(?:sk|rk)_live_/.test(config.stripeKey || '');
  if(ready) {
    const file=join(config.dataDir,'analytics-exports.sqlite');store=new DatabaseSync(file);chmodSync(file,0o600);
    store.exec('CREATE TABLE IF NOT EXISTS exports (event_key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL)');
    store.exec('CREATE TABLE IF NOT EXISTS run_context (run_id TEXT PRIMARY KEY, plan_id TEXT NOT NULL)');
    store.exec('CREATE TABLE IF NOT EXISTS traffic_context (user_id TEXT NOT NULL, observed_at INTEGER NOT NULL, is_test INTEGER NOT NULL, is_internal INTEGER NOT NULL, PRIMARY KEY(user_id,observed_at))');
  }
  function rememberRun(runId, planId) {
    if (Date.now()>=CREDIT_CAPTURE_DEADLINE || closed || !store || !validId(runId) || !['solo','pro','enterprise','free','credit','pay_per_run'].includes(planId)) return;
    try { store.prepare('INSERT OR IGNORE INTO run_context VALUES (?,?)').run(runId,planId); } catch { /* Optional analytics never blocks a run. */ }
  }
  function planFor(runId) {
    const row = runId && store?.prepare('SELECT plan_id FROM run_context WHERE run_id=?').get(runId);
    return row ? { plan_id:row.plan_id } : {};
  }
  function trafficFor(row) {
    const labels=store?.prepare('SELECT is_test,is_internal FROM traffic_context WHERE user_id=? AND observed_at<=? ORDER BY observed_at DESC LIMIT 1').get(row.user_id,row.created_at);
    return { is_internal:config.adminEmails.has(row.email) || Boolean(labels?.is_internal), is_test:Boolean(labels?.is_test) };
  }
  async function sweep() {
    if(Date.now()>=CREDIT_CAPTURE_DEADLINE || !store || busy || closed) return;
    busy=true;
    try {
      // The application's signed-payment ledger is authoritative. No click or success URL is treated as payment.
      const payments=ledgerPayments(db);
      let emitted=0;
      for(const row of payments) {
        if(closed || emitted>=50) break;
        const key=`payment:${row.id}`;
        if(store.prepare('SELECT 1 FROM exports WHERE event_key=?').get(key)) continue;
        const event=paymentEvent(row,siteId,domain);if(!event) continue;
        Object.assign(event.properties, trafficFor(row), planFor(row.run_id));
        await client.captureImmediate(event);
        store.prepare('INSERT OR IGNORE INTO exports VALUES (?,?)').run(key,Date.now());emitted++;
      }
      const completed=ledgerRuns(db);
      for(const row of completed) {
        if(closed || emitted>=100) break;
        for(const event of runEvents(row,siteId,domain,config.adminEmails.has(row.email))) {
          const key=`run:${row.id}:${event.event}`;
          if(store.prepare('SELECT 1 FROM exports WHERE event_key=?').get(key)) continue;
          Object.assign(event.properties, trafficFor(row), planFor(row.id));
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
    if(siteId==='titledesk-web' && /^(?:payment_succeeded|run_started|run_completed|run_failed|checkout_started)$/.test(name)) return;
    const user=ctx.session.user;
    const allowed={};for(const key of ['run_type','plan_id','status','reason','duration_ms'])if(['string','number','boolean'].includes(typeof properties[key]))allowed[key]=properties[key];
    try {client.capture({distinctId:`${siteId}:${user.id}`,event:name,properties:{...allowed,site_id:siteId,site_domain:domain,product:SITES[domain].name,environment:config.production?'production':'development',analytics_version:VERSION,event_source:'server',is_internal:Boolean(user.isAdmin),is_test:!config.production,$geoip_disable:true}});}catch{}
  }
  return {
    publicConfig(session,host=domain,headers={}) {
      const user=session?.user;
      if(Date.now()>=CREDIT_CAPTURE_DEADLINE) return {};
      // Optional analytics state lives only in the separate delivery database.
      // A test walkthrough cannot relabel older payments/runs retroactively.
      if(store && host===domain && user && /(?:^|;\s*)hl_analytics_consent=allow(?:;|$)/.test(headers.cookie || '') && headers['sec-gpc']!=='1' && headers.dnt!=='1') {
        try { store.prepare('INSERT OR REPLACE INTO traffic_context VALUES (?,?,?,?)').run(user.id,Date.now(),headers['x-harness-analytics-test']==='true'?1:0,headers['x-harness-analytics-internal']==='true'?1:0); } catch { /* analytics is optional */ }
      }
      return {token:config.posthogToken,host:config.posthogHost,environment:config.production?'production':'development',identity_known:true,
        ...(host===domain && user?{identity:`${siteId}:${user.id}`,is_internal:Boolean(user.isAdmin)}:{identity:null})};
    },capture,sweep,rememberRun,
    async close() {closed=true;if(timer)clearInterval(timer);try{await client.shutdown(3500);}catch{};if(!busy)store?.close();},
  };
}

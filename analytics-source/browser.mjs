import posthog from 'posthog-js';
import { VERSION, SITES, CUSTOM_EVENTS, replayPage, replayAttribute, replayRequest, safePath, cleanEvent, attribution, CREDIT_CAPTURE_DEADLINE } from './privacy.mjs';

if (!window.HarnessAnalytics) {
  const host = location.hostname.replace(/^www\./,'');
  const site = SITES[host];
  const script = document.currentScript;
  const scriptUrl = new URL(script?.src || '/analytics.js',location.origin);
  const configUrl = script?.dataset.config || new URL('analytics-config.json',scriptUrl).pathname;
  const controls = { initialized:false, consent:false, config:null, identity:null, identityKnown:false, internalOverride:false, internalAccount:false, test:false, replay:false };
  let testId = '';
  try {
    testId=new URL(location.href).searchParams.get('hl_analytics_test') || '';
    if(testId) sessionStorage.setItem('hl_analytics_test',testId.slice(0,80));
    testId=sessionStorage.getItem('hl_analytics_test') || '';
    controls.internalOverride=localStorage.getItem('hl_analytics_internal')==='true';
  } catch { /* denied storage does not affect the site */ }
  controls.test=Boolean(testId || navigator.webdriver);
  const internal=()=>controls.internalOverride || controls.internalAccount;
  const campaign=attribution(location.href,document.referrer);
  const privacySignal=()=>navigator.globalPrivacyControl===true || navigator.doNotTrack==='1';
  const cookieChoice=()=>document.cookie.split('; ').find(v=>v.startsWith('hl_analytics_consent='))?.split('=')[1] || '';
  const context=()=>({site_id:site?.id,site_domain:host,product:site?.name,environment:controls.config?.environment || 'production',analytics_version:VERSION,is_internal:internal(),is_test:controls.test,traffic_type:controls.test?'verification':internal()?'internal':'external',event_source:'browser',...campaign});
  const enabled=()=>controls.initialized && controls.consent && !privacySignal() && Date.now()<CREDIT_CAPTURE_DEADLINE;
  const capture=(event,properties={})=>{ if(enabled() && CUSTOM_EVENTS.has(event)) { try { posthog.capture(event,properties); } catch { /* analytics cannot interrupt customer work */ } } };
  const applyIdentity=()=>{
    if(!enabled()) return;
    try {
      if(controls.identity) posthog.identify(controls.identity);
      else if(controls.identityKnown && posthog.get_property('$user_id')) { posthog.reset();posthog.opt_in_capturing({captureEventName:false}); }
      posthog.register(context());
    } catch { /* analytics cannot interrupt authentication */ }
  };
  const allowedReplay=()=>enabled() && controls.identityKnown && replayPage(host,location.pathname,controls.identity);
  const updateReplay=()=>{
    document.body?.classList.toggle('hl-analytics-private', !allowedReplay());
    if(!controls.initialized) return;
    try {
      if(allowedReplay() && !controls.replay) { posthog.startSessionRecording(); controls.replay=true; }
      else if(!allowedReplay() && controls.replay) { posthog.stopSessionRecording(); controls.replay=false; }
    } catch { /* optional recorder must not affect navigation */ }
  };
  const api={
    version:VERSION,
    identify(id,properties={}) {
      if(typeof id!=='string' || !/^[a-z0-9-]+:[A-Za-z0-9:_-]{1,120}$/.test(id)) return;
      controls.identity=id;controls.identityKnown=true;controls.internalAccount=properties.is_internal===true;
      applyIdentity();updateReplay();
    },
    reset() { controls.identity=null;controls.identityKnown=true;controls.internalAccount=false; if(enabled()) { try { posthog.reset();posthog.opt_in_capturing({captureEventName:false});posthog.register(context()); } catch {} } updateReplay(); },
    capture,
    choices:()=>showChoices(),
    state:()=>({site_id:site?.id,initialized:controls.initialized,consent:controls.consent,identity:controls.identity,auth_notice:controls.config?.auth_notice,is_internal:internal(),is_test:controls.test,replay:controls.replay,version:VERSION}),
  };
  window.HarnessAnalytics=api;
  window.dispatchEvent(new Event('harness:analytics-ready'));

  const started=()=>window.dispatchEvent(new Event('harness:analytics-started'));
  function start() {
    if(Date.now()>=CREDIT_CAPTURE_DEADLINE || !site || !controls.config?.token || !controls.config?.host || !controls.consent || privacySignal()) return;
    if(controls.initialized) { posthog.opt_in_capturing({captureEventName:false});applyIdentity();updateReplay();started();return; }
    try {
      posthog.init(controls.config.token,{
        api_host:controls.config.host,
        defaults:'2026-08-30',
        person_profiles:'identified_only',
        capture_pageview:'history_change',capture_pageleave:true,
        autocapture:false,mask_all_text:true,mask_all_element_attributes:true,
        capture_exceptions:{capture_unhandled_errors:true,capture_unhandled_rejections:true,capture_console_errors:false},
        capture_performance:{web_vitals:true,network_timing:false},
        capture_heatmaps:false, capture_dead_clicks:false,
        disable_session_recording:true,enable_recording_console_log:false,
        session_recording:{maskAllInputs:true,maskTextSelector:'*',blockSelector:'body.hl-analytics-private, .ph-no-capture, input, textarea, select, [contenteditable], iframe, canvas, img, video, audio, .monaco-editor, .xterm',recordCrossOriginIframes:false,recordCanvas:false,collectFonts:false,recordHeaders:false,recordBody:false,captureJsonLd:false,maskAttributeFn:replayAttribute,maskCapturedNetworkRequestFn:replayRequest},
        persistence:'localStorage+cookie',cross_subdomain_cookie:false,secure_cookie:true,
        respect_dnt:true,disable_surveys:true,disable_external_dependency_loading:false,
        save_referrer:true,save_campaign_params:true,
        tracing_headers:[location.hostname],
        before_send:event=>{
          if(!controls.consent || privacySignal() || Date.now()>=CREDIT_CAPTURE_DEADLINE) return null;
          if(event.event==='$snapshot' && !allowedReplay()) return null;
          return cleanEvent(event,context(),controls.config.token);
        },
        loaded:()=>{
          controls.initialized=true;posthog.opt_in_capturing({captureEventName:false});applyIdentity();updateReplay();
          if(testId) capture('analytics_verification',{verification_id:testId});
          started();
        },
      });
      controls.initialized=true;
      applyIdentity();updateReplay();started();
    } catch { console.warn('Optional site analytics could not initialize.'); }
  }
  function saveChoice(allow) {
    controls.consent=allow && !privacySignal();
    document.cookie=`hl_analytics_consent=${controls.consent?'allow':'deny'}; Path=/; Max-Age=15552000; SameSite=Lax; Secure`;
    if(controls.consent) {
      start();
      // Refresh optional test/internal labels when consent follows the first config load.
      if(controls.config) fetch(configUrl,{credentials:'same-origin',cache:'no-store',headers:{'X-Harness-Analytics-Test':String(controls.test),'X-Harness-Analytics-Internal':String(controls.internalOverride)}}).catch(()=>{});
    }
    else if(controls.initialized) { try { posthog.stopSessionRecording();posthog.opt_out_capturing({clear_persistence:true});controls.replay=false; } catch {} }
    document.getElementById('hl-analytics-choice')?.remove();
  }
  function showChoices() {
    if(!site || document.getElementById('hl-analytics-choice')) return;
    const box=document.createElement('section');box.id='hl-analytics-choice';box.className='hl-analytics-choice ph-no-capture';box.setAttribute('role','region');box.setAttribute('aria-label','Optional analytics');
    const p=document.createElement('p');p.textContent=privacySignal()?'Your browser privacy preference is being respected. Optional analytics is off.':`Help us improve this site with optional usage analytics and masked recordings of public pages${site.id==='titledesk-web'?' and hosted run setup and checkout pages':''}. Your choice does not affect access.`;
    const link=document.createElement('a');link.href=site.privacy;link.textContent='Privacy details';
    const actions=document.createElement('div');actions.className='hl-analytics-actions';
    for(const [label,allow] of [['Essential only',false],['Allow analytics',true]]) {
      if(allow && privacySignal()) continue;
      const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>saveChoice(allow));actions.append(b);
    }
    box.append(p,link,actions);document.body.append(box);
  }
  function mount() {
    if(!site) return;
    const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('analytics.css',scriptUrl).href;document.head.append(style);
    const choices=document.createElement('button');choices.type='button';choices.className='hl-analytics-settings ph-no-capture';choices.textContent='Analytics choices';choices.addEventListener('click',showChoices);document.body.append(choices);
    document.addEventListener('click',e=>{
      const a=e.target.closest?.('a[href]');if(!a || a.closest('.ph-no-capture') || (site.id==='titledesk-web' && a.hasAttribute('data-analytics-checkout'))) return;
      let to;try{to=new URL(a.href,location.href);}catch{return;}
      if(!['https:','http:'].includes(to.protocol)) {if(to.protocol==='mailto:')capture('contact_started',{source_path:safePath(location.pathname)});return;}
      const properties={source_path:safePath(location.pathname),destination_host:to.hostname,destination_path:safePath(to.pathname)};
      const other=SITES[to.hostname.replace(/^www\./,'')];
      if(other && to.hostname!==location.hostname) capture('product_opened',{...properties,product_id:other.id});
      else if(/\.(?:dmg|exe|msi|AppImage|deb|zip)$/i.test(to.pathname) || a.hasAttribute('download')) capture('download_clicked',properties);
      else if(/pricing|plans-pricing/.test(to.pathname)) { if(site.id!=='titledesk-web') capture('pricing_opened',properties); }
      else if(to.hostname==='checkout.stripe.com' || /checkout|subscribe/.test(to.pathname)) { if(site.id!=='titledesk-web') capture('checkout_started',properties); }
      else capture('link_clicked',properties);
    },{capture:true});
    // Block the recorder before a framework changes route content, then reconsider after the transition.
    for(const method of ['pushState','replaceState']) {
      const original=history[method];history[method]=function(...args){
        if(args[2]) {try{const u=new URL(args[2],location.href);if(!replayPage(host,u.pathname,controls.identity)){document.body.classList.add('hl-analytics-private');if(controls.replay){posthog.stopSessionRecording();controls.replay=false;}}}catch{}}
        const result=original.apply(this,args);queueMicrotask(updateReplay);return result;
      };
    }
    addEventListener('popstate',updateReplay);addEventListener('hashchange',updateReplay);
    controls.consent=cookieChoice()==='allow' && !privacySignal();
    if(!cookieChoice()) showChoices();
    fetch(configUrl,{credentials:'same-origin',cache:'no-store',headers:controls.consent?{'X-Harness-Analytics-Test':String(controls.test),'X-Harness-Analytics-Internal':String(controls.internalOverride)}:{}}).then(r=>r.ok?r.json():null).then(config=>{
      if(!config) return;
      const u=new URL(config.host);if(u.protocol!=='https:')return;
      controls.config=config;
      controls.identityKnown=controls.identityKnown || Boolean(config.identity_known);
      if(config.identity) api.identify(config.identity,{is_internal:config.is_internal});
      start();
    }).catch(()=>console.warn('Optional site analytics configuration is unavailable.'));
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
}

export const CREDIT_CAPTURE_DEADLINE = Date.parse('2027-11-26T00:00:00Z');
export const VERSION = '2026-11-29.2';
export const SITES = Object.freeze({
  'theharnesslab.com': { id: 'harness-lab', name: 'Harness Lab', privacy: '/legal/privacy/' },
  'theharnesslab.dev': { id: 'harness-engineering', name: 'Harness Lab Engineering', privacy: 'https://theharnesslab.com/legal/privacy/' },
  'title-desk.com': { id: 'titledesk-web', name: 'Title-Desk', privacy: '/legal/privacy' },
  'desktop.title-desk.com': { id: 'titledesk-desktop', name: 'Title-Desk Agent', privacy: '/privacy/' },
  'artificiallandman.io': { id: 'artificiallandman', name: 'Artificial Landman', privacy: '/legal/privacy' },
  'ailandman.io': { id: 'ailandman', name: 'AI Landman', privacy: '/legal/privacy' },
  'brandstream.my': { id: 'brandstreams', name: 'BrandStream', privacy: '/privacy-policy' },
  'apex-build.dev': { id: 'apex-build', name: 'APEX Build', privacy: '/privacy' },
});

export const CUSTOM_EVENTS = new Set([
  'link_clicked', 'product_opened', 'pricing_opened', 'checkout_started', 'download_clicked',
  'contact_started', 'contact_submitted', 'account_registered', 'account_logged_in', 'email_verified',
  'upload_started', 'upload_completed', 'upload_failed',
  'build_started', 'build_completed', 'build_failed', 'run_started', 'run_completed', 'run_failed',
  'campaign_created', 'campaign_published', 'generation_started', 'generation_completed', 'generation_failed',
  'analytics_verification', 'analytics_consent_changed',
]);
const SAFE = new Set([
  'site_id', 'site_domain', 'product', 'environment', 'analytics_version', 'is_internal', 'is_test', 'traffic_type',
  'event_source', 'consent', 'source_path', 'destination_path', 'destination_host', 'product_id', 'plan_id',
  'run_type', 'status', 'reason', 'provider', 'model', 'build_id', 'campaign_id', 'duration_ms', 'verification_id', 'revenue_category',
  'run_id', 'file_count', 'page_count', 'amount_cents',
  'distinct_id', '$anon_distinct_id', '$browser', '$browser_version', '$os', '$os_version', '$device_type', '$device_id', '$is_identified',
  '$screen_height', '$screen_width', '$viewport_height', '$viewport_width', '$session_id', '$window_id',
  '$lib', '$lib_version', '$insert_id', '$time', '$timezone', '$timezone_offset', '$process_person_profile',
  '$pageview_id', '$prev_pageview_id', '$prev_pageview_duration', '$session_entry_referring_domain',
  '$referring_domain', '$host', '$event_type', '$ce_version', '$geoip_disable', '$sent_at', '$sdk_debug_retry_queue_size',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
]);
const URL_KEYS = new Set(['$current_url', '$referrer', '$initial_current_url', '$initial_referrer', '$session_entry_url', '$prev_pageview_pathname', '$pathname']);
const PRIVATE_PATH = /^\/(?:app|admin|auth|account|dashboard|editor|projects?|runs?|builds?|workspace|settings|billing|sign-in|login|register|signup|reset|verify|thanks|feedback|manage|create[^/]*|grok-imagine|ai-brainstorm|calendar|approval|analytics|library|campaigns|platforms|referrals|help|trial-expired|trial-selection|verify-email|forgot-password|reset-password|checkout[^/]*|ide|spending|import|preview|terminal|files|builder)(?:\/|$)/i;
export function privatePage(pathname) { return PRIVATE_PATH.test(pathname); }

// This is an exact route exception for the hosted Title-Desk funnel. The shared
// private-path classifier still redacts identifiers and protects every other site.
export function replayPage(host, pathname, identity = null) {
  const publicPage = /^\/(?:$|pricing\/?$|about\/?$|legal(?:\/|$)|privacy(?:\/|$|-policy\/?$)|terms(?:\/|$|-of-service\/?$))/.test(pathname);
  if (host !== 'title-desk.com') return !identity && publicPage && !privatePage(pathname);
  return publicPage || /^\/(?:app\/?|app\/(?:new|plan|upload|checkout)\/?|(?:upload|checkout)\/?|app\/projects\/[A-Za-z0-9_-]+\/(?:documents|start|order)|app\/runs\/[A-Za-z0-9_-]+\/(?:agreement|document-budget))$/.test(pathname);
}

// Text masking alone does not mask data-* attributes, link tokens or titles.
// Keep only static layout attributes; block customer document panels separately.
export function replayAttribute(name, value) {
  if (['class', 'width', 'height', 'role', 'type', 'rel'].includes(name)) return value;
  return '[redacted]';
}
export function replayRequest(request) {
  return { name: safeUrl(request.name), entryType: request.entryType,
    startTime: request.startTime, duration: request.duration, endTime: request.endTime,
    timeOrigin: request.timeOrigin, timestamp: request.timestamp, isInitial: request.isInitial };
}

export function safePath(pathname) {
  const privateRoute=privatePage(String(pathname));
  const routeWords=new Set(['app','admin','auth','account','dashboard','editor','project','projects','run','runs','build','builds','workspace','settings','billing','sign-in','login','register','signup','reset','verify','thanks','feedback','manage','google','callback','new','edit','upload','download','history','profile','success','cancel','checkout']);
  return String(pathname || '/').split('/').map((part,index) => {
    let p; try { p = decodeURIComponent(part); } catch { return ':redacted'; }
    if(privateRoute && index>1 && p && !routeWords.has(p)) return ':id';
    if (p.includes('@') || /(?:^|[?&])(?:token|secret|code|key)=/i.test(p) || /^(?:r|p|u|ord|cs|pi|sub|ch)_[\w-]+$/.test(p) || /^[a-z]-[\da-f]{10,}$/i.test(p) || /^[\da-f-]{20,}$/i.test(p) || /^\d{3,}$/.test(p)) return ':id';
    return p.replace(/[^a-zA-Z0-9._~-]/g, '_').slice(0,80);
  }).join('/').slice(0,400);
}

export function safeUrl(value, origin = 'https://redacted.invalid') {
  try {
    const u = new URL(String(value), origin);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return '';
    return u.origin + safePath(u.pathname);
  } catch { return ''; }
}

export function safeLabel(value) {
  const s = String(value ?? '');
  if (/[@\n\r]|(?:bearer|password|secret|token|api.key)[=: ]|(?:sk|phx|phs)_[A-Za-z0-9]/i.test(s)) return '[redacted]';
  return s.replace(/[^a-zA-Z0-9 ._:/-]/g, '_').slice(0,120);
}

export function cleanEvent(event, context, projectToken) {
  if (!event || (event.event[0] !== '$' && !CUSTOM_EVENTS.has(event.event))) return null;
  if (context.site_id === 'titledesk-web' && /^run_(?:started|completed|failed)$/.test(event.event)) return null;
  // Replay uses its own browser-side privacy controls; never alter replay snapshots here.
  if (event.event === '$snapshot') { event.properties = { ...event.properties, ...context }; return event; }
  const props = {};
  for (const [key, value] of Object.entries(event.properties || {})) {
    if (['file_count', 'page_count', 'amount_cents'].includes(key) && (!Number.isSafeInteger(value) || value < 0)) continue;
    if (event.event.startsWith('upload_') && key === 'reason' && !['type', 'size', 'network', 'validation', 'unknown'].includes(value)) continue;
    if (key === 'run_id' && (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(value))) continue;
    if (URL_KEYS.has(key)) props[key] = key.endsWith('pathname') ? safePath(value) : safeUrl(value);
    else if (SAFE.has(key) || /^\$web_vitals_[a-zA-Z_]+(?:value|rating|id)$/.test(key)) {
      if (typeof value === 'boolean' || typeof value === 'number') props[key] = value;
      else if (typeof value === 'string') props[key] = safeLabel(value);
    }
  }
  if (event.event === '$exception') {
    props.$exception_list = (event.properties?.$exception_list || []).slice(0,3).map(ex => ({
      type: safeLabel(ex.type || 'Error'), value: 'Client error (message redacted)',
      mechanism: { type: 'generic', handled: Boolean(ex.mechanism?.handled) },
      stacktrace: { frames: (ex.stacktrace?.frames || []).slice(-20).map(f => ({
        filename: safeUrl(f.filename), function: safeLabel(f.function || ''),
        lineno: Number(f.lineno) || 0, colno: Number(f.colno) || 0, in_app: Boolean(f.in_app),
      })) },
    }));
  }
  // Never allow user-provided event properties to override the deployment and traffic labels.
  event.properties = { ...props, ...context, $geoip_disable: true };
  if(typeof projectToken==='string' && /^phc_[A-Za-z0-9_-]{10,200}$/.test(projectToken)) event.properties.token=projectToken;
  delete event.$set; delete event.$set_once;
  return event;
}

export function attribution(url, referrer) {
  const result={};
  try {
    const u=new URL(url);
    for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term']) {
      const value=u.searchParams.get(key);
      if(value && /^[a-zA-Z0-9._ -]{1,100}$/.test(value) && !/token|password|secret/i.test(value)) result[key]=value;
    }
    if(referrer) { const r=new URL(referrer); if(r.protocol==='https:' && r.hostname!==u.hostname) result.$referring_domain=r.hostname; }
  } catch {}
  return result;
}

import { readdirSync,readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
function instrument(dir) {
  for(const entry of readdirSync(dir,{withFileTypes:true})) {
    const p=join(dir,entry.name);
    if(entry.isDirectory())instrument(p);
    else if(p.endsWith('.html')) {
      const html=readFileSync(p,'utf8');
      if(html.includes('</head>') && !html.includes('data-harness-analytics')) writeFileSync(p,html.replace('</head>','<script defer src="/analytics.js?v=2026-11-29.2" data-config="/analytics-config.json" data-harness-analytics></script>\n</head>'));
    }
  }
}
instrument('dist');

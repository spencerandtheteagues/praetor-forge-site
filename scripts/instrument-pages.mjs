import { readdirSync,readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
function instrument(dir) {
  for(const entry of readdirSync(dir,{withFileTypes:true})) {
    const p=join(dir,entry.name);
    if(entry.isDirectory())instrument(p);
    else if(p.endsWith('.html')) {
      const before=readFileSync(p,'utf8');
      let html=before;
      if(html.includes('</head>') && !html.includes('data-harness-analytics')) html=html.replace('</head>','<script defer src="/analytics.js" data-harness-analytics></script>\n</head>');
      // Temporary: the Christmas decoration (public/season.js), which does nothing after December 31, 2026 Central.
      if(html.includes('</head>') && !html.includes('data-harness-season')) html=html.replace('</head>','<script defer src="/season.js" data-harness-season></script>\n</head>');
      if(html!==before) writeFileSync(p,html);
    }
  }
}
instrument('dist');

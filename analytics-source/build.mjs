import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
mkdirSync('dist',{recursive:true});
// esbuild may emit no linked notice on a later build. Never append a second
// full set of dependency licenses to a stale generated sidecar.
for (const name of ['analytics.js', 'analytics-server.mjs']) rmSync(`dist/${name}.LEGAL.txt`, { force:true });
await build({entryPoints:['browser.mjs'],outfile:'dist/analytics.js',bundle:true,minify:true,format:'iife',target:['es2020'],define:{'process.env.NODE_ENV':'"production"'},legalComments:'linked'});
await build({entryPoints:['site-server.mjs'],outfile:'dist/analytics-server.mjs',bundle:true,minify:false,format:'esm',platform:'node',target:['node22'],packages:'bundle',legalComments:'linked',banner:{js:"import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"}});
// Preserve full dependency license notices alongside both distributable bundles.
const lock=JSON.parse(readFileSync('package-lock.json','utf8'));
const notices=[];
for(const path of Object.keys(lock.packages || {}).sort()) {
  if(!path.startsWith('node_modules/') || /(?:^|\/)@?esbuild(?:\/|$)|@types\//.test(path)) continue;
  for(const filename of ['LICENSE','LICENSE.md','LICENSE-MPL']) {
    if(existsSync(path+'/'+filename)) notices.push(path.replace(/^node_modules\//,'')+' — '+filename+'\n\n'+readFileSync(path+'/'+filename,'utf8'));
  }
}
for(const name of ['analytics.js','analytics-server.mjs']) {
  const target='dist/'+name+'.LEGAL.txt';
  const linked=existsSync(target)?readFileSync(target,'utf8'):'';
  writeFileSync(target,(linked+'\n\n'+notices.join('\n\n---\n\n')).replace(/[ \t]+$/gm,''));
}
if(process.env.POSTHOG_PROJECT_TOKEN && process.env.POSTHOG_HOST) writeFileSync('dist/analytics-config.json',JSON.stringify({token:process.env.POSTHOG_PROJECT_TOKEN,host:process.env.POSTHOG_HOST,environment:'production',identity_known:true})+'\n');

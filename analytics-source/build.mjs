import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('dist',{recursive:true});
await build({entryPoints:['browser.mjs'],outfile:'dist/analytics.js',bundle:true,minify:true,format:'iife',target:['es2020'],define:{'process.env.NODE_ENV':'"production"'},legalComments:'linked'});
await build({entryPoints:['site-server.mjs'],outfile:'dist/analytics-server.mjs',bundle:true,minify:false,format:'esm',platform:'node',target:['node22'],packages:'bundle',legalComments:'linked',banner:{js:"import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"}});
if(process.env.POSTHOG_PROJECT_TOKEN && process.env.POSTHOG_HOST) writeFileSync('dist/analytics-config.json',JSON.stringify({token:process.env.POSTHOG_PROJECT_TOKEN,host:process.env.POSTHOG_HOST,environment:'production',identity_known:true})+'\n');

import { existsSync,writeFileSync } from 'node:fs';
if(existsSync('.analytics.env')) process.loadEnvFile('.analytics.env');
const {POSTHOG_PROJECT_TOKEN:token,POSTHOG_HOST:host}=process.env;
if(!token || host!=='https://us.i.posthog.com') throw new Error('Release requires POSTHOG_PROJECT_TOKEN (public capture token) and POSTHOG_HOST');
writeFileSync('public/analytics-config.json',JSON.stringify({token,host,environment:'production',identity_known:true})+'\n');

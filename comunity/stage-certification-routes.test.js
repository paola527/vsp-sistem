'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {mount,providers,extendRegistry,verifyGrant,credential}=require('./stage-provider-connections');
const {networkRegistry}=require('./stage-network-registry');
const origin='https://vsp-sistem-bridge-stage.onrender.com';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function harness(){
 const routes={},states=new Map();
 const pool={query:async(sql,args)=>{
   if(sql.startsWith('CREATE TABLE'))return {rows:[]};
   if(sql.startsWith('INSERT INTO vsp_stage_meta_oauth_states')){states.set(args[0],args[1]);return {rows:[]};}
   if(sql.startsWith('DELETE FROM vsp_stage_meta_oauth_states')){const v=states.get(args[0]);states.delete(args[0]);return {rows:v?[{context_encrypted:v}]:[]};}
   throw Error('unexpected SQL');
 }};
 const app={post:(p,...h)=>{if(p.endsWith('/disconnect'))routes.disconnect=h.at(-1);else routes.post=h.at(-1);},get:(p,...h)=>routes.get=h.at(-1)};
 mount({app,base:'/tenant',authenticate(){},access(){},parse:r=>({session:r.session}),stageFail:(res,status,_stage,code)=>{res.status=status;res.body={code};return res;},stateStore:async()=>pool,seal:x=>JSON.stringify(x),unseal:JSON.parse,enabled:()=>true});
 const res=()=>({status:200,headers:{},set(k,v){this.headers[k]=v;return this;},json(b){this.body=b;return this;},redirect(s,u){this.status=s;this.location=u;return this;}});
 const req=(provider,extra={})=>({params:{provider},session:'fixture-session',vspSession:{source:'comunity',tenantId:'21',tenants:[{id:'21'}]},is:()=>true,get:k=>k==='origin'?origin:undefined,body:{},query:{},...extra});
 return {routes,states,res,req};
}
const configPrefixes={youtube:'YOUTUBE',google:'GOOGLE_BUSINESS',tiktok:'TIKTOK',linkedin:'LINKEDIN',x:'X',pinterest:'PINTEREST',snapchat:'SNAPCHAT',threads:'THREADS'};
for(const [p,prefix] of Object.entries(configPrefixes)){
 test(p+' route stores session-bound single-use state and rejects callback from another tenant',async()=>{
  const keys=['VSP_'+prefix+'_CLIENT_ID','VSP_'+prefix+'_CLIENT_SECRET',...(p==='x'?['VSP_X_ALLOW_BILLABLE_API']:[])];
  const prior=keys.map(k=>process.env[k]);
  try{
   process.env[keys[0]]='fixture-client';process.env[keys[1]]='fixture-secret';if(p==='x')process.env[keys[2]]='true';
   const h=harness(),start=h.res();
   await h.routes.post(h.req(p),start);
   assert.equal(start.status,200);assert.equal(start.headers['Cache-Control'],'no-store');
   const state=new URL(start.body.authUrl).searchParams.get('state');
   assert.match(state,/^[A-Za-z0-9_-]{43}$/);
   assert.ok(!start.body.authUrl.includes('fixture-secret'));
   const ctx=JSON.parse(h.states.get(digest(state)));
   assert.equal(ctx.tenantId,'21');assert.equal(ctx.platform,p);assert.equal(ctx.sessionHash,digest('fixture-session'));
   const denied=h.res();
   await h.routes.get(h.req(p,{vspSession:{source:'comunity',tenantId:'22',tenants:[{id:'22'}]},query:{state,code:'fixture-code'}}),denied);
   assert.equal(denied.status,403);assert.equal(denied.body.code,'SESSION_OR_MEMBERSHIP_MISMATCH');
   const replay=h.res();
   await h.routes.get(h.req(p,{query:{state,code:'fixture-code'}}),replay);
   assert.equal(replay.status,400);assert.equal(replay.body.code,'EXPIRED_OR_REUSED_STATE');
  }finally{keys.forEach((k,i)=>{if(prior[i]===undefined)delete process.env[k];else process.env[k]=prior[i];});}
 });
}
test('Telegram route rejects foreign origin, malformed token and QA session before storage or network',async()=>{
 const h=harness();
 for(const [extra,status,code] of [
  [{get:()=> 'https://untrusted.invalid'},403,'ORIGIN_INVALID'],
  [{body:{botToken:'bad'}},400,'INVALID_BOT_TOKEN'],
  [{vspSession:{source:'qa',tenantId:'21'}},403,'QA_FORBIDDEN']
 ]){
  const r=h.res();await h.routes.post(h.req('telegram',extra),r);assert.equal(r.status,status);assert.equal(r.body.code,code);
 }
 assert.equal(h.states.size,0);
});
test('WhatsApp code submission rejects malformed state and code before storage or network',async()=>{
 const keys=['VSP_WHATSAPP_APP_ID','VSP_WHATSAPP_APP_SECRET','VSP_WHATSAPP_CONFIG_ID','VSP_WHATSAPP_SIGNUP_ENABLED'];
 const prior=keys.map(k=>process.env[k]);
 try{
  ['123','fixture-secret','456','true'].forEach((v,i)=>process.env[keys[i]]=v);
  const h=harness(),start=h.res();await h.routes.post(h.req('whatsapp'),start);
  assert.equal(start.status,200);assert.equal(start.body.embedded.appId,'123');
  assert.ok(!JSON.stringify(start.body).includes('fixture-secret'));
  const r=h.res();await h.routes.post(h.req('whatsapp',{body:{state:'bad',code:'fixture-code'}}),r);
  assert.equal(r.status,400);assert.equal(r.body.code,'INVALID_STATE_OR_CODE');
 }finally{keys.forEach((k,i)=>{if(prior[i]===undefined)delete process.env[k];else process.env[k]=prior[i];});}
});
test('Registry marks removed provider identity unconfirmed and never emits encrypted grant',async()=>{
 const registry=networkRegistry('21',{pages:[]},[]);
 const pool={query:async(sql,args)=>{
  if(sql.startsWith('SELECT a.platform')){assert.deepEqual(args,['21']);return {rows:[{platform:'telegram',account_id:'1',account_name:'A',grant_id:'g',credential_encrypted:'private-fixture'}]};}
  return {rows:[]};
 }};
 await extendRegistry({registry,pool,enabled:true,verify:true,verifyStoredGrant:async()=>({validity:'identity_verified',ids:new Set(['2']),permissions:['bot_identity']})});
 assert.equal(registry.networks.find(n=>n.platform==='telegram').accounts[0].validity,'association_unconfirmed');
 assert.ok(!JSON.stringify(registry).includes('private-fixture'));
});
test('Rotated refresh credential is committed before discovery failure',async()=>{
 const tenantId='21',platform='youtube',grantId='g',seq=[];
 const ctx=credential(tenantId,platform,grantId,{accessToken:'old',refreshToken:'old-refresh',expiresIn:1,permissions:['read']});
 const c={query:async(sql,args)=>{
  if(sql.startsWith('SELECT credential_encrypted'))return {rows:[{credential_encrypted:JSON.stringify(ctx)}]};
  if(sql.startsWith('UPDATE')){assert.equal(JSON.parse(args[3]).refreshToken,'new-refresh');seq.push('update');}
  if(sql==='COMMIT')seq.push('commit');return {rows:[]};
 },release(){seq.push('release');}};
 const adapter={refresh:async()=>({accessToken:'new',refreshToken:'new-refresh',expiresIn:3600,permissions:['read']}),discover:async()=>{seq.push('discover');throw Error('YOUTUBE_DISCOVERY_UNAVAILABLE');}};
 const result=await verifyGrant({pool:{connect:async()=>c},seal:JSON.stringify,unseal:JSON.parse,tenantId,platform,grantId,adapter,config:{}});
 assert.equal(result.validity,'unconfirmed');assert.deepEqual(seq,['update','commit','discover','release']);
});

test('Registry storage failure clears provider accounts and disables linking',async()=>{
 const registry=networkRegistry('21',{pages:[]},[]);
 await extendRegistry({registry,pool:{query:async()=>{throw Error('storage unavailable')}},enabled:true,verify:false});
 for(const p of Object.keys(providers)){const n=registry.networks.find(x=>x.platform===p);assert.equal(n.status,'unavailable');assert.equal(n.linkAvailable,false);assert.deepEqual(n.accounts,[]);}
});
test('Provider registry disabled never accesses storage or offers linking',async()=>{
 const registry=networkRegistry('21',{pages:[]},[]);
 let calls=0;
 await extendRegistry({registry,pool:{query:async()=>{calls++;throw Error('unexpected')}},enabled:false,verify:true});
 assert.equal(calls,0);
 for(const p of Object.keys(providers))assert.equal(registry.networks.find(x=>x.platform===p).linkAvailable,false);
});
test('Unknown network provider cannot enter authorization storage',async()=>{
 const h=harness(),r=h.res();
 await h.routes.post(h.req('unknown-provider'),r);
 assert.equal(r.status,404);assert.equal(r.body.code,'PROVIDER_NOT_SUPPORTED');assert.equal(h.states.size,0);
});
test('Expired or reused OAuth state fails before provider exchange',async()=>{
 const keys=['VSP_YOUTUBE_CLIENT_ID','VSP_YOUTUBE_CLIENT_SECRET'], prior=keys.map(k=>process.env[k]);
 try{keys.forEach(k=>process.env[k]='fixture');const h=harness(),r=h.res();
 await h.routes.get(h.req('youtube',{query:{state:'a'.repeat(43),code:'fixture'}}),r);
 assert.equal(r.status,400);assert.equal(r.body.code,'EXPIRED_OR_REUSED_STATE');
 }finally{keys.forEach((k,i)=>{if(prior[i]===undefined)delete process.env[k];else process.env[k]=prior[i];});}
});

test('Disconnect route rejects invalid origin, non-owner, foreign tenant, unconfirmed account and QA',async()=>{
 const h=harness();
 const owner={source:'comunity',tenantId:'21',tenants:[{id:'21',role:'owner'}]};
 for(const [extra,status,code] of [
 [{get:()=>undefined,vspSession:owner},403,'ORIGIN_INVALID'],
 [{vspSession:{...owner,tenants:[{id:'21',role:'member'}]}},403,'OWNER_REQUIRED'],
 [{vspSession:{...owner,tenants:[{id:'22',role:'owner'}]}},403,'OWNER_REQUIRED'],
 [{vspSession:owner,body:{accountId:'a'}},400,'INVALID_DISCONNECT_INPUT'],
 [{vspSession:owner,body:{accountId:'',confirm:true}},400,'INVALID_DISCONNECT_INPUT'],
 [{vspSession:{...owner,source:'qa'}},403,'QA_FORBIDDEN']
 ]){const r=h.res();await h.routes.disconnect(h.req('youtube',extra),r);assert.equal(r.status,status);assert.equal(r.body.code,code);}
 const denied=h.res();await h.routes.disconnect(h.req('facebook',{vspSession:owner,body:{accountId:'a',confirm:true}}),denied);assert.equal(denied.status,404);
 assert.equal(h.states.size,0);
});
test('Local unlink rolls back on grant deletion failure and releases connection',async()=>{
 const {unlinkAccount}=require('./stage-provider-connections'),seq=[];
 const client={query:async(sql,args)=>{seq.push(sql.split(' ')[0]);if(sql.startsWith('DELETE FROM vsp_stage_network_accounts')){assert.deepEqual(args,['21','youtube','a']);return {rowCount:1,rows:[{grant_id:'g'}]};}if(sql.startsWith('DELETE FROM vsp_stage_network_grants')){assert.deepEqual(args,['21','youtube','g']);throw Error('fixture outage');}return {rows:[]};},release(){seq.push('release');}};
 await assert.rejects(unlinkAccount({connect:async()=>client},'21','youtube','a'),/fixture outage/);
 assert.deepEqual(seq,['BEGIN','SELECT','DELETE','DELETE','ROLLBACK','release']);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {normalize,credential,bound,classify,providers}=require('./stage-provider-connections');
test('Provider registry reuses YouTube, adds Google Business and keeps configurations separate',()=>{
 assert.equal(providers.youtube,require('./stage-youtube-adapter'));
 assert.equal(providers.google.configuration({GOOGLE_CLIENT_ID:'a'}),null);
 const c=providers.google.configuration({VSP_GOOGLE_BUSINESS_CLIENT_ID:'id',VSP_GOOGLE_BUSINESS_CLIENT_SECRET:'secret'});
 const start=providers.google.begin(c),u=new URL(start.url);
 assert.equal(u.hostname,'accounts.google.com');assert.equal(u.searchParams.get('scope'),providers.google.scope);assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.ok(!start.url.includes('secret'));
});
test('Google Business discovers only authorized locations, follows both paginations and deduplicates',async()=>{
 const calls=[];
 const result=await providers.google.discover('private',async(url,init)=>{
  const u=new URL(url);calls.push(u.pathname);assert.equal(init.headers.Authorization,'Bearer private');assert.ok(!url.includes('private'));
  let body;
  if(u.hostname==='mybusinessaccountmanagement.googleapis.com'){assert.equal(u.pathname,'/v1/accounts');body=u.searchParams.has('pageToken')?{accounts:[{name:'accounts/20'}]}:{accounts:[{name:'accounts/10'}],nextPageToken:'accounts-next'};}
  else if(u.pathname==='/v1/accounts/10/locations'){assert.equal(u.searchParams.get('readMask'),'name,title');body=u.searchParams.has('pageToken')?{locations:[{name:'locations/2',title:'B'}]}:{locations:[{name:'locations/1',title:'A'}],nextPageToken:'locations-next'};}
  else if(u.pathname==='/v1/accounts/20/locations')body={locations:[{name:'locations/1',title:'A'},{name:'locations/3',title:'C'}]};
  else assert.fail('Unexpected resource '+u.pathname);
  return {ok:true,json:async()=>body};
 });
 assert.deepEqual(calls,['/v1/accounts','/v1/accounts','/v1/accounts/10/locations','/v1/accounts/10/locations','/v1/accounts/20/locations']);
 assert.deepEqual(result,[{accountId:'locations/1',name:'A'},{accountId:'locations/2',name:'B'},{accountId:'locations/3',name:'C'}]);
 await assert.rejects(providers.google.discover('t',async()=>({ok:false,status:401})),/TOKEN_INVALID/);
});
test('Google Business fails closed on malformed account resources and cyclic pagination',async()=>{
 await assert.rejects(providers.google.discover('t',async()=>({ok:true,json:async()=>({accounts:[{name:'accounts/../other'}]})})),/INVALID_ACCOUNT/);
 await assert.rejects(providers.google.discover('t',async()=>({ok:true,json:async()=>({accounts:[],nextPageToken:'cycle'})})),/PAGINATION_INVALID/);
});
test('Network grant binding and normalized account identities fail closed',()=>{
 const t={accessToken:'private',refreshToken:'refresh',expiresIn:3600,permissions:['scope']};
 const c=credential('21','youtube','grant',t);
 assert.ok(bound(c,'21','youtube','grant'));assert.ok(!bound(c,'22','youtube','grant'));assert.ok(!bound(c,'21','google','grant'));
 assert.deepEqual(normalize([{accountId:'id',name:'A',token:'private'},{accountId:'id',name:'A'}]),[{accountId:'id',name:'A'}]);
 assert.throws(()=>normalize([]));assert.equal(classify(Error('YOUTUBE_GRANT_INVALID')),'expired_or_revoked');assert.equal(classify(Error('YOUTUBE_PERMISSION_OR_QUOTA')),'unconfirmed');
});

test('Telegram verifies bot identity without OAuth, persists tenant-bound credential with no invented expiry',async()=>{
 const a=providers.telegram,secret='123456:abcdefghijklmnopqrstuvwxyz12345';
 const r=await a.authorize(secret,async(url,init)=>{assert.equal(new URL(url).hostname,'api.telegram.org');assert.ok(url.endsWith('/getMe'));assert.equal(init.redirect,'error');return {ok:true,json:async()=>({ok:true,result:{id:123456,is_bot:true,username:'ExampleBot'}})};});
 assert.deepEqual(r.accounts,[{accountId:'123456',name:'@ExampleBot'}]);const ctx=credential('21','telegram','grant',r.token);assert.equal(ctx.expiresAt,null);assert.ok(bound(ctx,'21','telegram','grant'));assert.ok(!bound(ctx,'22','telegram','grant'));assert.ok(!bound({...ctx,platform:'youtube'},'21','youtube','grant'));
 await assert.rejects(a.discover(secret,async()=>({ok:false,status:401})),/TOKEN_INVALID/);
 await assert.rejects(a.discover(secret,async()=>{throw Error(secret)}),e=>e.message==='TELEGRAM_DISCOVERY_UNAVAILABLE');
 await assert.rejects(a.discover('invalid',()=>{throw Error('must not request')}),/INVALID_TOKEN_FORMAT/);
 await assert.rejects(a.discover(secret,async()=>({ok:true,json:async()=>({ok:true,result:{id:1,is_bot:false,username:'User'}})})),/DISCOVERY_UNAVAILABLE/);
});

test('WhatsApp Embedded Signup requires dedicated config, verifies granted WABA IDs and never posts messages',async()=>{
 const a=providers.whatsapp,env={VSP_WHATSAPP_APP_ID:'1',VSP_WHATSAPP_APP_SECRET:'secret',VSP_WHATSAPP_CONFIG_ID:'2'};
 assert.equal(a.configuration(env),null);env.VSP_WHATSAPP_SIGNUP_ENABLED='true';const c=a.configuration(env);
 assert.deepEqual(a.begin(c).embedded,{appId:'1',configId:'2',version:'v27.0'});
 const scopes=['whatsapp_business_management','whatsapp_business_messaging'];
 const mock=async(url,init)=>{const u=new URL(url);assert.equal(u.hostname,'graph.facebook.com');assert.equal(init.redirect,'error');if(u.pathname.endsWith('/oauth/access_token')){assert.equal(init.body.get('code'),'code');return {ok:true,json:async()=>({access_token:'private'})};}
 if(u.pathname.endsWith('/debug_token'))return {ok:true,json:async()=>({data:{is_valid:true,app_id:'1',scopes,granular_scopes:[{scope:scopes[0],target_ids:['11','22']},{scope:scopes[1],target_ids:['11']}],expires_at:0}})};
 assert.equal(u.pathname,'/v27.0/11');assert.equal(init.headers.Authorization,'Bearer private');return {ok:true,json:async()=>({id:'11',name:'Business'})};};
 const r=await a.authorize(c,'code',mock);assert.deepEqual(r.accounts,[{accountId:'11',name:'Business'}]);assert.equal(r.token.expiresIn,null);assert.ok(bound(credential('21','whatsapp','g',r.token),'21','whatsapp','g'));
 await assert.rejects(a.discover('private',async()=>({ok:true,json:async()=>({data:{is_valid:true,app_id:'other',scopes}})}),c),/TOKEN_INVALID/);
 await assert.rejects(a.discover('private',async()=>({ok:true,json:async()=>({data:{is_valid:true,app_id:'1',scopes,granular_scopes:[]}})}),c),/SCOPE_MISSING/);
});

test('registry verifies all grants beyond the first eight with bounded concurrency',async()=>{
 const {extendRegistry}=require('./stage-provider-connections');
 const rows=Array.from({length:12},(_,i)=>({platform:'telegram',account_id:String(i+1),account_name:'Bot '+i,grant_id:'grant-'+i,credential_encrypted:'fixture'}));
 const registry={tenantId:'21',networks:Object.keys(providers).map(platform=>({platform,accounts:[]}))};
 const pool={query:async sql=>({rows:sql.startsWith('SELECT a.platform')?rows:[]})};
 let active=0,peak=0,checked=0;
 await extendRegistry({registry,pool,enabled:true,verify:true,verifyStoredGrant:async ({grantId,tenantId})=>{
   assert.equal(tenantId,'21');active++;peak=Math.max(peak,active);
   await new Promise(resolve=>setImmediate(resolve));active--;checked++;
   const id=Number(grantId.slice(6))+1;
   return {validity:id===12?'expired_or_revoked':'identity_verified',ids:new Set([String(id)]),permissions:['bot_identity']};
 }});
 const telegram=registry.networks.find(n=>n.platform==='telegram');
 assert.equal(checked,12);assert.ok(peak<=8);assert.equal(telegram.accounts.length,12);
 assert.equal(telegram.accounts.filter(a=>a.validity==='identity_verified').length,11);
 assert.equal(telegram.accounts.find(a=>a.accountId==='12').validity,'expired_or_revoked');
});

test('Telegram BotFullInfo accepts optional username and uses the authorized bot name',async()=>{
 const a=providers.telegram,token='123456:abcdefghijklmnopqrstuvwxyz12345';
 const fixture=result=>async()=>({ok:true,json:async()=>({ok:true,result})});
 assert.deepEqual(await a.discover(token,fixture({id:123,is_bot:true,first_name:'Bot de prueba'})),[{accountId:'123',name:'Bot de prueba'}]);
 assert.deepEqual(await a.discover(token,fixture({id:123,is_bot:true,first_name:'Bot',active_usernames:['AliasBot']})),[{accountId:'123',name:'@AliasBot'}]);
 await assert.rejects(a.discover(token,fixture({id:123,is_bot:true})),/DISCOVERY_UNAVAILABLE/);
});


const {verifyGrant}=require('./stage-provider-connections');
test('Non-refreshable OAuth grant remains valid until actual expiry',async()=>{
 const tenantId='21',platform='linkedin',grantId='grant';
 let calls=0,refreshes=0,updates=0;
 const adapter={discover:async()=>{calls++;return [{accountId:'profile',name:'Test'}];},refresh:async()=>{refreshes++;throw Error('unexpected refresh');}};
 const check=async(expiresIn)=>{
  const ctx=credential(tenantId,platform,grantId,{accessToken:'fixture',refreshToken:null,expiresIn,permissions:['openid','profile']});
  const c={query:async(sql)=>{if(sql.startsWith('UPDATE'))updates++;return {rows:sql.startsWith('SELECT credential_encrypted')?[{credential_encrypted:'fixture'}]:[]};},release(){}};
  return verifyGrant({pool:{connect:async()=>c},seal:()=>{throw Error('unexpected seal');},unseal:()=>ctx,tenantId,platform,grantId,adapter,config:{}});
 };
 assert.equal((await check(30)).validity,'identity_verified');
 assert.equal((await check(-1)).validity,'expired_or_revoked');
 assert.equal(calls,1);assert.equal(refreshes,0);assert.equal(updates,0);
});

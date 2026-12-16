'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const adapters=require('./stage-profile-adapters');
const {providers}=require('./stage-provider-connections');
const cfg={clientId:'client',clientSecret:'secret'};
const cases=[
 ['tiktok','www.tiktok.com','client_key','open.tiktokapis.com',{data:{user:{open_id:'stable',display_name:'Account'}},error:{code:'ok'}},'stable'],
 ['linkedin','www.linkedin.com','client_id','www.linkedin.com',{sub:'stable',name:'Account'},'stable'],
 ['x','x.com','client_id','api.x.com',{data:{id:'123',name:'Account'}},'123'],
 ['pinterest','www.pinterest.com','client_id','api.pinterest.com',{id:'123',username:'Account'},'123'],
 ['snapchat','accounts.snapchat.com','client_id','accounts.snapchat.com',{request_status:'SUCCESS',public_profile:{id:'stable',display_name:'Account'}},'stable']
];
for(const [p,host,idKey,tokenHost,body,id] of cases){
 test(p+' isolated OAuth authorization and credential gating',()=>{
  const a=adapters[p];assert.equal(providers[p],a);assert.equal(a.configuration({}),null);
  const prefix=p.toUpperCase(),env={['VSP_'+prefix+'_CLIENT_ID']:'client',['VSP_'+prefix+'_CLIENT_SECRET']:'secret'};
  if(p==='x'){assert.equal(a.configuration(env),null);env.VSP_X_ALLOW_BILLABLE_API='true';}
  assert.deepEqual(a.configuration(env),cfg);
  const start=a.begin(cfg),u=new URL(start.url);
  assert.equal(u.hostname,host);assert.equal(u.searchParams.get(idKey),'client');assert.equal(u.searchParams.get('state'),start.state);
  assert.equal(u.searchParams.get('redirect_uri'),a.callback);assert.ok(!start.url.includes('secret'));
  assert.equal(u.searchParams.get('code_challenge_method'),p==='x'?'S256':null);
 });
 test(p+' exchanges and refreshes with provider-specific parameters and sanitized errors',async()=>{
  const a=adapters[p];let calls=0;
  const mock=async(url,init)=>{calls++;assert.equal(new URL(url).hostname,tokenHost);assert.equal(init.method,'POST');assert.equal(init.redirect,'error');
   if(['x','pinterest'].includes(p)){assert.equal(init.headers.Authorization,'Basic '+Buffer.from('client:secret').toString('base64'));assert.equal(init.body.get('client_secret'),null);}
   else {assert.equal(init.body.get(idKey),'client');assert.equal(init.body.get('client_secret'),'secret');}
   if(calls===1){assert.equal(init.body.get('code'),'code');assert.equal(init.body.get('redirect_uri'),a.callback);assert.equal(init.body.get('code_verifier'),p==='x'?'verifier':null);}
   else assert.equal(init.body.get('refresh_token'),'old');
   return {ok:true,json:async()=>({access_token:'token',refresh_token:'new',expires_in:3600,token_type:'Bearer',scope:a.scope})};
  };
  assert.equal((await a.exchange(cfg,'code','verifier',mock)).accessToken,'token');
  assert.equal((await a.refresh(cfg,'old',mock)).refreshToken,'new');
  await assert.rejects(a.exchange(cfg,'code','verifier',async()=>({ok:false,json:async()=>({error:'invalid_grant',error_description:'private'})})),e=>e.message===p.toUpperCase()+'_GRANT_INVALID');
  await assert.rejects(a.exchange(cfg,'code','verifier',async()=>({ok:true,json:async()=>({access_token:'token',expires_in:3600,scope:'wrong'})})),/SCOPE_MISSING/);
 });
 test(p+' discovers the token owner only, rejects malformed or revoked access',async()=>{
  const a=adapters[p];
  assert.deepEqual(await a.discover('private',async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer private');assert.ok(!url.includes('private'));return {ok:true,status:200,json:async()=>body};}),[{accountId:id,name:'Account'}]);
  await assert.rejects(a.discover('private',async()=>({ok:false,status:401,json:async()=>({})})),/TOKEN_INVALID/);
  await assert.rejects(a.discover('private',async()=>({ok:true,status:200,json:async()=>({})})));
 });
}

test('Pinterest refuses username-only identity; Snapchat refuses partial response and handles non-JSON revocation',async()=>{
 await assert.rejects(adapters.pinterest.discover('token',async()=>({ok:true,json:async()=>({username:'Account'})})),/INVALID_ACCOUNT/);
 await assert.rejects(adapters.snapchat.discover('token',async()=>({ok:true,json:async()=>({request_status:'PARTIAL',public_profile:{id:'id',display_name:'A'}})})),/DISCOVERY_UNAVAILABLE/);
 await assert.rejects(adapters.snapchat.discover('token',async()=>({ok:false,status:401,json:async()=>{throw Error('body')}})),/TOKEN_INVALID/);
});

test('PP-03 TikTok publishing scope is opt-in and retains profile identity',()=>{
 const a=adapters.tiktok, c=a.configuration({VSP_TIKTOK_CLIENT_ID:'client',VSP_TIKTOK_CLIENT_SECRET:'secret',VSP_TIKTOK_REQUEST_PUBLISH:'true'});
 assert.equal(new URL(a.begin(c,{handle:'fixture'}).url).searchParams.get('scope'),'user.info.basic,user.info.profile,video.publish');
 assert.equal(new URL(a.begin(cfg).url).searchParams.get('scope'),'user.info.basic');
});

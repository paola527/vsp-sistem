'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),a=require('./stage-threads-adapter');
const c={clientId:'app',clientSecret:'secret'},ok=b=>({ok:true,status:200,json:async()=>b});
test('Threads uses its own configuration and official authorization URL',()=>{
 assert.equal(a.configuration({META_APP_ID:'id',META_APP_SECRET:'secret'}),null);
 const s=a.begin(c),u=new URL(s.url);assert.equal(u.origin,'https://threads.com');assert.equal(u.pathname,'/oauth/authorize');assert.equal(u.searchParams.get('state'),s.state);assert.equal(u.searchParams.get('scope'),'threads_basic');assert.equal(u.searchParams.get('redirect_uri'),a.callback);assert.ok(!s.url.includes('secret'));assert.ok(a.refreshBeforeMs>60000);
});
test('Threads exchanges short token and rotates long token without leaking secrets',async()=>{
 let i=0;const t=await a.exchange(c,'code','unused',async(url,init)=>{
  const u=new URL(url);assert.equal(init.redirect,'error');assert.equal(u.origin,'https://graph.threads.com');
  if(i++===0){assert.equal(u.pathname,'/oauth/access_token');assert.equal(init.body.get('code'),'code');return ok({access_token:'short'});}
  assert.equal(u.pathname,'/access_token');assert.equal(u.searchParams.get('access_token'),'short');return ok({access_token:'long',expires_in:5184000,token_type:'bearer'});
 });assert.equal(t.refreshToken,'long');assert.equal(t.permissions,null);
 const next=await a.refresh(c,t.refreshToken,async(url)=>{const u=new URL(url);assert.equal(u.pathname,'/refresh_access_token');assert.equal(u.searchParams.get('grant_type'),'th_refresh_token');return ok({access_token:'new',expires_in:5184000,token_type:'bearer'});});assert.equal(next.refreshToken,'new');
 await assert.rejects(a.refresh(c,'private',async()=>{throw Error('private')}),{message:'THREADS_REQUEST_UNAVAILABLE'});
});
test('Threads discovers only its authenticated identity and detects invalid tokens',async()=>{
 assert.deepEqual(await a.discover('private',async(url)=>{const u=new URL(url);assert.equal(u.pathname,'/v1.0/me');assert.equal(u.searchParams.get('fields'),'id,username');return ok({id:'123',username:'account'});}),[{accountId:'123',name:'account'}]);
 await assert.rejects(a.discover('private',async()=>({ok:false,status:400,json:async()=>({error:{code:190,message:'private'}})})),{message:'THREADS_TOKEN_INVALID'});
 await assert.rejects(a.discover('private',async()=>ok({id:'',username:'x'})),/INVALID_ACCOUNT/);
 assert.equal(require('./stage-provider-connections').providers.threads,a);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),a=require('./stage-youtube-adapter');
const config={clientId:'test-client',clientSecret:'test-secret'};
test('YouTube is disabled without dedicated credentials and uses PKCE and minimal scope',()=>{
 assert.equal(a.configuration({GOOGLE_CLIENT_ID:'existing-login'}),null);
 const b=a.begin(config),u=new URL(b.url);
 assert.equal(u.origin,'https://accounts.google.com');
 assert.equal(u.searchParams.get('scope'),a.scope);
 assert.equal(u.searchParams.get('code_challenge_method'),'S256');
 assert.equal(u.searchParams.get('state'),b.state);
 assert.ok(!b.url.includes(config.clientSecret));
 assert.notEqual(a.begin(config).state,b.state);
});
test('YouTube exchange validates scope and refresh errors without leaking provider body',async()=>{
 const mock=async(url,opts)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(opts.body.get('grant_type'),'authorization_code');return {ok:true,json:async()=>({access_token:'test',token_type:'Bearer',expires_in:3600,scope:a.scope})}};
 assert.equal((await a.exchange(config,'code','verifier',mock)).accessToken,'test');
 await assert.rejects(a.refresh(config,'test',async()=>({ok:false,json:async()=>({error:'invalid_grant',error_description:'private'})})),/YOUTUBE_GRANT_INVALID/);
});
test('YouTube discovery only requests owned channels and deduplicates across pages',async()=>{
 const id='UC'+'a'.repeat(22);let n=0;
 const out=await a.discover('test',async(url,opts)=>{assert.equal(new URL(url).searchParams.get('mine'),'true');assert.equal(opts.headers.Authorization,'Bearer test');return {ok:true,json:async()=>({items:[{id,snippet:{title:'Test'}}],...(n++===0?{nextPageToken:'next'}:{})})}});
 assert.deepEqual(out,[{accountId:id,name:'Test'}]);
 await assert.rejects(a.discover('test',async()=>({ok:false,status:403})),/YOUTUBE_PERMISSION_OR_QUOTA/);
});

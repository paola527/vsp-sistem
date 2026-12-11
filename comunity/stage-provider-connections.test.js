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
test('Google Business discovers only authorized locations, follows pagination and deduplicates',async()=>{
 let i=0;const result=await providers.google.discover('private',async(url,init)=>{
  assert.equal(new URL(url).pathname,'/v1/accounts/-/locations');assert.equal(init.headers.Authorization,'Bearer private');assert.ok(!url.includes('private'));
  return {ok:true,json:async()=>i++===0?{locations:[{name:'locations/1',title:'A'}],nextPageToken:'next'}:{locations:[{name:'locations/1',title:'A'},{name:'locations/2',title:'B'}]}};
 });assert.equal(result.length,2);
 await assert.rejects(providers.google.discover('t',async()=>({ok:false,status:401})),/TOKEN_INVALID/);
});
test('Network grant binding and normalized account identities fail closed',()=>{
 const t={accessToken:'private',refreshToken:'refresh',expiresIn:3600,permissions:['scope']};
 const c=credential('21','youtube','grant',t);
 assert.ok(bound(c,'21','youtube','grant'));assert.ok(!bound(c,'22','youtube','grant'));assert.ok(!bound(c,'21','google','grant'));
 assert.deepEqual(normalize([{accountId:'id',name:'A',token:'private'},{accountId:'id',name:'A'}]),[{accountId:'id',name:'A'}]);
 assert.throws(()=>normalize([]));assert.equal(classify(Error('YOUTUBE_GRANT_INVALID')),'expired_or_revoked');assert.equal(classify(Error('YOUTUBE_PERMISSION_OR_QUOTA')),'unconfirmed');
});

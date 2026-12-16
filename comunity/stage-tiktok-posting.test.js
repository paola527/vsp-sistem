'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {sandbox,creatorInfo,initialize,status,readToken,mount}=require('./stage-tiktok-posting');
const env={VSP_TIKTOK_POSTING_MODE:'sandbox',RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_TIKTOK_SANDBOX_CLIENT_ID:'sandbox-id',VSP_TIKTOK_CLIENT_ID:'sandbox-id',VSP_TIKTOK_SANDBOX_CREATOR:'test-account'};
const creator={username:'test-account',nickname:'Test',privacyLevels:['SELF_ONLY'],commentDisabled:false,duetDisabled:true,stitchDisabled:true,maxVideoSeconds:60};
const settings={consent:true,musicConsent:true,privacy:'SELF_ONLY',caption:'QA',comment:false,duet:false,stitch:false,commercial:true,ownBrand:true,brandedContent:false,aiGenerated:true};
const prefix='https://example.test/verified/',media={type:'image',url:prefix+'fixture.jpg'};
const result=data=>({ok:true,status:200,json:async()=>({error:{code:'ok'},data})});
test('PP-04/11: require explicit Sandbox gate, selected private privacy and consent; no provider calls otherwise',async()=>{
 assert.equal(sandbox(env),true);
 let calls=0;const req=async()=>{calls++;return result({publish_id:'fixture'})};
 for(const patch of [{env:{}},{env:{...env,VSP_TIKTOK_CLIENT_ID:'production'}},{settings:{...settings,consent:false}},{settings:{...settings,privacy:'PUBLIC_TO_EVERYONE'}},{settings:{...settings,brandedContent:true}},{settings:{...settings,duet:true}},{media:{...media,url:'https://other.test/verified/fixture.jpg'}},{media:{...media,url:prefix+'fixture.png'}},{creator:{...creator,username:'other'}}]){
  await assert.rejects(initialize({token:'test',creator,settings,media,verifiedPrefix:prefix,env,request:req,...patch}));
 }
 assert.equal(calls,0);
});
test('PP-04/10: correct photo and video contracts, initialize is not publication confirmation',async()=>{
 const req=async(url,o)=>{assert.equal(o.headers.Authorization,'Bearer fixture');assert.equal(o.redirect,'error');const b=JSON.parse(o.body);
 assert.equal(b.post_info.privacy_level,'SELF_ONLY');assert.equal(b.post_info.brand_organic_toggle,true);
 if(url.endsWith('content/init/')){assert.equal(b.media_type,'PHOTO');assert.equal(b.post_mode,'DIRECT_POST');assert.deepEqual(b.source_info.photo_images,[media.url]);assert.equal(b.is_aigc,true);}
 else{assert.ok(url.endsWith('video/init/'));assert.equal(b.source_info.video_url,prefix+'fixture.mp4');assert.equal(b.post_info.disable_duet,true);}
 return result({publish_id:'provider-id'});};
 for(const m of [media,{type:'video',url:prefix+'fixture.mp4',durationSeconds:30}])assert.deepEqual(await initialize({token:'fixture',creator,settings,media:m,verifiedPrefix:prefix,env,request:req}),{publishId:'provider-id',status:'submitted',published:false});
});
test('PP-13/14: status only complete when provider confirms; ambiguous response never retried',async()=>{
 for(const s of ['PROCESSING_DOWNLOAD','FAILED','PUBLISH_COMPLETE']){const out=await status('test','provider-id',async(url,o)=>{assert.ok(url.endsWith('status/fetch/'));assert.deepEqual(JSON.parse(o.body),{publish_id:'provider-id'});return result({status:s,publicaly_available_post_id:['1234567890123456789',9007199254740992]})});assert.equal(out.published,s==='PUBLISH_COMPLETE');assert.deepEqual(out.postIds,['1234567890123456789']);}
 let calls=0;await assert.rejects(initialize({token:'test',creator,settings,media,verifiedPrefix:prefix,env,request:async()=>{calls++;throw Error('timeout')}}),/TIKTOK_RESPONSE_UNCERTAIN/);assert.equal(calls,1);
});
test('PP-11: creator options from TikTok, reject malformed results',async()=>{
 const x=await creatorInfo('test',async(url,o)=>{assert.ok(url.endsWith('creator_info/query/'));assert.equal(o.body,undefined);return result({creator_username:'test-account',creator_nickname:'Test',privacy_level_options:['SELF_ONLY'],comment_disabled:false,duet_disabled:true,stitch_disabled:true,max_video_post_duration_sec:60})});
 assert.deepEqual(x,creator);await assert.rejects(creatorInfo('test',async()=>result({privacy_level_options:[]})),/TIKTOK_CREATOR_UNCONFIRMED/);
});
test('PP-09: grant read is tenant/account bound, no token use without scope or actual expiry',async()=>{
 const row={grant_id:'g',credential_encrypted:'sealed'},pool={query:async(q,args)=>{assert.deepEqual(args,['t','a']);return {rows:[row]}}};
 const ctx={kind:'network-grant-v1',tenantId:'t',platform:'tiktok',grantId:'g',accessToken:'test',expiresAt:2000,permissions:['video.publish']};
 const input={pool,tenantId:'t',accountId:'a',now:1000};
 assert.equal(await readToken({...input,unseal:()=>ctx}),'test');
 for(const p of [{tenantId:'other'},{permissions:['user.info.basic']},{expiresAt:999}])await assert.rejects(readToken({...input,unseal:()=>({...ctx,...p})}),/TIKTOK_REAUTHORIZE/);
});
test('PP-11: CP16 route uses existing guard and fails closed without Sandbox configuration',async()=>{
 const handlers=[],guard=()=>{},app={get:(...a)=>handlers.push(a)};
 const cp16={route:'/cp16',guard:[guard]};mount({app,cp16,env:{},stageFail:(_r,s,_area,c)=>({s,c})});
 assert.equal(handlers[0][0],'/cp16/tiktok/creator-info');assert.equal(handlers[0][1],guard);
 const handler=handlers[0][2];const req={query:{accountId:'a'},cp16:{tenantId:'t',business:{accounts:[{platform:'tiktok',accountId:'a',validity:'identity_verified'}]}}};
 assert.deepEqual(await handler(req,{}),{s:503,c:'TIKTOK_POSTING_DISABLED'});
 assert.deepEqual(await handler({...req,query:{accountId:'other'}},{}),{s:403,c:'CHANNEL_REQUIRED'});
});

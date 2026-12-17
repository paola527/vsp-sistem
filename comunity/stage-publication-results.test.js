'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {publicationResults}=require('./stage-publication-immediate');
const names=['facebook','instagram','tiktok','youtube','telegram','whatsapp'];
const accounts=names.map(platform=>({platform,accountId:'123',name:platform,validity:'identity_verified'}));
test('VP preview: six authorized platforms and no unverified or foreign destinations',async()=>{
 const {previewSlides,publishedPreviewSlides}=await import('./cp16/pautar.mjs');
 const s={accounts:[...accounts,{platform:'facebook',accountId:'456',name:'Unverified'}]};
 const targets=[...accounts.map(a=>a.platform+':'+a.accountId),'facebook:456','facebook:789'];
 assert.deepEqual(previewSlides(s,{targets,text:'Test',type:'post'}).map(x=>x.platform),names);
 const rows=targets.map(target=>({target,mediaId:'1',externalId:'id',status:'published'}));
 assert.equal(publishedPreviewSlides(s,rows,'1').length,6);
 assert.equal(publishedPreviewSlides(s,rows,'2').length,0);
 assert.equal(publishedPreviewSlides(s,[{...rows[0],status:'uncertain'}],'1')[0].published,false);
});
test('VP results: only provider verified nonnegative integer values; zero is not missing',async()=>{
 const {verifiedPreviewMetrics}=await import('./cp16/pautar.mjs');
 assert.deepEqual(verifiedPreviewMetrics({status:'unavailable',metrics:{likes:20}}),{});
 assert.deepEqual(verifiedPreviewMetrics({status:'verified',metrics:{likes:0,views:'123456789012345678',negative:-1,missing:null,bad:'fake',fraction:1.5}}),{likes:0,views:'123456789012345678'});
});
test('VP results: missing identity and unconfirmed send never contact a provider',async()=>{
 let calls=0;const request=async()=>{calls++;throw Error('unexpected')};
 for(const row of [{target:'facebook:456',externalId:'456_1',status:'published'},{target:'facebook:123',externalId:'123_1',status:'uncertain'},{target:'telegram:123',externalId:'-100:1',status:'published'},{target:'whatsapp:123',externalId:'wamid.test',status:'published'}]){
  assert.deepEqual(await publicationResults({row,business:{accounts},request,networkGrant:async()=>{throw Error('no verified grant')}}),{status:'unavailable',metrics:{}});
 }
 assert.equal(calls,0);
});
test('VP results: YouTube owner and video ID must match; preserves real zero count',async()=>{
 const row={target:'youtube:123',externalId:'abcdefghijk',status:'published'};
 const args={row,business:{accounts},networkGrant:async()=>({accessToken:'test'})};
 const request=channelId=>async()=>({ok:true,json:async()=>({items:[{id:row.externalId,snippet:{channelId,description:'Actual'},statistics:{viewCount:'0',likeCount:'2'}}]})});
 assert.equal((await publicationResults({...args,request:request('456')})).status,'unavailable');
 const result=await publicationResults({...args,request:request('123')});
 assert.equal(result.status,'verified');assert.equal(result.metrics.views,'0');assert.equal(result.metrics.comments,null);
});

test('VP frozen preview uses CSP-compatible stylesheet and retains all six colors and touch scrolling',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const read=x=>fs.readFileSync(path.join(__dirname,'cp16',x),'utf8');
 const js=read('pautar.mjs'),css=read('pautar.css'),html=read('index.html');
 const dialog=js.slice(js.indexOf('function openPreview'),js.indexOf('function composer'));
 assert.doesNotMatch(dialog,/style="|\.style\./);
 assert.match(html,/href="\/cp-ui-16\/pautar.css"/);
 assert.match(css,/\.vp-track\s*\{[^}]*overflow-x:auto;[^}]*scroll-snap-type:x mandatory/);
 assert.match(css,/\.vp-header\s*\{[^}]*background:#1f4f3b/);
 for(const network of names)assert.ok(css.includes('.vp-'+network+' {background:'));
});

test('VP04/05 read-only metrics require identity and read scope, not publishing permission',async()=>{
 const {facebookGrant,instagramGrant}=require('./stage-publication-immediate');
 const tenantId='1',pageId='123',igId='456',g={tenantId,pageId,pageToken:'mock'};
 const pool={query:async()=>({rows:[{credential_encrypted:'mock'}]})};
 const business={pageId,accounts:[{platform:'instagram',accountId:igId,validity:'identity_verified'}]};
 const config={version:'v25.0',appId:'42',appSecret:'mock',request:async u=>{
   const path=new URL(u).pathname;
   const data=path.endsWith('/debug_token')?{data:{is_valid:true,type:'PAGE',app_id:'42',profile_id:pageId,scopes:['pages_read_engagement','instagram_basic']}}:path.endsWith('/me')?{id:pageId}:{instagram_business_account:{id:igId}};
   return {ok:true,json:async()=>data};
 }};
 const args={pool,unseal:()=>g,config,tenantId,business};
 await assert.rejects(facebookGrant({...args,target:'facebook:'+pageId}),/META_REAUTHORIZE/);
 await assert.rejects(instagramGrant({...args,target:'instagram:'+igId}),/INSTAGRAM_REAUTHORIZE/);
 assert.equal((await facebookGrant({...args,target:'facebook:'+pageId,readOnly:true})).pageId,pageId);
 assert.equal((await instagramGrant({...args,target:'instagram:'+igId,readOnly:true})).igId,igId);
});
test('VP04/05 provider lookup explicitly uses read-only grant',async()=>{
 for(const platform of ['facebook','instagram']){
  let readOnly=false;
  const externalId=platform==='facebook'?'123_1':'456';
  const grant=async args=>{readOnly=args.readOnly;return {pageToken:'mock'}};
  const r=await publicationResults({row:{target:platform+':123',externalId,status:'published'},business:{accounts},config:{version:'v25.0'},grantFor:grant,igGrantFor:grant,request:async()=>({ok:true,json:async()=>({id:externalId,owner:{id:'123'},like_count:0,reactions:{summary:{total_count:0}}})})});
  assert.equal(readOnly,true);assert.equal(r.status,'verified');
 }
});

test('VP06: TikTok requires video.list and exact provider video ID; no simulated metrics',async()=>{
 const row={target:'tiktok:123',externalId:'7381234567890123456',status:'published'};
 let calls=0;
 const request=async(url,opts)=>{calls++;assert.match(url,/^https:\/\/open\.tiktokapis\.com\/v2\/video\/query\//);assert.deepEqual(JSON.parse(opts.body),{filters:{video_ids:[row.externalId]}});return {ok:true,json:async()=>({error:{code:'ok'},data:{videos:[{id:row.externalId,title:'Original',video_description:'Texto real',view_count:0,like_count:3,share_count:1}]}})}};
 const args={row,business:{accounts},request};
 assert.equal((await publicationResults({...args,networkGrant:async()=>({permissions:['video.publish']})})).status,'unavailable');assert.equal(calls,0);
 const grant=async()=>({accessToken:'mock',permissions:['video.list']});
 const ok=await publicationResults({...args,networkGrant:grant});assert.equal(ok.status,'verified');assert.equal(ok.videoId,row.externalId);assert.equal(ok.title,'Original');assert.equal(ok.metrics.views,0);assert.equal(ok.metrics.comments,null);
 assert.equal((await publicationResults({...args,networkGrant:grant,request:async()=>({ok:true,json:async()=>({error:{code:'ok'},data:{videos:[{id:'999',view_count:900}]}})})})).status,'unavailable');
});
test('VP11: title only from verified provider, never from unverified data',async()=>{
 const {verifiedProviderTitle}=await import('./cp16/pautar.mjs');
 assert.equal(verifiedProviderTitle({status:'unavailable',title:'fake'}),'');
 assert.equal(verifiedProviderTitle({status:'verified',title:'Original'}),'Original');
});

test('CD09 Telegram reads only the exact tenant-bound channel; audience is separate from post metrics',async()=>{
 const row={target:'telegram:123',externalId:'-100123:7',status:'published'};
 const business={key:'telegram:123',brandId:'2',accounts};
 const env={VSP_TELEGRAM_CHANNEL_BINDINGS:JSON.stringify([{tenantId:'1',brandId:'2',businessKey:business.key,botId:'123',chatId:'-100123'}])};
 const networkGrant=async()=>({platform:'telegram',accountId:'123',accessToken:'123:'+ 'a'.repeat(24)});
 let calls=0;
 const request=async(url,opts)=>{calls++;const method=url.split('/').pop();assert.ok(['getMe','getChat','getChatMember','getChatMemberCount'].includes(method));if(method==='getChatMemberCount'){assert.deepEqual(JSON.parse(opts.body),{chat_id:'-100123'});return {ok:true,json:async()=>({ok:true,result:0})}}const result=method==='getMe'?{id:123,is_bot:true}:method==='getChat'?{id:-100123,type:'channel',pinned_message:{chat:{id:-100123},message_id:7,caption:'Original'}}:{user:{id:123},status:'administrator'};return {ok:true,json:async()=>({ok:true,result})}};
 const args={row,business,tenantId:'1',env,networkGrant,request};
 const r=await publicationResults(args);assert.equal(r.status,'verified');assert.equal(r.text,'Original');assert.equal(r.receiptOnly,false);assert.deepEqual(r.metrics,{views:null,reactions:null});assert.equal(r.channelMembers,0);assert.equal(calls,4);
 assert.equal((await publicationResults({...args,tenantId:'9'})).status,'unavailable');assert.equal(calls,4);
 assert.equal((await publicationResults({...args,row:{...row,externalId:'-100124:7'}})).status,'unavailable');assert.equal(calls,4);
 const unpinned=await publicationResults({...args,row:{...row,externalId:'-100123:8'}});assert.equal(unpinned.receiptOnly,true);assert.equal(unpinned.text,null);
 for(const value of [-1,'12',1.5,null]){const invalid=await publicationResults({...args,request:async(url,opts)=>url.endsWith('/getChatMemberCount')?{ok:true,json:async()=>({ok:true,result:value})}:request(url,opts)});assert.equal(invalid.status,'verified');assert.equal(invalid.channelMembers,null);}
 const denied=await publicationResults({...args,request:async(url,opts)=>url.endsWith('/getChatMemberCount')?{ok:false,json:async()=>({ok:false})}:request(url,opts)});assert.equal(denied.status,'verified');assert.equal(denied.channelMembers,null);
 const {verifiedChannelMembers}=await import('./cp16/pautar.mjs');assert.equal(verifiedChannelMembers({status:'verified',channelMembers:0}),0);assert.equal(verifiedChannelMembers({status:'unavailable',channelMembers:4}),null);assert.equal(verifiedChannelMembers({status:'verified',channelMembers:-1}),null);
});

test('VP09 WhatsApp: only confirmed receipt events count, acceptance never means publication',async()=>{
 const {whatsappEvents}=require('./stage-publication-engine');
 const timestamp=String(Math.floor(Date.now()/1000));
 const body={entry:[{id:'123',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'456'},statuses:[{id:'wamid.test',status:'read',timestamp,recipient_id:'private'},{id:'bad',status:'read',timestamp},{id:'wamid.test',status:'unknown',timestamp}]}}]}]};
 assert.deepEqual(whatsappEvents(body),[{target:'whatsapp:123',phoneId:'456',externalId:'wamid.test',status:'read',at:new Date(Number(timestamp)*1000).toISOString()}]);
 const row={target:'whatsapp:123',status:'submitted',externalId:'wamid.test',waPhoneId:'456'};
 const args={row,business:{accounts},request:async()=>{throw Error('unexpected')}};
 const accepted=await publicationResults(args);assert.equal(accepted.status,'verified');assert.deepEqual(accepted.metrics,{sent:null,delivered:null,read:null});
 const read=await publicationResults({...args,row:{...row,waReadAt:new Date().toISOString()}});assert.equal(read.metrics.read,1);assert.equal(read.metrics.delivered,null);assert.equal(read.messageStatus,'Leído');
 assert.equal((await publicationResults({...args,business:{accounts:[]}})).status,'unavailable');
 const {publishedPreviewSlides}=await import('./cp16/pautar.mjs');
 const slide=publishedPreviewSlides({accounts},[{...row,mediaId:'1'}],'1')[0];assert.equal(slide.published,false);assert.equal(slide.receipt,true);
});
test('VP09 status persistence matches WABA, phone and message and rejects ambiguous ledger rows',async()=>{
 const {recordWhatsappEvents}=require('./stage-publication-engine');const calls=[];
 const pool={query:async(sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[]}}};
 const timestamp=String(Math.floor(Date.now()/1000));
 await recordWhatsappEvents(pool,{entry:[{id:'123',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'456'},statuses:[{id:'wamid.test',status:'delivered',timestamp}]}}]}]});
 const q=calls.find(x=>x.sql.startsWith('WITH matched'));
 assert.deepEqual(q.params.slice(0,3),['whatsapp:123','456','wamid.test']);assert.match(q.sql,/count\(\*\) FROM matched\)=1/);assert.match(q.sql,/wa_delivered_at=LEAST/);assert.match(q.sql,/p.tenant_id,p.brand_id,p.business_key/);
});

test('VP03/09: blocked schedules and accepted WhatsApp messages never imply dispatch or delivery',async()=>{
 const {previewSlides,publishedPreviewSlides}=await import('./cp16/pautar.mjs');
 const s={accounts};const row={targets:['facebook:123'],status:'blocked_provider',automaticDispatch:false};
 assert.equal(previewSlides(s,{},row)[0].status,'Programada · envío automático no habilitado');
 const accepted=publishedPreviewSlides(s,[{target:'whatsapp:123',mediaId:'1',externalId:'wamid.test',status:'submitted'}],'1')[0];
 assert.equal(accepted.status,'Aceptado por Meta · entrega no confirmada');assert.equal(accepted.published,false);assert.equal(accepted.receipt,true);
});

test('CD10 malformed WhatsApp entry containers are ignored without blocking valid callbacks',()=>{
 const {whatsappEvents}=require('./stage-publication-engine');
 for(const body of [null,{}, {entry:{}},{entry:42},{entry:'invalid'},{entry:[null,{}, {id:'123',changes:{}}]}]) assert.deepEqual(whatsappEvents(body),[]);
 const timestamp=String(Math.floor(Date.now()/1000));
 const valid={id:'123',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'456'},statuses:[null,{id:'wamid.test',status:'sent',timestamp}]}}]};
 assert.equal(whatsappEvents({entry:[null,{},valid]}).length,1);
});

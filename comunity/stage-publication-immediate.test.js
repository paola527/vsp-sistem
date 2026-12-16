'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,mount}=require('./stage-publication-immediate');
const business={brandId:'2',key:'facebook:3',accounts:[{platform:'facebook',accountId:'3',validity:'identity_verified'},{platform:'instagram',accountId:'4',validity:'disconnected'},{platform:'tiktok',accountId:'5',validity:'identity_verified'}]};
const body={mediaId:'7',text:'Oferta',type:'post',targets:['facebook:3'],consent:true};
test('PI validates explicit consent, exact linked destination and TikTok privacy',()=>{
 assert.equal(validate(body,business),null);
 assert.equal(validate({...body,consent:false},business),'INVALID_PUBLICATION');
 assert.equal(validate({...body,targets:['facebook:3','facebook:3']},business),'INVALID_PUBLICATION');
 assert.equal(validate({...body,targets:['instagram:4']},business),'CHANNEL_REQUIRED');
 assert.equal(validate({...body,targets:['facebook:9']},business),'CHANNEL_REQUIRED');
 assert.equal(validate({...body,targets:['tiktok:5']},business),'TIKTOK_SANDBOX_PRIVACY_REQUIRED');
 assert.equal(validate({...body,targets:['tiktok:5'],privacy:'SELF_ONLY'},business),null);
});
test('PI preflight reuses authoritative gallery and cannot report a send',async()=>{
 let handler,called;
 mount({app:{get:()=>{},post:(route,...args)=>{if(route.endsWith('/check'))handler=args.at(-1)}},cp16:{route:'/cp16',guard:[]},parse:()=>({session:'session'}),call:async(_,p)=>{called=p;return {status:200,data:{ok:true,item:{id:'7',type:'image'}}}},stageFail:(_,status,area,code)=>({status,code})});
 const req={body,cp16:{tenantId:'1',business}},res={set:()=>res,json:x=>x};
 const result=await handler(req,res);
 assert.equal(called.operation,'cp16_source');assert.equal(called.businessKey,business.key);assert.equal(called.tenantId,'1');
 assert.equal(result.published,false);assert.equal(result.dispatchEnabled,false);
 assert.equal((await handler({...req,body:{...body,type:'reel'}},res)).code,'MEDIA_FORMAT_INVALID');
});
test('PI immediate composer has no calendar time or enabled send; schedule remains separate',async()=>{
 const {pautar}=await import('./cp16/pautar.mjs');
 const s={intent:'publish',active:{brandId:'2'},items:[{id:'7',name:'Flyer',type:'image'}],item:{id:'7'},accounts:[{platform:'facebook',accountId:'3',name:'Página'}]};
 const html=pautar(s);
 assert.match(html,/Revisar publicación inmediata/);
 assert.match(html,/data-action="pa-send-immediate" disabled/);
 assert.doesNotMatch(html,/data-pfield="date"|data-pfield="hour"|Guardar programación/);
 assert.equal(s.pauta.mediaId,'7');assert.deepEqual(s.pauta.targets,[]);
 s.intent='schedule';assert.match(pautar(s),/Guardar programación/);
});

test('PI confirmed Facebook post requires provider post ID, never a simulation',async()=>{
 const {sendFacebook}=require('./stage-publication-immediate');
 const args={config:{version:'v22.0'},grant:{pageId:'3',pageToken:'fixture'},item:{url:'data:image/jpeg;base64,AAAA'},text:'Oferta'};
 const result=await sendFacebook({...args,request:async(url,opts)=>{assert.match(url,/\/3\/photos$/);assert.equal(opts.body.get('published'),'true');return {ok:true,json:async()=>({post_id:'3_123'})}}});
 assert.deepEqual(result,{status:'published',externalId:'3_123'});
 assert.equal((await sendFacebook({...args,request:async()=>({ok:true,json:async()=>({id:'123'})})})).status,'uncertain');
});
test('PI atomic reservation prevents duplicate external dispatch',async()=>{
 const {dispatch}=require('./stage-publication-immediate');let reserved=false,sends=0;
 const pool={query:async(sql)=>{if(sql.startsWith('INSERT')){if(reserved)return {rows:[]};reserved=true;return {rows:[{status:'sending'}]}}if(sql.startsWith('SELECT'))return {rows:[{status:'published',externalId:'3_123'}]};return {rows:[]}}};
 const arg={pool,scope:['1','2','facebook:3'],b:{mediaId:'7',text:'Oferta',type:'post',privacy:'PUBLIC'},item:{url:'data:image/jpeg;base64,AAAA'},target:'facebook:3',send:async()=>{sends++;return {status:'published',externalId:'3_123'}}};
 await dispatch(arg);const r=await dispatch(arg);assert.equal(sends,1);assert.equal(r.replayed,true);
});

test('PI distinguishes granted scopes from Page-specific grants',()=>{
 const {pagePublicationPermissions}=require('./stage-meta-checks');
 const d={scopes:['pages_manage_posts','pages_read_engagement']};
 assert.deepEqual(pagePublicationPermissions(d,'3'),{managePosts:true,readEngagement:true});
 assert.deepEqual(pagePublicationPermissions({scopes:['pages_read_engagement']},'3'),{managePosts:false,readEngagement:true});
 assert.deepEqual(pagePublicationPermissions({...d,granular_scopes:[{scope:'pages_manage_posts',target_ids:['9']}]},'3'),{managePosts:false,readEngagement:true});
 assert.deepEqual(pagePublicationPermissions({...d,granular_scopes:[{scope:'pages_read_engagement',target_ids:['9']}]},'3'),{managePosts:true,readEngagement:false});
 assert.deepEqual(pagePublicationPermissions({},'3'),{managePosts:false,readEngagement:false});
});

 test('PI reauthorization refuses loss of previously effective Page permissions',()=>{
 const {preservesPageScopes}=require('./stage-meta-checks');
 const old={scopes:['pages_read_engagement','pages_messaging']};
 assert.equal(preservesPageScopes(old,{scopes:[...old.scopes,'pages_manage_posts']},'3'),true);
 assert.equal(preservesPageScopes(old,{scopes:['pages_read_engagement','pages_manage_posts']},'3'),false);
 assert.equal(preservesPageScopes(old,{scopes:[...old.scopes,'pages_manage_posts'],granular_scopes:[{scope:'pages_messaging',target_ids:['4']}]},'3'),false);
 });
 test('PI OAuth upgrade is opt-in, Page-bound and independent from import',()=>{
 const fs=require('node:fs'),src=fs.readFileSync(require.resolve('../vsp-stage-unified-wiring'),'utf8');
 assert.match(src,/publication-meta-consent',\.\.\.cp16\.guard/);
 assert.match(src,/pages_manage_posts'\);\s*url\.searchParams\.set\('auth_type','rerequest'\)/);
 assert.match(src,/if\(context\.publicationPageId\)\{\s*\/\/ Revalidate/);
 assert.match(src,/GRANT_DOWNGRADE_DENIED/);
 assert.match(src,/WHERE tenant_id=\$1 AND fb_page_id=\$2 AND credential_encrypted=\$4 RETURNING fb_page_id/);
 });

test('PI shared engine reserves before concurrent network calls and does not resend an uncertain outcome',async()=>{
 const {dispatch}=require('./stage-publication-engine');
 let stored=null,calls=0,release,started;
 const entered=new Promise(r=>{started=r}),gate=new Promise(r=>{release=r});
 const pool={query:async(sql,args)=>{
   if(sql.startsWith('INSERT')){if(stored)return {rows:[]};stored={status:'sending'};return {rows:[stored]};}
   if(sql.startsWith('SELECT'))return {rows:[stored]};
   if(sql.startsWith('UPDATE')){stored={status:args[5],externalId:args[6],code:args[7]};return {rowCount:1,rows:[]};}
   return {rows:[]};
 }};
 const arg={pool,scope:['1','2','facebook:3'],b:{mediaId:'7',text:'Oferta',type:'post',privacy:'PUBLIC'},item:{url:'data:image/jpeg;base64,AAAA'},target:'facebook:3',send:async()=>{calls++;started();await gate;return {status:'submitted',externalId:'job-123'};}};
 const first=dispatch(arg);await entered;
 const concurrent=await dispatch(arg);assert.equal(concurrent.status,'sending');assert.equal(concurrent.replayed,true);
 release();const result=await first;assert.equal(result.status,'uncertain');assert.equal(result.externalId,undefined);
 assert.equal((await dispatch(arg)).status,'uncertain');assert.equal(calls,1);
});
test('PI shared engine never certifies a malformed provider ID or records a nonpublished ID',async()=>{
 const {dispatch}=require('./stage-publication-engine');
 for(const providerResult of [{status:'published',externalId:123},{status:'published',externalId:'  '},{status:'rejected',externalId:'invalid',code:'META_PROVIDER_REJECTED'},null]){
  let saved;
  const pool={query:async(sql,args)=>{if(sql.startsWith('INSERT'))return {rows:[{status:'sending'}]};if(sql.startsWith('UPDATE')){saved=args;return {rowCount:1,rows:[]}}return {rows:[]}}};
  const result=await dispatch({pool,scope:['1','2','facebook:3'],b:{mediaId:'7',text:'Oferta',type:'post',privacy:'PUBLIC'},item:{url:'data:image/jpeg;base64,AAAA'},target:'facebook:3',send:async()=>providerResult});
  assert.notEqual(result.status,'published');assert.equal(saved[6],null);
 }
});

test('PI-C03 Instagram transport stays disabled without explicit STAGE media configuration',()=>{
 const {supported,instagramMediaUrl}=require('./stage-publication-immediate');
 const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_INSTAGRAM_POSTING_MODE:'stage',VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX:'https://cdn.example.test/publish/'};
 const item={type:'image',url:'https://cdn.example.test/publish/a.jpg'},b={type:'post',privacy:'PUBLIC'};
 assert.equal(supported(b,item,'instagram:4',{}),false);
 assert.equal(supported(b,item,'instagram:4',env),true);
 assert.equal(supported(b,item,'facebook:3',{}),true);
 assert.equal(instagramMediaUrl(item,env),item.url);
 for(const url of ['data:image/jpeg;base64,AAAA','https://evil.example/publish/a.jpg','https://cdn.example.test/publish/a.png','https://cdn.example.test/private/a.jpg','https://cdn.example.test/publish/a.jpg?token=bad'])assert.throws(()=>instagramMediaUrl({...item,url},env),/INSTAGRAM_MEDIA_NOT_VERIFIED/);
});
test('PI-C03 Instagram uses container then publish and never certifies container ID alone',async()=>{
 const {sendInstagram}=require('./stage-publication-immediate');
 const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_INSTAGRAM_POSTING_MODE:'stage',VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX:'https://cdn.example.test/publish/'};
 const args={env,config:{version:'v22.0'},grant:{igId:'4',pageToken:'fixture'},item:{url:'https://cdn.example.test/publish/a.jpg'},text:'Oferta'};
 const calls=[];
 const result=await sendInstagram({...args,request:async(url,opts)=>{calls.push([url,JSON.parse(opts.body)]);return {ok:true,json:async()=>({id:calls.length===1?'11':'22'})}}});
 assert.deepEqual(result,{status:'published',externalId:'22'});
 assert.deepEqual(calls,[['https://graph.facebook.com/v22.0/4/media',{image_url:args.item.url,caption:'Oferta'}],['https://graph.facebook.com/v22.0/4/media_publish',{creation_id:'11'}]]);
 let n=0;
 const uncertain=await sendInstagram({...args,request:async()=>{n++;return {ok:true,json:async()=>n===1?{id:'11'}:{}}}});
 assert.equal(uncertain.status,'uncertain');assert.equal(uncertain.externalId,undefined);
});
test('PI-C03 Instagram requires the exact linked professional account and effective scopes',async()=>{
 const {instagramGrant}=require('./stage-publication-immediate');
 const business={pageId:'3',accounts:[{platform:'instagram',accountId:'4',validity:'identity_verified'}]};
 const scopes=['instagram_basic','instagram_content_publish','pages_read_engagement'];
 const base={tenantId:'1',target:'instagram:4',business,pool:{query:async(q,p)=>{assert.deepEqual(p,['1','3']);return {rows:[{credential_encrypted:'fixture'}]}}},unseal:()=>({tenantId:'1',pageId:'3',pageToken:'fixture'})};
 const config=(granted,igId)=>({appId:'9',appSecret:'fixture',version:'v22.0',request:async u=>({ok:true,json:async()=>u.pathname.endsWith('/debug_token')?{data:{is_valid:true,type:'PAGE',app_id:'9',profile_id:'3',scopes:granted}}:u.pathname.endsWith('/me')?{id:'3'}:{instagram_business_account:{id:igId}}})});
 assert.equal((await instagramGrant({...base,config:config(scopes,'4')})).igId,'4');
 await assert.rejects(instagramGrant({...base,config:config(scopes.slice(0,1),'4')}),/INSTAGRAM_REAUTHORIZE/);
 await assert.rejects(instagramGrant({...base,config:config(scopes,'5')}),/INSTAGRAM_IDENTITY_UNCONFIRMED/);
});

test('META-ORG organic scopes are independent of advertising and each other',()=>{
 const {pagePublicationPermissions,instagramPublicationPermissions,preservesPageScopes}=require('./stage-meta-checks');
 const fb={scopes:['pages_manage_posts','pages_read_engagement']};
 const ig={scopes:['instagram_basic','instagram_content_publish','pages_read_engagement'],granular_scopes:[{scope:'instagram_content_publish',target_ids:['4']}]};
 assert.deepEqual(pagePublicationPermissions(fb,'3'),{managePosts:true,readEngagement:true});
 assert.equal(instagramPublicationPermissions(fb,'3','4').publish,false);
 assert.deepEqual(instagramPublicationPermissions(ig,'3','4'),{basic:true,publish:true,readEngagement:true});
 assert.equal(pagePublicationPermissions(ig,'3').managePosts,false);
 assert.equal(instagramPublicationPermissions(ig,'3','5').publish,false);
 assert.equal(preservesPageScopes(ig,fb,'3','4'),false);
 assert.equal(preservesPageScopes(fb,ig,'3','4'),false);
 assert.equal(preservesPageScopes(ig,{...ig,scopes:[...ig.scopes,'pages_manage_posts']},'3','4'),true);
});


test('META-ORG Facebook renewal preserves Instagram target grants without an Instagram inventory lookup',()=>{
 const {preservesPageScopes}=require('./stage-meta-checks');
 const previous={scopes:['instagram_content_publish','pages_read_engagement'],granular_scopes:[{scope:'instagram_content_publish',target_ids:['4','5']}]};
 const next={...previous,scopes:[...previous.scopes,'pages_manage_posts']};
 assert.equal(preservesPageScopes(previous,next,'3'),true);
 assert.equal(preservesPageScopes(previous,{...next,scopes:['pages_read_engagement','pages_manage_posts']},'3'),false);
 assert.equal(preservesPageScopes(previous,{...next,granular_scopes:[{scope:'instagram_content_publish',target_ids:['4']}]},'3'),false);
 assert.equal(preservesPageScopes({...previous,granular_scopes:[]},next,'3'),false);
 const src=require('node:fs').readFileSync(require.resolve('../vsp-stage-unified-wiring'),'utf8');
 assert.match(src,/let igId;\s*if\(platform==='instagram'\)\{\s*const currentIg=await call/);
});


test('META-ORG C11 converts gallery image and only stores encrypted delivery after send',async()=>{
 const sharp=require('sharp');
 const {prepareInstagramMedia,deliverInstagramMedia}=require('./stage-publication-immediate');
 const prefix='https://vsp-sistem-bridge-stage.onrender.com/api/meta/presence-media/';
 const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_INSTAGRAM_POSTING_MODE:'stage',VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX:prefix};
 const raw=await sharp({create:{width:400,height:400,channels:3,background:'#123456'}}).png().toBuffer();
 const item={url:'data:image/png;base64,'+raw.toString('base64'),type:'image'};
 const prepared=await prepareInstagramMedia(item,env);
 assert.match(prepared.data,/^data:image\/jpeg;base64,/);
 const meta=await sharp(Buffer.from(prepared.data.split(',')[1],'base64')).metadata();
 assert.equal(meta.format,'jpeg');
 let stores=0;const pool={},seal=x=>x;
 const store=async(p,s,o,d)=>{stores++;assert.equal(p,pool);assert.equal(s,seal);assert.equal(o,'https://vsp-sistem-bridge-stage.onrender.com');assert.equal(d,prepared.data);return prefix+'a'.repeat(64)};
 assert.equal(stores,0);
 await assert.rejects(deliverInstagramMedia({prepared,item,pool,env,store}),/INSTAGRAM_MEDIA_NOT_VERIFIED/);
 assert.equal(stores,0);
 const sent=await deliverInstagramMedia({prepared,item,pool,seal,env,store});
 assert.equal(stores,1);assert.equal(sent.url,prefix+'a'.repeat(64)+'.jpg');
 assert.match(item.url,/^data:image\/png/);
 await assert.rejects(prepareInstagramMedia({...item,url:'data:image/png;base64,AAAA'},env),/INSTAGRAM_MEDIA_NOT_VERIFIED/);
 await assert.rejects(prepareInstagramMedia(item,{}),/INSTAGRAM_POSTING_DISABLED/);
 const src=require('node:fs').readFileSync(require.resolve('../vsp-stage-unified-wiring'),'utf8');
 assert.match(src,/stage-publication-immediate'\)\.mount\(\{app,cp16,parse,call,stageFail,unseal,seal,config:/);
});

test('VP09 private WhatsApp dispatch requires a single verified destination and explicit template contract',()=>{
 const {validate,supported}=require('./stage-publication-immediate');
 const wa={accounts:[{platform:'whatsapp',accountId:'123',validity:'identity_verified'}]};
 const b={...body,text:'',targets:['whatsapp:123'],privacy:'PRIVATE_MESSAGE',recipient:'5219991234567'};
 const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_WHATSAPP_POSTING_MODE:'stage'};
 assert.equal(validate(b,wa),null);
 for(const x of [{privacy:'PUBLIC'},{recipient:'invalid'},{text:'Texto no admitido'}])assert.equal(validate({...b,...x},wa),'WHATSAPP_PRIVATE_TEMPLATE_REQUIRED');
 assert.equal(supported(b,{type:'image'},b.targets[0],{}),false);
 assert.equal(supported(b,{type:'image'},b.targets[0],env),true);
});
test('VP09 private message acceptance is persisted as submitted, not published, and cannot be replayed',async()=>{
 const {dispatch}=require('./stage-publication-engine');
 let stored=null,sends=0;
 const pool={query:async(sql,args)=>{
  if(sql.startsWith('INSERT')){if(stored)return {rows:[]};assert.equal(args[7],'456');stored={status:'sending'};return {rows:[stored]};}
  if(sql.startsWith('SELECT'))return {rows:[stored]};
  if(sql.startsWith('UPDATE')){stored={status:args[5],externalId:args[6],code:args[7]};return {rowCount:1,rows:[]};}
  return {rows:[]};
 }};
 const arg={pool,scope:['1','2','whatsapp:123'],b:{mediaId:'7',text:'',type:'post',privacy:'PRIVATE_MESSAGE'},item:{url:'data:image/jpeg;base64,AAAA'},target:'whatsapp:123',grant:{platform:'whatsapp',accountId:'123',phoneId:'456',confirmation:'verified'},send:async()=>{sends++;return {status:'submitted',submissionId:'wamid.test'}}};
 assert.equal((await dispatch(arg)).status,'submitted');assert.equal(stored.externalId,'wamid.test');
 assert.equal((await dispatch(arg)).replayed,true);assert.equal(sends,1);
});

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

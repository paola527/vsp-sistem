'use strict';
// PI: existing gallery and CP16 authorization are authoritative.
// Identity verification alone is not authorization to send.
const {mediaCompatible}=require('./stage-publication-schedules');
const exportsForCampaign=require('./campaign-exports');
const publicationEngine=require('./stage-publication-engine');
const additional=require('./stage-publication-additional');
const {pageAccess,pagePublicationPermissions,readGraph,instagramPublicationPermissions}=require('./stage-meta-checks');
const id=/^[1-9]\d{0,18}$/;
const stageOrigin='https://vsp-sistem-bridge-stage.onrender.com';
const stageMediaPrefix=stageOrigin+'/api/meta/presence-media/';
async function prepareInstagramMedia(item,env=process.env){
 if(!instagramEnabled(env))throw code('INSTAGRAM_POSTING_DISABLED');
 if(!String(item.url||'').startsWith('data:'))return {url:instagramMediaUrl(item,env)};
 // Reuse the existing encrypted, expiring media delivery; never persist a public gallery original.
 if(env.VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX!==stageMediaPrefix)throw code('INSTAGRAM_MEDIA_NOT_VERIFIED');
 try{
  let input=image(item);
  const sharp=require('sharp');
  const open=bytes=>sharp(bytes,{limitInputPixels:16000000,failOn:'error'});
  let img=open(input.bytes);
  let m=await img.metadata();
  if(!['png','jpeg','webp'].includes(m.format)||(m.pages||1)!==1)throw Error('format');
  const fitted=await require('./media-sizes').instagramSource(item,m.width,m.height);
  if(fitted!==item){input=image(fitted);img=open(input.bytes);m=await img.metadata()}
  for(const quality of [85,70,55,40]){
   const {data,info}=await img.clone().rotate().flatten({background:'#ffffff'}).resize({width:1440,height:1800,fit:'inside',withoutEnlargement:true}).jpeg({quality}).toBuffer({resolveWithObject:true});
   if(info.width<320||info.width/info.height<0.8||info.width/info.height>1.91)throw Error('dimensions');
   if(data.length<=1572864)return {data:'data:image/jpeg;base64,'+data.toString('base64')};
  }
 }catch{}
 throw code('INSTAGRAM_MEDIA_NOT_VERIFIED');
}
async function deliverInstagramMedia({prepared,item,pool,seal,env,store}){
 if(prepared.url)return {...item,url:prepared.url};
 if(!prepared.data||typeof seal!=='function'||env.VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX!==stageMediaPrefix)throw code('INSTAGRAM_MEDIA_NOT_VERIFIED');
 const url=await store(pool,seal,stageOrigin,prepared.data);
 const delivered={...item,url:url+'.jpg'};
 instagramMediaUrl(delivered,env);
 return delivered;
}
function validate(body,business){
 if(!body||typeof body.mediaId!=='string'||!id.test(body.mediaId)||typeof body.text!=='string'||body.text.length>2200||(!['post','story','reel','video'].includes(body.type)&&!(body.campaignId&&body.type==='carousel'))||body.consent!==true||!Array.isArray(body.targets)||!body.targets.length||body.targets.length>12||new Set(body.targets).size!==body.targets.length)return 'INVALID_PUBLICATION';
 const authorized=(business.accounts||[]).filter(a=>a.validity==='identity_verified').map(a=>a.platform+':'+a.accountId);
 if(body.targets.some(t=>typeof t!=='string'||!authorized.includes(t)))return 'CHANNEL_REQUIRED';
 if(body.targets.some(t=>t.startsWith('whatsapp:'))&&(body.targets.length!==1||body.privacy!=='PRIVATE_MESSAGE'||body.text.trim()!==''||!['post','video'].includes(body.type)||typeof body.recipient!=='string'||!/^[1-9]\d{6,14}$/.test(body.recipient)))return 'WHATSAPP_PRIVATE_TEMPLATE_REQUIRED';
 if(body.targets.some(t=>t.startsWith('tiktok:'))&&body.privacy!=='SELF_ONLY')return 'TIKTOK_SANDBOX_PRIVACY_REQUIRED';
 return null;
}
const code=(c)=>Object.assign(Error(c),{code:c});
// Instagram photo dispatch is opt-in, STAGE-only, and needs an authoritative JPEG URL.
const instagramEnabled=(env=process.env)=>env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&env.VSP_INSTAGRAM_POSTING_MODE==='stage'&&Boolean(env.VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX);
function instagramMediaUrl(item,env=process.env){
 if(!instagramEnabled(env))throw code('INSTAGRAM_POSTING_DISABLED');
 let u,p;
 try{u=new URL(item.url);p=new URL(env.VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX)}catch{throw code('INSTAGRAM_MEDIA_NOT_VERIFIED')}
 if(p.protocol!=='https:'||p.username||p.password||p.search||p.hash||!p.pathname.endsWith('/')||u.origin!==p.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(p.pathname)||!/^[/a-zA-Z0-9_-]+[.](jpg|jpeg)$/.test(u.pathname))throw code('INSTAGRAM_MEDIA_NOT_VERIFIED');
 return u.href;
}
const supported=(b,item,target,env=process.env)=>(b.type==='post'&&item.type==='image'&&b.privacy==='PUBLIC'&&(target.startsWith('facebook:')||target.startsWith('instagram:')&&instagramEnabled(env)))||additional.supports(b,item,target,env);
function image(item){
 const v=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item.url||'');
 if(!v||v[2].length>12000000)throw code('MEDIA_FORMAT_INVALID');
 return {mime:'image/'+v[1],bytes:Buffer.from(v[2],'base64')};
}
async function facebookGrant({pool,unseal,config,tenantId,target,readOnly=false}){
 const pageId=target.split(':')[1];
 if(!/^[1-9]\d{0,31}$/.test(pageId)||!config?.appId||!config?.appSecret)throw code('META_REAUTHORIZE');
 const r=await pool.query('SELECT credential_encrypted FROM vsp_stage_meta_page_credentials WHERE tenant_id=$1 AND fb_page_id=$2',[tenantId,pageId]);
 if(r.rows.length!==1)throw code('META_REAUTHORIZE');
 const g=unseal(r.rows[0].credential_encrypted);
 if(g.tenantId!==tenantId||g.pageId!==pageId||!g.pageToken)throw code('META_REAUTHORIZE');
 const d=await pageAccess(config,g);
 const permissions=pagePublicationPermissions(d,pageId);
 if(!permissions.readEngagement||(!readOnly&&!permissions.managePosts))throw code('META_REAUTHORIZE');
 return g;
}
async function sendFacebook({config,grant,item,text,request=fetch}){
 const media=image(item),form=new FormData();
 form.set('source',new Blob([media.bytes],{type:media.mime}),'flyer.'+media.mime.split('/')[1]);
 form.set('message',text);form.set('published','true');
 try{
  const response=await request('https://graph.facebook.com/'+config.version+'/'+grant.pageId+'/photos',{method:'POST',headers:{Authorization:'Bearer '+grant.pageToken},body:form,redirect:'error',signal:AbortSignal.timeout(20000)});
  const d=await response.json();
  if(!response.ok||d.error)return {status:response.status>=500||response.status===429?'uncertain':'rejected',code:d.error?.code===190?'META_REAUTHORIZE':'META_PROVIDER_REJECTED'};
  if(typeof d.post_id!=='string'||!/^\d+_\d+$/.test(d.post_id)||!d.post_id.startsWith(grant.pageId+'_'))return {status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'};
  return {status:'published',externalId:d.post_id};
 }catch{return {status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
}
async function instagramGrant({pool,unseal,config,tenantId,target,business,readOnly=false}){
 const igId=target.split(':')[1],pageId=business?.pageId;
 if(!/^[1-9]\d{0,31}$/.test(igId||'')||!/^[1-9]\d{0,31}$/.test(pageId||'')||!business.accounts.some(a=>a.platform==='instagram'&&a.accountId===igId&&a.validity==='identity_verified')||!config?.appId||!config?.appSecret)throw code('INSTAGRAM_REAUTHORIZE');
 const r=await pool.query('SELECT credential_encrypted FROM vsp_stage_meta_page_credentials WHERE tenant_id=$1 AND fb_page_id=$2',[tenantId,pageId]);
 if(r.rows.length!==1)throw code('INSTAGRAM_REAUTHORIZE');
 const g=unseal(r.rows[0].credential_encrypted);
 if(g.tenantId!==tenantId||g.pageId!==pageId||!g.pageToken)throw code('INSTAGRAM_REAUTHORIZE');
 const d=await pageAccess(config,g);
 const permissions=instagramPublicationPermissions(d,pageId,igId);
 if(!permissions.basic||!permissions.readEngagement||(!readOnly&&!permissions.publish))throw code('INSTAGRAM_REAUTHORIZE');
 const link=await readGraph(config,pageId,g.pageToken,{fields:'instagram_business_account{id}'});
 if(link?.instagram_business_account?.id!==igId)throw code('INSTAGRAM_IDENTITY_UNCONFIRMED');
 return {...g,igId};
}
async function sendInstagram({config,grant,item,text,env=process.env,request=fetch}){
 const imageUrl=instagramMediaUrl(item,env);
 if(!/^v\d+\.\d+$/.test(config?.version||'')||!/^[1-9]\d{0,31}$/.test(grant?.igId||'')||!grant?.pageToken)throw code('INSTAGRAM_REAUTHORIZE');
 const root='https://graph.facebook.com/'+config.version+'/';
 const validId=x=>typeof x==='string'&&/^[1-9]\d{0,31}$/.test(x);
 async function post(edge,body){
  const r=await request(root+grant.igId+'/'+edge,{method:'POST',headers:{Authorization:'Bearer '+grant.pageToken,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
  const d=await r.json();
  if(!r.ok||d?.error)return {failure:{status:r.status>=500||r.status===429?'uncertain':'rejected',code:d?.error?.code===190?'INSTAGRAM_REAUTHORIZE':'INSTAGRAM_PROVIDER_REJECTED'}};
  if(!validId(d?.id))return {failure:{status:'uncertain',code:'PROVIDER_ID_UNCONFIRMED'}};
  return {id:d.id};
 }
 try{
  const container=await post('media',{image_url:imageUrl,caption:text});
  if(container.failure)return container.failure;
  const published=await post('media_publish',{creation_id:container.id});
  if(published.failure)return published.failure;
  return {status:'published',externalId:published.id};
 }catch{return {status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'}}
}
// Retain the existing immediate API while sharing the durable dispatch primitive.
const dispatch=args=>publicationEngine.dispatch({...args,send:args.send||sendFacebook});
const {ensure}=publicationEngine;

// VP: only query provider IDs recovered from the authenticated business's dispatch ledger.
const metric=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:typeof n==='string'&&/^\d{1,18}$/.test(n)?n:null;
async function publicationResults({row,business,pool,unseal,config,tenantId,request=fetch,grantFor=facebookGrant,igGrantFor=instagramGrant,networkGrant=additional.storedGrant,env=process.env}){
 const [platform,accountId]=row.target.split(':');
 const unavailable={status:'unavailable',metrics:{}};
 if(!(row.status==='published'||platform==='whatsapp'&&row.status==='submitted')||!row.externalId||!business.accounts.some(a=>a.platform===platform&&a.accountId===accountId&&a.validity==='identity_verified'))return unavailable;
 const externalId=row.externalId;
 const get=async(url,token,body)=>{
  const r=await request(url,{headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  const d=await r.json();if(!r.ok||d.error&&d.error.code!=='ok')throw Error('RESULTS_UNAVAILABLE');return d;
 };
 try{
  const args={pool,unseal,config,tenantId,target:row.target,business};
  if(platform==='whatsapp')return publicationEngine.whatsappReceipt(row)||unavailable;
  let text,metrics,videoId,title;
  if(platform==='facebook'){
   if(!/^\d+_\d+$/.test(externalId)||!externalId.startsWith(accountId+'_'))return unavailable;
   const g=await grantFor({...args,readOnly:true});
   const d=await get('https://graph.facebook.com/'+config.version+'/'+externalId+'?fields=id,message,reactions.limit(0).summary(true),comments.limit(0).summary(true),shares',g.pageToken);
   if(d.id!==externalId)return unavailable;
   text=d.message;metrics={reactions:metric(d.reactions?.summary?.total_count),comments:metric(d.comments?.summary?.total_count),shares:metric(d.shares?.count)};
  }else if(platform==='instagram'){
   if(!/^\d{1,32}$/.test(externalId))return unavailable;
   const g=await igGrantFor({...args,readOnly:true});
   const d=await get('https://graph.facebook.com/'+config.version+'/'+externalId+'?fields=id,owner,caption,like_count,comments_count',g.pageToken);
   if(d.id!==externalId||String(d.owner?.id)!==accountId)return unavailable;
   text=d.caption;metrics={likes:metric(d.like_count),comments:metric(d.comments_count)};
  }else if(platform==='youtube'){
   if(!/^[A-Za-z0-9_-]{11}$/.test(externalId))return unavailable;
   const g=await networkGrant(args);
   const d=await get('https://youtube.googleapis.com/youtube/v3/videos?part=snippet%2Cstatistics&id='+externalId,g.accessToken);
   const v=d.items?.[0];if(d.items?.length!==1||v.id!==externalId||v.snippet?.channelId!==accountId)return unavailable;
   text=v.snippet.description;title=v.snippet.title;videoId=v.id;metrics={views:metric(v.statistics?.viewCount),likes:metric(v.statistics?.likeCount),comments:metric(v.statistics?.commentCount)};
  }else if(platform==='tiktok'){
   if(!/^\d{1,32}$/.test(externalId))return unavailable;
   const g=await networkGrant(args);if(!g.permissions?.includes('video.list'))return unavailable;
   const d=await get('https://open.tiktokapis.com/v2/video/query/?fields=id,title,video_description,view_count,like_count,comment_count,share_count',g.accessToken,{filters:{video_ids:[externalId]}});
   const v=d.data?.videos?.[0];if(d.error?.code!=='ok'||d.data?.videos?.length!==1||v.id!==externalId)return unavailable;
   text=v.video_description;title=v.title;videoId=v.id;metrics={views:metric(v.view_count),likes:metric(v.like_count),comments:metric(v.comment_count),shares:metric(v.share_count)};
  }else if(platform==='telegram'){
   return await additional.telegramPublicationRead({...args,externalId,env},{request,loadGrant:networkGrant});
  }else return unavailable;
  return {status:'verified',metrics,text:typeof text==='string'?text.slice(0,5000):null,title:typeof title==='string'?title.slice(0,500):null,videoId,checkedAt:new Date().toISOString()};
 }catch{return unavailable}
}

function mount({app,cp16,parse,call,stageFail,unseal,seal,config,storeMedia=require('./stage-page-creator').addMedia,grantFor=facebookGrant,send=sendFacebook,igGrantFor=instagramGrant,igSend=sendInstagram,env=process.env}){
 const path=cp16.route+'/publication-immediate';
 const scope=req=>[req.cp16.tenantId,String(req.cp16.business.brandId),req.cp16.business.key];
 async function run(req,res,write){
  const fail=(status,c)=>stageFail(res,status,'publication_immediate',c);
  const b=req.body,sourceBusiness=req.cp16.business;
  const campaign=b?.campaignId!==undefined;
  const business=campaign?exportsForCampaign.destination(req.cp16,b):sourceBusiness;
  if(!business)return fail(403,'CHANNEL_REQUIRED');
  const invalid=validate(b,business);
  if(invalid)return fail(invalid==='CHANNEL_REQUIRED'?403:400,invalid);
  if(b.privacy==='PRIVATE_MESSAGE'&&!b.targets.every(t=>t.startsWith('whatsapp:')))return fail(400,'WHATSAPP_PRIVATE_TEMPLATE_REQUIRED');
  if(write&&(b.sendConsent!==true||!['PUBLIC','PRIVATE_MESSAGE'].includes(b.privacy)||b.privacy==='PRIVATE_MESSAGE'&&!b.targets.every(t=>t.startsWith('whatsapp:'))))return fail(400,'SEND_CONSENT_REQUIRED');
  try{
   const ids=campaign?await exportsForCampaign.authorizedMedia(app.locals.vspQaPool,scope(req),b):[b.mediaId];
   if(!ids)return fail(403,'CAMPAIGN_ASSET_MISMATCH');
   const items=[];
   for(const mediaId of ids){
    const source=await call('comunity',{operation:'cp16_source',session:parse(req).session,tenantId:req.cp16.tenantId,brandId:sourceBusiness.brandId,businessKey:sourceBusiness.key,mediaId});
    if(source.status!==200||source.data?.ok!==true||String(source.data.item?.id)!==mediaId)return fail([403,404].includes(source.status)?source.status:503,'MEDIA_UNAVAILABLE');
    items.push(source.data.item);
   }
   const item=items[0];
   if(!mediaCompatible(item,b))return fail(400,'MEDIA_FORMAT_INVALID');
   const pool=app.locals?.vspQaPool,cfg=config?.(),targets=[];
   for(const target of b.targets){
    const extended=campaign&&['story','reel','carousel'].includes(b.type)&&/^(facebook|instagram):/.test(target);
    if(extended){
     const ig=target.startsWith('instagram:');
     if(ig&&!instagramEnabled(env)){targets.push({target,status:'blocked',code:'INSTAGRAM_POSTING_DISABLED'});continue}
     const parts=[];
     let grant,movie;
     try{
      grant=await (ig?igGrantFor:grantFor)({pool,unseal,config:cfg,tenantId:req.cp16.tenantId,target,business});
      if(b.type==='carousel'){
       for(const asset of items){
        if(asset.type!=='image')throw code('MEDIA_FORMAT_INVALID');
        if(ig)parts.push(await prepareInstagramMedia(asset,env));
        else parts.push(image(asset).bytes);
       }
      }else movie=additional.bytes(item,'video').data;
     }catch(e){
      targets.push({target,status:'blocked',code:['META_REAUTHORIZE','INSTAGRAM_REAUTHORIZE','MEDIA_FORMAT_INVALID','INSTAGRAM_MEDIA_NOT_VERIFIED'].includes(e.code)?e.code:'PERMISSION_UNCONFIRMED'});
      continue;
     }
     if(!write){targets.push({target,status:'ready',code:'PERMISSION_VERIFIED'});continue}
     try{
      const result=await dispatch({pool,scope:scope(req),b,item,target,grant,config:cfg,send:async args=>{
       const images=[];
       for(const [i,part] of parts.entries())images.push(ig?(await deliverInstagramMedia({prepared:part,item:items[i],pool,seal,env,store:storeMedia})).url:part);
       return require('./campaign-meta').publish({...args,kind:b.type,images,movie});
      }});
      targets.push(result);
     }catch{targets.push({target,status:'uncertain',code:'RECORD_UNCONFIRMED'})}
     continue;
    }
    if(!supported(b,item,target,env)){targets.push({target,status:'blocked',code:target.startsWith('instagram:')&&b.type==='post'&&item.type==='image'&&b.privacy==='PUBLIC'?'INSTAGRAM_POSTING_DISABLED':'PROVIDER_OR_FORMAT_NOT_ENABLED'});continue;}
    let grant,prepared;
    const ig=target.startsWith('instagram:'),wa=target.startsWith('whatsapp:'),other=additional.supports(b,item,target,env);
    try{if(other){grant=await additional.preflight({pool,unseal,tenantId:req.cp16.tenantId,target,business,b,item,env});if(write&&wa&&b.confirmedDestinations?.[target]!==grant.confirmation)throw code('WHATSAPP_DESTINATION_CHANGED');if(write&&target.startsWith('telegram:')&&b.confirmedDestinations?.[target]!==grant.chatId+'|'+grant.destination)throw code('TELEGRAM_DESTINATION_CHANGED');}else{if(!ig)image(item);grant=await (ig?igGrantFor:grantFor)({pool,unseal,config:cfg,tenantId:req.cp16.tenantId,target,business});if(ig)prepared=await prepareInstagramMedia(item,env);}}
    catch(e){targets.push({target,status:'blocked',code:['MEDIA_FORMAT_INVALID','META_REAUTHORIZE','PAGE_TOKEN_EXPIRED','TOKEN_EXPIRED_OR_REVOKED','META_PERMISSION_DENIED','INSTAGRAM_MEDIA_NOT_VERIFIED','INSTAGRAM_REAUTHORIZE','INSTAGRAM_IDENTITY_UNCONFIRMED','INSTAGRAM_POSTING_DISABLED','NETWORK_REAUTHORIZE','CHANNEL_REQUIRED','YOUTUBE_UPLOAD_SCOPE_REQUIRED','YOUTUBE_AUDIENCE_REQUIRED','YOUTUBE_TITLE_INVALID','YOUTUBE_CHANNEL_UNCONFIRMED','TELEGRAM_CAPTION_TOO_LONG','TELEGRAM_CHANNEL_REQUIRED','TELEGRAM_CHANNEL_UNCONFIRMED','TELEGRAM_DESTINATION_CHANGED','WHATSAPP_DESTINATION_CHANGED','WHATSAPP_RECIPIENT_CONSENT_REQUIRED','WHATSAPP_REAUTHORIZE','WHATSAPP_PHONE_UNCONFIRMED','WHATSAPP_TEMPLATE_REQUIRED','WHATSAPP_AUTHORITY_UNCONFIRMED'].includes(e.code)?e.code:'PERMISSION_UNCONFIRMED'});continue;}
    if(!write){targets.push({target,status:'ready',code:'PERMISSION_VERIFIED',...(other?{destination:grant.destination,...(wa?{destinationConfirmation:grant.confirmation}:grant.chatId?{destinationConfirmation:grant.chatId+'|'+grant.destination}:{})}:{})});continue;}
    try{targets.push(await dispatch({pool,scope:scope(req),b,item,target,grant,config:cfg,send:other?additional.send:ig?async args=>igSend({...args,item:await deliverInstagramMedia({prepared,item:args.item,pool,seal,env,store:storeMedia}),env}):send}));}
    catch{targets.push({target,status:'uncertain',code:'RECORD_UNCONFIRMED'});}
   }
   return res.set('Cache-Control','no-store').json({ok:true,mediaId:b.mediaId,dispatchEnabled:!write&&targets.some(r=>r.status==='ready'),published:write&&targets.every(r=>r.status==='published'),targets});
  }catch{return fail(503,'PUBLICATION_CHECK_UNAVAILABLE')}
 }
 app.post(path+'/check',...cp16.guard,(req,res)=>run(req,res,false));
 app.post(path+'/send',...cp16.guard,(req,res)=>run(req,res,true));
 app.post(path+'/results',...cp16.guard,async(req,res)=>{
  const b=req.body||{},business=req.cp16.business;
  if(typeof b.mediaId!=='string'||!id.test(b.mediaId)||typeof b.target!=='string'||typeof b.externalId!=='string'||b.externalId.length>256||!business.accounts.some(a=>a.validity==='identity_verified'&&a.platform+':'+a.accountId===b.target))return stageFail(res,403,'publication_results','CHANNEL_REQUIRED');
  try{
   const pool=app.locals.vspQaPool;await ensure(pool);
   const q=await pool.query("SELECT target,status,external_id AS \"externalId\" FROM vsp_cp16_immediate_publications WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND media_id=$4 AND target=$5 AND external_id=$6 AND (status='published' OR (target LIKE 'whatsapp:%' AND status='submitted')) LIMIT 1",[...scope(req),b.mediaId,b.target,b.externalId]);
   if(!q.rows.length)return stageFail(res,404,'publication_results','PUBLICATION_NOT_FOUND');
   const row=q.rows[0];
   if(row.target.startsWith('whatsapp:')){
    await publicationEngine.ensureWhatsapp(pool);
    const wa=await pool.query('SELECT wa_phone_id AS "waPhoneId",wa_sent_at AS "waSentAt",wa_delivered_at AS "waDeliveredAt",wa_read_at AS "waReadAt",wa_failed_at AS "waFailedAt" FROM vsp_cp16_immediate_publications WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND media_id=$4 AND target=$5 AND external_id=$6 AND status=$7',[...scope(req),b.mediaId,b.target,b.externalId,'submitted']);
    if(wa.rows.length===1)Object.assign(row,wa.rows[0]);
   }
   const result=await publicationResults({row,business,pool,unseal,config:config?.(),tenantId:req.cp16.tenantId,grantFor,igGrantFor,env});
   return res.set('Cache-Control','no-store').json({ok:true,...result});
  }catch{return stageFail(res,503,'publication_results','RESULTS_UNAVAILABLE')}
 });
 app.get(path,...cp16.guard,async(req,res)=>{
  try{const pool=app.locals.vspQaPool;await ensure(pool);
   const r=await pool.query('SELECT target,media_id AS "mediaId",title,status,external_id AS "externalId",code,created_at AS "createdAt" FROM vsp_cp16_immediate_publications WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 ORDER BY created_at DESC LIMIT 500',scope(req));
   return res.set('Cache-Control','no-store').json({ok:true,rows:r.rows});
  }catch{return stageFail(res,503,'publication_immediate','STORAGE_UNAVAILABLE')}
 });
}
module.exports={validate,mount,supported,facebookGrant,sendFacebook,dispatch,instagramEnabled,instagramMediaUrl,instagramGrant,sendInstagram,prepareInstagramMedia,deliverInstagramMedia,publicationResults};

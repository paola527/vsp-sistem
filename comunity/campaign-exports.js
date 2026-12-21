'use strict';
const {createHash}=require('node:crypto');
const {formats,videos,encode,verifyJPEG}=require('./campaign-media');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const names={feed:'Flyer',square:'Cuadrado',display:'Display cuadrado',landscape:'Display horizontal',story:'Historia',end:'Cierre',
 vertical:'Clip vertical',wide:'Clip horizontal',animated:'Flyer animado',reel:'Reel',horizontal:'Video horizontal'};
function slots(count=5){
 return [...Object.keys(formats).filter(k=>k!=='story2'&&(!k.startsWith('card')||Number(k.slice(4))<=count)),...Object.keys(videos)];
}
function requestId(args,row,slot){
 const hex=createHash('sha256').update(JSON.stringify(['campaign-v1',...args,row.id,row.flyerRequest,row.plan.slides||5,slot,
  ['horizontal','reel'].includes(slot)?row.videoRequest:''])).digest('hex');
 return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-');
}
// Scope and campaign IDs always come from the same guarded request. No cross-business asset lookup.
async function inventory(db,args,id){
 const row=(await db.query('SELECT id,plan,review,flyer_request AS "flyerRequest",video_request AS "videoRequest" FROM vsp_cp16_campaigns WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4',[...args,id])).rows[0];
 if(!row)return null;
 const keys=Object.fromEntries(slots(row.plan.slides).map(k=>[k,requestId(args,row,k)]));
 const ids=new Map(Object.entries({...keys,original:row.flyerRequest,omni:row.videoRequest}).map(([key,value])=>[value,key]));
 const media=await db.query('SELECT id::text,request_id,kind FROM vsp_cp16_media WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND request_id=ANY($4::uuid[]) AND saved_at IS NOT NULL AND NOT replaced',[...args,[...ids.keys()]]);
 const saved={};
 for(const item of media.rows){
  const key=ids.get(item.request_id);
  if(key&&item.kind===(key==='original'?'flyer':'import'))saved[key]=item.id;
 }
 return {row,saved,keys};
}
function inputs(slot,n){
 if(slot==='vertical')return Array.from({length:n},(_,i)=>'card'+(i+1));
 if(slot==='wide')return ['landscape','square','display'];
 if(slot==='animated')return ['story'];
 return ['omni'];
}
const editable={
 facebook:['feed','card1','reel','animated','story','story2','end','vertical','square'],instagram:['feed','card1','reel','animated','story','story2','end','vertical','square'],
 youtube:['reel','horizontal','vertical','wide'],telegram:['feed','reel'],whatsapp:['story','reel','story2','end','vertical'],
 tiktok:['story','reel','story2','end','vertical'],ads:['landscape','display']
};
async function saveReview(db,args,id,rev,changes){
 if(!Number.isSafeInteger(rev)||rev<0||!changes||typeof changes!=='object'||Array.isArray(changes))return null;
 const clean={},expected=new Map();
 for(const [key,value] of Object.entries(changes)){
  const [platform,slot]=key.split('.');
  if(!Object.hasOwn(editable,platform)||!editable[platform].includes(slot)||key!==platform+'.'+slot||
     !value||typeof value.text!=='string'||value.text.length>(platform==='telegram'?1024:2200)||
     (slot==='animated'&&value.text)||!Array.isArray(value.ids))return null;
  const ids=value.ids;
  if(slot==='card1'?ids.length<5||ids.length>8:ids.length!==1)return null;
  if(new Set(ids).size!==ids.length)return null;
  for(const media of ids){
   if(typeof media!=='string'||!/^\d{1,18}$/.test(media))return null;
   const video=['reel','animated','horizontal','vertical','wide'].includes(slot);
   if(expected.has(media)&&expected.get(media)!==video)return null;
   expected.set(media,video);
  }
  clean[key]={ids,text:value.text,validated:value.validated===true};
 }
 if(expected.size){
  const assets=await db.query(`SELECT id::text,media_url LIKE 'data:video/mp4%' AS video FROM vsp_cp16_media
   WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=ANY($4::bigint[])
   AND saved_at IS NOT NULL AND NOT replaced`,[...args,[...expected.keys()]]);
  if(assets.rows.length!==expected.size||assets.rows.some(m=>expected.get(m.id)!==m.video))return null;
 }
 const review={rev:rev+1,changes:clean};
 const updated=await db.query(`UPDATE vsp_cp16_campaigns SET review=review||$5::jsonb
   WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4
   AND coalesce((review->>'rev')::int,0)=$6 RETURNING id`,[...args,id,JSON.stringify(review),rev]);
 return updated.rows.length?review:null;
}
function mount({app,cp16,store,creative,stageFail}){
 const path=cp16.route+'/creative/campaign/:id/pack';
 app.post(path,...cp16.guard,async(req,res)=>{
  const fail=(status,code)=>stageFail(res,status,'campaign',code);
  const {business,tenantId}=req.cp16;
  const {slot,brandId,image,approved}=req.body||{},id=req.params.id;
  if(req.vspSession.source!=='comunity'||!business?.brandId||String(business.brandId)!==brandId||
     !['owner','admin'].includes(req.cp16.tenant?.role))return fail(403,'BRAND_FORBIDDEN');
  if(!uuid.test(id)||typeof slot!=='string'||(slot!=='list'&&approved!==true))return fail(400,'INVALID_REQUEST');
  const send=body=>res.set('Cache-Control','no-store').json({ok:true,...body});
  try{
   const found=await store(req,(db,args)=>inventory(db,args,id));
   if(!found)return fail(404,'CAMPAIGN_MISSING');
   const {saved,row,keys}=found;
   const production=require('./campaign-production'),worker=require('./campaign-worker');
   const enabled=process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&req.app?.locals?.vspQaPool;
   if(slot==='list'||slot==='produce'||slot==='resume-job'){
    if(!enabled)return slot==='list'?send({saved,review:row.review}):fail(503,'WORKER_UNAVAILABLE');
    await worker.ensure(enabled);
    if(slot!=='list'){
     const job=await store(req,(db,args)=>production.command(db,args,id,req.body));
     if(job?.denied)return fail(409,job.denied);
     return job?.state?send({job}):fail(409,'CAMPAIGN_CONFLICT');
    }
    const job=await store(req,async(db,args)=>production.appendVideo(db,args,id,found,await worker.status(db,args,id)));
    return send({saved,review:row.review,job,intelligent:true});
   }
   if(slot==='review'){
    if(!saved.original||saved.original!==req.body.flyerId)return fail(409,'CAMPAIGN_CONFLICT');
    const review=await store(req,(db,args)=>saveReview(db,args,id,req.body.rev,req.body.changes));
    return review?send({review}):fail(409,'REVIEW_CONFLICT');
   }
   if(!Object.hasOwn(keys,slot)||!saved.original||saved.original!==req.body.flyerId)return fail(409,'CAMPAIGN_CONFLICT');
   const scope={tenantId,brandId,businessKey:business.key};
   const read=async mediaId=>{
    const result=await creative(req,{operation:'cp16_source',...scope,mediaId});
    if(result.status!==200||!result.data?.ok||String(result.data.item?.id)!==mediaId)throw Error('MEDIA_UNAVAILABLE');
    return result.data.item;
   };
   if(saved[slot])return send({item:await read(saved[slot]),replayed:true});
   const video=Object.hasOwn(videos,slot);
   let url;
   if(video){
    const sources=inputs(slot,row.plan.slides||5);
    if(!sources.every(k=>saved[k]))return fail(409,'SOURCE_REQUIRED');
    const urls=[];
    for(const k of sources)urls.push((await read(saved[k])).url);
    try{url=await encode(slot,urls)}
    catch(error){
     if(['EXPORT_BUSY','MEDIA_FORMAT_INVALID'].includes(error.message))throw error;
     const code=/^[A-Z0-9_]{1,24}$/.test(String(error.code))?error.code:'UNKNOWN';
     console.warn('[campaign-video]',slot,error.killed?'TIMEOUT':code);
     return fail(500,'VIDEO_EXPORT_FAILED');
    }
   }else url=await verifyJPEG(slot,image);
   const label=names[slot]||'Carrusel '+slot.slice(4);
   const name=(label+' · '+String(row.plan.title||row.id)).replace(/[<>]/g,'').slice(0,100);
   const result=await creative(req,{operation:'cp16_save',mode:'import',...scope,name,url,requestId:keys[slot]});
   if(result.status!==200||!result.data?.ok||!result.data?.item?.id)return fail(409,'EXPORT_UNCONFIRMED');
   return send({item:result.data.item});
  }catch(err){
   if(err.message==='EXPORT_BUSY')return fail(429,'EXPORT_BUSY');
   if(err.message==='MEDIA_FORMAT_INVALID')return fail(400,'MEDIA_FORMAT_INVALID');
   return fail(503,'EXPORT_UNCONFIRMED');
  }
 });
}
// A linked channel may be a separate CP16 option. The media always stays in the
// original scope. Never infer eligibility from a page name or a client-supplied brand.
function destination(cp16,body){
 const source=cp16.business;
 if(!uuid.test(body.campaignId)||typeof body.campaignId!=='string'||body.privacy!=='PUBLIC'||
    !Array.isArray(body.targets)||body.targets.length!==1||typeof body.targets[0]!=='string'||
    !body.destinationKey||String(source.brandId)!==body.brandId)return null;
 const candidate=cp16.context?.options?.find(x=>x.key===body.destinationKey);
 if(!candidate?.managed||!candidate.brandId||String(candidate.brandId)!==String(source.brandId))return null;
 const matches=candidate.accounts?.some(a=>a.validity==='identity_verified'&&a.platform+':'+a.accountId===body.targets[0]);
 if(!matches||candidate.key!==source.key&&body.includeLinked!==true)return null;
 return candidate;
}
const shapes={
 facebook:{feed:'post',card1:'carousel',animated:'story',reel:'reel'},
 instagram:{feed:'post',card1:'carousel',animated:'story',reel:'reel'},
 youtube:{reel:'video',horizontal:'video',vertical:'video',wide:'video'},
 telegram:{feed:'post',reel:'video'}
};
async function authorizedMedia(pool,args,b){
 const platform=b.targets[0].split(':')[0],slot=b.slot;
 if(!Object.hasOwn(shapes,platform)||typeof slot!=='string'||!Object.hasOwn(shapes[platform],slot)||
    shapes[platform][slot]!==b.type||b.type==='story'&&b.text!=='')return null;
 const found=await require('./render-subscriptions').withTenant(pool,args[0],db=>inventory(db,args,b.campaignId));
 if(!found||found.row.review?.v2||(found.row.review?.rev||0)!==(b.reviewRev??0))return null;
 const change=found.row.review?.changes?.[platform+'.'+slot];
 if(change){
  if(change.ids[0]!==b.mediaId||change.text!==b.text)return null;
  if(slot==='card1'&&JSON.stringify(change.ids)!==JSON.stringify(b.cards))return null;
  return change.ids;
 }
 if(found.saved[slot]!==b.mediaId)return null;
 if(slot!=='card1')return [b.mediaId];
 const ids=inputs('vertical',found.row.plan.slides||5).map(key=>found.saved[key]);
 if(ids.some(x=>!x)||!Array.isArray(b.cards)||ids.length!==b.cards.length||ids.some((id,i)=>id!==b.cards[i]))return null;
 return ids;
}
module.exports={saveReview,inventory,requestId,slots,inputs,mount,destination,authorizedMedia};

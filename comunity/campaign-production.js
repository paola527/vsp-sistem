'use strict';
const worker=require('./campaign-worker');
const {renderFlyer}=require('./render-flyers');
const {withTenant,active}=require('./render-subscriptions');
const {adapt,encode,videos}=require('./campaign-media');
const cards=Array.from({length:6},(_,i)=>'card'+(i+1));
const assets=['feed','square','display','landscape','story','story2','end','vertical','wide','animated'];
const omni=['reel','horizontal'];
const layouts={feed:0,square:1,landscape:2,display:3,story:4,story2:5,end:0};
const getInventory=(db,args,id)=>require('./campaign-exports').inventory(db,args,id);
function executor(pool,geminiRouter,style){
 const store=b=>renderFlyer(pool,b);
 return async({args,id,slot,requestId,completed,flyerId,attemptVariant})=>{
  const [tenantId,brandId,businessKey]=args,scope={tenantId,brandId,businessKey};
  const found=await withTenant(pool,tenantId,db=>getInventory(db,args,id));
  if(!found||found.saved.original!==flyerId)throw Error('SOURCE_CHANGED');
  const plan={...found.row.plan};
  async function read(mediaId){
   if(!mediaId)throw Error('SOURCE_REQUIRED');
   const item=(await store({...scope,operation:'cp16_source',mediaId})).data?.item;
   if(item?.id!==mediaId||!item.url)throw Error('MEDIA_UNAVAILABLE');
   return item.url;
  }
  async function collect(keys){
   const out=[];
   for(const key of keys)out.push(await read(completed[key]));
   return out;
  }
  if(cards.includes(slot)){
   const previousKeys=cards.filter(k=>k!==slot&&completed[k]);
   const previous=await collect(previousKeys);
   const approved=(await pool.query('SELECT idea FROM vsp_cp16_media WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4 AND saved_at IS NOT NULL AND NOT replaced',[...args,flyerId])).rows[0];
   if(approved?.idea)plan.flyer=approved.idea;
   const generate=style||require('./campaign-styles').generateStyle;
   const item=await generate({store,geminiRouter,scope,requestId,plan,index:cards.indexOf(slot),
    original:await read(flyerId),previous,previousKeys,attemptVariant,approved:true});
   return {mediaId:String(item.id)};
  }
  let url;
  if(Object.hasOwn(videos,slot)){
   const sources=omni.includes(slot)?[await read(found.saved.omni)]:await collect(
    slot==='vertical'?cards:slot==='wide'?['card6','card3','card1']:['story']);
   url=await encode(slot,sources);
  }else{
   const index=layouts[slot];
   if(!Number.isInteger(index))throw Error('INVALID_SLOT');
   const copy={story:plan.slide2,story2:plan.slide3,end:plan['slide'+(plan.slides||5)],landscape:plan.slide4,display:plan.title};
   url=await adapt(slot,await read(completed[cards[index]]),String(copy[slot]||plan.title||'').slice(0,140));
  }
  const labels={feed:'Flyer',square:'Feed cuadrado',display:'Anuncio cuadrado',landscape:'Anuncio horizontal',story:'Historia 1',story2:'Historia 2',end:'Historia 3',vertical:'Clip vertical',wide:'Clip horizontal',animated:'Flyer animado',reel:'Reel',horizontal:'Video horizontal'};
  const name=(labels[slot]+' · '+(plan.title||id)).slice(0,100);
  const r=await store({...scope,operation:'cp16_save',mode:'import',name,url,requestId});
  if(!r.data?.ok||!r.data.item?.id)throw Error('SAVE_UNCONFIRMED');
  return {mediaId:r.data.item.id};
 };
}
async function command(db,args,id,b){
 const found=await getInventory(db,args,id);
 if(!found||!found.saved.original||found.saved.original!==b.flyerId)return null;
 const old=await worker.status(db,args,id);
 if(b.slot==='resume-job'){
  if(old?.error==='STYLE_DUPLICATE'&&!old.issues[old.slot])return worker.resumeFree(db,args,id);
  return old&&worker.retry(db,args,id);
 }
 const replace=b.replace;
 if(replace!==undefined&&(!cards.includes(replace)||!old||old.rev!==b.rev))return null;
 if(!replace&&old)return old;
 const units=replace?1:6;
 if(b.approved!==true||b.maxFlyers!==units||b.budgetVersion!=='pack20-1')return null;
 const plan=await active(db,args[0]);
 const used=(await db.query("SELECT count(*)::int AS n FROM vsp_cp16_media WHERE tenant_id=$1 AND kind='flyer' AND saved_at IS NOT NULL",[args[0]])).rows[0].n;
 if(!plan||plan.capacity*2-used<units)return {denied:'FLYER_QUOTA_EXHAUSTED'};
 const paid=replace?[replace]:cards;
 const affected=replace&&old.completed[replace]?assets.filter(k=>
  cards[layouts[k]]===replace||k==='vertical'||(k==='wide'&&['card6','card3','card1'].includes(replace))||
  (k==='animated'&&replace==='card5')):[];
 const slots=replace?[replace,...affected]:[...paid,...assets,...(found.saved.omni?omni:[])];
 const job=await worker.enqueue(db,args,id,{approved:true,flyerId:b.flyerId,slots,paid,replace,rev:b.rev});
 if(job&&(!replace||old.completed[replace])){
  const obsolete=new Set(slots.map(k=>old?.completed[k]).filter(Boolean));
  const review=(await db.query('SELECT review FROM vsp_cp16_campaigns WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4 FOR UPDATE',[...args,id])).rows[0].review||{};
  const changes=Object.fromEntries(Object.entries(review.changes||{}).filter(([,v])=>
   replace&&v.ids.every(mediaId=>!obsolete.has(mediaId))));
  await db.query(`UPDATE vsp_cp16_campaigns SET review=review||jsonb_build_object('rev',coalesce((review->>'rev')::int,0)+1,
   'changes',$5::jsonb,'v2',true,'previous',coalesce(review->'changes','{}'::jsonb))
   WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4`,[...args,id,JSON.stringify(changes)]);
 }
 return job;
}
async function appendVideo(db,args,id,found,job){
 if(job&&found.saved.omni&&!job.completed.reel&&!job.pending.includes('reel'))
  return worker.enqueue(db,args,id,{approved:true,flyerId:job.flyerId,slots:omni});
 return job;
}
function start(pool,geminiRouter){
 worker.start(pool,executor(pool,geminiRouter));
 const check=recover=>require('./campaign-recovery').verify(pool,recover).then(x=>console.info('[AC14-RECOVERY]',JSON.stringify(x))).catch(e=>console.warn('[AC14-RECOVERY] unavailable',/^[A-Z0-9_]{3,35}$/.test(e.message)?e.message:'CHECK_FAILED'));
 if(process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'){
  void check(true).then(()=>setTimeout(()=>check(false),25000).unref());
 }
 // The paid Omni route saves independently, sometimes after the browser disconnects.
 // Reconcile only saved originals for authorized jobs. Never start a provider here.
 async function reconcile(){
  try{
   await worker.ensure(pool);
   const rows=(await pool.query(`SELECT j.tenant_id,j.brand_id,j.business_key,j.id
    FROM vsp_cp16_pack_jobs j JOIN vsp_cp16_campaigns c USING(tenant_id,brand_id,business_key,id)
    JOIN vsp_cp16_media m USING(tenant_id,brand_id,business_key)
    WHERE m.request_id=c.video_request AND m.saved_at IS NOT NULL AND NOT m.replaced
    AND NOT(j.requests ? 'reel') AND j.state='done' LIMIT 5`)).rows;
   for(const row of rows){
    const args=[row.tenant_id,row.brand_id,row.business_key];
    await withTenant(pool,args[0],async db=>appendVideo(db,args,row.id,await getInventory(db,args,row.id),await worker.status(db,args,row.id)));
   }
  }catch{console.warn('[campaign-worker] video reconciliation unavailable')}
  finally{setTimeout(reconcile,30000).unref()}
 }
 void reconcile();
}
module.exports={start,executor,command,appendVideo,cards,assets,omni};

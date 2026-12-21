'use strict';
// One-off STAGE recovery of the explicitly requested historical campaign.
// Match the approved title and the first 157 normalized letters of the recorded script.
// Never search by account name alone. No customer strings or media in operational logs.
const {inventory,inputs}=require('./campaign-exports');
const {renderFlyer}=require('./render-flyers');
const {withTenant}=require('./render-subscriptions');
const {encode}=require('./campaign-media');
const worker=require('./campaign-worker');
async function recover(pool){
 await worker.ensure(pool);
 const normalized=field=>"regexp_replace(translate(lower(plan->>'"+field+"'),'áéíóúüñ','aeiouun'),'[^a-z]','','g')";
 const matches=await pool.query(`SELECT tenant_id,brand_id,business_key,id FROM vsp_cp16_campaigns
  WHERE created_at BETWEEN '2026-12-20 00:00:00+00' AND '2026-12-21 06:45:00+00'
   AND sha256(convert_to(${normalized('title')},'UTF8'))=decode($1,'hex')
   AND sha256(convert_to(left(${normalized('tiktok')},157),'UTF8'))=decode($2,'hex') LIMIT 2`,
  ['a7f322ecc3856bafeb4f126513cf9be3a2bb95e023a87f934cf7fbfd655c2d1c','39d8f55f3438c9877dfe2971060dae5cbc5f1bb071a7c22f76eb861c24fc0ef7']);
 if(matches.rows.length!==1)return {matches:matches.rows.length};
 const {tenant_id:tenantId,brand_id:brandId,business_key:businessKey,id}=matches.rows[0];
 const args=[tenantId,brandId,businessKey],scope={tenantId,brandId,businessKey};
 const read=()=>withTenant(pool,tenantId,db=>inventory(db,args,id));
 const found=await read();
 if(!found?.saved.original||!found.saved.omni||found.row.review?.v2||found.row.plan.slides!==5)return {matches:1,eligible:false};
 const {saved,keys}=found;
 const results={matches:1,existing:Object.keys(saved).length-2};
 for(const slot of ['vertical','wide','animated','reel','horizontal']){
  if(saved[slot]){results[slot]='existing';continue}
  const urls=[];
  try{
   for(const k of inputs(slot,5)){
    if(!saved[k])throw Error('SOURCE_REQUIRED');
    const src=await renderFlyer(pool,{...scope,operation:'cp16_source',mediaId:saved[k]});
    if(src.data?.item?.id!==saved[k])throw Error('SOURCE_REQUIRED');
    urls.push(src.data.item.url);
   }
   const url=await encode(slot,urls);
   const current=await read();
   if(current.keys[slot]!==keys[slot]||current.row.review?.v2)break;
   if(!current.saved[slot]){
    const label={vertical:'Clip vertical',wide:'Clip horizontal',animated:'Flyer animado',reel:'Reel',horizontal:'Video horizontal'}[slot];
    await renderFlyer(pool,{...scope,operation:'cp16_save',mode:'import',name:(label+' · '+found.row.plan.title).slice(0,100),requestId:keys[slot],url});
   }
   results[slot]=(await read()).saved[slot]?'saved':'unconfirmed';
  }catch(e){results[slot]=['SOURCE_REQUIRED','MEDIA_FORMAT_INVALID','EXPORT_BUSY'].includes(e.message)?e.message:'encode_failed'}
 }
 results.after=Object.keys((await read()).saved).length-2;
 return results;
}
module.exports={recover};

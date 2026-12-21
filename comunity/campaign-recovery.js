'use strict';
// Read-only STAGE acceptance check of the explicitly requested historical campaign.
// Match the approved title and the first 157 normalized letters of the recorded script.
// Never search by account name alone. No customer strings or media in operational logs.
const {inventory}=require('./campaign-exports');
const {renderFlyer}=require('./render-flyers');
const {withTenant}=require('./render-subscriptions');
const {videos,verifyJPEG}=require('./campaign-media');
const worker=require('./campaign-worker');
async function verify(pool){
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
 const {saved}=found;
 const report={matches:1,files:Object.keys(saved).length-2,verifiedJPEGs:0,videoFiles:0,similarToFlyer:0};
 async function source(k){
  const r=await renderFlyer(pool,{...scope,operation:'cp16_source',mediaId:saved[k]});
  return r.data?.item?.url;
 }
 const original=await source('original');
 for(const key of Object.keys(saved)){
  if(['original','omni'].includes(key))continue;
  const url=await source(key);
  if(Object.hasOwn(videos,key)){
   if(url?.startsWith('data:video/mp4;base64,'))report.videoFiles++;
  }else{
   await verifyJPEG(key,url);report.verifiedJPEGs++;
   if(await require('./campaign-styles').visuallySimilar(original,url))report.similarToFlyer++;
  }
 }
 return report;
}
module.exports={verify};

'use strict';
// STAGE acceptance check of the explicitly requested historical campaign.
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
 if(!found?.saved.original)return {matches:1,eligible:false};
 const {saved}=found;
 const status=db=>worker.status(db,args,id);
 // The 2026-12-22 01:30:56 UTC provider rejection was stored under the old generic code.
 // Correct only that exact pending revision. No scheduling or change to any media/credits.
 const job=await withTenant(pool,tenantId,async db=>{
  if(process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'){
   await db.query(`UPDATE vsp_cp16_pack_jobs SET rev=rev+1,error='IMAGE_PROVIDER_HTTP_402',
    context=jsonb_set(context,'{issues,card6,code}','"IMAGE_PROVIDER_HTTP_402"'::jsonb)
    WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4 AND flyer_id=$5
     AND rev=18 AND state='uncertain' AND pending[1]='card6' AND error='IMAGE_GENERATION_FAILED'
     AND context->'approvedDec21'='["card3","card4","card5","card6"]'::jsonb
     AND context#>>'{issues,card6,code}'='IMAGE_GENERATION_FAILED' AND NOT(completed ? 'card6')`,
     [...args,id,saved.original]);
  }
  return status(db);
 });
 if(!job||job.flyerId!==saved.original)return {matches:1,eligible:false};
 const report={matches:1,texts:['facebook','instagram','whatsapp','tiktok','shortScript'].filter(k=>found.row.plan[k]?.trim()).length,verified:[],invalid:[]};
 async function source(mediaId){
  const r=await renderFlyer(pool,{...scope,operation:'cp16_source',mediaId});
  return r.data?.item?.url;
 }
 const {verifyOmni}=require('./campaign-media');
 const charges=(await pool.query(`SELECT count(DISTINCT m.id)::int AS saved
  FROM vsp_cp16_pack_jobs j JOIN vsp_cp16_media m USING(tenant_id,brand_id,business_key)
  CROSS JOIN LATERAL jsonb_each_text(j.requests) r
  WHERE j.tenant_id=$1 AND j.brand_id=$2 AND j.business_key=$3 AND j.id=$4
   AND r.key IN ('card3','card4','card5','card6') AND m.request_id=r.value::uuid
   AND m.kind='flyer' AND m.saved_at IS NOT NULL AND NOT m.replaced`,[...args,id])).rows[0];
 report.savedFlyers3to6=charges.saved;
 const originals=[await source(saved.original)],keys=['original'];
 report.similar=[];
 for(const [key,mediaId] of Object.entries(job.completed)){
  try{
   if(['horizontal','reel'].includes(key))await verifyOmni(key,await source(mediaId));
   else if(!Object.hasOwn(videos,key)){
    const image=await verifyJPEG(key,await source(mediaId));
    if(/^card[1-6]$/.test(key)){
     try{await require('./campaign-styles').assertDistinct(image,originals,keys)}
     catch(e){
      if(e.code!=='STYLE_DUPLICATE')throw e;
      report.similar.push([key,e.match,e.score]);
     }
     originals.push(image);keys.push(key);
    }
   }
   else await require('./campaign-media').verifySavedClip(key,await source(mediaId));
   report.verified.push(key);
  }catch{report.invalid.push(key)}
 }
 return {...report,state:job.state,issues:job.issues,waiting:Object.keys(job.waiting)};
}
module.exports={verify};

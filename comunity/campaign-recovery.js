'use strict';
// STAGE recovery and acceptance check of the explicitly requested historical campaign.
// Match the approved title and the first 157 normalized letters of the recorded script.
// Never search by account name alone. No customer strings or media in operational logs.
const {inventory}=require('./campaign-exports');
const {renderFlyer}=require('./render-flyers');
const {withTenant}=require('./render-subscriptions');
const {videos,verifyJPEG}=require('./campaign-media');
const worker=require('./campaign-worker');
async function verify(pool,recover=false){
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
 let job=await withTenant(pool,tenantId,status);
 if(!job||job.flyerId!==saved.original)return {matches:1,eligible:false};
 const report={matches:1,texts:['facebook','instagram','whatsapp','tiktok','shortScript'].filter(k=>found.row.plan[k]?.trim()).length,verified:[],invalid:[]};
 async function source(mediaId){
  const r=await renderFlyer(pool,{...scope,operation:'cp16_source',mediaId});
  return r.data?.item?.url;
 }
 const {verifyOmni}=require('./campaign-media');
 if(recover&&process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&job.state==='uncertain'&&job.slot==='card3'&&
    job.error==='STYLE_DUPLICATE'&&!job.issues.card3&&job.completed.card1&&job.completed.card2){
  const reuse={};
  for(const slot of ['horizontal','reel']){
   if(!saved.omni||!saved[slot]||!job.pending.includes(slot))continue;
   try{
    await verifyOmni(slot,await source(saved[slot]));
    reuse[slot]=found.keys[slot];
   }catch{report.invalid.push(slot)}
  }
  job=await withTenant(pool,tenantId,async db=>{
   const fresh=await inventory(db,args,id);
   if(!fresh||fresh.saved.original!==saved.original||fresh.saved.omni!==saved.omni||
      Object.keys(reuse).some(k=>fresh.saved[k]!==saved[k]))return status(db);
   const result=await db.query(`UPDATE vsp_cp16_pack_jobs SET requests=requests||$6::jsonb
    WHERE tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4 AND rev=$5
     AND state='uncertain' AND error='STYLE_DUPLICATE' AND pending[1]='card3'
     AND NOT(context ? 'queueVersion') AND paid @> ARRAY['card3','card4','card5','card6']::text[] RETURNING id`,
     [...args,id,job.rev,JSON.stringify(reuse)]);
   if(!result.rows.length)return status(db);
   report.reused=Object.keys(reuse);
   return worker.resumeFree(db,args,id);
  });
 }
 for(const [key,mediaId] of Object.entries(job.completed)){
  try{
   if(['horizontal','reel'].includes(key))await verifyOmni(key,await source(mediaId));
   else if(!Object.hasOwn(videos,key))await verifyJPEG(key,await source(mediaId));
   else continue;
   report.verified.push(key);
  }catch{report.invalid.push(key)}
 }
 return {...report,state:job.state,issues:Object.fromEntries(Object.entries(job.issues).map(([k,v])=>[k,v.code])),waiting:Object.keys(job.waiting)};
}
module.exports={verify};

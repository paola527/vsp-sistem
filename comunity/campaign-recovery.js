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
 if(recover&&process.env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&Date.now()<Date.parse('2026-12-22T01:55:00Z')){
  let last;
  for(let i=0;i<160;i++){
   const snapshot=await withTenant(pool,tenantId,status);
   const marker=[snapshot.rev,snapshot.slot,snapshot.state].join('/');
   if(marker!==last){
    console.info('[AC14-CHECK]',marker,JSON.stringify({saved:Object.keys(snapshot.completed),issues:snapshot.issues}));
    last=marker;
   }
   const step=await withTenant(pool,tenantId,db=>resumeApproved(db,args,id,saved.original));
   if(!step.wait)break;
   if(step.slot)console.info('[AC14-FLYER]',step.slot,'queued');
   await new Promise(resolve=>setTimeout(resolve,4500));
  }
  job=await withTenant(pool,tenantId,status);
 }
 for(const [key,mediaId] of Object.entries(job.completed)){
  try{
   if(['horizontal','reel'].includes(key))await verifyOmni(key,await source(mediaId));
   else if(!Object.hasOwn(videos,key))await verifyJPEG(key,await source(mediaId));
   else await require('./campaign-media').verifySavedClip(key,await source(mediaId));
   report.verified.push(key);
  }catch{report.invalid.push(key)}
 }
 return {...report,state:job.state,issues:Object.fromEntries(Object.entries(job.issues).map(([k,v])=>[k,v.code])),waiting:Object.keys(job.waiting)};
}
// One bounded consent for the unique campaign selected above. No HTTP route.
async function resumeApproved(db,args,id,flyerId){
 const key=[...args,id];
 const where='tenant_id=$1 AND brand_id=$2 AND business_key=$3 AND id=$4';
 const row=(await db.query('SELECT context FROM vsp_cp16_pack_jobs WHERE '+where+' FOR UPDATE',key)).rows[0];
 const job=await worker.status(db,args,id);
 if(!row||!job||job.flyerId!==flyerId||row.context.queueVersion!==2)return {};
 const submitted=row.context.approvedDec21||[];
 if(['queued','running'].includes(job.state))return {wait:submitted.length>0};
 if(job.state!=='uncertain'||!['card1','card2','feed','square','end','reel','horizontal'].every(k=>job.completed[k]))return {};
 const slots=['card3','card4','card5','card6'];
 const eligible=k=>!job.completed[k]&&job.pending.includes(k)&&!row.context.variants?.[k]&&
  job.issues[k]?.code===(k==='card3'?'STYLE_DUPLICATE':'APPROVAL_REQUIRED');
 if(!submitted.length&&!slots.every(eligible))return {};
 const slot=slots.find(k=>!submitted.includes(k)&&eligible(k));
 if(!slot||submitted.length>=4)return {};
 const result=await require('./campaign-production').command(db,args,id,{slot:'produce',approved:true,
  replace:slot,rev:job.rev,flyerId,maxFlyers:1,budgetVersion:'pack20-1'});
 if(result?.state!=='queued')throw Error(result?.denied||'APPROVAL_CONFLICT');
 const ok=await db.query("UPDATE vsp_cp16_pack_jobs SET context=jsonb_set(context,'{approvedDec21}',$5::jsonb) WHERE "+where+' RETURNING id',
  [...key,JSON.stringify([...submitted,slot])]);
 if(!ok.rows.length)throw Error('APPROVAL_CONFLICT');
 return {wait:true,slot};
}
module.exports={verify,resumeApproved};

'use strict';
const {decode,planCampaign,missing}=require('./campaign-planner');
const {randomUUID}=require('node:crypto');
const scoped='c.tenant_id=$1 AND c.brand_id=$2 AND c.business_key=$3';
const selectPlan=`SELECT c.id,c.goal,c.plan,c.planner,c.profile,c.source_id AS "sourceId",
 c.flyer_request AS "flyerRequest",c.video_request AS "videoRequest",
 f.id::text AS "imageId",f.saved_at IS NOT NULL AS "imageSaved",v.id::text AS "videoId",
 CASE WHEN v.id IS NOT NULL THEN 'saved' WHEN l.state='released' THEN 'failed'
 WHEN l.state='held' AND l.expires>now() THEN 'processing'
 WHEN l.id IS NOT NULL THEN 'unconfirmed' ELSE 'pending' END AS "videoState"
 FROM vsp_cp16_campaigns c
 LEFT JOIN vsp_cp16_media f ON (f.tenant_id,f.brand_id,f.business_key,f.request_id)=(c.tenant_id,c.brand_id,c.business_key,c.flyer_request) AND NOT f.replaced
 LEFT JOIN vsp_cp16_media v ON (v.tenant_id,v.brand_id,v.business_key,v.request_id)=(c.tenant_id,c.brand_id,c.business_key,c.video_request) AND v.saved_at IS NOT NULL
 LEFT JOIN vsp_fruta_live_credits l ON (l.tenant_id,l.brand_id,l.business_key,l.id)=(c.tenant_id,c.brand_id,c.business_key,c.video_request)
 WHERE ${scoped}`;
const authorized=req=>req.vspSession.source==='comunity'&&req.cp16.business?.brandId;
const scope=req=>[String(req.cp16.tenantId),String(req.cp16.business.brandId),req.cp16.business.key];
function store(req,fn){
 const args=scope(req);
 return require('./render-subscriptions').withTenant(req.app.locals.vspQaPool,args[0],db=>fn(db,args));
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const present=row=>({...row,missing:missing(row.plan,!!row.plan.slides,row.plan.slides)});
function mount({app,cp16,parse,call,creative,stageFail,ask,backup}){
 const pending=new Set();
 require('./campaign-exports').mount({app,cp16,store,creative,stageFail});
 // Rotate only a definitively released attempt, never an active or uncertain job.
 app.post(cp16.route+'/creative/campaign/:id/retry-video',...cp16.guard,async(req,res)=>{
  const fail=(status,code)=>stageFail(res,status,'campaign',code);
  if(!authorized(req)||String(req.cp16.business.brandId)!==req.body?.brandId)return fail(403,'BRAND_FORBIDDEN');
  const {id}=req.params,old=req.body.videoRequest;
  if(!uuid.test(id)||typeof old!=='string'||!uuid.test(old))return fail(400,'INVALID_REQUEST');
  try{
   const row=await store(req,async(db,args)=>{
    const read=async()=>(await db.query(selectPlan+' AND c.id=$4',[...args,id])).rows[0];
    const record=await read();
    if(!record||record.videoRequest!==old||record.videoState!=='failed')return null;
    await db.query(`UPDATE vsp_cp16_campaigns c SET video_request=$6 WHERE ${scoped} AND c.id=$4 AND video_request=$5`,
     [...args,id,old,randomUUID()]);
    return read();
   });
   if(!row)return fail(409,'CAMPAIGN_CONFLICT');
   return res.set('Cache-Control','no-store').json({ok:true,...present(row)});
  }catch{return fail(503,'STORE_UNAVAILABLE')}
 });
 app.get(cp16.route+'/creative/campaign',...cp16.guard,async(req,res)=>{
  if(!authorized(req))return stageFail(res,403,'campaign','BRAND_FORBIDDEN');
  try{
   const items=await store(req,async(db,args)=>(await db.query(selectPlan+' ORDER BY c.created_at DESC LIMIT 30',args)).rows);
   if(!Array.isArray(items))throw Error();
   return res.set('Cache-Control','no-store').json({ok:true,items:items.map(present)});
  }catch{return stageFail(res,503,'campaign','STORE_UNAVAILABLE')}
 });

 app.post(cp16.route+'/creative/campaign',...cp16.guard,async(req,res)=>{
  const fail=(status,code)=>stageFail(res,status,'campaign',code);
  const {business:b,tenantId}=req.cp16;
  if(req.vspSession.source!=='comunity'||!b?.brandId||String(b.brandId)!==req.body?.brandId)return fail(403,'BRAND_FORBIDDEN');
  const {goal,requestId,sourceId=null,slides=5}=req.body;
  if(!Number.isInteger(slides)||slides<5||slides>8)return fail(400,'INVALID_REQUEST');
  if(!uuid.test(String(requestId))||typeof requestId!=='string'||(sourceId!==null&&(typeof sourceId!=='string'||!/^\d{1,19}$/.test(sourceId))))return fail(400,'INVALID_REQUEST');
  if(typeof goal!=='string'||!goal.trim()||goal.length>700)return fail(400,'INVALID_GOAL');
  const id=JSON.stringify([tenantId,b.key,b.brandId]);
  if(pending.has(id))return fail(429,'CAMPAIGN_BUSY');
  pending.add(id);
  const token=randomUUID();
  let claimed=false;
  async function generate(){
   claimed=await store(req,async(db,args)=>(await db.query(`INSERT INTO vsp_cp16_planner_leases
    (tenant_id,brand_id,business_key,token,expires) VALUES ($1,$2,$3,$4,now()+interval '3 minutes')
    ON CONFLICT (tenant_id,brand_id,business_key) DO UPDATE SET token=excluded.token,expires=excluded.expires
    WHERE vsp_cp16_planner_leases.expires<=now()`,[...args,token])).rowCount===1);
   if(!claimed)return ()=>fail(429,'CAMPAIGN_BUSY');
   const previous=await store(req,async(db,args)=>(await db.query(selectPlan+' AND c.id=$4',[...args,requestId])).rows[0]);
   if(previous){
    if(previous.goal!==goal.trim()||previous.sourceId!==sourceId)return ()=>fail(409,'CAMPAIGN_CONFLICT');
    if(req.body.resume!==true||!missing(previous.plan,req.body.multi===true||!!previous.plan.slides,previous.plan.slides||slides).length)
     return ()=>res.set('Cache-Control','no-store').json({ok:true,...present(previous)});
   }
   const channel=b.accounts.find(a=>a.validity==='identity_verified');
   const multi=req.body.multi===true||!!previous?.plan?.slides;
   const count=previous?.plan?.slides||slides;
   const context={business:b.name,goal:goal.trim()};
   if(multi)context.carouselSlides=count;
   if(sourceId){
    const source=await creative(req,{operation:'cp16_source',tenantId,brandId:String(b.brandId),businessKey:b.key,mediaId:sourceId});
    if(!source.data?.ok||!source.data.item)return ()=>fail(404,'MEDIA_NOT_FOUND');
    context.piece=String(source.data.item.name||'').slice(0,160);
   }
   if(channel){
    const r=await call('comunity',{operation:'cp16_agent',action:'read',session:parse(req).session,tenantId,
     brandId:b.brandId,businessKey:b.key,platform:channel.platform,accountId:channel.accountId});
    if(r.status!==200||r.data?.ok!==true)return ()=>fail(503,'PROFILE_UNAVAILABLE');
    for(const field of ['business_profile','catalog_and_prices','tone']){
     const value=r.data.agent?.[field];
     if(typeof value==='string'&&value.trim())context[field]=value.trim().slice(0,8000);
    }
   }
   const status=app.locals.creativeModelStatus||{};
   // A recent top-up can clear the cached empty state before the next periodic check.
   if(status.balance==='empty'){
    status.balance=await require('./kimi').checkBalance();
    status.balanceAt=Date.now();
   }
   const balance=status.balance;
   const {plan,planner}=await planCampaign(JSON.stringify(context),{
    ask,backup,balance,multi,slides:count,previous:previous?.plan,priorPlanner:previous?.planner,
    report:(engine,result)=>{
     console.info('[VSP-PLAN]',engine,result);
     if(engine==='kimi'&&result==='KIMI_QUOTA')status.balance='unknown';
     status[engine==='kimi'?'kimi':'planning']=result==='ok'?'available':result==='partial'?'partial':'unconfirmed';
    }
   });
   if(multi)plan.slides=count;
   const saved=await store(req,async(db,args)=>{
    const current=await db.query(`SELECT 1 FROM vsp_cp16_planner_leases c WHERE ${scoped}
     AND token=$4 AND expires>now() FOR UPDATE`,[...args,token]);
    if(!current.rowCount)return null;
    if(previous){
     // A second client might already have repaired some fields. Never replace them.
     await db.query(`UPDATE vsp_cp16_campaigns c SET plan=$5::jsonb || c.plan,
      planner=CASE WHEN c.planner=$6 THEN c.planner ELSE 'mixed' END
      WHERE ${scoped} AND c.id=$4 AND c.plan=$7::jsonb`,
      [...args,requestId,JSON.stringify(plan),planner,JSON.stringify(previous.plan)]);
    }else await db.query(`INSERT INTO vsp_cp16_campaigns(tenant_id,brand_id,business_key,id,goal,plan,profile,source_id,flyer_request,video_request,planner)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
     [...args,requestId,goal.trim(),JSON.stringify(plan),Boolean(context.business_profile||context.catalog_and_prices),sourceId,randomUUID(),randomUUID(),planner]);
    return (await db.query(selectPlan+' AND c.id=$4',[...args,requestId])).rows[0];
   });
   if(!saved?.plan||saved.goal!==goal.trim()||saved.sourceId!==sourceId)return ()=>fail(409,'CAMPAIGN_CONFLICT');
   return ()=>res.set('Cache-Control','no-store').json({ok:true,...present(saved)});
  }
  let respond;
  try{respond=await generate()}
  catch(e){
   respond=()=>e.message==='PLAN_UNAVAILABLE'?fail(502,'PLAN_UNAVAILABLE'):fail(503,'CAMPAIGN_UNAVAILABLE');
  }finally{
   if(claimed)await store(req,(db,args)=>db.query(`DELETE FROM vsp_cp16_planner_leases c
    WHERE ${scoped} AND token=$4`,[...args,token])).catch(()=>console.warn('[VSP-PLAN] lease cleanup deferred'));
   pending.delete(id);
  }
  return respond();
 });
}
module.exports={mount,decode};

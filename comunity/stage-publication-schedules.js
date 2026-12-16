'use strict';
const {createHash}=require('node:crypto');
const {ensureCalendar}=require('./stage-calendar');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=/^[1-9]\d{0,18}$/;
const zones=['America/Merida','America/Mexico_City','America/Cancun','America/Monterrey','America/Tijuana','UTC'];
const frequencies=['once','daily','weekly','monthly'];
const types=['post','story','reel','video'];
const key=a=>a.platform+':'+a.accountId;
// Server validates the local clock against the actual IANA zone; UTC is persisted.
function localParts(date,zone){
 const x=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return x.year+'-'+x.month+'-'+x.day+'T'+x.hour+':'+x.minute;
}
function validate(b,business,now=Date.now()){
 if(!b||typeof b.requestId!=='string'||!uuid.test(b.requestId)||typeof b.mediaId!=='string'||!id.test(b.mediaId)||typeof b.text!=='string'||b.text.length>2200||!types.includes(b.type)||!frequencies.includes(b.frequency)||!zones.includes(b.zone)||typeof b.localTime!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.localTime)||typeof b.scheduledAt!=='string'||b.scheduledAt.length>40||!Array.isArray(b.targets)||!b.targets.length||b.targets.length>12||new Set(b.targets).size!==b.targets.length)return 'INVALID_SCHEDULE';
 const date=new Date(b.scheduledAt);
 if(!Number.isFinite(date.getTime())||date.getTime()<=now||date.getUTCSeconds()!==0||date.getUTCMilliseconds()!==0||localParts(date,b.zone)!==b.localTime)return 'INVALID_SCHEDULE_TIME';
 const authorized=business.accounts.filter(a=>a.validity==='identity_verified').map(key);
 if(b.targets.some(t=>typeof t!=='string'||!authorized.includes(t)))return 'CHANNEL_REQUIRED';
 if(b.id!==undefined&&(!uuid.test(b.id)||!Number.isSafeInteger(b.version)||b.version<1))return 'INVALID_SCHEDULE';
 return null;
}
function mediaCompatible(item,b){
 if(!item||String(item.id)!==b.mediaId||!['image','video'].includes(item.type))return false;
 if(['reel','video'].includes(b.type)&&item.type!=='video')return false;
 return !b.targets.some(t=>t.startsWith('youtube:')&&item.type!=='video');
}
const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
// Serialize all saves for this business, including edits. No historical rows are removed.
async function withScheduleLock(pool,scope,fn){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['publication-schedule',...scope])]);
  const result=await fn(client);
  await client.query('COMMIT');
  return result;
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}finally{client.release()}
}
async function findDuplicate(client,scope,requestHash,excludedId){
 const {rows}=await client.query("SELECT id::text,publication FROM vsp_stage_calendar WHERE tenant_id=$1 AND brand_id=$2 AND publication->>'businessKey'=$3 AND request_hash=$4 AND publication->>'status'='blocked_provider' AND id<>$5::uuid ORDER BY created_at,id LIMIT 1",[...scope,requestHash,excludedId]);
 return rows[0]||null;
}
function mountPublicationSchedules({app,cp16,parse,call,stageFail}){
 const path=cp16.route+'/publication-schedules';
 const fail=(res,status,code)=>stageFail(res,status,'publication_schedule',code);
 const send=(res,data,status=200)=>res.set('Cache-Control','no-store').status(status).json({ok:true,...data});
 const scope=req=>[req.cp16.tenantId,String(req.cp16.business.brandId),req.cp16.business.key];
 const db=()=>app.locals.vspQaPool;
 const where="tenant_id=$1 AND brand_id=$2 AND publication->>'businessKey'=$3";
 app.get(path,...cp16.guard,async(req,res)=>{
  try{
   await ensureCalendar(db());
   const {rows}=await db().query('SELECT id::text,title,brand_id AS "brandId",network,scheduled_at AS "scheduledAt",publication FROM vsp_stage_calendar WHERE '+where+' ORDER BY scheduled_at DESC LIMIT 500',scope(req));
   return send(res,{rows:rows.map(r=>({...r,...r.publication,publication:undefined})),automaticDispatch:false});
  }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
 });
 app.post(path,...cp16.guard,async(req,res)=>{
  const b=req.body||{},business=req.cp16.business;
  const invalid=validate(b,business);
  if(invalid)return fail(res,invalid==='CHANNEL_REQUIRED'?403:400,invalid);
  try{
   // Existing Floot gallery remains the only media authority. Never trust browser URLs or IDs alone.
   const source=await call('comunity',{operation:'cp16_source',session:parse(req).session,tenantId:req.cp16.tenantId,brandId:business.brandId,businessKey:business.key,mediaId:b.mediaId});
   if(source.status!==200||source.data?.ok!==true)return fail(res,[403,404].includes(source.status)?source.status:503,'MEDIA_UNAVAILABLE');
   const item=source.data.item;
   if(!mediaCompatible(item,b))return fail(res,400,'MEDIA_FORMAT_INVALID');
   const scheduledAt=new Date(b.scheduledAt).toISOString(),targets=[...b.targets].sort();
   const title=String(item.name||'Publicación').slice(0,80),network=targets.map(t=>t.split(':')[0]).join(', ');
   const content={businessKey:business.key,mediaId:b.mediaId,mediaType:item.type,text:b.text,type:b.type,targets,zone:b.zone,localTime:b.localTime,frequency:b.frequency,status:'blocked_provider',automaticDispatch:false};
   const requestHash=digest([content,scheduledAt]);
   await ensureCalendar(db());
   const [tenant,brand,businessKey]=scope(req);
   const success=(data,status=200)=>({data,status}),failure=(status,code)=>({status,code});
   const result=await withScheduleLock(db(),[tenant,brand,businessKey],async client=>{
   const requestedId=b.id||b.requestId;
   const existing=await client.query('SELECT request_hash,publication FROM vsp_stage_calendar WHERE '+where+' AND id=$4',[tenant,brand,businessKey,requestedId]);
   if(!b.id&&existing.rows.length){
    const old=existing.rows[0];
    if(old.request_hash!==requestHash||old.publication?.status!=='blocked_provider'||old.publication?.version!==1)return failure(409,'REQUEST_ID_CONFLICT');
    return success({id:requestedId,saved:true,replayed:true,status:content.status,automaticDispatch:false});
   }
   if(b.id){
    if(existing.rows[0]?.request_hash===requestHash&&existing.rows[0]?.publication?.version===b.version+1&&existing.rows[0]?.publication?.status==='blocked_provider')return success({id:b.id,saved:true,replayed:true,status:content.status,automaticDispatch:false});
    if(existing.rows[0]?.publication?.status!=='blocked_provider'||existing.rows[0]?.publication?.version!==b.version)return failure(409,'SCHEDULE_CHANGED');
    if(await findDuplicate(client,[tenant,brand,businessKey],requestHash,b.id))return failure(409,'SCHEDULE_DUPLICATE');
    const update=await client.query('UPDATE vsp_stage_calendar SET title=$5,network=$6,scheduled_at=$7,publication=$8::jsonb,request_hash=$9 WHERE '+where+" AND id=$4 AND publication->>'status'='blocked_provider' AND (publication->>'version')::int=$10 RETURNING id",[tenant,brand,businessKey,b.id,title,network,scheduledAt,JSON.stringify({...content,version:b.version+1}),requestHash,b.version]);
    if(update.rows.length)return success({id:b.id,saved:true,status:content.status,automaticDispatch:false});
    const old=await client.query('SELECT request_hash,publication FROM vsp_stage_calendar WHERE '+where+' AND id=$4',[tenant,brand,businessKey,b.id]);
    if(old.rows[0]?.request_hash===requestHash&&old.rows[0]?.publication?.version===b.version+1&&old.rows[0]?.publication?.status==='blocked_provider')return success({id:b.id,saved:true,replayed:true,status:content.status,automaticDispatch:false});
    return failure(409,'SCHEDULE_CHANGED');
   }
   const brandName=String(req.cp16.tenant.brands.find(x=>String(x.id)===brand)?.name||'');
   if(!brandName)return failure(403,'BRAND_FORBIDDEN');
   const duplicate=await findDuplicate(client,[tenant,brand,businessKey],requestHash,b.requestId);
   if(duplicate)return success({id:duplicate.id,saved:true,replayed:true,duplicate:true,status:content.status,automaticDispatch:false});
   const inserted=await client.query('INSERT INTO vsp_stage_calendar(tenant_id,id,brand_id,brand_name,title,network,scheduled_at,publication,request_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) ON CONFLICT(tenant_id,id) DO NOTHING RETURNING id',[tenant,b.requestId,brand,brandName,title,network,scheduledAt,JSON.stringify({...content,version:1}),requestHash]);
   if(inserted.rows.length)return success({id:b.requestId,saved:true,status:content.status,automaticDispatch:false},201);
   const old=await client.query('SELECT request_hash,publication FROM vsp_stage_calendar WHERE '+where+' AND id=$4',[tenant,brand,businessKey,b.requestId]);
   if(old.rows[0]?.request_hash!==requestHash||old.rows[0]?.publication?.status!=='blocked_provider'||old.rows[0]?.publication?.version!==1)return failure(409,'REQUEST_ID_CONFLICT');
   return success({id:b.requestId,saved:true,replayed:true,status:content.status,automaticDispatch:false});
   });
   return result.code?fail(res,result.status,result.code):send(res,result.data,result.status);
  }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
 });
 app.post(path+'/:id/cancel',...cp16.guard,async(req,res)=>{
  if(!uuid.test(req.params.id)||!Number.isSafeInteger(req.body?.version)||req.body.version<1)return fail(res,400,'INVALID_SCHEDULE');
  try{
   await ensureCalendar(db());
   const args=[...scope(req),req.params.id,req.body.version];
   const result=await db().query("UPDATE vsp_stage_calendar SET publication=publication||jsonb_build_object('status','cancelled','version',$5::int+1) WHERE "+where+" AND id=$4 AND publication->>'status'='blocked_provider' AND (publication->>'version')::int=$5 RETURNING id",args);
   if(result.rows.length)return send(res,{cancelled:true});
   const old=await db().query('SELECT publication FROM vsp_stage_calendar WHERE '+where+' AND id=$4',args.slice(0,4));
   if(old.rows[0]?.publication?.status==='cancelled'&&old.rows[0].publication.version===req.body.version+1)return send(res,{cancelled:true,replayed:true});
   return fail(res,409,'SCHEDULE_CHANGED');
  }catch{return fail(res,503,'STORAGE_UNAVAILABLE')}
 });
}
module.exports={mountPublicationSchedules,validate,localParts,mediaCompatible,withScheduleLock,findDuplicate};

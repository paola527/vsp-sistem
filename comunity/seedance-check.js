'use strict';
// Private STAGE acceptance sample. Never post tenant input or expose a generation route.
const {createHash}=require('node:crypto');
const {flyerConfig,animateFlyer,finishVideo}=require('./stage-video');
const id='sc04-20261218';
const sha=data=>createHash('sha256').update(data).digest('hex');
async function sample(){
 // Original coffee flyer, with lettering drawn as paths so it needs no server fonts.
 const svg=`<svg width="720" height="900" viewBox="0 0 720 900" xmlns="http://www.w3.org/2000/svg">
 <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#205046"/><stop offset="1" stop-color="#092724"/></linearGradient>
 <linearGradient id="cup"><stop stop-color="#e7c99a"/><stop offset=".4" stop-color="#fff6e0"/><stop offset="1" stop-color="#ccac7a"/></linearGradient></defs>
 <rect width="720" height="900" fill="url(#g)"/><circle cx="360" cy="482" r="285" fill="#e28348"/>
 <path d="M183 80l40 85 40-85 M389 88c-79-32-113 28-45 34s47 64-38 35 M451 168V82h43a26 26 0 0 1 0 52h-43" fill="none" stroke="#fff6df" stroke-width="17"/>
 <ellipse cx="360" cy="737" rx="284" ry="42" fill="#092724" opacity=".55"/>
 <ellipse cx="360" cy="705" rx="263" ry="53" fill="url(#cup)"/>
 <path d="M511 508c156-65 131 127-29 122" stroke="#fcead0" stroke-width="35" fill="none"/>
 <path d="M148 477Q160 712 345 712T542 477" fill="url(#cup)"/>
 <ellipse cx="345" cy="477" rx="197" ry="60" fill="#ffefcf"/>
 <ellipse cx="345" cy="480" rx="177" ry="46" fill="#723111"/>
 <ellipse cx="345" cy="485" rx="160" ry="36" fill="#351e18"/>
 <path d="M345 510C197 475 310 449 345 482C377 449 490 475 345 510" fill="#efd3a1"/>
 <g stroke="#fff7df" stroke-width="19" stroke-linecap="round" opacity=".8" fill="none">
 <path d="M271 401C298 362 233 346 272 297 M349 387C391 328 284 311 352 235 M418 401C465 347 377 338 422 281"/></g>
 <path stroke="#efbc83" stroke-width="5" d="M151 820H569"/></svg>`;
 const bytes=await require('sharp')(Buffer.from(svg)).jpeg({quality:93}).toBuffer();
 return 'data:image/jpeg;base64,'+bytes.toString('base64');
}
async function run(pool,env=process.env,api=require('./byteplus')){
 const ref=env.RENDER_GIT_COMMIT;
 if(!pool||env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag'||!(/^[0-9a-f]{40}$/.test(ref))||
   env.VSP_SC04_VERIFY_REVISION!==ref||!flyerConfig(env).enabled)return;
 await pool.query(`CREATE TABLE IF NOT EXISTS vsp_sc04_checks(
  id text PRIMARY KEY, revision text NOT NULL, started_at timestamptz DEFAULT now(),
  task text, video bytea, result jsonb)`);
 // Durable claim precedes the one POST. A lost response must never cause a new charge.
 let claim=await pool.query('INSERT INTO vsp_sc04_checks(id,revision) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',[id,ref]);
 // Retry only a definitive refusal on a newly authorized revision after operator intervention.
 // Never reissue a POST on a timeout, a crash, a pending job or a stored result.
 const model=require('./byteplus').videoModel(env);
 if(!claim.rowCount&&env.BYTEPLUS_VIDEO_MODEL?.trim()){
  claim=await pool.query(`UPDATE vsp_sc04_checks SET result=NULL,revision=$2,started_at=now()
   WHERE id=$1 AND revision<>$2 AND task IS NULL AND video IS NULL
    AND result->>'code'='VIDEO_PROVIDER_HTTP_404' AND result->>'submitted'='false'
    AND ((result->>'provider'='InvalidEndpointOrModel.NotFound'
      AND COALESCE(result->>'model','seedance-1-5-pro-251215')<>$3)
     OR (result->>'provider'='ModelNotOpen' AND result->>'model'=$3)) RETURNING id`,[id,ref,model]);
 }
 let submitted=false;
 try{
  let url;
  if(claim.rowCount){
   url=await animateFlyer(await sample(),{
    startVideo:async source=>{
     const job=await api.startVideo(source);
     if(typeof job?.id!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(job.id))throw Error('INVALID_VIDEO_JOB');
     submitted=true;
     await pool.query('UPDATE vsp_sc04_checks SET task=$2 WHERE id=$1',[id,job.id]);
     console.info('[SC04]',ref,'task accepted');
     return job;
    },readVideo:api.readVideo
   });
  }else{
   const row=(await pool.query('SELECT task,video IS NOT NULL AS ready FROM vsp_sc04_checks WHERE id=$1',[id])).rows[0];
   if(row?.ready||!row?.task)return;
   submitted=true;
   url=await finishVideo(row.task,api);
  }
  const video=Buffer.from(url.split(',')[1],'base64');
  const proof={h264:true,seconds:5,motion:true,bytes:video.length,sha256:sha(video)};
  await pool.query('UPDATE vsp_sc04_checks SET video=$2,result=$3 WHERE id=$1',[id,video,proof]);
  const stored=(await pool.query('SELECT video FROM vsp_sc04_checks WHERE id=$1',[id])).rows[0]?.video;
  if(!stored||sha(stored)!==proof.sha256)throw Error('VIDEO_READBACK_FAILED');
  console.info('[SC04]',ref,JSON.stringify({...proof,readback:true}));
  return url;
 }catch(e){
  const code=/^(VIDEO_[A-Z_0-9]+|INVALID_VIDEO_JOB|MP4_DURATION_OR_INTEGRITY_UNVERIFIED|OUTPUT_TOO_LARGE)$/.test(e.message)?e.message:'CHECK_FAILED';
  const result={submitted,code,provider:e.providerCode};
  console.warn('[SC04]',ref,JSON.stringify(result));
  await pool.query('UPDATE vsp_sc04_checks SET result=$2 WHERE id=$1 AND video IS NULL AND revision=$3',[id,{...result,model},ref]);
 }
}
module.exports={id,run,sample};

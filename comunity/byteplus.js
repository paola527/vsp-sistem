'use strict';
// Adapt the original Seedance task to CP16. No legacy HTTP routes, public job IDs or token store.
const tasks='https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks';
// BytePlus retired Seedance 1.5 Pro on 2026-11-11. Pin the published Seedance successor.
// Exactly one model per task, with no automatic retry on another model.
const videoModel=env=>env.BYTEPLUS_VIDEO_MODEL?.trim()||'dreamina-seedance-2-0-mini-260615';
// Listing past jobs can succeed even if the configured model is not visible.
async function catalog({env=process.env,request=fetch}={}){
 const key=env.BYTEPLUS_API_KEY?.trim();
 if(!key)return {state:'disabled'};
 try{
  const r=await request('https://ark.ap-southeast.bytepluses.com/api/v3/models',{
   method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+key}});
  if(!r.ok)return {state:'unconfirmed',http:r.status};
  const data=(await r.json())?.data;
  if(!Array.isArray(data))return {state:'unconfirmed'};
  const models=data.map(m=>m?.id).filter(x=>typeof x==='string'&&/^(?:dreamina-|bytedance-|doubao-)?seedance[-.a-z0-9]{1,55}$/i.test(x));
  const state=videoModel(env).startsWith('ep-')?'endpoint':models.includes(videoModel(env))?'listed':'unlisted';
  return {state,models:models.slice(0,12)};
 }catch{return {state:'unconfirmed'}}
}
async function request(id,body){
 const key=process.env.BYTEPLUS_API_KEY?.trim();
 if(!key||!require('./stage-video').flyerConfig().enabled)throw Error('VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED');
 const response=await fetch(tasks+(id?'/'+encodeURIComponent(id):''),{
  method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:body?JSON.stringify(body):undefined
 });
 if(!response.ok){
  const error=Error('VIDEO_PROVIDER_HTTP_'+response.status);
  try{
   const code=(await response.json())?.error?.code;
   if(typeof code==='string'&&/^[A-Za-z][A-Za-z0-9_.]{0,70}$/.test(code))error.providerCode=code;
  }catch{}
  throw error;
 }
 return response.json();
}
let lastStart;
async function startVideo(url){
  try{
    const job=await request(null,{
      model:videoModel(process.env), content:[{type:'text',text:'Animate the product and background subtly. Preserve exact typography, prices, logos and composition. No new text.'},{type:'image_url',image_url:{url},role:'first_frame'}],
      duration:5,resolution:'480p',ratio:'adaptive',watermark:false,generate_audio:false
    });
    if(job?.id)lastStart='accepted';
    return job;
  }catch(e){
    if(e.providerCode==='ModelNotOpen')lastStart='not_activated';
    throw e;
  }
}
async function generationStatus(pool,current,env=process.env){
 if(!['reachable','configured'].includes(current))return current;
 if(lastStart)return lastStart;
 if(!pool||env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag')return current;
 try{
  const row=(await pool.query(`SELECT result->>'provider' AS provider FROM vsp_sc04_checks
   WHERE id=$1 AND result->>'model'=$2 AND task IS NULL AND video IS NULL`,
   [require('./seedance-check').id,videoModel(env)])).rows[0];
  if(row?.provider==='ModelNotOpen')return 'not_activated';
 }catch{}
 return current;
}
function readVideo(id){
    return request(id);
}
// A successful read proves API access only, never generation or billing.
async function checkAccess({request=fetch,env=process.env}={}){
 const key=env.BYTEPLUS_API_KEY?.trim();
 if(!key)return 'disabled';
 try{
  const r=await request(tasks+'?page_size=1',{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+key}});
  await r.body?.cancel();
  if(!r.ok)return [401,403].includes(r.status)?'denied':'unconfirmed';
  if(env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'){
   const info=await catalog({request,env});
   console.info('[SC04-CATALOG]',JSON.stringify(info));
   if(info.state==='unlisted')return info.state;
  }
  return 'reachable';
 }catch{return 'unreachable'}
}
module.exports={startVideo,readVideo,checkAccess,catalog,videoModel,generationStatus};

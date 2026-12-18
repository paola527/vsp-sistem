'use strict';
// Adapt the original Seedance task to CP16. No legacy HTTP routes, public job IDs or token store.
const tasks='https://ark.ap-southeast.bytepluses.com/api/v3/contents/generations/tasks';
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
function startVideo(url){
    return request(null,{
      model:process.env.BYTEPLUS_VIDEO_MODEL||'seedance-1-5-pro-251215', content:[{type:'text',text:'Animate the product and background subtly. Preserve exact typography, prices, logos and composition. No new text.'},{type:'image_url',image_url:{url},role:'first_frame'}],
      duration:5,resolution:'480p',ratio:'adaptive',watermark:false,generate_audio:false
    });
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
  return r.ok?'reachable':[401,403].includes(r.status)?'denied':'unconfirmed';
 }catch{return 'unreachable'}
}
module.exports={startVideo,readVideo,checkAccess};

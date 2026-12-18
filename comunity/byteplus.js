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
 if(!response.ok)throw Error('VIDEO_PROVIDER_HTTP_'+response.status);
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
module.exports={startVideo,readVideo};

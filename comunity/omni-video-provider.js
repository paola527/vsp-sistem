'use strict';
// ESPN C02. Adapter only. Do not expose provider IDs to untrusted clients: persist tenant-owned job mapping, reserve quota and validate actual MP4 before finalizing. Disabled unless explicitly authorized by caller.
async function omniVideo({operation='start',image,prompt,aspectRatio='9:16',id,key,enabled=false,performFetch=globalThis.fetch}={}) {
  if(!enabled||!key)return {status:503,code:'VIDEO_PROVIDER_NOT_ENABLED'};
  const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
  const validImage=v=>v&&['image/png','image/jpeg','image/webp'].includes(v.mimeType)&&typeof v.data==='string'&&v.data.length>0&&v.data.length<=12000000&&v.data.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(v.data);
  if(operation==='start'&&(!validImage(image)||typeof prompt!=='string'||!prompt.trim()||prompt.length>300||!['9:16','16:9'].includes(aspectRatio)))return {status:400,code:'INVALID_VIDEO_INPUT'};
  if(operation!=='start'&&(operation!=='status'||!idOk(id)))return {status:400,code:'INVALID_VIDEO_OPERATION'};
  const root='https://generativelanguage.googleapis.com/v1beta/interactions';
  try{
    const r=await performFetch(operation==='start'?root:root+'/'+encodeURIComponent(id),{
      method:operation==='start'?'POST':'GET',redirect:'error',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:globalThis.AbortSignal?.timeout(30000),
      ...(operation==='start'?{body:JSON.stringify({model:'gemini-omni-1.2-flash',background:true,input:[{type:'image',mime_type:image.mimeType,data:image.data},{type:'text',text:'Anima el flyer aprobado manteniendo marca, logotipo y textos. '+prompt.trim()}],response_format:{type:'video',duration:'5s',aspect_ratio:aspectRatio},generation_config:{video_config:{task:'image_to_video'}}})}:{})
    });
    if(!r.ok)return {status:r.status===429?429:502,code:'VIDEO_PROVIDER_HTTP_'+r.status};
    const d=await r.json();
    if(!idOk(d?.id)||(operation==='status'&&d.id!==id))return {status:502,code:'VIDEO_PROVIDER_INVALID_ID'};
    if(d.status==='in_progress'||d.status==='queued')return {status:202,id:d.id,state:'processing'};
    if(d.status!=='completed')return {status:502,id:d.id,code:'VIDEO_PROVIDER_FAILED'};
    const parts=(Array.isArray(d.steps)?d.steps:[]).filter(step=>step?.type==='model_output'&&Array.isArray(step.content)).flatMap(step=>step.content).filter(part=>part?.type==='video');
    const videos=[d.output_video,...parts,...(Array.isArray(d.outputs)?d.outputs.filter(x=>x?.type==='video'):[])];
    const v=videos.find(x=>x&&typeof x.data==='string'&&x.data.length>0&&x.data.length<=8000000&&x.data.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(x.data)&&(x.mime_type==='video/mp4'||x.mimeType==='video/mp4'));
    if(!v)return {status:502,id:d.id,code:'VIDEO_PROVIDER_NO_MP4'};
    // Media duration, codec and integrity must be checked by the caller with ffprobe before settlement.
    return {status:200,id:d.id,state:'received_unverified',video:{mimeType:'video/mp4',data:v.data},requestedDurationSec:5};
  }catch{return {status:502,code:'VIDEO_PROVIDER_UNAVAILABLE'};}
}
module.exports={omniVideo};


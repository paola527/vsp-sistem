import {splitStyledIdea} from './design.mjs';
export {bindDesign,formatFor,kitFields,toolsRow,shareImage,stopVoice} from './design.mjs';
const messages={
  CAMPAIGN_CONFLICT:'Actualiza la campaña guardada antes de continuar.',
  OMNI_FLYER_FAILED:'Gemini Omni no entregó un video válido. Tu flyer sigue en Galería.',
  VIDEO_PRICE_CHANGED:'Cambió el costo de animación. Consulta la tarifa y confirma de nuevo.',
  VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED:'La animación está desactivada. Conservamos tu flyer.',
  INSUFFICIENT_CREDITS:'No hay suficientes créditos para animar este flyer.',
  VIDEO_SCOPE_FORBIDDEN:'Elige un flyer guardado en el negocio activo.',
  VIDEO_JOB_NOT_FOUND:'No se encontró la animación de este negocio.',
  SEEDANCE_NOT_ACTIVE:'BytePlus indica que el modelo Seedance no está activado. El flyer sigue en Galería.',
  SEEDANCE_NOT_FOUND:'BytePlus respondió 404. Revisa el modelo y el acceso a Seedance antes de reintentar.',
  FRUIT_INSUFFICIENT:'Saldo insuficiente entre video y cuenta general. Consulta los créditos del negocio antes de reintentar.',
  FRUIT_QUOTE_REQUIRED:'Consulta el saldo y confirma el costo antes de continuar.',
  FRUIT_STORE_OFFLINE:'La tienda de créditos no está disponible.',
  PAYMENT_UNCONFIRMED:'Pago sin confirmar. Consulta el saldo antes de volver a pagar.',
  FRUIT_BUSY:'Ya hay un montaje activo. Vuelve a intentar en unos minutos.',
  INVALID_SCRIPT:'Revisa el orden de escenas, personajes, tiempos e indicaciones del guion.',
  FRUIT_JOB_NOT_FOUND:'No se encontró la tarea. Actualiza primero la galería.',
  PYTHON_UNAVAILABLE:'El validador de Python no está disponible.',
  INVALID_BRAND_STYLE:'Revisa el logo, el color y el estilo del negocio.',
  INVALID_PHOTO:'No se pudo usar la foto. Elige un JPG o PNG más pequeño.',
  SUBSCRIPTION_UNCONFIRMED:'No hay una suscripción activa confirmada. Puedes abrir tus borradores.',
  FLYER_QUOTA_EXHAUSTED:'Ya guardaste todos los flyers del plan. Tu borrador se conserva.',
  REVISION_LIMIT:'Ya usaste las cinco revisiones de este flyer.',
  DRAFT_NOT_CURRENT:'La pieza cambió en otra ventana. Vuelve a abrir el borrador.',
  CREATION_NOT_FOUND_OR_REPLACED:'Esta versión ya no está disponible. Abre el último borrador.',
  IMAGE_GENERATION_FAILED:'Gemini no pudo entregar la imagen. No se consumió ningún flyer.',
  GENERATION_IN_PROGRESS:'Hay una generación en curso. Espera antes de volver a intentarlo.',
  SUBSCRIPTION_UNAVAILABLE:'No se pudo verificar el plan. Vuelve a intentarlo.'
};
export function balance(quota,revisions=0){
 const info=quota?.plan?quota.plan+' · '+quota.remaining+' de '+quota.limit+' flyers disponibles':
   quota?messages.SUBSCRIPTION_UNCONFIRMED:'Consultando suscripción…';
 return info+' · '+(5-revisions)+' de 5 revisiones restantes';
}
export function confirmRevision(){
 return confirm('Si continúas, perderás el diseño actual que no hayas guardado. ¿Deseas continuar?');
}
// Saves one copy per official size next to the original. No generation and no credits.
export async function makeSizeCopies(api,url,name){
 const {copies}=await api.sizes(url,String(name||'Flyer').slice(0,140));
 for(const copy of copies)await api.upload({url:copy.url,requestId:copy.requestId},copy.name);
 return copies.length;
}
export function studioClient(tenant,brandId,business){
 const prefix='/api/comunity/tenants/'+encodeURIComponent(tenant)+'/'+(business?'cp16/':'')+'creative/';
 const query='?brandId='+encodeURIComponent(brandId);
 let attempt;
 async function send(path,body){
  const headers={Accept:'application/json'};
  if(business)headers['x-cp-business']=business;
  if(body)headers['Content-Type']='application/json';
  const r=await fetch(prefix+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
   headers,body:body?JSON.stringify({...body,brandId}):undefined,signal:AbortSignal.timeout(body?125000:45000)});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d?.ok)throw Object.assign(Error(messages[d?.code]||({401:'Ingresa para continuar.',403:'Comprueba el negocio y la marca seleccionados.',429:'Espera unos minutos para reintentar.'}[r.status])||'No se pudo completar la operación. Vuelve a intentarlo.'),{code:d?.code,status:r.status});
  return d;
 }
 const piece=async promise=>{
  const d=await promise;
  if(!d.id||!Number.isInteger(d.revisions)||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(d.imageUrl))
   throw Error('No se pudo leer el flyer. Consulta tus borradores.');
  const img=new Image();img.src=d.imageUrl;
  await img.decode().catch(()=>{throw Error('Imagen no válida. Se conserva la vista anterior.')});
  return {...d,id:String(d.id),url:d.imageUrl,type:'image',name:splitStyledIdea(d.idea||'Flyer').idea,tenant};
 };
 return {
  list:()=>send('flyer/drafts'+query),
  recover:id=>piece(send('flyer/'+encodeURIComponent(id)+query)),
  saveStyle:({logo,color,style})=>send('flyer/style',{logo,color,style}),
  async generate(idea,aspectRatio,parentId,photo,regenerate=false,mode,campaignRequest){
   const signature=JSON.stringify([idea,aspectRatio,parentId,photo,regenerate,mode]);
   if(attempt?.signature!==signature)attempt={signature,requestId:crypto.randomUUID()};
   const data=await piece(send('flyer',{idea,aspectRatio,parentId,photo,regenerate,mode,requestId:campaignRequest||attempt.requestId}));
   attempt=null;
   return {idea,aspectRatio,...data};
  },
  approve:item=>send('flyer/'+item.id+'/approve',{}),
  async save(item,name){
   if(!item.approved)await this.approve(item);
   return send('flyer/'+item.id+'/save',{motion:item.motion,name});
  },
  videoConfig:local=>send('video/config'+(local&&business?'?gallery=render':'')),
  videoStart:({requestId,creationId,prompt,aspectRatio,confirmedCost,local})=>local&&business
   ?send('frutanovelas',{action:'render',requestId,flyerId:creationId,credits:confirmedCost,clips:[null]})
   :send('video',{requestId,creationId,prompt,aspectRatio,confirmedCost}),
  async videoState(requestId,local){
   if(!local||!business)return send('video/'+encodeURIComponent(requestId));
   const job=await this.fruitStatus(requestId);
   if(job.state!=='saved')return job;
   const {item}=await this.source(job.mediaId);
   if(!item||item.id!==job.mediaId||item.type!=='video')throw Error('Consulta la Galería del negocio.');
   return {state:'ready',id:item.id,videoUrl:item.url,saved:true};
  },
  engines:()=>send('engines'),
  retryVideo:(id,videoRequest)=>send('campaign/'+encodeURIComponent(id)+'/retry-video',{videoRequest}),
  fruitWallet:(action,cents,live=false)=>send('frutanovelas/credits',{action,cents,live}),
  ring:()=>send('frutanovelas/ring',{}),
  fruit:body=>send('frutanovelas',body),
  fruitStatus:id=>send('frutanovelas/'+encodeURIComponent(id)),
  gallery:()=>send('gallery'),
  source:id=>send('gallery/'+encodeURIComponent(id)),
  sizes:(url,name)=>send('sizes',{url,name}),
  upload:(item,name)=>send('gallery',{requestId:item.requestId??=crypto.randomUUID(),url:item.url,name})
 };
}

// Existing video provider owns settlement. The caller keeps the request ID on retry.
export async function pollVideo(api,job,{alive=()=>true,wait=()=>new Promise(r=>setTimeout(r,3000)),maxPolls=70}={}){
 for(let i=0;i<maxPolls&&alive();i++){
  const result=await api.videoState(job.requestId,job.local);
  if(!alive())return null;
  if(result.state==='ready'){
   if(!/^[1-9]\d{0,18}$/.test(String(result.id))||!/^data:video\/mp4;base64,[A-Za-z0-9+/]+={0,2}$/.test(result.videoUrl||''))
    throw Error('No se confirmó un video válido.');
   return {id:String(result.id),url:result.videoUrl,type:'video',name:job.prompt,videoJob:true,saved:result.saved===true,credits:result.credits};
  }
  if(result.state==='failed')throw Object.assign(Error(messages[result.code]||'El motor no generó el video. No se guardó ningún resultado.'),{terminal:true});
  if(!['processing','starting','uncertain'].includes(result.state))throw Error('Estado del video no confirmado.');
  if(i+1<maxPolls)await wait();
 }
 return null;
}
// Local five-second reveal. Persist the effect with its source, never a second billable piece.
export async function animate(url,host){
 const img=new Image();img.src=url;await img.decode();
 if(!host.isConnected)return;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const scale=Math.min(1,1280/Math.max(img.width,img.height));
 canvas.width=Math.max(2,Math.round(img.width*scale/2)*2);
 canvas.height=Math.max(2,Math.round(img.height*scale/2)*2);
 const w=canvas.width,h=canvas.height;
 canvas.setAttribute('aria-label','Animación local del flyer de cinco segundos');
 const status=document.createElement('small');status.textContent='Creando animación local de 5 s…';
 host.replaceChildren(canvas,status);
 const mime=globalThis.MediaRecorder&&canvas.captureStream&&['video/mp4','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
 let stream,recorder;
 const chunks=[];
 try{
  if(mime){
   stream=canvas.captureStream(25);
   recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3500000});
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
   recorder.start();
  }
 }catch{recorder=null;stream?.getTracks().forEach(t=>t.stop())}
 const start=performance.now();
 await new Promise(resolve=>{
  function frame(now){
   const p=Math.max(0,Math.min(1,(now-start)/5000));
   ctx.fillStyle='#122036';ctx.fillRect(0,0,w,h);
   ctx.drawImage(img,0,0,w,h);
   if(p<.32){
    ctx.fillStyle='#122036';
    for(let i=0;i<8;i++){
     const a=Math.max(0,1-(p-i*.015)/.21);
     if(a>0)ctx.fillRect(i*w/8,0,Math.ceil(w/8),h*Math.min(1,a**3));
    }
   }
   if(p>.27&&p<.85){
    const x=(p-.27)/.58*2.1*w-w*.65;
    const light=ctx.createLinearGradient(x,0,x+w*.32,h*.08);
    light.addColorStop(0,'#ffffff00');light.addColorStop(.5,'#ffffff40');light.addColorStop(1,'#ffffff00');
    ctx.fillStyle=light;ctx.fillRect(0,0,w,h);
   }
   if(p<1&&canvas.isConnected)requestAnimationFrame(frame);else resolve();
  }
  requestAnimationFrame(frame);
 });
 if(recorder?.state==='recording')await new Promise(resolve=>{recorder.onstop=resolve;recorder.stop()});
 stream?.getTracks().forEach(t=>t.stop());
 if(!canvas.isConnected)return;
 status.textContent='Animación local · 5 segundos · sin cargos externos';
 if(chunks.length){
  const file=new Blob(chunks,{type:mime.split(';')[0]}),link=document.createElement('a');
  const ext=mime.startsWith('video/mp4')?'mp4':'webm';
  link.download='flyer-5s.'+ext;link.textContent='Descargar '+ext.toUpperCase();
  const reader=new FileReader();
  reader.onload=()=>{
   if(!canvas.isConnected)return;
   const video=document.createElement('video');video.src=link.href=reader.result;
   video.controls=true;video.playsInline=true;video.muted=true;
   canvas.replaceWith(video);host.append(link);
  };
  reader.readAsDataURL(file);
 }
}


// Same studio controller, with a public transport instead of a tenant transport.
// No tenant is created or selected before the user explicitly saves.
export function guestStudioClient(onSave,transport=fetch){
 const base='/api/comunity/landing-creative';
 let attempt,items=[];
 const messages={
  VIDEO_PRICE_CHANGED:'Cambió el costo de animación. Consulta la tarifa y confirma de nuevo.',
  VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED:'La animación está desactivada. Conservamos tu flyer.',
  INSUFFICIENT_CREDITS:'No hay suficientes créditos para animar este flyer.',
  VIDEO_SCOPE_FORBIDDEN:'Elige un flyer guardado en el negocio activo.',
  VIDEO_JOB_NOT_FOUND:'No se encontró la animación de este negocio.',...guestMessages};
 async function send(path='',body){
  const r=await transport(base+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(125000)});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!d?.ok)throw Object.assign(Error(messages[d?.code]||'No se pudo completar. Tus diseños anteriores se conservan.'),{code:d?.code,status:r.status});
  return d;
 }
 const quota=d=>({remaining:d.remaining,limit:3});
 function absorb(d){
  items=d.pieces||[];
  return {drafts:items.map(x=>({id:x.id,name:splitStyledIdea(x.idea).idea.slice(0,80)})).reverse(),quota:quota(d),kit:d.kit,claimed:d.claimed};
 }
 async function piece(x,data){
  if(!x||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(x.imageUrl))throw Error('No se pudo leer el flyer. Consulta tus borradores.');
  const img=new Image();img.src=x.imageUrl;await img.decode();
  return {...x,url:x.imageUrl,type:'image',name:splitStyledIdea(x.idea).idea,revisions:0,quota:data.quota,drafts:data.drafts};
 }
 return {
  async list(){return absorb(await send())},
  async recover(id){const d=await send(),data=absorb(d);return piece(items.find(x=>x.id===id),data)},
  saveStyle:kit=>send('/style',kit),
  async generate(idea,aspectRatio,parentId,photo,regenerate=false,mode){
   const signature=JSON.stringify([idea,aspectRatio,parentId,photo,regenerate,mode]);
   if(attempt?.signature!==signature)attempt={signature,requestId:crypto.randomUUID()};
   const id=attempt.requestId;
   try{
    const d=await send('/generate',{idea,aspectRatio,parentId,photo,regenerate,mode,requestId:id}),data=absorb(d);
    const item=await piece(items.find(x=>x.id===id),data);attempt=null;return item;
   }catch(e){if(['RETRY_NEW_REQUEST','IMAGE_GENERATION_FAILED'].includes(e.code))attempt=null;throw e}
  },
  saveMotion:item=>send('/motion',{id:item.id}),
  save:()=>onSave(),
  claim:destination=>send('/claim',destination)
 };
}
const guestMessages={INVALID_BRAND_STYLE:'Revisa el logo, el color y el estilo.',INVALID_PHOTO:'No se pudo usar la foto. Elige un JPG o PNG compatible.',GUEST_QUOTA_EXHAUSTED:'Ya utilizaste tus tres generaciones. Guarda tus diseños.',GUEST_DAILY_LIMIT:'Se alcanzó el límite de prueba de hoy. Tus diseños se conservan.',IMAGE_GENERATION_FAILED:'El motor no entregó una imagen. No se descontó una generación.',GENERATION_IN_PROGRESS:'Hay una generación en curso. Actualiza la página para recuperar el resultado.',GUEST_CLAIM_RETRY:'Tus diseños siguen guardados temporalmente. Intenta confirmar de nuevo.',RETRY_NEW_REQUEST:'La generación anterior falló. Intenta de nuevo.'};

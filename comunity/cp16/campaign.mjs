import {packPanel,queueStyles} from './campaign-pack.mjs';
import {flyerPresets,styledIdea,resize,splitStyledIdea} from './design.mjs';
import {studioClient} from './flyer.mjs';
import {esc} from './ui.mjs';
const labels={flyer:'Flyer publicitario',dialogue:'Animación de 9 segundos',facebook:'Facebook',instagram:'Instagram',tiktok:'Guion para TikTok',calendar:'Calendario sugerido',tracking:'Seguimiento de resultados'};
const flows=Object.entries(labels).filter(([key])=>key!=='instagram').map(([key,label])=>[key,key==='facebook'?'Facebook e Instagram':label]);
const extras={title:'Nombre de campaña',visual:'Escena de video',whatsapp:'WhatsApp Business',youtube:'Descripción para YouTube',telegram:'Telegram',shortScript:'Guion de YouTube Shorts'};
const pendingLabel=key=>/^slide[2-8]$/.test(key)?'Lámina '+key.slice(5):labels[key]||extras[key]||'Texto de campaña';
function planningNotice(engines){
 if(engines?.kimi==='empty')return 'La API de Kimi reporta saldo disponible en cero. VSP volverá a consultar el saldo al crear el plan e intentará con Gemini si hace falta.';
 if(['disabled','denied'].includes(engines?.kimi))return 'Gemini prepara el plan de campaña.';
 return 'VSP prepara el plan con los motores habilitados.';
}
const messages={PLAN_UNAVAILABLE:'Los motores no pudieron completar el plan. Tus avances se conservan.',CAMPAIGN_CONFLICT:'Actualiza las campañas guardadas para abrir la última versión.',KIMI_LIMIT:'Revisa el saldo y los límites de Kimi.',KIMI_DISABLED:'Kimi está desactivado.',PROFILE_UNAVAILABLE:'No se pudo consultar el perfil autorizado.',CAMPAIGN_BUSY:'Ya se prepara una campaña de este negocio.'};
async function planFor(tenant,key,brandId,goal,requestId,sourceId,resume=false,slides=5){
 const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(tenant)+'/cp16/creative/campaign',{
  method:goal?'POST':'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000),
  headers:{'Content-Type':'application/json','x-cp-business':key},body:goal?JSON.stringify({brandId,goal,requestId,sourceId,resume,multi:true,slides}):undefined});
 const data=await response.json();
 if(!response.ok||!data.ok||(goal?!data.plan:!Array.isArray(data.items)))throw Error(messages[data.code]||'No se pudo recuperar el plan. Revisa el acceso y vuelve a intentar.');
 return data;
}
const scope=s=>JSON.stringify([s.tenant?.id,s.active?.key,s.active?.brandId]);
export function mountCampaign(root,s,ctx){
 const id=scope(s),key=s.active.key,tenant=String(s.tenant.id),brand=String(s.active.brandId);
 const box=document.createElement('section');
 const slot=root.querySelector('[data-campaign-slot]');
 box.className='vsp-campaign';
 if(slot)slot.replaceChildren(box);else root.prepend(box);
 if(s.campaign?.id!==id)s.campaign={id,goal:'',open:false,smart:true,slides:6,auto:false,api:studioClient(tenant,brand,key)};
 const c=s.campaign;
 c.brandId=brand;
 const current=()=>ctx.sameSession()&&scope(s)===id&&s.campaign===c;
 const api=c.api;
 // Show metadata and configuration, without inferring a successful paid generation.
 if(slot){
  const states={not_activated:'último intento sin activación en BytePlus',accepted:'solicitud aceptada',unlisted:'modelo sin acceso confirmado',reachable:'API accesible',available:'modelo detectado',configured:'configurado',empty:'sin saldo disponible en la API',denied:'acceso denegado',
   partial:'respuesta parcial',disabled:'desactivado',unconfirmed:'sin confirmar',unreachable:'sin conexión'};
  const show=engines=>{
   if(!current()||!root.isConnected)return;
   const message=box.querySelector('[data-plan-provider]');
   if(message)message.textContent=planningNotice(engines);
   const label=k=>states[engines?.[k]]||'sin confirmar';
   const details=['Gemini · '+label('image'),'Seedance · '+label('seedance'),'Omni · '+label('omni'),
    'Gemini · '+label('planning')];
   root.querySelectorAll('[data-ev]').forEach((el,i)=>{
    const detail=details[Math.max(0,i-2)];
    el.title=detail;
    if(el.getAttribute('aria-pressed')==='true'){
     const status=root.querySelector('[data-engine-status]');
     if(status){status.textContent=detail;status.hidden=false}
    }
   });
  };
  if(c.engines)show(c.engines);
  if(!c.checkedAt||Date.now()-c.checkedAt>60000){
   c.checkedAt=Date.now();
   c.check=api.engines().then(r=>c.engines=r.engines).catch(()=>null);
  }
  c.check?.then(show);
 }
 const plannerName=()=>({kimi:'Kimi',gemini:'Gemini',mixed:'Kimi y Gemini'}[c.record?.planner]||'motor sin confirmar');
 const title=()=>c.plan.title||c.goal.slice(0,100);
 const copyKeys=()=>['facebook','instagram','tiktok'].filter(k=>c.plan[k]);
 const caption=()=>c.plan[c.copy]||c.plan[copyKeys()[0]]||'';
 const needsFlyer=()=>!c.image&&!!c.plan?.flyer;
 const needsVideo=()=>!c.video&&!!c.plan?.visual&&!!c.plan?.dialogue;
 const choices=()=>[c.source,c.flyer,c.clip].filter(Boolean);
 const selected=()=>choices().find(i=>String(i.id)===c.choice)||choices()[0];
 const destination=()=>choices().length?`<fieldset><legend>Destino de la campaña</legend>
 <label>Pieza de Galería<select data-part>${choices().map(it=>`<option value="${esc(it.id)}" ${String(it.id)===c.choice?'selected':''}>${it.type==='video'?'Video':'Imagen'} · ${esc(it.name)}</option>`).join('')}</select></label>
 <label>Texto<select data-copy>${copyKeys().map(k=>`<option value="${k}" ${c.copy===k?'selected':''}>${labels[k]}</option>`).join('')}</select></label>
 <div class="vc-tools">${Object.entries({gallery:'Ver en Galería',share:'Compartir',file:'Descargar pieza',publish:'Publicar ahora',schedule:'Programar',campaign:'Pautar',stats:'Resultados'}).map(([op,label])=>`<button type="button" data-c="${op}" ${c.busy?'disabled':''}>${label}</button>`).join('')}</div>
 <small>Elige la red y confirma en la siguiente pantalla. Pautar abre un borrador sin cargos.</small></fieldset>`:'';
 const draw=()=>{
  if(!current()||!box.isConnected)return;
  const p=c.plan,locked=c.busy?'disabled':'';
  const header=slot?'':`<button type="button" class="vc-head" aria-expanded="${c.open}" data-c="toggle"><span><small>PUBLICIDAD · ${esc(s.active.name)}</small>Campaña completa</span><span>${c.open?'−':'+'}</span></button>`;
  box.innerHTML=`${header}
  ${(slot?!slot.hidden:c.open)?`<div class="vc-body">
  ${slot?'<strong>Campaña completa · '+esc(s.active.name)+'</strong>':''}
  <div class="vc-tools"><button data-c="history" type="button" ${locked}>Campañas guardadas</button>
  ${s.screen==='gallery'&&s.item?'<button type="button" data-c="use" '+locked+'>Usar esta pieza de Galería</button>':''}</div>
  ${c.history?`<div class="vc-history">${c.history.map((x,i)=>`<button type="button" data-c="open" data-index="${i}" ${locked}>${esc(x.plan.title||x.goal.slice(0,100))}${x.missing?.length?' · Plan parcial':''}${x.videoState==='failed'?' · Video pendiente':''}</button>`).join('')||'Aún no hay campañas guardadas.'}</div>`:''}
  ${c.source?'<strong>Pieza elegida · '+esc(c.source.name)+'</strong>':''}
  ${!p?`<section aria-label="Seis entregas"><strong>Una idea para tu paquete de campaña</strong><p>Revisa la muestra, valida el diseño y publica los formatos compatibles en conjunto.</p>${flows.map(([key,title],i)=>`<div><small>0${i+1} · ${title}</small></div>`).join('')}</section><label>¿Qué quieres conseguir?<textarea maxlength="700" rows="3" placeholder="Quiero vender más camarones este fin de semana" ${locked}>${esc(c.goal)}</textarea></label>
  ${c.smart?'<small>20 creaciones · 6 estilos y carrusel de 6 láminas. Las adaptaciones van incluidas.</small>':`<label>Láminas del carrusel<select data-slides ${locked}>${[5,6,7,8].map(n=>`<option value="${n}" ${c.slides===n?'selected':''}>${n} láminas · ${15+n} creaciones</option>`).join('')}</select></label>`}
  <label>Estilo de campaña<select data-cstyle ${locked}><option value="">Automático</option>${flyerPresets.map(v=>`<option ${c.style===v?'selected':''}>${esc(v)}</option>`).join('')}</select></label>
  <p data-plan-provider>${esc(planningNotice(c.engines))}</p><small>Se usa el perfil autorizado del negocio. Revisa los precios antes de publicar.</small>
  <label>Adjuntar foto de referencia<input type="file" data-product accept="image/jpeg,image/png,image/webp" ${locked}></label>
  ${c.photo?`<div class="vp-sample"><img src="${esc(c.photo)}" alt="Referencia"><button type="button" data-c="clear-photo" ${locked}>Quitar foto</button></div>`:''}
  <button type="button" data-c="sample" ${locked}>Crear muestra para el paquete</button>
${c.smart?'<small>Primero revisa la muestra. El presupuesto se confirma antes de producir.</small><button type="button" data-c="plan" '+locked+'>Solo preparar textos</button>':`  <small>Valida una sola vez para preparar todos los formatos. O usa la creación directa de abajo.</small>
  <label class="vc-check"><input type="checkbox" ${c.auto?'checked':''} ${locked}>Creación directa con flyer, carrusel, historias, clips y animación de 9 s con sonido. Usa el cupo de flyers y 3 créditos de video.</label>
  <button type="button" data-c="plan" ${locked}>${c.auto?'Crear paquete completo ahora':'Preparar campaña'}</button>`}`:
  `<strong>Planificación · ${plannerName()}</strong>
  <small>${c.profile?'Perfil del negocio consultado':'Sin perfil o catálogo guardado · revisa los datos'} · ${c.record.missing?.length?'Plan parcial guardado':'Plan guardado'}</small>
  ${c.record.missing?.length?'<p>Por completar · '+esc(c.record.missing.map(pendingLabel).join(', '))+'</p>':''}
  ${(c.record.missing?.length||!c.plan.slides)?'<button type="button" data-c="resume" '+locked+'>Completar textos pendientes</button>':''}
  <h3>1 · ${esc(title())}</h3><p>${esc(c.goal)}</p>
  <div class="vc-tools"><button type="button" data-c="download">Descargar plan</button><button type="button" data-c="sharePlan">Compartir plan</button>
  ${c.sample?`<div class="vp-sample"><img alt="Muestra de campaña" src="${esc(c.sample.url)}">
   <label>Editar instrucciones de diseño<textarea rows="5" data-art maxlength="1800" ${locked}>${esc(c.art)}</textarea></label>
   <button type="button" data-c="revise" ${locked}>Regenerar muestra</button>
   <button type="button" data-c="dismiss" ${locked}>Quitar de la vista</button>
   <button type="button" data-c="accept" ${locked}>${c.smart?"Validar y revisar presupuesto":"Validar y preparar "+(15+(p.slides||5))+" creaciones"}</button></div>`:''}
  ${needsFlyer()&&!c.sample&&!c.blockFlyer?`<button type="button" data-c="preview" ${locked}>${c.draftId?'Recuperar muestra':'Crear muestra para validar'}</button>`:''}
  ${needsVideo()&&!c.sample&&!c.blockVideo&&(!needsFlyer()||c.sent)?`<button type="button" data-c="video" ${locked}>${c.sent?'Consultar video':'Generar video · 3 créditos'}</button>`:''}</div>`}
  <strong role="status">${esc(c.busy||c.note||'')}</strong>
  ${p?`${c.sample?'<p>Revisa la oferta y el precio. El presupuesto incluye la muestra, seis diseños y el video si falta. Sin publicar.</p>':''}<fieldset data-pack></fieldset><fieldset data-group></fieldset>
  <details class="vp-more" ${c.image&&!c.smart?'':'hidden'}><summary>Presentaciones por red</summary><div class="vc-grid">${placementCards(p)}</div></details>
  <details class="vp-more"><summary>Acciones individuales del original</summary>${destination()}</details><h3>Materiales y plan</h3><div class="vc-grid">${flows.map(([field,title],i)=>`<article><small>0${i+1}</small><h4>${title}</h4>
  ${field==='flyer'&&c.image?'<img alt="Flyer generado" src="'+esc(c.image)+'">':''}
  ${field==='dialogue'&&c.video?'<video controls playsinline preload="metadata" src="'+esc(c.video)+'"></video>':''}
  ${field==='facebook'?'<b>Facebook</b>':''}<p>${esc(field==='dialogue'?[p.visual,p.dialogue].filter(Boolean).join('\n')||'Pendiente':p[field]||'Pendiente')}</p>
  <button type="button" data-c="copy" data-field="${field}">Copiar</button>
  ${field==='facebook'?`<hr><b>Instagram</b><p>${esc(p.instagram||'Pendiente')}</p><button type="button" data-c="copy" data-field="instagram">Copiar</button>`:''}</article>`).join('')}</div>
  <p>Tu plan está guardado en Campañas guardadas de este negocio. No se programan ni publican contenidos automáticamente.</p>
  <button type="button" data-c="new" ${locked}>Nueva campaña</button>`:''}</div>`:''}`;
  if(p&&c.flyer&&c.image)mountPlacements(box,c,current,s);
  else if(p)for(const field of ['[data-pack]','[data-group]']){
   const el=box.querySelector(field);if(el)el.hidden=true;
  }
  const slides=box.querySelector('[data-slides]');
  if(slides)slides.onchange=()=>c.slides=Number(slides.value);
  const style=box.querySelector('[data-cstyle]');
  if(style)style.onchange=()=>c.style=style.value;
  const part=box.querySelector('[data-part]'),copy=box.querySelector('[data-copy]');
  if(part)part.onchange=()=>c.choice=part.value;
  if(copy)copy.onchange=()=>c.copy=copy.value;
  const art=box.querySelector('[data-art]');
  if(art)art.oninput=()=>{c.art=art.value};
  const photo=box.querySelector('[data-product]');
  if(photo)photo.onchange=async()=>{
   const file=photo.files?.[0];if(!file||c.busy)return;
   progress('Preparando referencia…');
   try{const image=await resize(file,false);if(current()){c.photo=image.url;c.note='Foto adjunta.'}}
   catch(e){c.note=e.message}finally{progress('')}
  };
  const area=!p&&box.querySelector('textarea'),check=box.querySelector('.vc-body > label.vc-check input');
  if(area)area.oninput=()=>{c.goal=area.value};
  if(check)check.onchange=()=>{c.auto=check.checked;box.querySelector('[data-c=plan]').textContent=c.auto?'Crear paquete completo ahora':'Preparar campaña'};
 };
 c.draw=draw;draw();
 const progress=msg=>{
  c.busy=msg;
  if(c.packing){
   const status=box.querySelector('.vc-body > strong[role=status]');
   if(status)status.textContent=msg;
  }else c.draw();
 };
 async function preview(){
  progress(c.draftId?'Recuperando la muestra…':'Generando la muestra…');
  const idea=styledIdea(c.plan.flyer,c.style||splitStyledIdea(c.goal).visualStyle);
  const sample=c.draftId?await api.recover(c.draftId):await api.generate(idea,'4:5',undefined,c.photo,false,undefined,c.record.flyerRequest);
  if(!current())return;
  c.art=c.renderedArt=sample.idea||idea;c.sample=sample;c.draftId=sample.id;
  c.note='Revisa precios y diseño antes de validar.';
 }
 async function media(op){
  const p=c.plan,notes=[];
  if(op!=='video'&&needsFlyer()&&!c.blockFlyer){
   progress('Gemini está creando el flyer…');
   try{
    const item=c.sample||(c.draftId?await api.recover(c.draftId):await api.generate(styledIdea(p.flyer,c.style),'4:5',undefined,c.photo,false,undefined,c.record.flyerRequest));
    c.draftId=item.id;
    if(!current())return;
    const result=await api.save(item,title());
    if(!current())return;
    if(!result.saved)throw Error('Revisa Borradores antes de continuar.');
    c.flyer={...item,name:title(),saved:true,approved:true};
    if(s.studio){s.studio.galleryLoaded=false;s.studio.quota=result.quota}
    c.sample=null;c.photo=undefined;c.image=item.url;notes.push('Flyer en Galería.');
   }catch(e){return 'Flyer pendiente. '+e.message+' Se pausó la creación del video.'}
  }
  // Start non-billable exports immediately, independently of the video provider.
  if(current()&&c.flyer&&c.image&&op!=='video'&&c.smart){
   progress('Enviando la producción aprobada…');
   await queueStyles(s,c);
   if(!current())return;
   c.v2=true;
  }else if(current()&&c.flyer&&c.image&&op!=='video'){
   c.launchFormats=true;
   progress('Preparando los formatos del flyer aprobado…');
   c.launchFormats=false;
  }
  if(!current()||c.blockVideo||!needsVideo())return notes.join(' ');
  try{
   progress('Comprobando el video de 9 segundos…');
   let job;
   if(c.sent)job=await api.fruitStatus(c.sent);
   else{
    const wallet=await api.fruitWallet('balance');
    if(!current())return;
    if(wallet.omni===false)throw Error('Gemini Omni no está habilitado.');
    if(!wallet.enabled||!wallet.live||!(wallet.available>=3))throw Error('Se necesitan 3 créditos de video disponibles en este negocio.');
    const script={metadata:{title:title(),aspect_ratio:'9:16',visual:p.visual,campaignStyle:true,style:c.style||splitStyledIdea(c.goal).visualStyle||'cinematográfico'},scenes:[{scene:1,duration:'9s',caption:p.dialogue,speaker:0,media_prompt:p.visual,motion_prompt:p.dialogue}]};
    const check=await api.fruit({action:'validate',script});
    if(check.summary?.seconds!==9)throw Error('No se confirmó la duración de 9 segundos.');
    if(!current())return;
    if(c.record.videoState==='failed'){
     c.record=await api.retryVideo(c.record.id,c.record.videoRequest);
     if(!current())return;
    }
    c.sent=c.record.videoRequest;
    job=await api.fruit({action:'render',omni:true,credits:3,script,clips:[null],requestId:c.sent});
   }
   if(!current())return;
   progress('Gemini Omni está preparando la animación…');
   for(let i=0;i<100&&job.state==='processing'&&current();i++){
    await new Promise(resolve=>setTimeout(resolve,3000));
    if(!current())return;
    job=await api.fruitStatus(c.sent);
   }
   if(!current())return;
   if(job.state==='failed'){c.record.videoState='failed';c.sent=null;throw Error('El motor informó un fallo. Revisa el saldo antes de reintentar.')}
   if(job.state!=='saved'||!job.mediaId)throw Error('Consulta el video en unos minutos.');
   const {item}=await api.source(job.mediaId);
   if(!current())return;
   if(item?.type!=='video'||String(item.id)!==String(job.mediaId)||!item.url)throw Error('Consulta la Galería.');
   c.video=item.url;c.clip=item;c.sent=null;notes.push('Video en Galería.');
   if(current()&&s.studio)s.studio.galleryLoaded=false;
  }catch(e){
   if(e.code==='FRUIT_JOB_NOT_FOUND')c.sent=null;
   if(['FRUIT_BUSY','FRUIT_INSUFFICIENT','FRUIT_QUOTE_REQUIRED','FRUIT_STORE_OFFLINE','INVALID_SCRIPT'].includes(e.code))c.sent=null;
   notes.push('Video pendiente. '+e.message);
  }
  return notes.join(' ');
 }
 c.reviewAction=(item,text,op)=>{
  if(!current()||!item?.id||s.pauta?.busy||s.pauta?.saving||s.pauta?.immediateChecking)return false;
  if(s.pauta&&(s.pauta.editId||s.pauta.budget||s.pauta.text)&&!confirm('¿Sustituir el borrador del formulario?'))return false;
  s.items=[item,...(s.items||[]).filter(x=>String(x.id)!==String(item.id))];s.item=item;
  c.open=false;s.pauta=null;s.intent=op;
  s.campaignTransfer={key,brand,tenant,text,calendar:c.plan.calendar||'',mediaId:String(item.id)};
  ctx.go('pautar');return true;
 };
 box.onclick=async event=>{
  const button=event.target.closest('[data-c]');if(!button||!current())return;
  if(c.packing||c.sending)return ctx.notice('Espera a que termine la operación de campaña.');
  const op=button.dataset.c;
  if(op==='toggle'){c.open=!c.open;c.draw();return}
  const content=field=>field==='dialogue'?[c.plan.visual,c.plan.dialogue].filter(Boolean).join('\n')||'Pendiente':c.plan[field]||'Pendiente';
  if(op==='copy'){
   try{await navigator.clipboard.writeText(content(button.dataset.field));button.textContent='Copiado'}catch{ctx.notice('Selecciona el texto para copiarlo.')}return;
  }
  if(op==='download'||op==='sharePlan'){
   const text=[s.active.name,title(),c.goal,...Object.entries(labels).map(([k,l])=>l+'\n'+content(k))].join('\n\n');
   if(op==='sharePlan'&&navigator.share){
    try{await navigator.share({title:title(),text})}catch(e){if(e.name!=='AbortError')ctx.notice('Descarga el plan para compartirlo.')}
    return;
   }
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));link.download='campana-vsp.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);return;
  }
  if(c.busy)return;
  if(op==='history'||op==='open'||op==='use'){
   try{
    progress('Consultando la Galería del negocio…');
    if(op==='history'){
     c.history=c.history?null:(await planFor(tenant,key,brand)).items;
     c.note='';return;
    }
    if(op==='use'){
     const {item}=await api.source(s.item.id);
     if(!current())return;
     s.campaign={id,goal:'',open:true,smart:true,slides:6,auto:false,api,source:item};ctx.render();return;
    }
    const record=c.history[Number(button.dataset.index)];
    const restored={id,smart:true,restorePack:true,goal:record.goal,open:true,api,plan:record.plan,profile:record.profile,record};
    const missing=[];
    for(const [field,value] of [['source',record.sourceId],['flyer',record.imageSaved&&record.imageId],['clip',record.videoId]]){
     if(value)try{restored[field]=(await api.source(value)).item}catch{missing.push(field)}
    }
    if(!current())return;
    restored.image=restored.flyer?.url;restored.video=restored.clip?.url;
    if(!record.imageSaved&&record.imageId){
     restored.draftId=record.imageId;
     try{restored.sample=await api.recover(record.imageId);restored.art=restored.renderedArt=restored.sample.idea}
     catch{missing.push('flyer')}
     if(!current())return;
    }
    if(['processing','unconfirmed'].includes(record.videoState))restored.sent=record.videoRequest;
    if(missing.length){restored.note='No se pudieron recuperar todas las piezas. Actualiza las campañas guardadas.';restored.blockFlyer=missing.includes('flyer');restored.blockVideo=missing.includes('clip')}
    s.campaign=restored;ctx.render();
   }catch{c.note='No se pudo abrir el contenido guardado.'}finally{progress('')}
   return;
  }
  if(['gallery','share','file','publish','schedule','campaign','stats'].includes(op)){
   const item=selected();if(!item)return;
   const text=caption();
   if(op==='share'||op==='file'){
    try{
     const inline=/^data:(image\/(?:png|jpeg|webp)|video\/mp4);base64,/.exec(item.url);
     let blob;
     if(inline){
      const binary=atob(item.url.slice(inline[0].length));
      const bytes=new Uint8Array(binary.length);
      for(let n=0;n<bytes.length;n++)bytes[n]=binary.charCodeAt(n);
      blob=new Blob([bytes],{type:inline[1]});
     }else{
      const url=new URL(item.url,location.origin);
      if(url.origin!==location.origin||!url.pathname.startsWith('/api/comunity/'))throw Error();
      const response=await fetch(url,{credentials:'same-origin',redirect:'error'});
      if(!response.ok)throw Error();
      blob=await response.blob();
      if(!/^(image|video)\//.test(blob.type))throw Error();
     }
     const file=new File([blob],item.type==='video'?'campana.mp4':'campana.'+(blob.type.split('/')[1]||'png'),{type:blob.type});
     if(!current())return;
     if(op==='share'&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file],text});
     else{const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);ctx.notice('Descarga solicitada. Usa Copiar para llevar el texto a tu red.')}
    }catch(e){if(e.name!=='AbortError')ctx.notice('Abre la pieza en Galería para compartirla.')}
    return;
   }
   s.items=[item,...(s.items||[]).filter(x=>String(x.id)!==String(item.id))];s.item=item;
   c.open=false;
   if(op==='gallery'){s.studio.galleryLoaded=true;ctx.go('gallery');return}
   if(s.pauta?.busy||s.pauta?.saving||s.pauta?.immediateChecking){c.open=true;return ctx.notice('Espera a que termine la operación en curso.')}
   if(s.pauta&&(s.pauta.editId||s.pauta.budget||s.pauta.text)&&!confirm('¿Abrir esta pieza y sustituir los datos sin enviar del formulario de publicación o pauta?')){c.open=true;return}
   s.pauta=null;s.intent=op;s.campaignTransfer={key,brand,tenant,text,calendar:c.plan.calendar||'',mediaId:String(item.id)};
   ctx.go('pautar');return;
  }
  if(op==='new'){
   if(confirm('¿Empezar otra campaña? Tu plan seguirá guardado.')){delete s.campaign;ctx.render()}return;
  }
  if(['plan','sample'].includes(op)&&!c.goal.trim()){box.querySelector('textarea').focus();return}
  if(c.smart&&op==='sample'&&!confirm('¿Generar una muestra con IA? Solo se descontará un flyer al guardar.'))return;
  if(op==='plan'&&c.auto&&!confirm('Se usará el cupo de flyers y hasta 3 créditos de video, usando el saldo general si hace falta. ¿Crear los materiales de la campaña?'))return;
  if(op==='video'&&!c.sent&&!confirm('Se descontarán 3 créditos al guardar el video de Gemini Omni, usando el saldo general si hace falta. ¿Continuar?'))return;
  try{
   if(op==='resume'){
    progress('Recuperando los textos pendientes…');
    const result=await planFor(tenant,key,brand,c.goal,c.record.id,c.record.sourceId,true,c.plan.slides);
    if(!current())return;
    c.record=result;c.plan=result.plan;c.history=null;c.note='Avances guardados.';
    return;
   }
   if(op==='clear-photo'){c.photo=undefined;return}
   if(op==='preview'&&needsFlyer()&&!c.blockFlyer){await preview();return}
   if(op==='dismiss'){c.sample=null;c.note='La muestra permanece en Borradores.';return}
   if(op==='revise'){
    if(!c.art?.trim()||!c.sample||!confirm('¿Reemplazar la muestra sin guardar y usar una revisión?'))return;
    progress('Revisando el diseño…');
    const sample=await api.generate(c.art.trim(),'4:5',c.sample.id,c.photo,true,'fresh_regeneration');
    if(current()){c.art=c.renderedArt=sample.idea||c.art.trim();c.sample=sample;c.draftId=sample.id;c.note='Muestra actualizada.'}
    return;
   }
   if(op==='accept'){
    if(c.art?.trim()!==c.renderedArt?.trim()){c.note='Regenera la muestra para ver tus cambios antes de validar.';return}
    if(!c.sample||!confirm(c.smart?'¿Confirmar el paquete de 20? Se guardará la muestra y se crearán 6 diseños (7 flyers en total). '+(needsVideo()&&!c.sent?'Hasta 3 créditos de video, incluido saldo general si hace falta. ':'Sin cargo nuevo de video. ')+'Sin publicar.':'¿Guardar el flyer, preparar el paquete y generar el video? Se usará un flyer y hasta 3 créditos de video, incluido saldo general si hace falta. Sin publicación.'))return;
    c.note=await media('accept');
    return;
   }
   if(op==='sample'||op==='plan'){
    progress('Creando el plan y los textos del paquete…');
    const brief=styledIdea(c.goal,c.style);
    if(brief.length>700)throw Error('Acorta la idea para incluir el estilo dentro de los 700 caracteres.');
    const signature=JSON.stringify([brief,c.source?.id,c.slides]);
    if(signature!==c.signature){c.signature=signature;c.requestId=crypto.randomUUID()}
    const result=await planFor(tenant,key,brand,brief,c.requestId,c.source?String(c.source.id):null,false,c.slides);
    if(!current())return;
    c.goal=result.goal||brief;c.record=result;c.plan=result.plan;c.profile=result.profile;c.note=result.missing?.length?'Avances guardados. Puedes completar lo pendiente.':'Plan listo para revisar.';
    if(op==='sample'&&c.plan.flyer){await preview();return}
   }
   if(op==='video'||(op==='plan'&&c.auto)){
    const outcome=await media(op);
    if(!current())return;
    c.note=op==='plan'?[c.note,outcome].filter(Boolean).join(' '):outcome;
   }
   c.history=null;
  }catch(e){c.note=e.message}
  finally{
   if(current()&&c.exportTask)await c.exportTask;
   if(current()&&c.flyer&&['accept','plan','video','resume'].includes(op)){
    c.restorePack=false;
    c.buildPack=!c.exportTask||!!c.clip||op==='resume';
    c.exportTask=null;
   }
   progress('');
  }
 };
}

// Adapt saved media locally. No publication, billing or remote image proxy.
const placements=[
 ['Facebook','facebook',['Feed','Cuadrado','Carrusel','Historia','Reel']],
 ['Instagram','instagram',['Feed','Cuadrado','Carrusel','Historia','Reel']],
 ['TikTok','tiktok',['Video vertical']],
 ['YouTube','youtube',['Shorts','Video horizontal']],
 ['WhatsApp Business','whatsapp',['Historia','Estado']],
 ['Google Ads','title',['Display horizontal','Display cuadrado']]
];
const sizes={'Feed':[1080,1350],'Historia':[1080,1920],'Cuadrado':[1080,1080],'Carrusel':[1080,1350],
 'Display horizontal':[1200,628],'Display cuadrado':[1200,1200]};
function placementCards(plan){
 return placements.map(([name,key,modes],index)=>`<article data-network="${index}">
  <h4>${name}</h4>
  <label>Formato<select aria-label="Formato de ${name}">${modes.map(mode=>'<option>'+mode+'</option>').join('')}</select></label>
  <div data-preview></div><small role="status"></small><div class="vc-tools"></div>
  <p>${esc(key==='tiktok'?'Guion · '+(plan.tiktok||'Pendiente'):plan[key]||'Texto pendiente')}</p>
  ${name==='Google Ads'?'<small>Recurso para Display. Revisa texto incrustado, logotipo, títulos, descripción y URL antes de anunciar.</small>':''}
  </article>`).join('');
}

export function drawPlacement(source,mode,slide,plan){
 const [w,h]=sizes[mode],canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 const g=canvas.getContext('2d');
 if(!g)throw Error();
 const green='#163e32',cream='#fbf5e8';
 g.fillStyle=slide===2?cream:green;g.fillRect(0,0,w,h);
 // Contain the complete original including prices, legal text and logo.
 if(!slide){
  const cover=Math.max(w/source.naturalWidth,h/source.naturalHeight)*1.2;
  const bw=source.naturalWidth*cover,bh=source.naturalHeight*cover;
  g.save();
  if('filter' in g){
   g.filter='blur(34px)';g.globalAlpha=.42;
   g.drawImage(source,(w-bw)/2,(h-bh)/2,bw,bh);
  }
  g.restore();
  const coverSlide=mode==='Carrusel';
  const scale=Math.min(w/source.naturalWidth,(h-(coverSlide?148:0))/source.naturalHeight);
  const width=source.naturalWidth*scale,height=source.naturalHeight*scale;
  g.drawImage(source,(w-width)/2,(h-height-(coverSlide?112:0))/2,width,height);
  if(coverSlide){
   g.fillStyle=green;g.fillRect(0,h-112,w,112);
   g.fillStyle=cream;g.font='bold 36px sans-serif';
   g.fillText('01   /   0'+(plan.slides||5),62,h-44);
   g.textAlign='right';g.fillText('Desliza para ver más  →',w-62,h-44);
  }
 }else{
  const page=mode==='Carrusel'?slide+1:plan.slides||5;
  const copy=plan['slide'+page];
  if(!copy)throw Error('Completa los textos del carrusel.');
  if(!copy?.trim())throw Error();
  // Alternate the product and the message without cropping prices or logos.
  const tall=mode==='Historia',last=page===(plan.slides||5);
  const topPhoto=tall||page%2===1,light=page%3===0;
  const ink=light?green:cream,accent=light?'#a74620':'#f8c65a';
  g.fillStyle=light?cream:green;g.fillRect(0,0,w,h);
  const pad=76,photoHeight=tall?930:575;
  const scale=Math.min((w-pad*2)/source.naturalWidth,photoHeight/source.naturalHeight);
  const pw=source.naturalWidth*scale,ph=source.naturalHeight*scale;
  const x=(w-pw)/2,y=topPhoto?(tall?190:136):(h-ph-86);
  g.fillStyle=accent;g.fillRect(x-12,y+12,pw,ph);
  g.drawImage(source,x,y,pw,ph);
  g.fillStyle=ink;g.font='bold 31px sans-serif';
  if(!tall){
   g.fillText(String(page).padStart(2,'0')+'   /   '+String(plan.slides||5).padStart(2,'0'),pad,78);
   const n=plan.slides||5;
   for(let k=0;k<n;k++){
    g.fillStyle=k===page-1?accent:ink;
    g.fillRect(w-pad-(n-k)*48,62,38,k===page-1?12:5);
   }
  }
  const start=topPhoto?y+ph+64:124,stop=topPhoto?h-(tall?238:78):y-42;
  let lines,font;
  for(font=last?85:78;font>=30;font-=3){
   g.font='bold '+font+'px sans-serif';lines=[''];
   for(const word of copy.trim().split(/\s+/)){
    const k=lines.length-1,next=(lines[k]+' '+word).trim();
    if(lines[k]&&g.measureText(next).width>w-pad*2)lines.push(word);
    else lines[k]=next;
   }
   if(lines.length*font*1.15<=stop-start)break;
  }
  g.fillStyle=ink;g.textBaseline='middle';
  g.textAlign=last||topPhoto?'center':'left';
  lines.forEach((line,i)=>g.fillText(line,g.textAlign==='center'?w/2:pad,
   (start+stop)/2+(i-(lines.length-1)/2)*font*1.15,w-pad*2));
 }
 return canvas;
}

function videoIssue(w,h,duration){
 if(!Number.isFinite(duration)||!w||!h||w*16!==h*9||Math.abs(duration-9)>.5)return 'Pendiente de adaptar a 9:16 y 9 s';
 if(w!==1080||h!==1920)return 'Adaptación pendiente a 1080 × 1920';
 return '';
}
function mountPlacements(box,c,current,s){
 if(!box.querySelector('[data-network]'))return;
 const previewSource=c.image?new Image():null;
 const files=new Map();
 function jpeg(mode,slide){
  const key=mode+slide;
  if(!files.has(key)){
   const canvas=drawPlacement(previewSource,mode,slide,c.plan);
   try{
    const data=canvas.toDataURL('image/jpeg',.94);
    if(!data.startsWith('data:image/jpeg;'))throw Error();
    files.set(key,data);
   }finally{canvas.width=canvas.height=0}
  }
  return files.get(key);
 }
 if(previewSource){previewSource.crossOrigin='anonymous';previewSource.src=c.image}
 const count=c.plan.slides||5;
 packPanel(box,s,c,current,jpeg,previewSource);
 if(c.smart)return;
 box.onpackready=null;
 const refresh=[];box.onpackready=()=>refresh.forEach(fn=>fn());
 box.querySelectorAll('[data-network]').forEach(card=>{
  const [name]=placements[Number(card.dataset.network)];
  const select=card.querySelector('select'),view=card.querySelector('[data-preview]');
  const status=card.querySelector('small'),actions=card.querySelector('.vc-tools');
  let version=0;
  function button(label,action){
   const b=document.createElement('button');b.type='button';b.textContent=label;
   b.onclick=()=>{if(current()&&card.isConnected)action()};actions.append(b);
  }
  async function show(slide=0){
   const mode=select.value,token=++version;
   const valid=()=>current()&&card.isConnected&&version===token;
   view.replaceChildren();actions.replaceChildren();status.textContent='';
   const suffix=mode==='Carrusel'?' · '+(slide+1)+' de '+count:'';
   if(!Object.hasOwn(sizes,mode)){
    if(mode==='Video horizontal'&&!c.pack?.pieces?.horizontal?.url){status.textContent='Prepara la variante horizontal del paquete.';return}
    if(!c.video){status.textContent='Falta el video de campaña.';return}
    const video=document.createElement('video');
    video.controls=true;video.playsInline=true;video.preload='metadata';
    video.onloadedmetadata=()=>{
     if(!valid())return;
     const w=video.videoWidth,h=video.videoHeight;
     status.textContent=w+' × '+h+' · '+video.duration.toFixed(1)+' s';
     const issue=mode==='Video horizontal'?videoIssue(h,w,video.duration):videoIssue(w,h,video.duration);
     if(issue){status.textContent+=' · '+issue;return}
     const a=document.createElement('a');a.textContent='Descargar '+mode;
     a.download=name+'-'+mode+'.mp4';a.href=video.src;
     if(/^(data:video\/mp4[;,]|blob:)/i.test(c.video)||new URL(video.src).origin===location.origin)actions.replaceChildren(a);
     else status.textContent+=' · Descarga desde Galería';
    };
    video.onerror=()=>{if(valid()){actions.replaceChildren();status.textContent='No se pudo abrir el video.'}};
    video.src=mode==='Video horizontal'?c.pack?.pieces?.horizontal?.url||'':c.pack?.pieces?.reel?.url||c.video;view.append(video);return;
   }
   if(!previewSource){status.textContent='Falta el flyer de campaña.';return}
   status.textContent='Preparando imagen…';
   try{
    await previewSource.decode();
    if(!valid())return;
    const img=new Image();img.alt=name+' · '+mode+suffix;
    img.src=jpeg(mode,slide);
    status.textContent=sizes[mode].join(' × ')+suffix;
    view.append(img);
    if(mode==='Carrusel'){
     button('Anterior',()=>show((slide+count-1)%count));
     button('Siguiente',()=>show((slide+1)%count));
    }
    const a=document.createElement('a');a.href=img.src;
    a.download=name+'-'+mode+'-'+(slide+1)+'.jpg';a.textContent='Descargar imagen'+suffix;actions.append(a);
   }catch{if(valid())status.textContent='No se pudo preparar el formato. Revisa el flyer y el título.'}
  }
  const panel=card.closest('details');
  select.onchange=()=>show();
  const update=()=>{if(panel?.open)show()};
  panel?.addEventListener('toggle',update);refresh.push(update);update();
 });
}

import {studioClient} from './flyer.mjs';
import {esc} from './ui.mjs';
const labels={flyer:'Flyer publicitario',dialogue:'Animación de 9 segundos',facebook:'Facebook',instagram:'Instagram',tiktok:'Guion para TikTok',calendar:'Calendario sugerido',tracking:'Seguimiento de resultados'};
const flows=Object.entries(labels).filter(([key])=>key!=='instagram').map(([key,label])=>[key,key==='facebook'?'Facebook e Instagram':label]);
const messages={KIMI_LIMIT:'Revisa el saldo y los límites de Kimi.',KIMI_DISABLED:'Kimi está desactivado.',PROFILE_UNAVAILABLE:'No se pudo consultar el perfil autorizado.',CAMPAIGN_BUSY:'Ya se prepara una campaña de este negocio.'};
async function planFor(tenant,key,brandId,goal,requestId,sourceId){
 const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(tenant)+'/cp16/creative/campaign',{
  method:goal?'POST':'GET',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(45000),
  headers:{'Content-Type':'application/json','x-cp-business':key},body:goal?JSON.stringify({brandId,goal,requestId,sourceId}):undefined});
 const data=await response.json();
 if(!response.ok||!data.ok||(goal?!data.plan:!Array.isArray(data.items)))throw Error(messages[data.code]||'Kimi no devolvió una campaña válida. Revisa el acceso y vuelve a intentar.');
 return data;
}
const scope=s=>JSON.stringify([s.tenant?.id,s.active?.key,s.active?.brandId]);
export function mountCampaign(root,s,ctx){
 const id=scope(s),key=s.active.key,tenant=String(s.tenant.id),brand=String(s.active.brandId);
 const box=document.createElement('section');
 const slot=root.querySelector('[data-campaign-slot]');
 box.className='vsp-campaign';
 if(slot)slot.replaceChildren(box);else root.prepend(box);
 if(s.campaign?.id!==id)s.campaign={id,goal:'',open:false,auto:false,api:studioClient(tenant,brand,key)};
 const c=s.campaign;
 const current=()=>ctx.sameSession()&&scope(s)===id&&s.campaign===c;
 const api=c.api;
 const choices=()=>[c.source,c.flyer,c.clip].filter(Boolean);
 const selected=()=>choices().find(i=>String(i.id)===c.choice)||choices()[0];
 const destination=()=>choices().length?`<fieldset><legend>Destino de la campaña</legend>
 <label>Pieza de Galería<select data-part>${choices().map(it=>`<option value="${esc(it.id)}" ${String(it.id)===c.choice?'selected':''}>${it.type==='video'?'Video':'Imagen'} · ${esc(it.name)}</option>`).join('')}</select></label>
 <label>Texto<select data-copy>${['facebook','instagram','tiktok'].map(k=>`<option value="${k}" ${c.copy===k?'selected':''}>${labels[k]}</option>`).join('')}</select></label>
 <div class="vc-tools">${Object.entries({gallery:'Ver en Galería',share:'Compartir',publish:'Publicar ahora',schedule:'Calendario',campaign:'Pautar'}).map(([op,label])=>`<button type="button" data-c="${op}" ${c.busy?'disabled':''}>${label}</button>`).join('')}</div>
 <small>Elige la red y confirma en la siguiente pantalla. Pautar abre un borrador sin cargos.</small></fieldset>`:'';
 const draw=()=>{
  if(!current()||!box.isConnected)return;
  const p=c.plan,locked=c.busy?'disabled':'';
  const header=slot?'':`<button type="button" class="vc-head" aria-expanded="${c.open}" data-c="toggle"><span><small>KIMI · ${esc(s.active.name)}</small>Campaña completa</span><span>${c.open?'−':'+'}</span></button>`;
  box.innerHTML=`${header}
  ${(slot?!slot.hidden:c.open)?`<div class="vc-body">
  ${slot?'<strong>Campaña completa · '+esc(s.active.name)+'</strong>':''}
  <div class="vc-tools"><button data-c="history" type="button" ${locked}>Campañas guardadas</button>
  ${s.screen==='gallery'&&s.item?'<button type="button" data-c="use" '+locked+'>Usar esta pieza de Galería</button>':''}</div>
  ${c.history?`<div class="vc-history">${c.history.map((x,i)=>`<button type="button" data-c="open" data-index="${i}" ${locked}>${esc(x.plan.title)}</button>`).join('')||'Aún no hay campañas guardadas.'}</div>`:''}
  ${c.source?'<strong>Pieza elegida · '+esc(c.source.name)+'</strong>':''}
  ${!p?`<section aria-label="Seis entregas"><strong>Una idea, seis entregas</strong>${flows.map(([key,title],i)=>`<div><small>0${i+1} · ${title}</small></div>`).join('')}</section><label>¿Qué quieres conseguir?<textarea maxlength="700" rows="3" placeholder="Quiero vender más camarones este fin de semana" ${locked}>${esc(c.goal)}</textarea></label>
  <p>Kimi usará tu idea y, si están disponibles, el perfil, catálogo y tono del negocio activo. Revisa los precios antes de publicar.</p>
  <label class="vc-check"><input type="checkbox" ${c.auto?'checked':''} ${locked}>Generar también el flyer 4:5 en Galería y la animación vertical de 9 s con sonido. Usa el cupo de flyers y 3 créditos de video.</label>
  <button type="button" data-c="plan" ${locked}>${c.auto?'Crear campaña con imágenes y video':'Preparar campaña con Kimi'}</button>`:
  `<small>${c.profile?'Perfil del negocio consultado':'Sin perfil o catálogo guardado · revisa los datos'} · Plan guardado</small>
  <h3>${esc(p.title)}</h3><p>${esc(c.goal)}</p>
  <div class="vc-tools"><button type="button" data-c="download">Descargar plan</button><button type="button" data-c="sharePlan">Compartir plan</button>
  ${(!c.video||!c.image)&&!c.block?`<button type="button" data-c="media" ${locked}>${c.sent?'Consultar video':c.image?'Generar video · 3 créditos':c.video?'Generar flyer':'Generar flyer y video · 3 créditos'}</button>`:''}</div>`}
  ${p?destination():''}<strong role="status">${esc(c.busy||c.note||'')}</strong>
  ${p?`<div class="vc-grid">${flows.map(([field,title],i)=>`<article><small>0${i+1}</small><h4>${title}</h4>
  ${field==='flyer'&&c.image?'<img alt="Flyer generado" src="'+esc(c.image)+'">':''}
  ${field==='dialogue'&&c.video?'<video controls playsinline preload="metadata" src="'+esc(c.video)+'"></video>':''}
  ${field==='facebook'?'<b>Facebook</b>':''}<p>${esc(field==='dialogue'?p.visual+'\n'+p.dialogue:p[field])}</p>
  <button type="button" data-c="copy" data-field="${field}">Copiar</button>
  ${field==='facebook'?`<hr><b>Instagram</b><p>${esc(p.instagram)}</p><button type="button" data-c="copy" data-field="instagram">Copiar</button>`:''}</article>`).join('')}</div>
  <p>Tu plan está guardado en Campañas guardadas de este negocio. No se programan ni publican contenidos automáticamente.</p>
  <button type="button" data-c="new" ${locked}>Nueva campaña</button>`:''}</div>`:''}`;
  const part=box.querySelector('[data-part]'),copy=box.querySelector('[data-copy]');
  if(part)part.onchange=()=>c.choice=part.value;
  if(copy)copy.onchange=()=>c.copy=copy.value;
  const area=box.querySelector('textarea'),check=box.querySelector('input');
  if(area)area.oninput=()=>{c.goal=area.value};
  if(check)check.onchange=()=>{c.auto=check.checked;box.querySelector('[data-c=plan]').textContent=c.auto?'Crear campaña con imágenes y video':'Preparar campaña con Kimi'};
 };
 c.draw=draw;draw();
 const progress=msg=>{c.busy=msg;c.draw()};
 async function media(){
  const p=c.plan,notes=[];
  if(!c.image&&!c.sent){
   progress('Gemini está creando el flyer…');
   try{
    const item=c.draftId?await api.recover(c.draftId):await api.generate(p.flyer,'4:5',undefined,undefined,false,undefined,c.record.flyerRequest);
    c.draftId=item.id;
    if(!current())return;
    const result=await api.save(item,p.title);
    if(!result.saved)throw Error('Revisa Borradores antes de continuar.');
    c.flyer={...item,name:p.title,saved:true,approved:true};
    if(s.studio){s.studio.galleryLoaded=false;s.studio.quota=result.quota}
    c.image=item.url;notes.push('Flyer en Galería.');
   }catch(e){notes.push('Flyer pendiente. '+e.message)}
  }
  if(!current()||c.video)return notes.join(' ');
  try{
   progress('Comprobando el video de 9 segundos…');
   let job;
   if(c.sent)job=await api.fruitStatus(c.sent);
   else{
    const wallet=await api.fruitWallet('balance');
    if(!wallet.enabled||!wallet.live||!(wallet.available>=3))throw Error('Se necesitan 3 créditos de video disponibles en este negocio.');
    const script={metadata:{title:p.title,aspect_ratio:'9:16',visual:p.visual},scenes:[{scene:1,duration:'9s',caption:p.dialogue,speaker:0,media_prompt:p.visual,motion_prompt:p.dialogue}]};
    const check=await api.fruit({action:'validate',script});
    if(check.summary?.seconds!==9)throw Error('No se confirmó la duración de 9 segundos.');
    if(!current())return;
    c.sent=c.record.videoRequest;
    job=await api.fruit({action:'render',omni:true,credits:3,script,clips:[null],requestId:c.sent});
   }
   progress('Gemini Omni está preparando la animación…');
   for(let i=0;i<100&&job.state==='processing'&&current();i++){
    await new Promise(resolve=>setTimeout(resolve,3000));
    if(!current())return;
    job=await api.fruitStatus(c.sent);
   }
   if(job.state==='failed'){c.sent=null;throw Error('El motor informó un fallo. Revisa el saldo antes de reintentar.')}
   if(job.state!=='saved'||!job.mediaId)throw Error('Consulta el video en unos minutos.');
   const {item}=await api.source(job.mediaId);
   if(item?.type!=='video'||String(item.id)!==String(job.mediaId)||!item.url)throw Error('Consulta la Galería.');
   c.video=item.url;c.clip=item;c.sent=null;notes.push('Video en Galería.');
   if(current()&&s.studio)s.studio.galleryLoaded=false;
  }catch(e){
   if(['FRUIT_BUSY','FRUIT_INSUFFICIENT','FRUIT_QUOTE_REQUIRED','FRUIT_STORE_OFFLINE','INVALID_SCRIPT'].includes(e.code))c.sent=null;
   notes.push('Video pendiente. '+e.message);
  }
  return notes.join(' ');
 }
 box.onclick=async event=>{
  const button=event.target.closest('[data-c]');if(!button||!current())return;
  const op=button.dataset.c;
  if(op==='toggle'){c.open=!c.open;c.draw();return}
  const content=field=>field==='dialogue'?c.plan.visual+'\n'+c.plan.dialogue:c.plan[field];
  if(op==='copy'){
   try{await navigator.clipboard.writeText(content(button.dataset.field));button.textContent='Copiado'}catch{ctx.notice('Selecciona el texto para copiarlo.')}return;
  }
  if(op==='download'||op==='sharePlan'){
   const text=[s.active.name,c.plan.title,c.goal,...Object.entries(labels).map(([k,l])=>l+'\n'+content(k))].join('\n\n');
   if(op==='sharePlan'&&navigator.share){
    try{await navigator.share({title:c.plan.title,text})}catch(e){if(e.name!=='AbortError')ctx.notice('Descarga el plan para compartirlo.')}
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
     s.campaign={id,goal:'',open:true,api,source:item};ctx.render();return;
    }
    const record=c.history[Number(button.dataset.index)];
    const restored={id,goal:record.goal,open:true,api,plan:record.plan,profile:record.profile,record};
    const missing=[];
    for(const [field,value] of [['source',record.sourceId],['flyer',record.imageSaved&&record.imageId],['clip',record.videoId]]){
     if(value)try{restored[field]=(await api.source(value)).item}catch{missing.push(field)}
    }
    if(!current())return;
    restored.image=restored.flyer?.url;restored.video=restored.clip?.url;
    if(!record.imageSaved)restored.draftId=record.imageId;
    if(missing.length){restored.note='No se pudieron recuperar todas las piezas. Actualiza las campañas guardadas.';restored.block=true}
    s.campaign=restored;ctx.render();
   }catch{c.note='No se pudo abrir el contenido guardado.'}finally{progress('')}
   return;
  }
  if(['gallery','share','publish','schedule','campaign'].includes(op)){
   const item=selected();if(!item)return;
   const text=c.plan[c.copy||'facebook'];
   if(op==='share'){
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
     if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],text});
     else{const a=document.createElement('a');a.href=item.url;a.download=file.name;a.click();ctx.notice('Descarga solicitada. Usa Copiar para llevar el texto a tu red.')}
    }catch(e){if(e.name!=='AbortError')ctx.notice('Abre la pieza en Galería para compartirla.')}
    return;
   }
   s.items=[item,...(s.items||[]).filter(x=>String(x.id)!==String(item.id))];s.item=item;
   c.open=false;
   if(op==='gallery'){s.studio.galleryLoaded=true;ctx.go('gallery');return}
   if(s.pauta?.busy||s.pauta?.saving||s.pauta?.immediateChecking){c.open=true;return ctx.notice('Espera a que termine la operación en curso.')}
   if(s.pauta&&(s.pauta.editId||s.pauta.budget||s.pauta.text)&&!confirm('¿Abrir esta pieza y sustituir los datos sin enviar del formulario de publicación o pauta?')){c.open=true;return}
   s.pauta=null;s.intent=op;s.campaignTransfer={key,brand,tenant,text,calendar:c.plan.calendar,mediaId:String(item.id)};
   ctx.go('pautar');return;
  }
  if(op==='new'){
   if(confirm('¿Empezar otra campaña? Tu plan seguirá guardado.')){delete s.campaign;ctx.render()}return;
  }
  if(op==='plan'&&!c.goal.trim()){box.querySelector('textarea').focus();return}
  if(op==='media'&&!c.sent&&!confirm((!c.image?'Se usará el cupo de flyers. ':'')+(!c.video?'El video requiere 3 créditos. ':'')+'¿Continuar?'))return;
  try{
   if(op==='plan'){
    progress('Kimi está preparando las seis entregas…');
    const signature=JSON.stringify([c.goal,c.source?.id]);
    if(signature!==c.signature){c.signature=signature;c.requestId=crypto.randomUUID()}
    const result=await planFor(tenant,key,brand,c.goal,c.requestId,c.source?String(c.source.id):null);
    if(!current())return;
    c.record=result;c.plan=result.plan;c.profile=result.profile;c.note='Plan listo para revisar.';
   }
   if(op==='media'||c.auto)c.note=await media();
  }catch(e){c.note=e.message}
  finally{progress('')}
 };
}


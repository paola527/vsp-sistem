import {flyerPresets} from './design.mjs';
import {esc,labels} from './ui.mjs';

const scripts=[['Facebook','facebook'],['Instagram','instagram'],['WhatsApp Business','whatsapp'],['TikTok · 30 s','tiktok'],['YouTube Shorts · 60 s','shortScript']];
export const imagesFor=(n=5)=>[
 ['Feed','Flyer principal','feed'],['Cuadrado','Feed cuadrado','square'],['Display horizontal','Display panorámico','landscape'],['Display cuadrado','Display cuadrado','display'],
 ...Array.from({length:n},(_,i)=>['Carrusel','Carrusel '+(i+1),'card'+(i+1),i]),
 ['Historia','Historia de producto','story'],['Historia','Historia de cierre','end',n-1]
];
const movies=[
 ['Clip vertical · 5 s','vertical'],['Clip horizontal · 5 s','wide'],['Flyer animado · 5 s','animated'],
 ['VSP Animations · 9 s · Vertical','reel'],['VSP Animations · 9 s · Horizontal','horizontal']
];
const formats=[
 ['Todas las piezas','Revisa los textos, las imágenes y los videos de la campaña.'],
 ['9:16 · 1080 × 1920','Reels, historias, TikTok, Shorts y Estados de WhatsApp.',['vertical','animated','reel','story','end']],
 ['16:9 · 1920 × 1080','YouTube, Facebook Video y página web.',['wide','horizontal']],
 ['4:5 · 1080 × 1350','Feed de Instagram y Facebook, carrusel y pauta estática.',['feed',...Array.from({length:8},(_,i)=>'card'+(i+1))]],
 ['1:1 · 1080 × 1080','Feed cuadrado de Instagram y Facebook.',['square']],
 ['Google Ads · Display','1200 × 628 y 1200 × 1200. Prepara los archivos para descargar.',['landscape','display']],
 ['Textos y guiones','Publicaciones de Facebook, Instagram y WhatsApp. Guiones para TikTok y Shorts.',[]]
];
export const matchesFormat=(index,slot)=>{
 const slots=formats[index]?.[2];
 return !slots||(slots.length?slots.includes(slot):!slot);
};
const meta=[['feed','Feed','post'],['card1','Carrusel','carousel'],['animated','Historia · 5 s','story'],['reel','Reel · 9 s','reel']];
const rules={facebook:meta,instagram:meta.map(x=>[...x]),
 youtube:[['reel','Shorts · 9 s','video'],['horizontal','Video horizontal · 9 s','video']],
 telegram:[['feed','Imagen','post'],['reel','Video · 9 s','video']]};
export function linked(s){
 const group=[s.active,...(s.options||[]).filter(b=>b.managed&&b.brandId&&String(b.brandId)===String(s.active.brandId)&&b.key!==s.active.key)];
 return group.flatMap(b=>(b.accounts||[]).map(a=>({...a,businessKey:b.key,other:b.key!==s.active.key})));
}
function selection(c,platform,slot){
 const change=c.pack?.review?.changes?.[platform+'.'+slot];
 const keys=slot==='card1'?Array.from({length:c.plan.slides||5},(_,i)=>'card'+(i+1)):[slot];
 const pieces=c.pack?.pieces||{};
 const media=change?change.ids.map(id=>Object.values(pieces).find(x=>String(x.id)===id)||c.pack.assets?.[id]):keys.map(k=>pieces[k]);
 const text=change?.text??(slot==='animated'?'':(c.plan[platform]||(platform==='ads'?c.plan.title:'')||'').trim());
 return {keys,media,text};
}
export function routes(accounts,c,audience){
 const seen=new Set(),rows=[];
 for(const a of accounts){
  const target=a.platform+':'+a.accountId;
  if(seen.has(target))continue;
  seen.add(target);
  const base={target,label:(labels[a.platform]||a.platform)+' · '+(a.name||a.accountId)+' ('+a.accountId+')',other:a.other};
  if(a.validity!=='identity_verified'){rows.push({...base,reason:'Identidad sin verificar'});continue}
  if(!Object.hasOwn(rules,a.platform)){
   const reason=a.platform==='tiktok'?'Pruebas privadas. Descarga el MP4 y el guion.':a.platform==='whatsapp'?'Descarga para Estados. El canal privado requiere plantilla y consentimiento.':'Sin envío orgánico habilitado';
   rows.push({...base,reason});continue;
  }
  for(const [slot,name,type] of rules[a.platform]){
   const row={...base,slot,name:a.platform==='facebook'&&slot==='card1'?'Publicación de varias fotos':name,uid:target+'|'+slot};
   rows.push(row);
   const {keys,media,text}=selection(c,a.platform,slot);
   if(!media.every(m=>m?.saved&&m.url&&/^[1-9]\d{0,18}$/.test(String(m.id)))){row.reason='Falta guardar la pieza';continue}
   if(type!=='story'&&(!text||text.length>(a.platform==='telegram'?1024:2200))){row.reason='Revisa el texto';continue}
   if(a.platform==='youtube'&&!['yes','no'].includes(audience)){row.reason='Selecciona el público';continue}
   row.keys=keys;Object.defineProperty(row,'media',{value:media});
   row.body={reviewRev:c.pack.review?.rev||0,mediaId:String(media[0].id),text,type,targets:[target],consent:true,privacy:'PUBLIC',
    brandId:String(c.brandId),campaignId:c.record.id,destinationKey:a.businessKey,includeLinked:!!a.other,slot,
    ...(slot==='card1'?{cards:media.map(m=>String(m.id))}:{}),
    ...(a.platform==='youtube'?{youtubeAudience:audience}:{})};
  }
 }
 return rows;
}
export async function batch(rows,api,alive,approve,update){
 const ready=[];
 for(const row of rows){
  if(!alive())return;
  if(!row.body||row.reason)continue;
  try{
   const result=await api('check',row.body);
   if(!alive())return;
   const item=result.targets?.find(x=>x.target===row.target);
   if(String(result.mediaId)===row.body.mediaId&&result.dispatchEnabled===true&&item?.status==='ready'){
    row.state='Listo';row.destination=item.destination;ready.push([row,item.destinationConfirmation]);
   }else row.state='Bloqueado · '+(item?.code||'Permiso sin verificar');
  }catch(e){row.state='Sin verificar · '+(e.message||'Revisa permisos')}
  update();
 }
 if(!ready.length||!alive())return;
 if(!await approve(ready.map(([row])=>row))){
  for(const [row] of ready)row.state='Cancelado';
  return;
 }
 for(const [row,proof] of ready){
  if(!alive())return;
  row.state='Enviando…';update();
  try{
   const result=await api('send',{...row.body,sendConsent:true,confirmedDestinations:proof?{[row.target]:proof}:{}});
   const item=result.targets?.find(x=>x.target===row.target);
   row.state=String(result.mediaId)===row.body.mediaId&&item?.status==='published'&&item.externalId?
    (item.replayed?'Ya publicado':'Publicado')+' · '+item.externalId:
    ['blocked','rejected'].includes(item?.status)?'Rechazado · '+(item.code||'Revisa permisos'):'Sin confirmar · consulta Publicadas';
  }catch{row.state='Sin confirmar · consulta Publicadas'}
  update();
 }
}

function mediaView(node,item,name,download=true){
 if(!item?.url)return;
 const video=item.type==='video',el=document.createElement(video?'video':'img');
 if(video){el.controls=true;el.playsInline=true;el.preload='metadata'}else el.alt=name;
 el.src=item.url;node.append(el);
 if(download){
  const link=document.createElement('a');link.download=name+(video?'.mp4':'.jpg');
  link.href=item.url;link.textContent='Descargar '+(video?'MP4':'JPEG');node.append(link);
 }
}

export function groupPanel(box,s,c,current){
 const root=box.querySelector('[data-group]');
 if(!root)return;
 const tenant=s.tenant.id,key=s.active.key;
 const alive=()=>current()&&root.isConnected;
 const api=async(action,body)=>{
  const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(tenant)+'/cp16/publication-immediate/'+action,{
   method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),
   headers:{'Content-Type':'application/json','x-cp-business':key},body:JSON.stringify(body)});
  const result=await response.json();
  if(!response.ok||!result.ok)throw Error(result.code||'Sin respuesta');
  return result;
 };
 const disabled=c.omit??=new Set();
 const get=()=>routes(linked(s),c,c.audience);
 let rows=get(),signature=JSON.stringify(rows);
 const chosen=r=>r.body&&(!c.onlyReview||r.target.split(':')[0]+'.'+r.slot===c.onlyReview)&&(!r.other||c.includeLinked)&&!disabled.has(r.uid);
 const paint=()=>{
  if(!alive())return;
  const lock=c.sending||c.busy||c.packing?'disabled':'';
  const total=rows.filter(chosen).length;
  const accounts=new Map(rows.map(r=>[r.target,r]));
  root.innerHTML=`<legend>3 · Publicar campaña</legend>
   ${c.onlyReview?'<button type="button" data-all>Volver al paquete completo</button>':''}
   <p>${esc(s.active.name)} · ${total} publicaciones en ${new Set(rows.filter(chosen).map(r=>r.target)).size} cuentas</p>
   <small>Revisa los formatos de cada cuenta. Las alternativas de tamaño, instrucciones, guiones y recursos de pauta se conservan para descarga. Se excluyen mensajes privados y anuncios pagados.</small>
   ${rows.some(r=>r.other&&r.name)?`<label class="vc-check"><input type="checkbox" data-other ${c.includeLinked?'checked':''} ${lock}>Incluir otras cuentas administradas de esta misma marca</label>`:''}
   ${rows.some(x=>x.target.startsWith('youtube:'))?`<label>¿Los videos están dirigidos a niños?<select data-aud ${lock}><option value="">Elegir público de YouTube</option><option value="yes" ${c.audience==='yes'?'selected':''}>Sí</option><option value="no" ${c.audience==='no'?'selected':''}>No</option></select></label>`:''}
   ${[...accounts].map(([target,account])=>`<section class="vp-destination"><b>${esc(account.label)}</b>
    ${rows.map((r,i)=>r.target!==target?'':`<div class="vp-row">${r.name?`<label class="vc-check"><input type="checkbox" data-row="${i}" ${chosen(r)?'checked':''} ${!r.body||(r.other&&!c.includeLinked)||(c.onlyReview&&r.target.split(':')[0]+'.'+r.slot!==c.onlyReview)?'disabled':lock}>${esc(r.name)}</label>`:''}
     ${r.body?`<details data-proof="${i}"><summary>Vista previa</summary><div class="vp-proof"></div><p>${esc(r.body.text)}</p></details>`:''}
     <small data-status="${i}">${esc(r.reason||r.state||'')}</small></div>`).join('')}</section>`).join('')||'<p>Sin cuentas enlazadas.</p>'}
   <label class="vc-check"><input type="checkbox" data-rehearse checked ${lock}>Prueba STAGE · simular sin publicar ni consultar permisos</label>
   <button type="button" data-group-send ${lock||(!total?'disabled':'')}>${c.sending?'Procesando…':c.onlyReview?'Mandar pieza a redes':'Mandar a redes'}</button>
   <small role="status">${esc(c.batchNote||'En modo real se verifican permisos y se pide una sola confirmación.')}</small>`;
  root.querySelectorAll('[data-proof]').forEach(el=>el.ontoggle=()=>{
   const proof=el.querySelector('.vp-proof');proof.replaceChildren();
   const row=rows[el.dataset.proof];
   if(el.open)for(const item of row.media)mediaView(proof,item,row.name,false);
  });
  root.querySelectorAll('[data-row]').forEach(el=>el.onchange=()=>{
   const uid=rows[el.dataset.row].uid;
   if(el.checked)disabled.delete(uid);else disabled.add(uid);
   c.batchNote='';paint();
  });
  const other=root.querySelector('[data-other]');
  if(other)other.onchange=()=>{c.includeLinked=other.checked;c.batchNote='';paint()};
  const aud=root.querySelector('[data-aud]');
  if(aud)aud.onchange=()=>{c.audience=aud.value;rows=get();signature=JSON.stringify(rows);c.batchNote='';paint()};
  const all=root.querySelector('[data-all]');
  if(all)all.onclick=()=>{if(!c.sending){c.onlyReview=null;c.batchNote='';paint()}};
  root.querySelector('[data-group-send]').onclick=async()=>{
   if(!alive()||c.sending||c.busy||c.packing)return;
   rows=get();
   if(JSON.stringify(rows)!==signature){
    signature=JSON.stringify(rows);c.batchNote='Los destinos cambiaron. Revisa la lista.';paint();return;
   }
   const selected=rows.filter(chosen);
   if(root.querySelector('[data-rehearse]').checked){
    c.batchNote='Simulación STAGE · '+selected.length+(selected.length===1?' ruta':' rutas')+' · 0 envíos. Permisos sin consultar.';
    for(const r of selected)r.state='Simulada · '+(r.body.cards?.length||1)+' archivos · sin enviar';
    paint();return;
   }
   const same=()=>!c.packing&&alive()&&JSON.stringify(get())===signature;
   c.sending=true;c.batchNote='Revisando permisos…';paint();
   try{
    await batch(selected,api,same,ready=>{
     const groups=new Map();
     for(const r of ready){
      const k=r.label+(r.destination?' → '+r.destination:'');
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(r.name);
     }
     const names=[...groups].map(([k,n])=>k+' · '+n.join(', ')).join('\n');
     const skipped=rows.filter(r=>r.reason||selected.includes(r)&&!ready.includes(r));
     return confirm('¿Publicar ahora '+ready.length+' piezas públicas en '+groups.size+' cuentas?\n'+names+
       (skipped.length?'\nSe omiten '+skipped.length+' formatos o cuentas sin autorización o sin material.':'')+'\nSolo se enviará lo indicado. Mantén abierta la pantalla.');
    },()=>{
     if(!alive())return;
     root.querySelectorAll('[data-status]').forEach(node=>{const r=rows[node.dataset.status];node.textContent=r.reason||r.state||''});
    });
   }finally{
    c.sending=false;
    c.batchNote=selected.map(r=>r.label+' · '+r.name+' · '+(r.state==='Listo'?'Sin enviar':r.state||'Pendiente')).join('\n');
    paint();
   }
  };
 };
 paint();
}
export function packPanel(box,s,c,current,jpeg,source){
 const root=box.querySelector('[data-pack]');
 if(!root)return;
 const alive=()=>current()&&root.isConnected;
 const count=c.plan.slides||5,images=imagesFor(count);
 const pack=c.pack??={pieces:{},notes:{},step:''};
 const pieces=pack.pieces;
 const controls=[...images.map(([mode,name,slot,i])=>({mode,name,slot,i:i||0})),...movies.map(([name,slot])=>({name,slot}))];
 const request=async(slot,image,extra,attempt=0)=>{
  if(!alive())throw Error('Cambió el negocio.');

  const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(s.tenant.id)+'/cp16/creative/campaign/'+encodeURIComponent(c.record.id)+'/pack',{
   method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(105000),
   headers:{'Content-Type':'application/json','x-cp-business':s.active.key},
   body:JSON.stringify({brandId:String(s.active.brandId),slot,flyerId:String(c.flyer?.id),approved:slot!=='list',image,...extra})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.ok){
   const code=result.code;
   if(slot!=='review'&&attempt<2&&(code==='EXPORT_BUSY'||[502,503,504].includes(response.status))){
    await new Promise(resolve=>setTimeout(resolve,1500*(attempt+1)));
    return request(slot,image,extra,attempt+1);
   }
   const messages={REVIEW_CONFLICT:'La revisión cambió. Reabre la campaña.',EXPORT_BUSY:'Exportador ocupado. Reintenta las pendientes.',
    VIDEO_EXPORT_FAILED:'El servidor no pudo convertir el video. Se conserva el original. No vuelvas a generar la campaña.',
    SOURCE_REQUIRED:'Falta completar las imágenes de este video.',CAMPAIGN_CONFLICT:'El flyer guardado cambió. Abre de nuevo la campaña.',
    MEDIA_FORMAT_INVALID:'El archivo no cumple el formato requerido.',BRAND_FORBIDDEN:'Revisa los permisos del negocio.',
    EXPORT_UNCONFIRMED:'Galería no confirmó el archivo.',CAMPAIGN_MISSING:'Campaña no disponible en este negocio.'};
   throw Error(messages[code]||(response.status===401?'Vuelve a iniciar sesión.':'No se pudo guardar en Galería ('+response.status+').'));
  }
  return result;
 };
 function accept(slot,item){
  const video=movies.some(([,k])=>k===slot);
  if(!/^[1-9]\d{0,18}$/.test(item?.id)||item.type!==(video?'video':'image')||
    !item.url?.startsWith(video?'data:video/mp4;base64,':'data:image/jpeg;base64,'))throw Error('Archivo sin verificar');
  pieces[slot]={id:String(item.id),url:item.url,type:item.type,saved:true};
  pack.notes[slot]='Guardado en Galería';
 }
 function render(){
  if(!alive())return;
  const items=[...scripts.map(([name,k])=>({name,text:c.plan[k]})),...controls];
  const total=items.filter(x=>x.text||pieces[x.slot]?.saved).length;
  const ready=total-Number(!!(pieces.horizontal||pieces.reel));
  const visuals=controls.filter(x=>pieces[x.slot]?.saved);
  const waiting=controls.filter(x=>!pieces[x.slot]?.saved);
  const reason=waiting.map(x=>pack.notes[x.slot]).find(Boolean);
  const hasFormats=visuals.length>0;
  const canRetry=waiting.some(x=>c.clip||!['horizontal','reel'].includes(x.slot));

  root.innerHTML=`<legend>2 · Paquete de campaña</legend>
   <strong>${ready} de ${items.length-1} creaciones listas</strong>
   <small>3 textos, 2 guiones, ${images.length} imágenes con ${count} láminas, 3 clips de 5 s sin voz y una animación de 9 s con sonido en dos tamaños. Las dos versiones de 9 s cuentan juntas y se amplían a partir del original.</small>
   <progress aria-label="Creaciones listas" value="${ready}" max="${items.length-1}"></progress>
   <small role="status">${esc(pack.step||'Preparando los archivos del negocio…')}</small>
   <div class="vp-strip" data-strip></div>
   ${!c.packing&&!c.busy&&reason?'<small>'+esc(waiting.filter(x=>pack.notes[x.slot]===reason).map(x=>x.name).join(', ')+' · '+reason)+'</small>':''}
   <button type="button" data-build ${!source||!c.flyer||c.packing||c.busy||c.sending||!canRetry?'hidden disabled':''}>Reintentar solo los formatos pendientes</button>
   <button type="button" data-review ${!hasFormats||c.busy||c.packing||c.sending?'disabled':''}>Revisión del paquete ${items.length-1}</button>
   <label>Selector rápido de formato<select data-format>${formats.map(([name],i)=>`<option value="${i}" ${c.format===i?'selected':''}>${name}</option>`).join('')}</select></label>
   <small data-hint></small>
   <div class="vp-list">${items.map((x,i)=>`<details data-index="${i}">
     <summary>${x.slot==='horizontal'?'↳':String(i+1).padStart(2,'0')} · ${esc(x.name)}
      <small>${esc(x.text?'Texto listo':pack.notes[x.slot]||'Pendiente')}</small></summary>
     <div class="vp-proof">${x.text?'<p>'+esc(x.text)+'</p><a download="'+esc(x.name)+'.txt" href="data:text/plain;charset=utf-8,'+encodeURIComponent(x.text)+'">Descargar texto</a>':''}</div>
    </details>`).join('')}</div>`;
  const strip=root.querySelector('[data-strip]');
  if(strip?.append){
   for(const x of visuals.filter(x=>x.mode)){
    const img=document.createElement('img');img.alt=x.name;img.loading='lazy';img.src=pieces[x.slot].url;strip.append(img);
   }
  }
  const selector=root.querySelector('[data-format]');
  selector.onchange=()=>{
   c.format=Number(selector.value)||0;
   root.querySelector('[data-hint]').textContent=formats[c.format][1];
   root.querySelectorAll('[data-index]').forEach(el=>{
    el.hidden=!matchesFormat(c.format,items[el.dataset.index].slot);
    if(el.hidden)el.open=false;
   });
  };
  selector.onchange();
  root.querySelectorAll('[data-index]').forEach(el=>{
   const item=items[el.dataset.index];
   if(item.text)return;
   el.ontoggle=()=>{
    const view=el.querySelector('.vp-proof');view.replaceChildren();
    if(el.open)mediaView(view,pieces[item.slot],item.name);
   };
  });
  root.querySelector('[data-build]').onclick=()=>build(false);
  root.querySelector('[data-review]').onclick=()=>{
   if(hasFormats&&alive()&&!c.busy&&!c.sending&&!c.packing)openReview(box,s,c,alive,request,items.length-1);
  };
  const destinations=box.querySelector('[data-group]');
  if(destinations)destinations.hidden=!hasFormats||!!c.packing||!!c.busy;
  if(hasFormats&&!c.packing&&!c.busy)groupPanel(box,s,c,current);
 }
 async function build(automatic){
  if(!alive()||c.packing||c.sending||(c.busy&&!c.launchFormats)||!source||!c.flyer)return;
  if(!automatic&&!confirm('¿Completar únicamente los archivos pendientes con el material aprobado? Sin nuevos cargos de IA ni publicaciones.'))return;
  c.buildPack=false;c.restorePack=false;c.packing=true;render();
  const step=t=>{pack.step=t;if(alive())root.querySelector('[role=status]').textContent=t};
  root.querySelector('button').disabled=true;
  try{
   step('Consultando piezas guardadas…');
   const {saved,review}=await request('list');
   pack.review=review||{};pack.assets={};
   if(!alive())return;
   if(saved.original!==String(c.flyer.id))throw Error('Reabre la campaña para actualizar el flyer.');
   if(images.some(([, ,k])=>!saved[k]&&!pieces[k]?.saved))await source.decode();
   for(const [idx,{mode,name,slot,i}] of controls.entries()){
    if(!alive())return;
    if(pieces[slot]?.saved&&String(pieces[slot].id)===saved[slot])continue;
    if(['reel','horizontal'].includes(slot)&&!saved.omni&&!saved[slot]){pack.notes[slot]='Falta la animación original';continue}
    step((idx+1)+' / '+controls.length+' archivos · '+name);
    try{
     const image=!saved[slot]&&mode?jpeg(mode,i):undefined;
     const item=saved[slot]?(await c.api.source(saved[slot])).item:(await request(slot,image)).item;
     if(!alive())return;
     if(saved[slot]&&String(item?.id)!==saved[slot])throw Error('Pieza sin verificar');
     accept(slot,item);
     if(s.studio)s.studio.galleryLoaded=false;
    }catch(e){pack.notes[slot]=e.message||'No se completó el archivo.'}
    render();
   }
   for(const id of new Set(Object.values(pack.review.changes||{}).flatMap(x=>x.ids))){
    if(!alive())return;
    if(Object.values(pieces).some(x=>String(x.id)===id))continue;
    const {item}=await c.api.source(id);
    if(String(item.id)===id)pack.assets[id]={...item,saved:true};
   }
   step(Object.keys(pieces).length===controls.length?'Formatos guardados. Revisa las cuentas y los textos.':
    'Avance guardado. Se conservan las piezas terminadas.');
  }catch(e){step(e.message||'No se pudo abrir el flyer.')}
  finally{
   c.packing=false;
   if(alive()){render();box.onpackready?.()}
   else if(current()){c.restorePack=true;c.draw()}
  }
 }
 render();
 if(c.launchFormats&&source&&c.flyer&&!c.packing)c.exportTask=build(true);
 else if((c.buildPack||c.restorePack)&&source&&c.flyer&&!c.busy&&!c.packing)void build(true);
}

// The review stores scoped gallery IDs and captions, never raw files in the campaign.
const tabs={styles:'6 estilos',facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',whatsapp:'WhatsApp',telegram:'Telegram',ads:'Google Ads'};
const extra=[['story','Foto vertical'],['reel','Video vertical']];
const reviewFormats={...rules,styles:[['card1','Carrusel compartido']],tiktok:extra,whatsapp:extra,ads:[['landscape','Horizontal'],['display','Cuadrado']]};
async function adapt(item,slot){
 const movie=['animated','reel','horizontal'].includes(slot);
 if((item.type==='video')!==movie)throw Error('Elige el tipo de archivo indicado.');
 const [w,h]=({horizontal:[1920,1080],landscape:[1200,628],display:[1200,1200],feed:[1080,1350],card1:[1080,1350]})[slot]||[1080,1920];
 if(movie){
  const v=document.createElement('video');
  await new Promise((resolve,reject)=>{
   v.onloadedmetadata=resolve;v.onerror=()=>reject(Error('Video ilegible'));v.preload='metadata';v.src=item.url;
  });
  if(v.videoWidth!==w||v.videoHeight!==h||Math.abs(v.duration-(slot==='animated'?5:9))>.25)
   throw Error('Selecciona un video de '+w+' × '+h+' y '+(slot==='animated'?5:9)+' segundos.');
  return item;
 }
 const img=new Image();img.src=item.url;await img.decode();
 if(img.width===w&&img.height===h&&item.url.startsWith('data:image/jpeg;'))return item;
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d'),scale=Math.min(w/img.width,h/img.height);
 ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
 ctx.drawImage(img,(w-img.width*scale)/2,(h-img.height*scale)/2,img.width*scale,img.height*scale);
 const copy={url:canvas.toDataURL('image/jpeg',.92)};
 canvas.width=canvas.height=0;
 return {...copy,name:'Campaña · '+w+' × '+h,type:'image',pending:true,sourceId:item.id};
}
function openReview(box,s,c,current,request,count){
 const dialog=document.createElement('dialog');dialog.className='vp-review';
 dialog.setAttribute('aria-label','Revisión del paquete '+count);box.append(dialog);
 const pack=c.pack,networks=Object.keys(tabs);
 let tab=0,index=0,media=[],text='',dirty=false,busy=false,notice='',gallery=null,position=0;
 const live=()=>current()&&dialog.isConnected&&dialog.open;
 const available=(net,k)=>selection(c,net==='styles'?'facebook':net,k).media.some(m=>m?.url);
 const firstFormat=net=>Math.max(0,reviewFormats[net].findIndex(([k])=>available(net,k)));
 const network=()=>networks[tab];
 const platform=()=>tab?network():'facebook';
 const slot=()=>reviewFormats[network()][index][0];
 const key=()=>platform()+'.'+slot();
 const leave=()=>!dirty||confirm('¿Descartar los cambios sin guardar?');
 dialog.oncancel=e=>{if(busy||!leave())e.preventDefault()};
 dialog.onclose=()=>dialog.remove();
 function navigate(next,format=firstFormat(networks[next])){
  if(!leave())return;
  tab=next;index=format;notice='';dirty=false;gallery=null;
  const original=selection(c,platform(),slot());
  media=original.media;text=original.text;
  if(!tab&&media.length===5&&pack.pieces.feed&&!media.some(x=>x?.id===pack.pieces.feed.id)){
   media.push(pack.pieces.feed);
   notice='La sexta imagen es el flyer del feed. Guarda para usar las seis fotos en ambos carruseles.';
  }
  paint();dialog.scrollTop=0;
 }
 function destination(only){
  c.onlyReview=only?key():null;c.batchNote='';
  dialog.close();groupPanel(box,s,c,current);
  box.querySelector('[data-group]').scrollIntoView({block:'start'});
 }
 function paint(){
  if(!live())return;
  const net=network(),card=slot()==='card1';
  const supported=Object.hasOwn(rules,net);
  const ready=media.length&&media.every(m=>m?.url);
  const linkedHere=linked(s).some(a=>a.platform===net&&a.validity==='identity_verified');
  const missing=pack.notes[slot()]||'Todavía no se guardó este formato.';
  const clipKey=slot()==='horizontal'?'wide':'vertical';
  const fallback=!ready&&['reel','horizontal'].includes(slot())&&pack.pieces[clipKey];
  const videoAction=!c.clip&&['reel','horizontal'].includes(slot())&&box.querySelector('[data-c=video]');

  const buttons=(list,active,action)=>list.map((label,i)=>'<button type="button" data-op="'+action+'" data-i="'+i+'" aria-pressed="'+(i===active)+'">'+esc(label)+'</button>').join('');
  const files=Array.from({length:tab?media.length:Math.max(6,media.length)},(_,i)=>i);
  dialog.innerHTML=`<fieldset ${busy?'disabled':''}>
   <legend>Revisión del paquete ${count}</legend>
   <div class="vc-tools"><button type="button" data-op="close">Cerrar</button>
   <button type="button" data-op="all">Revisar envío de todo el paquete</button></div>
   <nav>${buttons(Object.values(tabs),tab,'tab')}</nav>
   <h3>${esc(tabs[net])} · ${esc(s.active.name)}</h3>
   ${tab?'<nav>'+buttons(reviewFormats[net].map(([k,name])=>name+(available(net,k)?'':' · pendiente')),index,'format')+'</nav>':'<p>Asigna tus diseños de Galería en orden. Se muestran las láminas actuales, puedes sustituirlas por tus seis estilos. Guardar aquí actualiza ambos carruseles de Facebook e Instagram.</p>'}
   <small>${supported?esc(linked(s).filter(a=>a.platform===net).map(a=>a.name||a.accountId).join(' · ')||'Sin cuenta enlazada'):tab?'Preparación y descarga. Sin envío automático a este destino.':'Los estilos son referencias para elegir tus imágenes.'}</small>
   <div class="vp-grid">${files.map(i=>`<section><b>${!tab&&flyerPresets[i]?esc(flyerPresets[i]):card?'Lámina '+(i+1):esc(reviewFormats[net][index][1])}</b>
    <div class="vp-proof" data-proof-file="${i}"></div>
    <button type="button" data-op="gallery"  data-i="${i}">${media[i]?'Cambiar':'Elegir'} en Galería</button>
    ${card&&media.length>5&&media[i]?'<button type="button" data-op="remove" data-i="'+i+'">Quitar</button>':''}</section>`).join('')}</div>
    ${card&&media.length<8&&files.length===media.length?'<button type="button" data-op="gallery" data-i="'+media.length+'">Agregar foto</button>':''}
    ${gallery?'<section data-choices><b>Galería del negocio</b><button type="button" data-op="back">Volver</button>'+ (gallery.map((m,i)=>'<button type="button" data-op="pick" data-i="'+i+'">'+esc(m.name||m.type)+' · '+esc(m.id)+'</button>').join('')||'<p>Sin archivos compatibles.</p>')+'</section>':''}
    ${tab&&slot()!=='animated'?'<label>Editar texto<textarea rows="4" maxlength="'+(net==='telegram'?1024:2200)+'">'+esc(text)+'</textarea></label>':''}
    <p role="status">${esc(busy?'Procesando…':notice)}</p>
    ${fallback?'<div class="vp-proof" data-short><b>Clip disponible · 5 s sin voz</b></div>':''}
    ${!ready?'<button type="button" data-op="retry">'+(videoAction?esc(videoAction.textContent):'Completar formatos pendientes')+'</button>':''}
    <div class="vc-tools"><button type="button" data-op="save" ${ready?'':'disabled'}>Guardar y validar</button>
     ${ready&&supported&&linkedHere?'<button type="button" data-op="one">Publicar esta pieza</button>':''}
     ${ready&&tab&&!card?'<button type="button" data-op="campaign">Preparar pauta</button><button type="button" data-op="schedule">Programar</button>':''}
    </div>
    <div class="vc-tools"><button type="button" data-op="tab" data-i="${Math.max(0,tab-1)}">Anterior</button>
    <button type="button" data-op="${tab===networks.length-1?'all':'tab'}" data-i="${tab+1}">${tabs[networks[tab+1]]?'Siguiente · '+tabs[networks[tab+1]]:'Revisar destinos'}</button></div>
   </fieldset>`;
  dialog.querySelectorAll('[data-proof-file]').forEach(node=>{
   const m=media[node.dataset.proofFile];
   if(m)mediaView(node,m,tabs[net]+' '+(Number(node.dataset.proofFile)+1));
   else node.textContent=missing;
  });
  if(fallback)mediaView(dialog.querySelector('[data-short]'),fallback,'Clip de 5 s');
  const area=dialog.querySelector('textarea');
  if(area)area.oninput=()=>{text=area.value;dirty=true;dialog.querySelector('[role=status]').textContent='Cambios sin guardar'};
  dialog.querySelectorAll('nav').forEach(nav=>{const active=nav.querySelector('[aria-pressed=true]');if(active)nav.scrollLeft=active.offsetLeft-nav.offsetLeft});
 }
 async function save(){
  if(media.some(m=>!m?.url)||(!tab&&media.length<6))throw Error('Completa las imágenes pendientes desde Galería.');
  if(new Set(media.map(m=>String(m.sourceId||m.id))).size!==media.length)throw Error('Elige imágenes distintas.');
  for(const [i,m] of media.entries())if(m.pending){
   if(!live())return;
   const {item}=await c.api.upload(m,m.name);
   if(!item?.id)throw Error('No se confirmó la copia en Galería.');
   media[i]={...item,saved:true};if(s.studio)s.studio.galleryLoaded=false;
  }
  if(!live())return;
  const changes={...pack.review?.changes},ids=media.map(m=>String(m.id));
  for(const p of tab?[platform()]:['facebook','instagram']){
   const k=p+'.'+slot();
   changes[k]={ids,text:tab?text.trim():selection(c,p,slot()).text};
  }
  const result=await request('review',undefined,{rev:pack.review?.rev||0,changes});
  if(!live())return;
  pack.review=result.review;pack.assets??={};
  for(const m of media)pack.assets[m.id]={...m,saved:true};
  dirty=false;notice='Guardado en esta campaña.';gallery=null;c.batchNote='';c.onlyReview=null;
  groupPanel(box,s,c,current);
 }
 dialog.onclick=async e=>{
  const b=e.target.closest('[data-op]');if(!b||busy||!live())return;
  const op=b.dataset.op,i=Number(b.dataset.i);
  if(op==='close'){if(leave())dialog.close();return}
  if(op==='retry'){
   if(!leave())return;
   dialog.close();
   if(['reel','horizontal'].includes(slot())&&!c.clip&&box.querySelector('[data-c=video]'))box.querySelector('[data-c=video]').click();
   else box.querySelector('[data-build]').click();
   return;
  }
  if(op==='tab')return navigate(i);
  if(op==='format')return navigate(tab,i);
  if(op==='back'){gallery=null;paint();return}
  if(op==='remove'){media.splice(i,1);dirty=true;notice='Cambios sin guardar';gallery=null;paint();return}
  busy=true;notice='';paint();
  try{
   if(op==='gallery'){
    position=i;gallery=(await c.api.gallery()).items.filter(x=>x.type===(['reel','horizontal','animated'].includes(slot())?'video':'image'));
   }else if(op==='pick'){
    const id=gallery[i].id,{item}=await c.api.source(id);
    if(!live()||String(item.id)!==String(id))throw Error('Pieza no disponible');
    media[position]=await adapt(item,slot());dirty=true;gallery=null;notice='Vista previa · guarda para aplicar.';
   }else{
    if(dirty||op==='save')await save();
    if(!live())return;
    if(op==='all'||op==='one')return destination(op==='one');
    if(['schedule','campaign'].includes(op)){
     if(!media[0]?.id||!c.reviewAction(media[0],text,op))throw Error('Revisa la pieza y el formulario.');
     dialog.close();
    }
   }
  }catch(err){notice=err.message||'No se pudo guardar.'}
  finally{busy=false;paint();if(live())dialog.querySelector(gallery?'[data-choices]':'[role=status]')?.scrollIntoView({block:'nearest'})}
 };
 dialog.showModal();
 const first=networks.findIndex(net=>reviewFormats[net].some(([k])=>available(net,k)));
 navigate(Math.max(0,first));
}

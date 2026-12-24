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
 ['9:16 · 1080 × 1920','Reels, historias, TikTok, Shorts y Estados de WhatsApp.',['vertical','animated','reel','story','story2','end']],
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
// V2 adds only local previews. No new channel grants or live publication types.
const stories=[['story','Historia 1','story'],['story2','Historia 2','story'],['end','Historia 3','story']];
const clip=['vertical','Clip vertical · 5 s','video'];
const stageMeta=[...meta,['square','Feed cuadrado','post'],...stories,clip];
const stageRules={...rules,facebook:stageMeta,instagram:stageMeta,youtube:[...rules.youtube,clip,['wide','Clip horizontal · 5 s','video']]};
const videoSlots=['animated','reel','horizontal','vertical','wide'];
export function linked(s){
 const group=[s.active,...(s.options||[]).filter(b=>b.managed&&b.brandId&&String(b.brandId)===String(s.active.brandId)&&b.key!==s.active.key)];
 return group.flatMap(b=>(b.accounts||[]).map(a=>({...a,businessKey:b.key,other:b.key!==s.active.key})));
}
function selection(c,platform,slot){
 const change=c.pack?.review?.changes?.[platform+'.'+slot];
 const keys=slot==='card1'?Array.from({length:c.v2?6:c.plan.slides||5},(_,i)=>'card'+(i+1)):[slot];
 const pieces=c.pack?.pieces||{};
 const media=change?change.ids.map(id=>Object.values(pieces).find(x=>String(x.id)===id)||c.pack.assets?.[id]):keys.map(k=>pieces[k]);
 const text=change?.text??(slot==='animated'||(c.v2&&['facebook','instagram'].includes(platform)&&stories.some(([k])=>k===slot))?'':(c.plan[platform]||(platform==='ads'?c.plan.title:'')||'').trim());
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
  for(const [slot,name,type] of (c.v2?stageRules:rules)[a.platform]){
   const row={...base,slot,name:a.platform==='facebook'&&slot==='card1'?'Publicación de varias fotos':name,uid:target+'|'+slot};
   rows.push(row);
   const {keys,media,text}=selection(c,a.platform,slot);
   if(!media.every(m=>m?.saved&&m.url&&/^[1-9]\d{0,18}$/.test(String(m.id)))){row.reason='Falta guardar la pieza';continue}
   if(c.v2){
    row.simulationOnly=true;
    if(media.some(m=>m.type!==(videoSlots.includes(slot)?'video':'image'))){row.reason='Formato incompatible';continue}
    if(slot==='card1'&&(media.length<6||media.length>8||new Set(media.map(m=>String(m.id))).size!==media.length)){row.reason='Revisa las láminas';continue}
    if(c.pack.review?.changes?.[a.platform+'.'+slot]?.validated!==true){row.reason='Falta validar en la revisión';continue}
   }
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
  if(row.simulationOnly||!row.body||row.reason)continue;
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
  if(c.v2)throw Error('Solo simulación en STAGE');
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
   <label class="vc-check"><input type="checkbox" data-rehearse checked ${c.v2?'disabled':lock}>Prueba STAGE · simular sin publicar ni consultar permisos</label>
   <button type="button" data-group-send ${lock||(!total?'disabled':'')}>${c.sending?'Procesando…':c.onlyReview?'Mandar pieza a redes':'Mandar a redes'}</button>
   <small role="status">${esc(c.batchNote||(c.v2?'Solo simulación. Valida cada pieza antes de revisar el envío. Sin publicación ni pauta.':'En modo real se verifican permisos y se pide una sola confirmación.'))}</small>`;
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
   if(!selected.length)return;
   if(c.v2||root.querySelector('[data-rehearse]').checked){
    if(c.v2){
     const summary=selected.map(r=>r.label+' · '+r.name).join('\n');
     if(!confirm('¿Simular estas rutas sin publicar ni pautar?\n'+summary)||!alive())return;
    }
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
const cards20=flyerPresets.map((_,i)=>'card'+(i+1));
const slotName=k=>flyerPresets[cards20.indexOf(k)]||({original:'la muestra',omni:'el video original',story:'Historia 1'}[k]||k);
const issueOf=(job,k)=>job?.issues?.[k]||(job&&job.slot===k&&job.error?{code:job.error}:null);
export function pieceReason(job,k){
 const issue=issueOf(job,k);
 if(issue?.code==='STYLE_DUPLICATE'){
  const score=Number.isFinite(issue.score)&&issue.score>=0&&issue.score<=100?' ('+Math.round(issue.score)+'% de similitud)':'';
  return 'Diseño repetido'+(issue.match?' con '+slotName(issue.match):'')+score+'. Requiere autorización para otro intento.';
 }
 if(issue?.code==='IMAGE_PROVIDER_HTTP_402')return 'El proveedor de imágenes rechazó el intento (402). Revisa la facturación antes de autorizar otro intento.';
 if(issue?.code==='APPROVAL_REQUIRED')return 'Pendiente de tu autorización para crear este estilo.';
 if(issue)return job.state==='uncertain'?'Resultado sin confirmar. No se repetirá automáticamente.':'Pendiente · '+issue.code;
 const deps=job?.waiting?.[k];
 if(Array.isArray(deps)&&deps.length)return 'En espera de '+deps.map(slotName).join(', ')+'.';
 if(job?.state==='done'&&['reel','horizontal'].includes(k))return 'Falta el video original de 9 s.';
 return '';
}
function canProduce(job,k){
 if(!job)return true;
 if(job.state==='done')return !!job.completed?.[k];
 if(job.state!=='uncertain')return false;
 const issue=issueOf(job,k);
 return ['STYLE_DUPLICATE','APPROVAL_REQUIRED','IMAGE_PROVIDER_HTTP_402'].includes(issue?.code);
}
export function progress20(plan,pieces){
 const has=k=>!!pieces[k]?.saved;
 const cards=cards20.filter(has);
 const carousel=cards.length===6&&new Set(cards.map(k=>pieces[k].id)).size===6;
 const files=['story','story2','end','vertical','wide','animated'].filter(has);
 const texts=scripts.filter(([,k])=>plan[k]?.trim()).length;
 const ready=texts+cards.length+Number(carousel)+files.length+Number(has('horizontal')&&has('reel'))+Number(has('display')&&has('landscape'));
 return ready;
}
export async function queueStyles(s,c,replace,rev){
 const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(s.tenant.id)+'/cp16/creative/campaign/'+encodeURIComponent(c.record.id)+'/pack',{
  method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000),
  headers:{'Content-Type':'application/json','x-cp-business':s.active.key},
  body:JSON.stringify({slot:'produce',brandId:String(s.active.brandId),approved:true,flyerId:String(c.flyer.id),
   replace,rev,budgetVersion:'pack20-1',maxFlyers:replace?1:6})});
 const data=await response.json();
 if(!response.ok||!data?.job?.state)throw Error(data?.code==='FLYER_QUOTA_EXHAUSTED'?'Cupo insuficiente. Conservamos la muestra.':'Producción sin confirmar. Consulta el avance antes de reintentar.');
 return data.job;
}
function productionLabel(pack){
 if(pack.submitting)return 'Enviando solicitud…';
 const job=pack.job;
 if(!['queued','running'].includes(job?.state))return '';
 if(pack.refreshFailed)return 'Avance sin confirmar';
 if(job.state==='queued')return 'En cola…';
 const index=cards20.indexOf(job.slot);
 if(index>=0)return 'Generando imagen '+(index+1)+' de '+cards20.length+'…';
 return job.slot?'Preparando adaptaciones…':'Procesando paquete…';
}
export function packPanel(box,s,c,current,jpeg,source){
 const root=box.querySelector('[data-pack]');
 if(!root)return;
 const alive=()=>current()&&root.isConnected;
 const count=c.v2?6:c.plan.slides||5,images=imagesFor(count);
 if(c.v2){
  images.splice(images.length-1,0,['Historia','Historia 2','story2']);
  for(const item of images)if(item[2].startsWith('card'))item[1]=flyerPresets[item[3]];
  images.sort((a,b)=>Number(b[2].startsWith('card'))-Number(a[2].startsWith('card')));
 }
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
   if(!['review','resume-job'].includes(slot)&&attempt<2&&(code==='EXPORT_BUSY'||[502,503,504].includes(response.status))){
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
  const max=c.smart?20:items.length-1;
  const ready=c.v2?progress20(c.plan,pieces):c.smart?0:total-Number(!!(pieces.horizontal||pieces.reel));
  const visuals=controls.filter(x=>pieces[x.slot]?.saved);
  const waiting=controls.filter(x=>!pieces[x.slot]?.saved);
  const note=k=>pieces[k]?.saved?pack.notes[k]:pieceReason(pack.job,k)||pack.notes[k];
  const blocked=c.v2?cards20.filter(k=>!pieces[k]?.saved&&issueOf(pack.job,k)):[];
  const issues=Object.values(pack.job?.issues||{});
  const retry=['failed','uncertain'].includes(pack.job?.state)&&(issues.length?
   issues.some(i=>!['STYLE_DUPLICATE','APPROVAL_REQUIRED','IMAGE_PROVIDER_HTTP_402'].includes(i.code)):pack.job.error!=='STYLE_DUPLICATE');
  const reason=waiting.map(x=>pack.notes[x.slot]).find(Boolean);
  const hasFormats=visuals.length>0&&(!c.smart||c.v2);
  const activity=c.smart?productionLabel(pack):'';
  const canRetry=waiting.some(x=>c.clip||!['horizontal','reel'].includes(x.slot));

  root.innerHTML=`<legend>2 · Paquete de campaña</legend>
   <strong>${c.smart&&!c.v2?'Muestra guardada':ready+' de '+max+' creaciones listas'}</strong>
   ${activity?`<button type="button" disabled data-progress>${esc(activity)}</button>`:pack.offer&&!c.v2?'<button type="button" data-produce>Crear paquete de 20 · revisar presupuesto</button>':''}
   ${blocked.map(k=>`<section><b>${esc(slotName(k))}</b><small>${esc(note(k))}</small>
    ${!activity&&canProduce(pack.job,k)?'<button type="button" data-style="'+k+'" '+(c.packing||c.busy||c.sending?'disabled':'')+'>Autorizar un intento · hasta 1 flyer</button>':''}</section>`).join('')}
   ${c.smart?'<small>3 textos, 2 guiones, 6 diseños, 1 carrusel, 3 historias, 2 clips, 1 flyer animado, 1 animación y 1 anuncio. Las adaptaciones se muestran aparte.</small>':`<small>3 textos, 2 guiones, ${images.length} imágenes con ${count} láminas, 3 clips de 5 s sin voz y una animación de 9 s con sonido en dos tamaños. Las dos versiones de 9 s cuentan juntas y se amplían a partir del original.</small>`}
   <progress aria-label="Creaciones listas" value="${ready}" max="${max}"></progress>
   <small role="status">${esc(pack.submitting?'Espera la confirmación del servidor.':pack.step||activity||'Preparando los archivos del negocio…')}</small>
   ${c.v2?'<small>'+ (cards20.every(k=>pieces[k]?.saved)?'Carrusel de 6 listo':'Carrusel pendiente')+' · '+(pieces.reel&&pieces.horizontal?'Animación en ambos tamaños':'Animación pendiente')+' · '+(pieces.display&&pieces.landscape?'Google Ads listo':'Google Ads pendiente')+'</small>':''}
   <div class="vp-strip" data-strip></div>
   ${!c.packing&&!c.busy&&reason?'<small>'+esc(waiting.filter(x=>pack.notes[x.slot]===reason).map(x=>x.name).join(', ')+' · '+reason)+'</small>':''}
   <button type="button" data-build ${!source||!c.flyer||c.packing||c.busy||c.sending||(!c.smart&&!canRetry)?'hidden disabled':''}>${c.smart?(retry&&pack.job.state==='failed'?'Reintentar pendientes':'Consultar avance'):'Reintentar solo los formatos pendientes'}</button>
   <button type="button" data-review ${!hasFormats||c.busy||c.packing||c.sending?'disabled':''}>Revisión del paquete ${max}</button>
   <label>Selector rápido de formato<select data-format>${formats.map(([name],i)=>`<option value="${i}" ${c.format===i?'selected':''}>${name}</option>`).join('')}</select></label>
   <small data-hint></small>
   <div class="vp-list">${items.map((x,i)=>`<details data-index="${i}">
     <summary>${c.v2?(i<5?String(i+1).padStart(2,'0'):({feed:'↳',square:'↳',story:'13',story2:'14',end:'15',vertical:'16',wide:'17',animated:'18',reel:'19',horizontal:'↳',landscape:'20',display:'↳'}[x.slot]||String(5+Number(x.slot.slice(4))).padStart(2,'0'))):x.slot==='horizontal'?'↳':String(i+1).padStart(2,'0')} · ${esc(x.name)}
      <small>${esc(x.text?'Texto listo':note(x.slot)||'Pendiente')}</small></summary>
     <div class="vp-proof">${x.text?'<p>'+esc(x.text)+'</p><a download="'+esc(x.name)+'.txt" href="data:text/plain;charset=utf-8,'+encodeURIComponent(x.text)+'">Descargar texto</a>':''}</div>
    </details>`).join('')}</div>`;
  const strip=root.querySelector('[data-strip]');
  if(strip?.append){
   if(c.smart&&!c.v2)for(const x of visuals.filter(x=>!x.mode))mediaView(strip,pieces[x.slot],x.name);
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
  const start=root.querySelector('[data-produce]');
  if(start)start.onclick=()=>produce();
  root.querySelectorAll('[data-style]').forEach(b=>{b.onclick=()=>produce(b.dataset.style)});
  root.querySelector('[data-build]').onclick=()=>c.smart?refresh(retry):build(false);
  root.querySelector('[data-review]').onclick=()=>{
   if(hasFormats&&alive()&&!c.busy&&!c.sending&&!c.packing)openReview(box,s,c,alive,request,max);
  };
  const destinations=box.querySelector('[data-group]');
  if(destinations)destinations.hidden=!hasFormats||!!c.packing||!!c.busy;
  if(hasFormats&&!c.packing&&!c.busy)groupPanel(box,s,c,current);
 }
 async function produce(replace){
  if(!alive()||c.packing||c.busy||c.sending)return;
  if(replace&&(!cards20.includes(replace)||!canProduce(pack.job,replace)))return;
  if(!confirm(replace?'¿Autorizar un solo intento de «'+slotName(replace)+'»? Se usará hasta 1 flyer. Revisa de nuevo los formatos afectados. Los anteriores quedan en Galería. Sin publicación.':
   '¿Crear seis diseños diferentes y sus adaptaciones? Se usarán hasta 6 flyers. La muestra y los videos existentes se conservan. Sin nuevos créditos de video ni publicación.'))return;
  c.packing=true;pack.submitting=true;render();
  try{
   const job=await queueStyles(s,c,replace,pack.job?.rev);
   if(!alive())return;
   if(replace){pack.job=job;c.batchNote='';c.onlyReview=null}
   else{c.v2=true;c.pack={pieces:{},notes:{},job}}
   c.restorePack=true;
  }catch(e){pack.step=e.message}
  finally{pack.submitting=false;c.packing=false;if(alive())c.draw()}
 }
 if(c.smart)c.regenerateStyle=i=>cards20[i]&&produce(cards20[i]);
 let automaticRecovery=false;
 async function refresh(retry=false){
  if(!alive()||c.busy||c.packing||c.sending)return;
  c.packing=true;c.restorePack=c.buildPack=false;
  try{
   if(retry)await request('resume-job');
   const {saved,job,review,intelligent}=await request('list');
   if(!alive())return;
   if(saved.original!==String(c.flyer.id))throw Error('La muestra cambió. Abre la campaña guardada.');
   if(!job){
    c.v2=false;pack.offer=intelligent;
    pack.legacy=Object.keys(saved).filter(k=>k!=='original'&&k!=='omni').length;
    if(!automaticRecovery&&intelligent&&saved.omni&&images.every(([, ,k])=>saved[k])){
     automaticRecovery=true;
     for(const [name,key] of movies){
      if(saved[key]||!alive())continue;
      pack.step='Recuperando sin IA · '+name;render();
      const result=await request(key);
      if(!result.item?.id)throw Error('No se confirmó el archivo.');
      saved[key]=String(result.item.id);pack.legacy++;
     }
    }
    // Keep the recovered prior videos immediately playable, without claiming new designs.
    for(const [,key] of movies)if(saved[key]&&!pieces[key]){
     const {item}=await c.api.source(saved[key]);
     if(!alive())return;
     if(String(item?.id)!==saved[key])throw Error('Video sin confirmar.');
     accept(key,item);
    }
    pack.step=intelligent?('Versión anterior · '+pack.legacy+' archivos en Galería. Reutilizan una foto. Activa los seis estilos para crear el paquete de 20.'):'Producción no disponible en este entorno.';
    return;
   }
   if(!c.v2){c.v2=true;c.pack={pieces:{},notes:{},job};c.restorePack=true;return}
   pack.refreshFailed=false;pack.job=job;pack.review=review||{};pack.assets??={};
   for(const k of Object.keys(pieces))if(job.completed[k]!==pieces[k].id){delete pieces[k];delete pack.notes[k]}
   for(const [slot,id] of Object.entries(job.completed)){
    if(pieces[slot]?.id===id)continue;
    const {item}=await c.api.source(id);
    if(!alive())return;
    if(String(item.id)!==id)throw Error('Archivo fuera de la campaña.');
    accept(slot,item);
    if(s.studio)s.studio.galleryLoaded=false;
   }
   for(const id of new Set(Object.values(pack.review.changes||{}).flatMap(x=>x.ids))){
    if(pack.assets[id]||Object.values(pieces).some(m=>m.id===id))continue;
    const {item}=await c.api.source(id);
    if(!alive())return;
    if(String(item.id)===id)pack.assets[id]={...item,saved:true};
   }
   const label=controls.find(x=>x.slot===job.slot)?.name||'archivo';
   const blocked=cards20.filter(k=>!pieces[k]?.saved&&issueOf(job,k));
   pack.step=blocked.length&&['failed','uncertain','done'].includes(job.state)?
    'Estilos pendientes · '+blocked.length+'. Puedes revisar lo guardado y elegir imágenes de Galería sin generar con IA.':
    job.state==='done'?(job.completed.horizontal?'Archivos guardados. Revisa los textos y valida cada destino.':'Falta el video original. Consulta la animación para completar sus dos tamaños.'):
    job.error==='STYLE_DUPLICATE'?'Diseño repetido en '+label+'. Se requiere autorización para regenerarlo.':
    job.state==='uncertain'?'Resultado sin confirmar en '+label+'. No se repetirá el cobro. '+(job.error||''):
    job.state==='failed'?'Pendiente · '+label+' · '+job.error:'En producción · '+label+'. Puedes cerrar y volver a la campaña.';
  }catch(e){pack.refreshFailed=true;pack.step=e.message||'Sin conexión. Consulta el avance.'}
  finally{
   c.packing=false;
   if(alive()){
    if(c.pack!==pack)c.draw();
    else{
     render();
     if(['queued','running'].includes(pack.job?.state))
      setTimeout(()=>{if(alive()&&!box.querySelector('dialog[open]'))void refresh()},4500);
    }
   }else if(current())c.restorePack=true;
  }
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
 if(c.smart){
  if(!c.busy&&!c.packing&&source&&c.flyer)void refresh();
  return;
 }
 if(c.launchFormats&&source&&c.flyer&&!c.packing)c.exportTask=build(true);
 else if((c.buildPack||c.restorePack)&&source&&c.flyer&&!c.busy&&!c.packing)void build(true);
}

// The review stores scoped gallery IDs and captions, never raw files in the campaign.
const tabs={styles:'6 estilos',facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',whatsapp:'WhatsApp',telegram:'Telegram',ads:'Google Ads'};
const extra=[['story','Foto vertical'],['reel','Video vertical']];
const reviewFormats={...rules,styles:[['card1','Carrusel compartido']],tiktok:extra,whatsapp:extra,ads:[['landscape','Horizontal'],['display','Cuadrado']]};
const stageReview={...reviewFormats,...stageRules,tiktok:[...extra,clip,...stories.slice(1)],whatsapp:[...extra,clip,...stories.slice(1)]};
async function adapt(item,slot){
 const movie=videoSlots.includes(slot),seconds=['reel','horizontal'].includes(slot)?9:5;
 if((item.type==='video')!==movie)throw Error('Elige el tipo de archivo indicado.');
 const [w,h]=({horizontal:[1920,1080],wide:[1920,1080],square:[1080,1080],landscape:[1200,628],display:[1200,1200],feed:[1080,1350],card1:[1080,1350]})[slot]||[1080,1920];
 if(movie){
  const v=document.createElement('video');
  await new Promise((resolve,reject)=>{
   v.onloadedmetadata=resolve;v.onerror=()=>reject(Error('Video ilegible'));v.preload='metadata';v.src=item.url;
  });
  if(v.videoWidth!==w||v.videoHeight!==h||!Number.isFinite(v.duration)||Math.abs(v.duration-seconds)>.25)
   throw Error('Selecciona un video de '+w+' × '+h+' y '+seconds+' segundos.');
  return item;
 }
 const img=new Image();img.src=item.url;await img.decode();
 if(slot==='card1'){
  // Carousel slides are never scaled, cropped or padded: the design must already be 4:5.
  if(Math.abs(img.width/img.height/.8-1)>.01)
   throw Error((item.name||'La imagen')+' mide '+img.width+' × '+img.height+'. El carrusel usa 4:5 (1080 × 1350) y no se modifica tu diseño.');
  if(item.url.startsWith('data:image/jpeg;'))return item;
  // PNG or WebP: same pixel size, only the file type changes. The original stays in Gallery.
  const same=document.createElement('canvas');same.width=img.width;same.height=img.height;
  const pen=same.getContext('2d');pen.fillStyle='#fff';pen.fillRect(0,0,img.width,img.height);pen.drawImage(img,0,0);
  const url=same.toDataURL('image/jpeg',.95);
  same.width=same.height=0;
  return {url,name:'Carrusel · '+img.width+' × '+img.height,type:'image',pending:true,sourceId:item.id};
 }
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
 const pack=c.pack,networks=Object.keys(tabs),options=c.v2?stageReview:reviewFormats;
 const styleIndex=i=>media[i]?(media[i].id?flyerPresets.findIndex((_,j)=>String(pack.pieces['card'+(j+1)]?.id)===String(media[i].id)):-1):i;
 const styleLabel=i=>!tab&&flyerPresets[c.v2?styleIndex(i):i];
 const caption=()=>slot()!=='animated'&&!(c.v2&&['facebook','instagram'].includes(platform())&&stories.some(([k])=>slot()===k));
 let tab=0,index=0,media=[],text='',dirty=false,busy=false,notice='',gallery=null,position=0,picked=null;
 const minSlides=()=>!tab||c.v2?6:5;
 const live=()=>current()&&dialog.isConnected&&dialog.open;
 const available=(net,k)=>selection(c,net==='styles'?'facebook':net,k).media.some(m=>m?.url);
 const firstFormat=net=>Math.max(0,options[net].findIndex(([k])=>available(net,k)));
 const network=()=>networks[tab];
 const platform=()=>tab?network():'facebook';
 const slot=()=>options[network()][index][0];
 const key=()=>platform()+'.'+slot();
 const leave=()=>!dirty||confirm('¿Descartar los cambios sin guardar?');
 dialog.oncancel=e=>{if(busy||!leave())e.preventDefault()};
 dialog.onclose=()=>dialog.remove();
 function navigate(next,format=firstFormat(networks[next])){
  if(!leave())return;
  tab=next;index=format;notice='';dirty=false;gallery=null;
  const original=selection(c,platform(),slot());
  media=original.media;text=original.text;
  if(!c.v2&&!tab&&media.length===5&&pack.pieces.feed&&!media.some(x=>x?.id===pack.pieces.feed.id)){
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
 const useLabel=()=>'Usar '+picked.length+' seleccionadas ('+minSlides()+' a 8)';
 const choices=()=>{
  if(!picked)return gallery.map((m,i)=>'<button type="button" data-op="pick" data-i="'+i+'">'+esc(m.name||m.type)+' · '+esc(m.id)+'</button>').join('')||'<p>Sin archivos compatibles.</p>';
  return '<small>Toca de '+minSlides()+' a 8 imágenes en el orden de las láminas. Reemplazan el carrusel actual.</small>'+
   gallery.map(m=>{const n=picked.indexOf(String(m.id));return '<button type="button" data-op="toggle" data-id="'+esc(m.id)+'" aria-pressed="'+(n>=0)+'">'+(n>=0?(n+1)+'. ':'')+esc(m.name||m.type)+' · '+esc(m.id)+'</button>'}).join('')+
   '<button type="button" data-op="apply" '+(picked.length<minSlides()?'disabled':'')+'>'+useLabel()+'</button>';
 };
 function paint(){
  if(!live())return;
  const net=network(),card=slot()==='card1';
  const supported=Object.hasOwn(rules,net);
  const ready=media.length&&Array.from(media).every(m=>m?.url)&&(!c.v2||!card||media.length>=6);
  const approved=c.v2&&!dirty&&(tab?[platform()]:['facebook','instagram']).every(p=>{
   const entry=pack.review?.changes?.[p+'.'+slot()];
   return entry?.validated&&entry.ids.length===media.length&&entry.ids.every((id,i)=>String(media[i]?.id)===id);
  });
  const linkedHere=linked(s).some(a=>a.platform===net&&a.validity==='identity_verified');
  const missing=i=>{
   const k=card?cards20[i]:slot();
   return pieceReason(pack.job,k)||(!pack.pieces[k]&&pack.notes[k])||'Todavía no se guardó este formato.';
  };
  const clipKey=slot()==='horizontal'?'wide':'vertical';
  const fallback=!ready&&['reel','horizontal'].includes(slot())&&pack.pieces[clipKey];
  const videoAction=!c.v2&&!c.clip&&['reel','horizontal'].includes(slot())&&box.querySelector('[data-c=video]');

  const buttons=(list,active,action)=>list.map((label,i)=>'<button type="button" data-op="'+action+'" data-i="'+i+'" aria-pressed="'+(i===active)+'">'+esc(label)+'</button>').join('');
  const files=Array.from({length:tab?media.length:Math.max(6,media.length)},(_,i)=>i);
  dialog.innerHTML=`<fieldset ${busy?'disabled':''}>
   <legend>Revisión del paquete ${count}</legend>
   <div class="vc-tools"><button type="button" data-op="close">Cerrar</button>
   <button type="button" data-op="all">Revisar envío de todo el paquete</button></div>
   <nav>${buttons(Object.values(tabs),tab,'tab')}</nav>
   <h3>${esc(tabs[net])} · ${esc(s.active.name)}</h3>
   ${tab?'<nav>'+buttons(options[net].map(([k,name])=>name+(available(net,k)?'':' · pendiente')),index,'format')+'</nav>':'<p>Asigna tus diseños de Galería en orden. Se muestran las láminas actuales, puedes sustituirlas por tus seis estilos. Guardar aquí actualiza ambos carruseles de Facebook e Instagram.</p>'}
   <small>${supported?esc(linked(s).filter(a=>a.platform===net).map(a=>a.name||a.accountId).join(' · ')||'Sin cuenta enlazada'):tab?'Preparación y descarga. Sin envío automático a este destino.':c.v2?'Usa los botones para ordenar, cambia piezas en Galería o regenera un estilo.':'Los estilos son referencias para elegir tus imágenes.'}</small>
   <div class="vp-grid">${files.map(i=>`<section><b>${styleLabel(i)?esc(styleLabel(i)):card?'Lámina '+(i+1):esc(options[net][index][1])}</b>
    <div class="vp-proof" data-proof-file="${i}"></div>
    <button type="button" data-op="gallery"  data-i="${i}">${media[i]?'Cambiar':'Elegir'} en Galería</button>
    ${card&&media[i]?('<div class="vc-tools">'+
      (i?'<button type="button" data-op="earlier" data-i="'+i+'">Mover antes</button>':'')+
      (i<media.length-1?'<button type="button" data-op="later" data-i="'+i+'">Mover después</button>':'')+'</div>'):''}
    ${!tab&&c.v2&&c.regenerateStyle&&styleLabel(i)&&canProduce(pack.job,cards20[styleIndex(i)])?'<button type="button" data-op="regenerate" data-i="'+i+'">Regenerar estilo</button>':''}
    ${card&&media.length>(c.v2?6:5)&&media[i]?'<button type="button" data-op="remove" data-i="'+i+'">Quitar</button>':''}</section>`).join('')}</div>
    ${card&&media.length<8&&files.length===media.length?'<button type="button" data-op="gallery" data-i="'+media.length+'">Agregar foto</button>':''}
    ${gallery?'<section data-choices><b>Galería del negocio</b><button type="button" data-op="back">Volver</button>'+choices()+'</section>':''}
    ${card&&!gallery?'<button type="button" data-op="gallery-multi">Elegir varias en Galería</button>':''}
    ${tab&&caption()?'<label>Editar texto<textarea rows="4" maxlength="'+(net==='telegram'?1024:2200)+'">'+esc(text)+'</textarea></label>':''}
    <p role="status">${esc(busy?'Procesando…':notice)}</p>
    ${fallback?'<div class="vp-proof" data-short><b>Clip disponible · 5 s sin voz</b></div>':''}
    ${!ready?'<button type="button" data-op="retry">'+(videoAction?esc(videoAction.textContent):c.v2?'Consultar avance':'Completar formatos pendientes')+'</button>':''}
    <div class="vc-tools"><button type="button" data-op="save" ${ready&&!approved?'':'disabled'}>Guardar</button>
     ${c.v2?'<button type="button" data-op="validate" '+(!ready||approved?'disabled':'')+'>'+(approved?'Validado':'Validar')+'</button>':''}
     ${ready&&supported&&linkedHere?'<button type="button" data-op="one">Publicar esta pieza'+(c.v2?' · Simular':'')+'</button>':''}
     ${ready&&tab&&!card?'<button type="button" data-op="campaign">Preparar pauta</button><button type="button" data-op="schedule">Programar</button>':''}
    </div>
    <div class="vc-tools"><button type="button" data-op="tab" data-i="${Math.max(0,tab-1)}">Anterior</button>
    <button type="button" data-op="${tab===networks.length-1?'all':'tab'}" data-i="${tab+1}">${tabs[networks[tab+1]]?'Siguiente · '+tabs[networks[tab+1]]:'Revisar destinos'}</button></div>
   </fieldset>`;
  dialog.querySelectorAll('[data-proof-file]').forEach(node=>{
   const m=media[node.dataset.proofFile];
   if(m)mediaView(node,m,tabs[net]+' '+(Number(node.dataset.proofFile)+1));
   else node.textContent=missing(Number(node.dataset.proofFile));
  });
  if(fallback)mediaView(dialog.querySelector('[data-short]'),fallback,'Clip de 5 s');
  const area=dialog.querySelector('textarea');
  if(area)area.oninput=()=>{text=area.value;dirty=true;
   const validate=dialog.querySelector('[data-op=validate]');
   if(validate&&ready){
    validate.disabled=false;validate.textContent='Validar';
    dialog.querySelector('[data-op=save]').disabled=false;
   }
   dialog.querySelector('[role=status]').textContent='Cambios sin guardar'};
  dialog.querySelectorAll('nav').forEach(nav=>{const active=nav.querySelector('[aria-pressed=true]');if(active)nav.scrollLeft=active.offsetLeft-nav.offsetLeft});
 }
 async function save(validate=false){
  if(Array.from(media).some(m=>!m?.url)||((!tab||c.v2&&slot()==='card1')&&media.length<6))throw Error('Completa las imágenes pendientes desde Galería.');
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
   const message=tab?text.trim():selection(c,p,slot()).text;
   if(validate&&caption()&&!message)throw Error('Agrega el texto para validar.');
   changes[k]={ids,text:message,...(c.v2?{validated:validate}:{})};
  }
  const result=await request('review',undefined,{rev:pack.review?.rev||0,changes});
  if(!live())return;
  if(validate&&!(tab?[platform()]:['facebook','instagram']).every(p=>result.review?.changes?.[p+'.'+slot()]?.validated===true))
   throw Error('Validación sin confirmar. Reabre la campaña.');
  pack.review=result.review;pack.assets??={};
  for(const m of media)pack.assets[m.id]={...m,saved:true};
  dirty=false;notice=validate?'Validado para revisión en STAGE.':'Guardado en esta campaña.';gallery=null;c.batchNote='';c.onlyReview=null;
  groupPanel(box,s,c,current);
 }
 dialog.onclick=async e=>{
  const b=e.target.closest('[data-op]');if(!b||busy||!live())return;
  const op=b.dataset.op,i=Number(b.dataset.i);
  if(op==='close'){if(leave())dialog.close();return}
  if(op==='retry'){
   if(!leave())return;
   dialog.close();
   if(!c.v2&&['reel','horizontal'].includes(slot())&&!c.clip&&box.querySelector('[data-c=video]'))box.querySelector('[data-c=video]').click();
   else box.querySelector('[data-build]')?.click();
   return;
  }
  if(op==='tab')return navigate(i);
  if(op==='format')return navigate(tab,i);
  if(op==='back'){gallery=null;paint();return}
  if(op==='regenerate'&&!tab&&c.v2&&c.regenerateStyle&&styleLabel(i)){
   if(!leave())return;
   const j=styleIndex(i);dialog.close();await c.regenerateStyle(j);return;
  }
  if(op==='earlier'||op==='later'){
   const j=i+(op==='earlier'?-1:1);
   if(!media[i]||j<0||j>=media.length)return;
   [media[i],media[j]]=[media[j],media[i]];dirty=true;gallery=null;notice='Orden sin guardar';paint();return;
  }
  if(op==='remove'&&media.length>(c.v2?6:5)){media.splice(i,1);dirty=true;notice='Cambios sin guardar';gallery=null;paint();return}
  if(op==='toggle'){
   if(!picked)return;
   const id=b.dataset.id,at=picked.indexOf(id);
   if(at>=0)picked.splice(at,1);else if(picked.length<8)picked.push(id);
   dialog.querySelectorAll('[data-op=toggle]').forEach(el=>{
    const n=picked.indexOf(el.dataset.id);
    el.setAttribute('aria-pressed',n>=0);
    el.textContent=(n>=0?(n+1)+'. ':'')+el.textContent.replace(/^\d\. /,'');
   });
   const apply=dialog.querySelector('[data-op=apply]');
   apply.disabled=picked.length<minSlides();apply.textContent=useLabel();
   return;
  }
  busy=true;notice='';paint();
  try{
   if(op==='gallery-multi'){
    const items=(await c.api.gallery()).items.filter(x=>x.type==='image');
    picked=[];gallery=items;
   }else if(op==='apply'){
    if(!picked||picked.length<minSlides()||picked.length>8)throw Error('Elige de '+minSlides()+' a 8 imágenes.');
    // All or nothing: the current slides stay until every chosen image is ready.
    const next=[];
    for(const id of picked){
     const {item}=await c.api.source(id);
     if(!live())return;
     if(String(item.id)!==id)throw Error('Pieza no disponible');
     next.push(await adapt(item,'card1'));
    }
    media=next;dirty=true;gallery=null;notice='Vista previa · guarda para aplicar.';
   }else if(op==='gallery'){
    picked=null;position=i;gallery=(await c.api.gallery()).items.filter(x=>x.type===(videoSlots.includes(slot())?'video':'image'));
   }else if(op==='pick'){
    const id=gallery[i].id,{item}=await c.api.source(id);
    if(!live()||String(item.id)!==String(id))throw Error('Pieza no disponible');
    media[position]=await adapt(item,slot());dirty=true;gallery=null;notice='Vista previa · guarda para aplicar.';
   }else{
    if(c.v2&&op==='one'&&(dirty||pack.review?.changes?.[key()]?.validated!==true))throw Error('Valida esta pieza antes de simular el envío.');
    if(dirty||op==='save'||op==='validate')await save(op==='validate');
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
 const first=networks.findIndex(net=>options[net].some(([k])=>available(net,k)));
 navigate(Math.max(0,first));
}

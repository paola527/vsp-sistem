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
export function routes(accounts,c,audience){
 const seen=new Set(),rows=[],pieces=c.pack?.pieces||{},plan=c.plan;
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
   const keys=slot==='card1'?Array.from({length:plan.slides||5},(_,i)=>'card'+(i+1)):[slot];
   const text=type==='story'?'':(plan[a.platform]||'').trim();
   if(!keys.every(k=>pieces[k]?.saved&&pieces[k]?.url&&/^[1-9]\d{0,18}$/.test(String(pieces[k].id)))){row.reason='Falta guardar la pieza';continue}
   if(type!=='story'&&(!text||text.length>(a.platform==='telegram'?1024:2200))){row.reason='Revisa el texto';continue}
   if(a.platform==='youtube'&&!['yes','no'].includes(audience)){row.reason='Selecciona el público';continue}
   row.keys=keys;
   row.body={mediaId:String(pieces[slot].id),text,type,targets:[target],consent:true,privacy:'PUBLIC',
    brandId:String(c.brandId),campaignId:c.record.id,destinationKey:a.businessKey,includeLinked:!!a.other,slot,
    ...(slot==='card1'?{cards:keys.map(k=>String(pieces[k].id))}:{}),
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
 const chosen=r=>r.body&&(!r.other||c.includeLinked)&&!disabled.has(r.uid);
 const paint=()=>{
  if(!alive())return;
  const lock=c.sending||c.busy||c.packing?'disabled':'';
  const total=rows.filter(chosen).length;
  const accounts=new Map(rows.map(r=>[r.target,r]));
  root.innerHTML=`<legend>3 · Publicar campaña</legend>
   <p>${esc(s.active.name)} · ${total} publicaciones en ${new Set(rows.filter(chosen).map(r=>r.target)).size} cuentas</p>
   <small>Revisa los formatos de cada cuenta. Las alternativas de tamaño, instrucciones, guiones y recursos de pauta se conservan para descarga. Se excluyen mensajes privados y anuncios pagados.</small>
   ${rows.some(r=>r.other&&r.name)?`<label class="vc-check"><input type="checkbox" data-other ${c.includeLinked?'checked':''} ${lock}>Incluir otras cuentas administradas de esta misma marca</label>`:''}
   ${rows.some(x=>x.target.startsWith('youtube:'))?`<label>¿Los videos están dirigidos a niños?<select data-aud ${lock}><option value="">Elegir público de YouTube</option><option value="yes" ${c.audience==='yes'?'selected':''}>Sí</option><option value="no" ${c.audience==='no'?'selected':''}>No</option></select></label>`:''}
   ${[...accounts].map(([target,account])=>`<section class="vp-destination"><b>${esc(account.label)}</b>
    ${rows.map((r,i)=>r.target!==target?'':`<div class="vp-row">${r.name?`<label class="vc-check"><input type="checkbox" data-row="${i}" ${chosen(r)?'checked':''} ${!r.body||(r.other&&!c.includeLinked)?'disabled':lock}>${esc(r.name)}</label>`:''}
     ${r.body?`<details data-proof="${i}"><summary>Vista previa</summary><div class="vp-proof"></div><p>${esc(r.body.text)}</p></details>`:''}
     <small data-status="${i}">${esc(r.reason||r.state||'')}</small></div>`).join('')}</section>`).join('')||'<p>Sin cuentas enlazadas.</p>'}
   <button type="button" data-group-send ${lock||(!total?'disabled':'')}>${c.sending?'Procesando…':'Revisar y publicar campaña'}</button>
   <small role="status">${esc(c.batchNote||'Se verifican los permisos y después se pide una sola confirmación.')}</small>`;
  root.querySelectorAll('[data-proof]').forEach(el=>el.ontoggle=()=>{
   const proof=el.querySelector('.vp-proof');proof.replaceChildren();
   const row=rows[el.dataset.proof];
   if(el.open)for(const k of row.keys)mediaView(proof,c.pack.pieces[k],row.name,false);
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
  root.querySelector('[data-group-send]').onclick=async()=>{
   if(!alive()||c.sending||c.busy||c.packing)return;
   rows=get();
   if(JSON.stringify(rows)!==signature){
    signature=JSON.stringify(rows);c.batchNote='Los destinos cambiaron. Revisa la lista.';paint();return;
   }
   const selected=rows.filter(chosen);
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
 const request=async(slot,image)=>{
  const response=await fetch('/api/comunity/tenants/'+encodeURIComponent(s.tenant.id)+'/cp16/creative/campaign/'+encodeURIComponent(c.record.id)+'/pack',{
   method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(105000),
   headers:{'Content-Type':'application/json','x-cp-business':s.active.key},
   body:JSON.stringify({brandId:String(s.active.brandId),slot,flyerId:String(c.flyer?.id),approved:slot!=='list',image})});
  const result=await response.json();
  if(!response.ok||!result.ok)throw Error(result.code==='EXPORT_BUSY'?'El exportador está ocupado. Reanuda en un momento.':'Falta confirmar en Galería');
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
  const both=pieces.horizontal&&pieces.reel;
  const complete=total===items.length;
  root.innerHTML=`<legend>2 · Paquete de campaña</legend>
   <strong>${total-(both?1:pieces.horizontal||pieces.reel?1:0)} de ${items.length-1} creaciones listas</strong>
   <small>3 textos, 2 guiones, ${images.length} imágenes con ${count} láminas, 3 clips de 5 s sin voz y una animación de 9 s con sonido en dos tamaños. Las dos versiones de 9 s cuentan juntas y se amplían a partir del original.</small>
   ${source?'<div class="vp-sample"><img alt="Flyer para revisar" src="'+esc(c.image)+'"></div>':''}
   <button type="button" data-build ${!source||!c.flyer||c.packing||c.busy||c.sending||complete?'disabled':''}>${complete?'Paquete guardado':Object.keys(pieces).length?'Reanudar piezas pendientes':'Validar flyer y preparar paquete'}</button>
   <small role="status">${esc(pack.step||(!source?'Primero genera el flyer.':'Se reutilizan el flyer y la animación de Galería. Mantén la pantalla abierta.'))}</small>
   <label>Selector rápido de formato<select data-format>${formats.map(([name],i)=>`<option value="${i}" ${c.format===i?'selected':''}>${name}</option>`).join('')}</select></label>
   <small data-hint></small>
   <div class="vp-list">${items.map((x,i)=>`<details data-index="${i}">
     <summary>${x.slot==='horizontal'?'↳':String(i+1).padStart(2,'0')} · ${esc(x.name)}
      <small>${esc(x.text?'Texto listo':pack.notes[x.slot]||'Pendiente')}</small></summary>
     <div class="vp-proof">${x.text?'<p>'+esc(x.text)+'</p><a download="'+esc(x.name)+'.txt" href="data:text/plain;charset=utf-8,'+encodeURIComponent(x.text)+'">Descargar texto</a>':''}</div>
    </details>`).join('')}</div>`;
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
  groupPanel(box,s,c,current);
 }
 async function build(recover){
  if(!alive()||c.packing||c.sending||c.busy||!source||!c.flyer)return;
  if(!recover&&!c.buildPack&&!confirm('¿Validar el diseño y guardar sus variantes en Galería? Se prepararán los formatos disponibles sin solicitar otra generación de IA. No se publicará nada.'))return;
  c.buildPack=false;c.packing=true;
  const step=t=>{pack.step=t;if(alive())root.querySelector('[role=status]').textContent=t};
  root.querySelector('button').disabled=true;
  try{
   step('Consultando piezas guardadas…');
   const {saved}=await request('list');
   if(!alive())return;
   if(saved.original!==String(c.flyer.id))throw Error('Reabre la campaña para actualizar el flyer.');
   if(!recover)await source.decode();
   for(const [idx,{mode,name,slot,i}] of controls.entries()){
    if(!alive())return;
    if(pieces[slot]?.saved||recover&&!saved[slot])continue;
    if(['reel','horizontal'].includes(slot)&&!saved.omni){pack.notes[slot]='Falta la animación original';continue}
    step((idx+1)+' / '+controls.length+' · '+name);
    try{
     const image=!saved[slot]&&mode?jpeg(mode,i):undefined;
     const item=saved[slot]?(await c.api.source(saved[slot])).item:(await request(slot,image)).item;
     if(!alive())return;
     if(saved[slot]&&String(item?.id)!==saved[slot])throw Error('Pieza sin verificar');
     accept(slot,item);
     if(s.studio)s.studio.galleryLoaded=false;
    }catch(e){pack.notes[slot]=e.message||'Pendiente'}
   }
   step(Object.keys(pieces).length===controls.length?'Formatos guardados. Revisa las cuentas y los textos.':
    recover?'Verifica el diseño para continuar.':'Revisa los pendientes. Reanudar conserva lo guardado.');
  }catch(e){step(e.message||'No se pudo abrir el flyer.')}
  finally{
   c.packing=false;
   if(alive()){render();box.onpackready?.()}
   else if(current())c.draw();
  }
 }
 render();
 if(c.buildPack&&source&&c.flyer&&!c.busy&&!c.packing){void build(false);return}
 if(c.restorePack&&source&&c.flyer&&!c.busy&&!c.packing){c.restorePack=false;void build(true)}
}

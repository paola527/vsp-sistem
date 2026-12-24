// "Elige tus redes": pantalla aprobada por el propietario. No publica ni programa por sí misma:
// usa las autoridades existentes (publication-immediate y publication-schedules).
import {esc} from './ui.mjs';
import {studioClient} from './flyer.mjs';
import {platformFit,scheduledInstant} from './pautar.mjs';

export const nets=[['facebook','Facebook'],['instagram','Instagram'],['telegram','Telegram'],['whatsapp','WhatsApp']];
const names=Object.fromEntries(nets);
const zone='America/Merida';
const reasons={
 INSTAGRAM_POSTING_DISABLED:'Instagram todavía no está activado',
 PROVIDER_OR_FORMAT_NOT_ENABLED:'esta red todavía no está activada para este archivo',
 META_REAUTHORIZE:'falta volver a autorizar Facebook',
 INSTAGRAM_REAUTHORIZE:'falta volver a autorizar Instagram',
 PERMISSION_UNCONFIRMED:'no se confirmó el permiso',
 TELEGRAM_CHANNEL_REQUIRED:'falta vincular el canal de Telegram',
 NETWORK_REAUTHORIZE:'falta volver a autorizar la cuenta',
 WHATSAPP_REAUTHORIZE:'falta volver a autorizar WhatsApp',
 MEDIA_FORMAT_INVALID:'el archivo no es compatible'
};
const why=code=>reasons[code]||code||'sin detalle';
// Only what the server recorded or answered becomes a status.
export function statusOf(row){
 switch(row?.status){
  case 'published':return {kind:'done',text:'✓ Publicada'};
  case 'submitted':return {kind:'done',text:'✓ Enviada a Meta'};
  case 'sending':return {kind:'busy',text:'⏳ Subiendo…'};
  case 'uncertain':return {kind:'unknown',text:'? Sin confirmar: revisa en Publicadas'};
  case 'rejected':return {kind:'rejected',text:'✕ Rechazada: '+why(row.code)};
  case 'blocked':return {kind:'blocked',text:'✕ No se envió: '+why(row.code)};
  case 'saved':return {kind:'planned',text:'🗓 En calendario (no se envía sola)'};
  default:return {kind:'pending',text:'Pendiente'};
 }
}
const locked=kind=>['done','busy','unknown','planned'].includes(kind);
export const accountsFor=(s,platform)=>(s.accounts||[]).filter(a=>a.platform===platform&&a.validity==='identity_verified');
export function unavailable(s,st,platform){
 if(!accountsFor(s,platform).length)return 'Sin cuenta conectada';
 return platformFit(platform,st.file,'post');
}
export function chosen(s,st){
 return nets.map(([p])=>p).filter(p=>st.sel[p]&&!unavailable(s,st,p)&&!locked(statusOf(st.status[p]).kind));
}
const target=(s,st,p)=>{
 const list=accountsFor(s,p),id=list.some(a=>a.accountId===st.account[p])?st.account[p]:list[0]?.accountId;
 return p+':'+id;
};
export function state(s){
 const key=[s.tenant?.id,s.active?.brandId,s.active?.key,s.item?.id].join('|');
 if(s.redes?.key!==key)s.redes={key,step:'home',net:'facebook',panel:'',solo:'',mode:'now',paid:false,sel:{},account:{},status:{},
  msg:'',text:'',recipient:'',amount:'',date:'',time:'',busy:false,loaded:false,attempt:null};
 return s.redes;
}
const button=(act,label,extra='',disabled=false)=>`<button type="button" data-red="${act}" ${extra} ${disabled?'disabled':''}>${label}</button>`;
function card(s,st,[p,name]){
 const blocked=unavailable(s,st,p),status=statusOf(st.status[p]),list=accountsFor(s,p),off=!!blocked||locked(status.kind)||st.busy;
 const on=!!st.sel[p]&&!off;
 return `<div class="rd-card${st.net===p?' rd-seen':''}">
  ${button('toggle',(on?'☑ ':'☐ ')+name,`data-net="${p}" class="rd-box${on?' rd-on':''}" aria-pressed="${on}"`,off)}
  <small class="rd-status rd-${status.kind}">${esc(blocked||status.text)}</small>
  ${list.length>1?`<select data-red-account="${p}" aria-label="Cuenta de ${name}">${list.map(a=>`<option value="${esc(a.accountId)}"${target(s,st,p)===p+':'+a.accountId?' selected':''}>${esc(a.name)}</option>`).join('')}</select>`:''}
  <div class="rd-two">${button('see',st.net===p?'Viendo':'Ver',`data-net="${p}"`)}${button('panel','Acción',`data-net="${p}" class="${st.panel===p?'selected':''}"`,!!blocked)}</div></div>`;
}
function preview(s,st){
 const url=s.item?.url;
 return `<figure class="rd-preview"><figcaption>${esc(s.active?.name||'Tu negocio')} · vista de ${names[st.net]}</figcaption>
  ${url?`<img src="${esc(url)}" alt="Tu diseño" data-red-image>`:'<p role="status">Cargando tu diseño…</p>'}
  ${st.text?`<p>${esc(st.text)}</p>`:''}</figure>`;
}
function home(s,st){
 const list=chosen(s,st),touched=nets.filter(([p])=>st.status[p]);
 const retry=touched.some(([p])=>statusOf(st.status[p]).kind==='blocked');
 const panel=st.panel&&!unavailable(s,st,st.panel)?st.panel:'';
 return `${touched.length?`<div class="box rd-states" role="status"><strong>Estado</strong>${touched.map(([p,n])=>`<span class="rd-status rd-${statusOf(st.status[p]).kind}">${n}: ${esc(statusOf(st.status[p]).text)}</span>`).join('')}${retry?button('retry','Reintentar las que no se enviaron','',st.busy):''}</div>`:''}
  ${preview(s,st)}
  <h3 class="rd-title">Selecciona las redes para publicar o ver</h3>
  <div class="rd-grid">${nets.map(n=>card(s,st,n)).join('')}</div>
  ${st.msg?`<p class="notice" role="status">${esc(st.msg)}</p>`:''}
  ${panel?`<div class="box stack"><h3>Acción solo para ${names[panel]}</h3>
    <div class="rd-two">${button('edit','Editar')}${button('saved','En Galería ✓','',true)}</div>
    <div class="rd-two">${button('one-now','Publicar ahora')}${button('one-when','Calendario','',panel==='whatsapp')}</div>
    ${button('one-ads','Pautar y publicar','',panel==='whatsapp')}
    ${button('keep','No hacer nada: mantener selección')}
    ${button('close','← Volver a las redes')}</div>`
  :`<div class="box stack"><h3>${list.length?'Seleccionadas ('+list.length+'): '+list.map(p=>names[p]).join(', '):'Selecciona al menos una red para seguir'}</h3>
    ${button('now','Publicar ahora','',!list.length||st.busy)}
    ${button('when','Calendario','',!list.length||st.busy)}
    ${button('ads','Pautar y publicar','',!list.length||st.busy)}</div>`}`;
}
const targetsFor=(s,st)=>st.solo?[st.solo]:chosen(s,st);
function step(s,st){
 const list=targetsFor(s,st),who=list.map(p=>names[p]).join(', '),wa=list.includes('whatsapp');
 const back=button('back','← Volver a las redes');
 if(st.step==='ads')return `${back}<h3>Pauta</h3><div class="box stack"><p><strong>Redes:</strong> ${esc(who)}</p>
  <p class="notice">La pauta todavía no está autorizada: no se cobra ni se activa.</p>
  <label>Monto que planeas (MXN)<input inputmode="decimal" data-red-field="amount" value="${esc(st.amount)}"></label>
  ${button('to-when','Continuar al calendario','class="primary"')}</div>`;
 const text=`<label>Texto de la publicación<textarea data-red-field="text" maxlength="2200">${esc(st.text)}</textarea></label>`;
 const phone=wa?`<label>Número autorizado para WhatsApp (con lada del país)<input inputmode="numeric" data-red-field="recipient" value="${esc(st.recipient)}"></label><small>WhatsApp es un mensaje privado con plantilla aprobada: no lleva el texto.</small>`:'';
 if(st.step==='when'){const calendar=list.filter(p=>p!=='whatsapp');return `${back}<h3>¿Cuándo sale?</h3><div class="box stack">
  <p><strong>Redes:</strong> ${esc(calendar.map(p=>names[p]).join(', ')||'ninguna')}</p>${wa?'<p class="notice">WhatsApp no se programa: queda pendiente.</p>':''}
  <p class="notice">Se guarda en tu calendario. El envío automático sigue apagado.</p>${text}
  <label>Día<input type="date" data-red-field="date" value="${esc(st.date)}"></label><label>Hora (Mérida)<input type="time" data-red-field="time" value="${esc(st.time)}"></label>
  ${button('schedule','Guardar en calendario','class="primary"',!calendar.length||st.busy)}
  ${button('skip','Omitir calendario: publicar ahora','',st.busy)}</div>`}
 return `${back}<h3>${st.mode==='now'?'Publicar ahora':'Programar en calendario'}</h3><div class="box stack"><p><strong>Redes:</strong> ${esc(who)}</p>
  ${st.mode==='now'?text+phone:''}
  ${button('no-ads','Sin pauta','class="primary"',st.busy)}${button('with-ads','Con pauta','',st.busy||wa&&list.length===1)}</div>`;
}
export function redes(s){
 if(!s.item||!s.active)return '<p class="notice">Abre una imagen de tu Galería y toca Publicar.</p>';
 const st=state(s);
 return `<section class="rd stack" aria-label="Elige tus redes">${st.step==='home'?home(s,st):step(s,st)}</section>`;
}
export function immediatePayload(s,st,list){
 const wa=list.length===1&&list[0]==='whatsapp';
 return {mediaId:String(s.item.id),type:'post',text:wa?'':st.text.trim(),targets:list.map(p=>target(s,st,p)),consent:true,
  privacy:wa?'PRIVATE_MESSAGE':'PUBLIC',...(wa?{recipient:st.recipient.trim()}:{})};
}
// Public posts travel together; WhatsApp is a private message and always travels alone.
export const groups=list=>[list.filter(p=>p!=='whatsapp'),list.filter(p=>p==='whatsapp')].filter(g=>g.length);
export async function publish({s,st,list,api,ask,draw}){
 if(st.busy||!list.length)return;
 st.busy=true;st.step='home';st.panel='';st.msg='';
 const mark=(p,row)=>{st.status[p]=row;if(row.status!=='blocked'&&row.status!=='rejected')st.sel[p]=false;else st.sel[p]=true};
 list.forEach(p=>st.status[p]={status:'sending'});draw();
 for(const group of groups(list)){
  let sent=false;
  try{
   const payload=immediatePayload(s,st,group);
   const check=await api('immediate','/check',payload);
   const ready=[];
   for(const p of group){
    const row=check.targets.find(r=>r.target===target(s,st,p));
    if(row?.status==='ready')ready.push([p,row]);else mark(p,{status:'blocked',code:row?.code});
   }
   if(!ready.length)continue;
   const question=payload.privacy==='PRIVATE_MESSAGE'?'¿Enviar el mensaje privado con la plantilla aprobada al número '+payload.recipient+'?'
    :'¿Publicar ahora en '+ready.map(([p])=>names[p]).join(', ')+'? La publicación será pública.';
   if(!ask(question)){ready.forEach(([p])=>{delete st.status[p];st.sel[p]=true});continue}
   draw();sent=true;
   const result=await api('immediate','/send',{...payload,targets:ready.map(([p])=>target(s,st,p)),sendConsent:true,
    confirmedDestinations:Object.fromEntries(ready.filter(([,r])=>r.destinationConfirmation).map(([,r])=>[r.target,r.destinationConfirmation]))});
   for(const [p] of ready)mark(p,result.targets.find(r=>r.target===target(s,st,p))||{status:'uncertain'});
  }catch(e){
   // After a send attempt the outcome is unknown: never offer a blind resend.
   for(const p of group)if(st.status[p]?.status==='sending')mark(p,sent?{status:'uncertain'}:{status:'blocked',code:e.message});
  }
 }
 st.busy=false;st.solo='';draw();
}
export async function schedule({s,st,list,api,draw,uuid=()=>crypto.randomUUID()}){
 const calendar=list.filter(p=>p!=='whatsapp');
 if(st.busy||!calendar.length)return;
 try{
  const [h,m]=String(st.time).split(':').map(Number);
  if(!st.date||!st.time)throw Error('Elige día y hora.');
  const timing=scheduledInstant(st.date,h%12||12,m,h<12?'AM':'PM',zone);
  if(Date.parse(timing.scheduledAt)<=Date.now())throw Error('Elige una fecha futura.');
  const payload={mediaId:String(s.item.id),text:st.text.trim(),targets:calendar.map(p=>target(s,st,p)),type:'post',zone,frequency:'once',...timing};
  const signature=JSON.stringify(payload);
  if(st.attempt?.signature!==signature)st.attempt={signature,id:uuid()};
  st.busy=true;draw();
  const result=await api('schedules','',{...payload,requestId:st.attempt.id});
  if(!result.saved)throw Error('No se confirmó el guardado.');
  calendar.forEach(p=>{st.status[p]={status:'saved'};st.sel[p]=false});
  Object.assign(st,{step:'home',panel:'',solo:'',attempt:null,msg:result.duplicate?'Ya estaba en tu calendario; no se duplicó.':'Guardado en tu calendario.'});
 }catch(e){st.msg=e.message;st.step='home';st.solo=''}
 st.busy=false;draw();
}
export function apply(s,st,act,net){
 const list=chosen(s,st);
 const open=(step,mode,solo='')=>{st.step=step;st.mode=mode;st.solo=solo;st.panel='';st.msg=''};
 if(act==='toggle'){st.sel[net]=!st.sel[net];st.msg=''}
 else if(act==='see'){st.net=net;st.panel='';st.msg=''}
 else if(act==='panel'){st.net=net;st.panel=net;st.msg=''}
 else if(act==='close')st.panel='';
 else if(act==='keep'){const p=st.panel;st.sel[p]=true;st.panel='';st.msg=names[p]+' quedó seleccionada. Cuando termines, usa los botones de abajo.'}
 else if(act==='back')open('home',st.mode);
 else if(act==='now'&&list.length)open('confirm','now');
 else if(act==='when'&&list.length)open('confirm','when');
 else if(act==='ads'&&list.length){st.paid=true;open('ads','when')}
 else if(['one-now','one-when','one-ads'].includes(act)){
  if(locked(statusOf(st.status[st.panel]).kind)){st.msg='Esa red ya está: '+statusOf(st.status[st.panel]).text;st.panel='';return}
  if(act==='one-ads')st.paid=true;
  open(act==='one-ads'?'ads':'confirm',act==='one-now'?'now':'when',st.panel);
 }
 else if(act==='with-ads'){st.paid=true;st.step='ads'}
 else if(act==='to-when')st.step='when';
}
export function bindRedes(root,s,ctx){
 const el=root.querySelector('.rd');if(!el)return;
 const st=state(s),business=s.active,tenant=s.tenant,itemId=String(s.item.id);
 const alive=()=>ctx.sameSession()&&s.redes===st&&s.active?.key===business.key;
 const draw=()=>{if(alive()&&ctx.live())ctx.render()};
 const api=async(kind,suffix='',body)=>{
  const path='/api/comunity/tenants/'+encodeURIComponent(tenant.id)+'/cp16/publication-'+kind+suffix;
  const r=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'x-cp-business':business.key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.ok)throw Error(d.code==='SEND_CONSENT_REQUIRED'?'Falta confirmar el envío.':d.code==='INVALID_SCHEDULE_TIME'?'Elige una fecha futura.':'No se pudo confirmar la operación ('+(d.code||r.status)+').');
  return d;
 };
 if(!st.loaded){
  st.loaded=true;
  // Restore what the server already knows about this piece, so nothing is sent twice.
  void Promise.allSettled([api('immediate'),api('schedules')]).then(([sent,planned])=>{
   const platform=key=>String(key).split(':')[0];
   for(const row of planned.value?.rows||[])if(String(row.mediaId)===itemId&&row.status==='blocked_provider')
    for(const t of row.targets||[])st.status[platform(t)]={status:'saved'};
   for(const row of [...(sent.value?.rows||[])].reverse())if(String(row.mediaId)===itemId)st.status[platform(row.target)]=row;
   if(sent.status==='rejected')st.msg='No se pudo consultar lo ya publicado. Revisa Publicadas antes de enviar.';
   draw();
  });
 }
 if(!s.item.url&&!st.source){
  st.source=true;
  void studioClient(String(tenant.id),String(business.brandId),business.key).source(itemId).then(result=>{
   if(!alive()||String(result.item?.id)!==itemId)return;
   s.item={...s.item,url:result.item.url};draw();
  }).catch(()=>{st.msg='No se pudo cargar tu diseño.';draw()});
 }
 const image=el.querySelector('[data-red-image]');
 if(image){
  const measure=()=>{if(!image.naturalWidth||st.file?.width===image.naturalWidth&&st.file?.height===image.naturalHeight)return;
   st.file={width:image.naturalWidth,height:image.naturalHeight,kind:'image'};draw()};
  image.addEventListener('load',measure);measure();
 }
 for(const input of el.querySelectorAll('[data-red-field]'))input.oninput=()=>{st[input.dataset.redField]=input.value};
 for(const select of el.querySelectorAll('[data-red-account]'))select.onchange=()=>{st.account[select.dataset.redAccount]=select.value};
 el.onclick=e=>{
  const b=e.target.closest('button[data-red]');if(!b||b.disabled)return;
  const act=b.dataset.red,net=b.dataset.net;
  const send=list=>publish({s,st,list,api,ask:question=>confirm(question),draw});
  if(act==='edit')return ctx.go('gallery');
  if(act==='retry')return void send(nets.map(([p])=>p).filter(p=>statusOf(st.status[p]).kind==='blocked'));
  if(act==='schedule')return void schedule({s,st,list:targetsFor(s,st),api,draw});
  if(act==='skip'||act==='no-ads'&&st.mode==='now'){
   const list=targetsFor(s,st);st.paid=false;
   if(list.includes('whatsapp')&&!/^[1-9]\d{6,14}$/.test(st.recipient.trim())){st.step='confirm';st.mode='now';draw();return ctx.notice('Escribe el número autorizado para WhatsApp.')}
   return void send(list);
  }
  if(act==='no-ads'){st.paid=false;st.step='when'}else apply(s,st,act,net);
  ctx.render();
  if(['panel','see','back','now','when','ads','one-now','one-when','one-ads','no-ads','with-ads','to-when'].includes(act))
   (st.panel?root.querySelector('.rd [data-red=close]'):root.querySelector('.rd'))?.scrollIntoView({block:st.panel?'nearest':'start'});
 };
}

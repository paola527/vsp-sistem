import {esc,icon,btn,networks,labels} from './ui.mjs';
import {studioClient,makeSizeCopies} from './flyer.mjs';
import {request} from './session.mjs';

const views = [
  ['post','Publicación','FileText'], ['story','Historia','CircleDashed'], ['reel','Reel','Clapperboard'],
  ['video','Video','Video'], ['schedule','Programadas','CalendarDays'], ['drafts','Borradores','Files'],
  ['published','Publicadas','Send'], ['campaign','Campañas','Megaphone'], ['stats','Estadísticas','ChartColumn']
];
const steps = [
  ['goal','Objetivo','Target'], ['content','Contenido','Image'], ['audience','Público','Users'],
  ['location','Ubicación','MapPin'], ['networks','Plataformas','Share2'], ['budget','Presupuesto','Wallet'],
  ['duration','Duración','CalendarDays'], ['payment','Pago','CreditCard'], ['review','Revisión','ClipboardCheck']
];
const zones = ['America/Merida','America/Mexico_City','America/Cancun','America/Monterrey','America/Tijuana','UTC'];
const goals = ['Más mensajes','Más visitas','Más interacciones','Más clientes potenciales','Mayor reconocimiento','Más ventas'];
const freq = [['once','Una sola vez'],['daily','Diariamente'],['weekly','Semanalmente'],['monthly','Mensualmente']];
const pad = v => String(v).padStart(2,'0');
const money = n => new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN',currencyDisplay:'code'}).format(n);
const option = (v,label,current) => `<option value="${esc(v)}"${String(v)===String(current)?' selected':''}>${esc(label)}</option>`;
const options = (pairs,current) => pairs.map(([v,l])=>option(v,l,current)).join('');
const numbers = (start,count,value) => Array.from({length:count},(_,i)=>option(i+start,pad(i+start),value)).join('');
const media = (s,p) => (s.items||[]).find(it=>String(it.id)===p.mediaId);
const destinations = s => (s.accounts||[]).filter(a=>networks.includes(a.platform)||a.platform==='whatsapp'&&a.validity==='identity_verified');
const destinationKey = a => a.platform+':'+a.accountId;
const label = a => labels[a.platform]+' · '+a.name;
const choice = (field,title,opts) => `<label>${title}<select data-pfield="${field}">${opts}</select></label>`;
const field = (p,k,title,attrs='') => `<label>${title}<input data-pfield="${k}" value="${esc(p[k])}" ${attrs}></label>`;

function parts(d,timeZone) {
  const dt = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const {year,month,day,hour,minute} = Object.fromEntries(dt.formatToParts(d).map(x=>[x.type,x.value]));
  return {date:year+'-'+month+'-'+day, clock:hour+':'+minute};
}
function initialize(s) {
  const today = parts(new Date(),zones[0]).date;
  const p = s.pauta ||= {
    view:'',section:'',mediaId:'',type:'post',text:'',targets:[],date:today,zone:zones[0],
    hour:'9',minute:'0',period:'AM',frequency:'once',rows:[],
    goal:'',audience:'auto',min:'18',max:'65',gender:'Todos',interests:'',
    location:'',radius:'10',places:[],budget:'',days:'1',start:'',account:''
  };
  if (['publish','schedule','campaign','stats'].includes(s.intent)) {
    p.view = s.intent==='publish' ? 'post' : s.intent;
    p.type = s.item?.type==='video'?'video':'post';
    if(s.intent==='publish')p.view=p.type;
    p.section = '';
    p.mediaId = String(s.item?.id??'');
    // Never silently select multiple accounts for a single platform choice.
    const available=destinations(s);
    p.targets=s.intent==='publish'?[]:available.filter(a=>s.studio?.targets?.includes(a.platform) &&
      available.filter(x=>x.platform===a.platform).length===1).map(destinationKey);
    if(s.intent==='publish'){p.immediateConsent=false;p.immediateResult=null;p.immediatePrivacy='';p.youtubeAudience='';p.whatsappRecipient='';p.text='';}
    if(s.campaignTransfer){
      const draft=s.campaignTransfer;
      if(draft.key===s.active?.key&&draft.brand===String(s.active?.brandId)&&draft.tenant===String(s.tenant.id)&&draft.mediaId===p.mediaId){
        p.text=draft.text;p.targets=[];p.type=s.item.type==='video'?'video':'post';
        if(s.intent==='publish')p.view=p.type;
        if(s.intent==='campaign')p.section='content';
        p.campaignCalendar=draft.calendar;
        if(s.intent==='stats')p.campaignResultId=draft.mediaId;
      }
      delete s.campaignTransfer;
    }else p.campaignCalendar='';
    s.intent = null;
  }
  if (!media(s,p)) p.mediaId='';
  p.targets=p.targets.filter(key=>destinations(s).some(a=>destinationKey(a)===key));
  return p;
}
function grid(list,current,kind,disabled=false) {
  return `<div class="grid3 pa-tiles">${list.map(([key,title,glyph])=>
    btn('pa-'+kind+'-'+key,title,glyph,key===current,disabled)).join('')}</div>`;
}
export async function refreshPautaMedia(s,p,api,alive){
  const result=await api.gallery();
  if(!alive())return false;
  if(!Array.isArray(result.items))throw Error('La galería no devolvió una lista válida.');
  const known=new Map((s.items||[]).map(item=>[String(item.id),item]));
  s.items=result.items.map(item=>({...item,...(known.get(String(item.id))?.url?{url:known.get(String(item.id)).url}:{})}));
  if(!media(s,p))p.mediaId='';
  return true;
}
// The real size of the file decides where it fits; the file is never changed to fit a network.
// Returns '' when the platform accepts the file in that mode, otherwise the reason it does not.
export function platformFit(platform,file,mode='post'){
 const {width,height,kind}=file||{};
 if(!width||!height)return '';
 const ratio=width/height,near=r=>Math.abs(ratio/r-1)<=.03,video=kind==='video';
 const vertical=near(9/16),feedVideo=near(4/5)||vertical;
 if(['whatsapp','telegram'].includes(platform))return '';
 if(!video&&['reel','video'].includes(mode))return 'este formato requiere un video';
 if(mode==='story'&&['tiktok','youtube'].includes(platform))return 'no publica Historias desde aquí';
 if(platform==='youtube')return !video?'solo acepta video':vertical||near(16/9)?'':'requiere video 9:16 o 16:9';
 if(platform==='tiktok')return vertical?'':'requiere un archivo 9:16';
 if(platform==='facebook'||platform==='instagram'){
  if(mode==='story')return vertical?'':'las Historias requieren 9:16';
  if(video)return feedVideo||platform==='facebook'&&near(16/9)?'':'requiere video 4:5 o 9:16';
  if(vertical)return 'una imagen 9:16 se publica como Historia, no en el Feed';
  // A Gemini-sized image is slightly under 4:5; the server sends Instagram a 4:5 copy of it.
  const min=.8*.97;
  return ratio>=min&&ratio<=1.91*1.01?'':platform==='instagram'?'exige entre 4:5 y 1.91:1; esta imagen mide '+width+' × '+height:'el Feed admite desde 4:5 hasta 1.91:1';
 }
 return '';
}
export function formatInfo(width,height){
 if(!width||!height)return '';
 const near=ratio=>Math.abs(width/height/ratio-1)<=.03;
 const shape=near(4/5)?'formato 4:5':near(9/16)?'formato 9:16':near(16/9)?'formato 16:9':near(1)?'formato cuadrado':'otro formato';
 return 'Medida real: '+width+' × '+height+' · '+shape;
}
// Every network that takes this file, whether or not this business has connected it.
export function platformSummary(file,mode='post',connected=[]){
 if(!file?.width||!file?.height)return {fits:'',rejects:''};
 const fits=[],rejects=[];
 for(const platform of ['facebook','instagram','tiktok','youtube','telegram','whatsapp']){
  const reason=platformFit(platform,file,mode),name=labels[platform]||platform;
  if(reason)rejects.push(name+' ('+reason+')');
  else fits.push(name+(platform==='instagram'&&file.kind!=='video'&&file.width/file.height<.8*.995?' (con copia 4:5)':'')+(connected.includes(platform)?'':' (sin conectar)'));
 }
 return {fits:'Plataformas para este tamaño: '+(fits.join(', ')||'ninguna en esta modalidad')+'.',
  rejects:rejects.length?'No compatible: '+rejects.join('; ')+'.':''};
}
function content(s,p) {
  const item=media(s,p);
  const preview=item && /^(?:\/api\/comunity\/|data:(?:image\/(?:png|jpeg|webp)|video\/(?:mp4|webm|quicktime));base64,)/.test(item.url);
  return `<div class="pa-piece">${p.galleryState==='loading'?'<p role="status">Recuperando galería…</p>':''}
    ${p.galleryState==='error'?'<p role="status">No se pudo recuperar la galería. Vuelve a intentar.</p>':''}
    ${btn('pa-reload','Actualizar contenido','RefreshCw',false,p.galleryState==='loading')}
    ${p.sourceError?'<small>No se pudo recuperar la vista previa.</small>':''}
    ${preview ? (item.type==='video'
    ? `<video preload="metadata" playsinline controls src="${esc(item.url)}"></video>`
    : `<img src="${esc(item.url)}" alt="">`) : ''}
    ${preview?'<small data-format-info role="status"></small><strong data-fit-platforms role="status"></strong><small data-fit-reasons role="status"></small>':''}
    ${preview&&item.type!=='video'&&item.url.startsWith('data:')?`<button type="button" data-action="pa-sizes" ${p.sizing?'disabled':''}>${p.sizing?'Creando copias…':'Crear copias por medida (sin costo)'}</button>`:''}
    ${choice('mediaId','Contenido de Galería',option('',s.items?.length?'Selecciona una pieza':'Sin piezas guardadas',p.mediaId)+
      (s.items||[]).map(v=>option(v.id,v.name,p.mediaId)).join(''))}</div>`;
}
function targets(s,p) {
  const choices=destinations(s).map(a=>{
    const key=destinationKey(a);
    return `<label><input type="checkbox" data-ptarget="${esc(key)}" ${p.targets.includes(key)?'checked':''}>${esc(label(a))}</label>`;
  });
  return `<div class="pa-targets" role="group" aria-label="Destinos autorizados">${choices.join('')||
    '<span class="muted">No hay destinos verificados para este negocio.</span>'}</div>`;
}
function caption(p) {
  return `<label>Texto de publicación<textarea rows="3" data-pfield="text">${esc(p.text)}</textarea></label>`;
}

// Preserve the Monday-first grid and per-day counts of the existing STAGE calendar.
// Use the selected IANA zone for event labels, UTC only for date arithmetic.
export function calendarRowsForBrand(rows,brandId){
  if(!Array.isArray(rows)||!brandId)throw Error('Calendario no disponible.');
  return rows.filter(row=>String(row.brandId)===String(brandId));
}
function calendar(p) {
  const [year,month] = p.date.split('-').map(Number);
  const first = new Date(Date.UTC(year,month-1,1)), offset = (first.getUTCDay()+6)%7;
  const stamp = (date,opts) => date.toLocaleDateString('es-MX',{...opts,timeZone:'UTC'});
  const days = new Date(Date.UTC(year,month,0)).getUTCDate();
  const today = parts(new Date(),p.zone).date;
  const counts = new Map(), records = [];
  for (const row of [...p.rows,...(p.publicationRows||[]).filter(r=>r.status!=='cancelled')]) {
    if (!row.scheduledAt || !Number.isFinite(Date.parse(row.scheduledAt))) continue;
    const {date,clock}=parts(new Date(row.scheduledAt),p.zone);
    counts.set(date,(counts.get(date)||0)+1);
    if (date===p.date) records.push(`<li><time>${clock}</time> ${esc(row.title)} · ${esc(row.network)}</li>`);
  }
  const cells = Array.from({length:days},(_,i)=>{
    const date = p.date.slice(0,8)+pad(i+1), n=counts.get(date);
    return `<button type="button" data-pday="${date}" aria-pressed="${date===p.date}"${date===today?' aria-current="date"':''}
      class="${date===p.date?'selected':''}">${i+1}${n?`<small>${n}</small>`:''}</button>`;
  });
  return `<div class="box stack pa-calendar">
    <div class="pa-head"><button type="button" data-pmonth="-1" aria-label="Mes anterior">${icon('ChevronLeft',20)}</button>
      <strong aria-live="polite">${stamp(first,{month:'long',year:'numeric'})}</strong>
      <button type="button" data-pmonth="1" aria-label="Mes siguiente">${icon('ChevronRight',20)}</button></div>
    <div class="pa-month">${['L','M','M','J','V','S','D'].map(d=>'<span>'+d+'</span>').join('')}
      ${'<span></span>'.repeat(offset)}${cells.join('')}</div>
    <strong>${stamp(new Date(p.date+'T00:00:00Z'),{weekday:'long',day:'numeric',month:'long'})}</strong>
    ${p.calendarState==='loading'?'<p role="status">Recuperando registros…</p>':''}
    ${p.calendarState==='error'?'<p role="status">No se pudieron recuperar los registros.</p>':''}
    ${btn('pa-calendar-reload','Actualizar calendario','RefreshCw',false,p.calendarState==='loading')}
    ${records.length?`<ul>${records.join('')}</ul>`:''}
    <small>Registros existentes de la marca. No confirman publicaciones en redes.</small>
    </div>`;
}
function timing(p) {
  return `<div class="grid2">
    ${field(p,'date','Fecha de publicación','type="date" required')}
    ${choice('zone','Zona horaria',options(zones.map(z=>[z,z==='America/Merida'?'Mérida, Yucatán · America/Merida':z]),p.zone))}
    </div><div class="pa-time">
    ${choice('hour','Hora',numbers(1,12,p.hour))}
    ${choice('minute','Minutos',numbers(0,60,p.minute))}
    ${choice('period','AM/PM',options([['AM','AM'],['PM','PM']],p.period))}
    </div>${choice('frequency','Frecuencia',options(freq,p.frequency))}`;
}

// VP01–VP12: one dialog, three modes. Provider counters are never inferred.
const previewNetworks={
 facebook:{color:'#1877F2',metrics:{reactions:'Reacciones',comments:'Comentarios',shares:'Compartidos',reach:'Alcance'},actions:'Me gusta · Comentar · Compartir'},
 instagram:{color:'#C13584',metrics:{likes:'Me gusta',comments:'Comentarios',reach:'Alcance',saved:'Guardados'},actions:'Me gusta · Comentar · Compartir · Guardar'},
 tiktok:{color:'#161616',metrics:{views:'Reproducciones',likes:'Me gusta',comments:'Comentarios',shares:'Compartidos'},actions:'Me gusta · Comentar · Compartir'},
 youtube:{color:'#CC0000',metrics:{views:'Visualizaciones',likes:'Me gusta',comments:'Comentarios'},actions:'Me gusta · Comentar · Compartir'},
 telegram:{color:'#229ED9',metrics:{views:'Visualizaciones',reactions:'Reacciones'},actions:'Reacciones · Compartir'},
 whatsapp:{color:'#128C7E',metrics:{sent:'Enviados',delivered:'Entregados',read:'Leídos'},actions:'Mensaje privado'}
};
const previewDestinations=s=>(s.accounts||[]).filter(a=>Object.hasOwn(previewNetworks,a.platform)&&a.validity==='identity_verified');
export function verifiedChannelMembers(result){
 const n=result?.channelMembers;return result?.status==='verified'&&Number.isSafeInteger(n)&&n>=0?n:null;
}
export function verifiedPreviewMetrics(result){
 const metrics={};
 if(result?.status!=='verified'||!result.metrics||typeof result.metrics!=='object')return metrics;
 for(const [k,v] of Object.entries(result.metrics)){
  if((typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)||(typeof v==='string'&&/^\d{1,18}$/.test(v)))metrics[k]=v;
 }
 return metrics;
}
const previewLabel=p=>p==='whatsapp'?'WhatsApp Business':labels[p]||p;
export function verifiedProviderTitle(result){return result?.status==='verified'&&typeof result.title==='string'?result.title:'';}
export function previewSlides(s,p,row=null){
 const source=row||p, allowed=new Map(previewDestinations(s).map(a=>[destinationKey(a),a]));
 return (source.targets||[]).filter(t=>allowed.has(t)).map(target=>{
  const a=allowed.get(target);
  return {target,platform:a.platform,name:a.name,text:source.text||'',type:source.type,
   status:row?(row.status==='cancelled'?'Cancelada':row.status==='blocked_provider'||row.automaticDispatch===false?'Programada · envío automático no habilitado':'Programación registrada · '+(row.status||'sin confirmar')):'Sin enviar · vista previa',
   scheduledAt:row?.scheduledAt||null};
 });
}
export function publishedPreviewSlides(s,rows,id){
 const allowed=new Map(previewDestinations(s).map(a=>[destinationKey(a),a]));
 return (rows||[]).filter(r=>String(r.mediaId)===String(id)&&allowed.has(r.target)).map(r=>{
  const a=allowed.get(r.target);
  return {target:r.target,platform:a.platform,name:a.name,text:'',type:'',externalId:r.externalId,mediaId:String(r.mediaId),createdAt:r.createdAt,
   status:r.target.startsWith('whatsapp:')&&r.status==='submitted'&&r.externalId?'Aceptado por Meta · entrega no confirmada':r.status==='published'&&r.externalId?'Publicación registrada por el proveedor':r.status==='uncertain'||r.status==='sending'?'Pendiente de conciliación':r.code||r.status,
   receipt:a.platform==='whatsapp'&&r.status==='submitted'&&!!r.externalId,
   published:r.status==='published'&&!!r.externalId};
 });
}
function openPreview(el,s,p,item,initialMode,{loadHistory,loadSchedules,loadResults,alive,loadItem,initialRow}){
 const d=document.createElement('dialog');d.setAttribute('aria-label','Vista previa y resultados');
 d.className='vp-dialog';
 let index=0,mode=initialMode,revision=0,closed=false,history=null,schedules=null,selected=initialRow?.id?initialRow:null,currentItem=item,slides=[],results=new Map(),loading=false;
 const usable=()=>!closed&&d.isConnected&&alive();
 const safeMedia=x=>x&&/^(?:\/api\/comunity\/|data:(?:image\/(?:png|jpeg|webp)|video\/(?:mp4|webm|quicktime));base64,)/.test(x.url||'')?x.url:'';
 const key=v=>JSON.stringify([v.target,v.externalId,v.createdAt]);
 const modes=[['now','Publicar ahora'],['scheduled','Programadas'],['published','Publicadas']];
 let loadError=false,inFlight=null;
 let records=[],page=0,pages=1,network='',from='',until='';
 function paginate(){
  const filtered=records.filter(v=>{
   if(network&&network!==v.platform)return false;
   if(!from&&!until)return true;
   const date=new Date(v.scheduledAt||v.createdAt||NaN);
   if(!Number.isFinite(date.getTime()))return false;
   const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
   return (!from||day>=from)&&(!until||day<=until);
  });
  pages=Math.max(1,Math.ceil(filtered.length/6));
  page=Math.max(0,Math.min(page,pages-1));
  slides=filtered.slice(page*6,page*6+6);
  index=0;
 }
 function controls(){
  if(loading||loadError||!records.length)return '';
  return '<div class="vp-modes"><label>Red<select data-vp-filter="network">'+option('','Todas',network)+
   [...new Set(records.map(v=>v.platform))].map(n=>option(n,previewLabel(n),network)).join('')+'</select></label>'+
   (mode==='now'?'':'<label>Desde<input type="date" data-vp-filter="from" value="'+esc(from)+'"></label><label>Hasta<input type="date" data-vp-filter="until" value="'+esc(until)+'"></label><small>Hora local del dispositivo</small>')+
   '<button type="button" data-vp-reset>Limpiar filtros</button></div>'+
   (from&&until&&from>until?'<small role="alert">La fecha inicial supera la final.</small>':'')+
   (pages>1?'<div class="row vp-between"><button type="button" data-vp-page="-1" '+(page?'':'disabled')+'>Página anterior</button><span aria-live="polite">'+(page+1)+' / '+pages+'</span><button type="button" data-vp-page="1" '+(page+1<pages?'':'disabled')+'>Página siguiente</button></div>':'');
 }
 function draw(){
  if(!usable())return;
  const url=safeMedia(currentItem);
  d.innerHTML='<div class="vp-header"><div><strong>COMUNITY VSP®</strong><div>Vista previa y resultados</div></div><button type="button" data-preview-close aria-label="Cerrar">✕</button></div>'+
   '<div class="vp-body"><div role="group" aria-label="Modalidad" class="vp-modes">'+modes.map(([m,l])=>'<button type="button" data-preview-mode="'+m+'" aria-pressed="'+(m===mode)+'" >'+l+'</button>').join('')+'</div>'+
   (mode==='scheduled'&&schedules?.length?'<label>Programación<select data-preview-schedule>'+(p.view==='schedule'&&String(p.mediaId)===String(item.id)?option('','Borrador actual',selected?.id||''):'')+schedules.map(r=>option(r.id,r.title+' · '+r.localTime,selected?.id)).join('')+'</select></label>':'')+
   (loading?'<small role="status">Consultando registros…</small>':loadError?'<small role="alert">No se pudieron consultar los registros. Actualiza para reintentar.</small>':'')+
   controls()+ '<div data-preview-track class="vp-track">'+slides.map(v=>{
    const net=previewNetworks[v.platform];if(!net)return '';
    const result=results.get(key(v)),metrics=verifiedPreviewMetrics(result),providerText=result?.status==='verified'&&typeof result.text==='string';
    const picture=url?(currentItem.type==='video'?'<video controls playsinline preload="none" class="vp-media" src="'+esc(url)+'"></video>':'<img alt="Contenido de galería" class="vp-media" src="'+esc(url)+'">'):'<small>Contenido de galería no disponible.</small>';
    return '<article class="box stack vp-slide"><div class="vp-platform vp-'+v.platform+'"><strong>'+esc(previewLabel(v.platform))+'</strong></div><strong>'+esc(v.name)+'</strong><small>'+esc(v.scheduledAt||v.createdAt||v.type||'Publicación')+'</small>'+((v.published||v.receipt)&&v.externalId?'<small>Identificador del proveedor: '+esc(v.externalId)+'</small>':'')+(verifiedProviderTitle(result)?'<strong>'+esc(verifiedProviderTitle(result))+'</strong>':'')+'<p class="vp-caption">'+esc(providerText?result.text:v.text||'')+'</p>'+(result?.receiptOnly===true?'<small>'+(v.platform==='whatsapp'?'Registro de mensaje privado; contenido original no disponible.':'Registro de envío y canal verificados; contenido original no disponible.')+'</small>':'')+''+picture+'<small>'+esc(net.actions)+'</small><hr><strong>Resultados de la publicación</strong>'+Object.entries(net.metrics).map(([k,l])=>'<div class="row vp-between"><span>'+esc(l)+'</span><strong>'+esc(metrics[k]??'No disponible')+'</strong></div>').join('')+(v.platform==='telegram'?'<div class="row vp-between"><span>Miembros del canal (no de la publicación)</span><strong>'+esc(verifiedChannelMembers(result)??'No disponible')+'</strong></div>':'')+'<small role="status">'+esc(result?.messageStatus||(v.receipt?'Aceptado por Meta · entrega no confirmada':v.status))+'</small><small>'+esc(result?.status==='verified'?'Datos del proveedor · '+result.checkedAt:mode==='published'?'Resultados no disponibles o pendientes de consulta':'Resultados disponibles después de publicar')+'</small><small>Imagen o video: archivo de galería. Apariencia orientativa.</small></article>';
   }).join('')+'</div>'+
   (!slides.length&&!loading?'<p>No hay registros o destinos autorizados para esta modalidad.</p>':'')+
   '<div class="row vp-between"><button type="button" data-preview-prev>‹ Anterior</button><span data-preview-count aria-live="polite">'+(slides.length?index+1:0)+' / '+slides.length+'</span><button type="button" data-preview-next>Siguiente ›</button></div>'+
   '<button type="button" data-preview-refresh>Actualizar resultados</button><small>Sin salir de VSP. No se envía ni modifica ninguna publicación desde esta ventana.</small></div>';
  const track=d.querySelector('[data-preview-track]');
  const sync=()=>{if(!track.isConnected||!track.clientWidth)return;index=Math.max(0,Math.min(slides.length-1,Math.round(track.scrollLeft/(track.clientWidth+10))));d.querySelector('[data-preview-count]').textContent=(slides.length?index+1:0)+' / '+slides.length;void fetchVisibleResult();};
  track.addEventListener('scroll',sync,{passive:true});track.scrollLeft=index*(track.clientWidth+10);
 }
 // Only query the visible confirmed publication. Swipes and button navigation
 // also work beyond the first page; never queue a burst of provider requests.
 async function fetchVisibleResult(){
  if(!usable()||mode!=='published'||loading||inFlight)return;
  const v=slides[index];if(!(v?.published||v?.receipt)||results.has(key(v)))return;
  const rev=revision,token={};inFlight=token;
  let result;
  try{result=await loadResults({mediaId:v.mediaId,target:v.target,externalId:v.externalId})}
  catch{result={status:'unavailable'}}
  if(inFlight!==token)return;
  inFlight=null;
  if(!usable()||rev!==revision)return;
  results.set(key(v),result);draw();void fetchVisibleResult();
 }
 async function refresh(){
  const rev=++revision;loading=true;loadError=false;inFlight=null;results=new Map();index=0;slides=[];draw();
  try{
   if(mode==='published'){
    history=await loadHistory();if(!usable()||rev!==revision)return;
    slides=publishedPreviewSlides(s,history,String(item.id));currentItem=item;
   }else if(mode==='scheduled'){
    schedules=(await loadSchedules()).filter(r=>String(r.mediaId)===String(item.id));
    if(!usable()||rev!==revision)return;
    selected=schedules.find(r=>r.id===selected?.id)||null;
    if(!selected&&String(p.mediaId)===String(item.id)&&p.view==='schedule'){
     let scheduledAt=null;try{scheduledAt=scheduledInstant(p.date,p.hour,p.minute,p.period,p.zone).scheduledAt}catch{}
     slides=previewSlides(s,p).map(v=>({...v,scheduledAt,status:'Borrador de programación · sin guardar'}));
    }else{selected=selected||schedules[0]||null;slides=selected?previewSlides(s,p,selected):[];}currentItem=item;
   }else{currentItem=item;slides=String(p.mediaId)===String(item.id)?previewSlides(s,p):[];}
   if(!usable()||rev!==revision)return;
   records=slides;paginate();loading=false;draw();
   void fetchVisibleResult();
  }catch{if(usable()&&rev===revision){loading=false;loadError=true;draw();}}
 }
 d.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.vpPage||b.hasAttribute('data-vp-reset')){
   if(b.dataset.vpPage)page+=Number(b.dataset.vpPage);
   else{page=0;network=from=until='';}
   paginate();draw();void fetchVisibleResult();return;
  }
  if(b.hasAttribute('data-preview-close'))d.close();
  else if(b.dataset.previewMode){page=0;network=from=until='';mode=b.dataset.previewMode;void refresh();}
  else if(b.hasAttribute('data-preview-refresh'))void refresh();
  else if(b.hasAttribute('data-preview-prev')||b.hasAttribute('data-preview-next')){
   const track=d.querySelector('[data-preview-track]');if(!slides.length)return;
   index=Math.max(0,Math.min(slides.length-1,index+(b.hasAttribute('data-preview-next')?1:-1)));track.scrollTo({left:index*(track.clientWidth+10),behavior:'smooth'});void fetchVisibleResult();
  }
 });
 d.addEventListener('change',e=>{
  const field=e.target.dataset.vpFilter;
  if(field){
   if(field==='network')network=e.target.value;
   if(field==='from')from=e.target.value;
   if(field==='until')until=e.target.value;
   page=0;paginate();draw();void fetchVisibleResult();return;
  }
  if(e.target.matches('[data-preview-schedule]')){page=0;network=from=until='';selected=schedules?.find(r=>r.id===e.target.value)||null;void refresh();}});
 d.addEventListener('close',()=>{closed=true;revision++;d.remove()},{once:true});
 if(el.querySelector('dialog[data-vsp-preview]'))return;d.dataset.vspPreview='true';el.append(d);d.showModal();void refresh();
}

function composer(s,p) {
  const schedule = p.view==='schedule';
  const incompatible = ['video','reel'].includes(p.type) && media(s,p)?.type==='image';
  return `${schedule?calendar(p):''}<div class="box stack">
    ${content(s,p)}
    ${schedule?choice('type','Tipo de publicación',options(views.slice(0,4),p.type)):''}
    ${incompatible?'<p class="notice">Este formato requiere un video.</p>':''}
    ${targets(s,p)}${caption(p)}${schedule?timing(p):''}
    <button type="button" data-action="pa-preview">Vista previa</button>
    ${schedule?`<button class="primary" type="button" data-action="pa-save-schedule" ${s.active?.brandId&&!p.saving?'':'disabled'}>${p.editId?'Actualizar programación':'Guardar programación'}</button><span class="muted">Guarda la programación en el calendario. El envío automático aún no está autorizado.</span>`+scheduleRecords(p):immediateControls(s,p)}</div>`;
}
function immediateControls(s,p){
  const rows=p.immediateResult?.targets||[];
  return `<label><input type="checkbox" data-immediate-consent ${p.immediateConsent?'checked':''}> Confirmo el contenido y los destinos seleccionados para revisar sus permisos.</label>
    ${choice('immediatePrivacy','Privacidad',options([['','Selecciona privacidad'],['PUBLIC','Pública'],['SELF_ONLY','Solo yo (TikTok Sandbox)'],['PRIVATE_MESSAGE','Mensaje privado (WhatsApp)']],p.immediatePrivacy||''))}
    ${p.targets.some(t=>t.startsWith('whatsapp:'))?field(p,'whatsappRecipient','Número autorizado (código de país, solo dígitos)','inputmode="numeric" autocomplete="off" maxlength="15"')+'<p class="muted">WhatsApp: selecciona únicamente este destino. Se utiliza una plantilla aprobada con imagen o video; deja vacío el texto de publicación. Se requiere consentimiento vigente del destinatario.</p>':''}
    ${p.targets.some(t=>t.startsWith('youtube:'))?choice('youtubeAudience','¿El video está creado para niños?',options([['','Selecciona público'],['yes','Sí'],['no','No']],p.youtubeAudience||'')):''}
    <button type="button" data-action="pa-check-immediate" ${s.active?.brandId&&!p.immediateChecking?'':'disabled'}>Revisar publicación inmediata</button>
    ${rows.some(r=>r.target.startsWith('facebook:')&&['META_REAUTHORIZE','PAGE_TOKEN_EXPIRED','TOKEN_EXPIRED_OR_REVOKED','META_PERMISSION_DENIED'].includes(r.code))?`<button type="button" data-action="pa-meta-permission" ${p.immediateChecking?'disabled':''}>Autorizar publicación en Facebook</button>`:''}
    ${p.targets.filter(t=>t.startsWith('instagram:')).map(t=>`<button type="button" data-action="pa-meta-permission-ig" data-account="${esc(t.slice(10))}" ${p.immediateChecking?'disabled':''}>Autorizar publicación en Instagram</button>`).join('')}
    <button class="primary" type="button" data-action="pa-send-immediate" ${p.immediateResult?.dispatchEnabled&&!p.immediateChecking?'':'disabled'}>Publicar ahora</button>
    <p class="muted" role="status">${p.immediateChecking?'Verificando contenido y destinos…':p.immediateResult?.dispatchEnabled?'Permiso comprobado. Confirma para enviar a las redes habilitadas.':'Consulta los permisos antes de enviar. Los destinos requieren autorización y formato compatible.'}</p>
    ${rows.length?`<ul>${rows.map(r=>`<li>${esc(r.target)}${r.destination?' · '+esc(r.destination):''} · ${esc(r.externalId?(r.status==='submitted'?'Aceptado por Meta · entrega no confirmada · ':'Publicado · ')+r.externalId:({META_REAUTHORIZE:'Falta autorización de publicación en Facebook.',INSTAGRAM_REAUTHORIZE:'Falta autorización de publicación en Instagram.',INSTAGRAM_MEDIA_NOT_VERIFIED:'La imagen necesita una URL HTTPS compatible con Instagram.',INSTAGRAM_POSTING_DISABLED:'El envío a Instagram aún no está habilitado.'}[r.code]||r.code||r.status))}</li>`).join('')}</ul>`:''}`;
}
function scheduleRecords(p){
 const rows=p.publicationRows||[];
 return '<div class="stack"><h3>Programaciones guardadas</h3>'+ (p.publicationState==='error'?'<small>No se pudieron consultar las programaciones.</small>':p.publicationState==='loading'?'<small>Recuperando programaciones…</small>':'')+
 rows.map(r=>'<div class="box stack"><strong>'+esc(r.title)+'</strong><small>'+esc(r.localTime.replace('T',' ')+' · '+r.zone+' · '+(r.status==='cancelled'?'Cancelada':'Envío bloqueado'))+'</small><button type="button" data-preview-row="'+esc(r.id)+'">Vista previa</button>'+
 (r.status==='blocked_provider'?'<div class="row"><button type="button" data-pedit="'+esc(r.id)+'">Editar</button><button type="button" data-pcancel="'+esc(r.id)+'">Cancelar</button></div>':'')+'</div>').join('')+'</div>';
}
export function scheduledInstant(date,hour,minute,period,zone){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(+hour)||+hour<1||+hour>12||!Number.isInteger(+minute)||+minute<0||+minute>59||!['AM','PM'].includes(period)||!zones.includes(zone))throw Error('Revisa la fecha y hora.');
 const clock=pad(+hour%12+(period==='PM'?12:0))+':'+pad(+minute),localTime=date+'T'+clock,nominal=Date.parse(localTime+'Z');
 if(!Number.isFinite(nominal))throw Error('Fecha no válida.');
 const offsets=new Set();
 for(const shift of [-86400000,0,86400000]){
  const sample=nominal+shift,z=parts(new Date(sample),zone);
  offsets.add(Date.parse(z.date+'T'+z.clock+'Z')-sample);
 }
 const matches=[...offsets].map(offset=>new Date(nominal-offset)).filter(d=>{const z=parts(d,zone);return z.date+'T'+z.clock===localTime});
 if(matches.length!==1)throw Error('Hora local inexistente o ambigua. Elige otra hora.');
 return {scheduledAt:matches[0].toISOString(),localTime};
}
function estimate(p) {
  return +p.budget>0 && Number.isInteger(+p.days) && +p.days>0 ? money(+p.budget * +p.days) : '—';
}
function review(s,p) {
  const rows = [
    ['Objetivo',p.goal],['Contenido',media(s,p)?.name],['Texto',p.text],
    ['Público',p.audience==='auto'?'Automático Advantage+':`${p.min}–${p.max} años · ${p.gender} · ${p.interests}`],
    ['Ubicación',p.places.map(({name,radius})=>name+' ('+radius+' km)').join(', ')],
    ['Plataformas',destinations(s).filter(a=>p.targets.includes(destinationKey(a))).map(label).join(', ')],
    ['Presupuesto diario',+p.budget>0?money(+p.budget):''],['Inicio',p.start],['Días',p.days],
    ['Total estimado',estimate(p)],['Cuenta publicitaria',p.account]
  ];
  return `<dl class="pa-review">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v||'Pendiente')}</dd>`).join('')}</dl>
    <p class="notice">Revisión de borrador. No se harán cargos ni se activará la campaña.</p>`;
}
function campaignSection(s,p) {
  switch (p.section) {
    case 'goal': return choice('goal','Objetivo de Meta',option('','Selecciona un objetivo',p.goal)+options(goals.map(g=>[g,g]),p.goal));
    case 'content': return caption(p);
    case 'audience': return choice('audience','Público',options([['auto','Automático Advantage+'],['manual','Personalizado']],p.audience))+
      (p.audience==='manual'?`<div class="grid2">${field(p,'min','Edad mínima','type="number" min="18" max="100"')}
        ${field(p,'max','Edad máxima','type="number" min="18" max="100"')}</div>
        ${choice('gender','Género',options(['Todos','Mujeres','Hombres'].map(g=>[g,g]),p.gender))}
        ${field(p,'interests','Intereses')}`:'');
    case 'location': return `<div class="grid2">
        ${field(p,'location','Ubicación','type="search" placeholder="Ciudad o región"')}
        ${field(p,'radius','Radio (km)','type="number" min="1" step="1"')}</div>
      ${btn('pa-add','Agregar ubicación','MapPin')}
      ${p.places.map(({name,radius},i)=>`<div class="row">${esc(name)} · ${esc(radius)} km
        <button type="button" data-premove="${i}" aria-label="Quitar ${esc(name)}">${icon('X',18)}</button></div>`).join('')}
      <span class="muted">Las ubicaciones deben verificarse con el proveedor.</span>`;
    case 'networks': return targets(s,p);
    case 'budget': return `${field(p,'budget','Presupuesto diario (MXN)','type="number" min="1" step="0.01"')}
      <output data-ptotal>${estimate(p)}</output><span class="muted">Total estimado para ${esc(p.days)} días. El alcance depende del proveedor.</span>`;
    case 'duration': return `<div class="grid2">${field(p,'start','Fecha de inicio','type="date"')}
      ${field(p,'days','Duración en días','type="number" min="1" step="1"')}</div>
      <output data-ptotal>${estimate(p)}</output>`;
    case 'payment': return `${field(p,'account','ID de cuenta publicitaria','autocomplete="off"')}
      <span class="muted">El pago se gestiona con el proveedor. No ingreses datos bancarios.</span>`;
    case 'review': return review(s,p);
    default: return '';
  }
}
function campaign(s,p) {
  const ready = !!media(s,p);
  return `${content(s,p)}${ready?'':'<p class="muted">Selecciona contenido para configurar la campaña.</p>'}
    ${grid(steps,p.section,'step',!ready)}
    ${ready && p.section ? `<div class="box stack">${campaignSection(s,p)}</div>` : ''}`;
}
// Local status is not evidence of delivery at a provider.
export function recordedPieces(items,status){
  return (Array.isArray(items)?items:[]).filter(item=>item?.status===status);
}
function records(s,p){
  const draft=p.view==='drafts';
  const list=recordedPieces(s.items,draft?'draft':'published');
  return `<section class="box stack"><h3>${draft?'Borradores guardados':'Registros de publicación'}</h3>
    ${btn('pa-reload','Actualizar contenido','RefreshCw',false,p.galleryState==='loading')}
    ${p.galleryState==='loading'?'<p role="status">Recuperando registros…</p>':
      p.galleryState==='error'?'<p role="status">No fue posible consultar los registros. Vuelve a intentar.</p>':
      p.galleryState==='ready'?(list.length?`<ul>${list.map(item=>`<li>${esc(item.name)} · ${item.type==='video'?'Video':'Imagen'}</li>`).join('')}</ul>`:'<p>No hay registros de este tipo en la galería del negocio.</p>'):'<p role="status">Consulta pendiente.</p>'}
    <small>${draft?'Solo piezas guardadas con estado de borrador.':'Estado registrado localmente. La entrega al proveedor no está verificada en esta vista.'}</small>
    ${draft?'':`<h3>Confirmaciones de redes</h3><p role="status">${p.immediateHistoryState==='error'?'No se pudo consultar la evidencia.':p.immediateHistoryState==='ready'?'Resultados del envío inmediato.':'Consultando evidencia…'}</p><ul>${(p.immediateHistory||[]).map(r=>`<li>${esc(r.title)} · ${esc(r.target)} · ${esc(r.target.startsWith('whatsapp:')&&r.status==='submitted'&&r.externalId?'Aceptado por Meta · entrega no confirmada':r.status==='published'&&r.externalId?'Publicado · '+r.externalId:r.status==='sending'||r.status==='uncertain'?'Pendiente de conciliación; no reenviar':r.code||r.status)} <button type="button" data-preview-published="${esc(r.mediaId)}">Vista previa y resultados</button></li>`).join('')}</ul>`}</section>`;
}
export function pautar(s) {
  const p = initialize(s);
  let body='';
  if (views.slice(0,5).some(([name])=>name===p.view)) body = composer(s,p);
  else if (p.view==='campaign') body = campaign(s,p);
  else if (['drafts','published'].includes(p.view)) body=records(s,p);
  else if (p.view==='stats'){
    const seen=new Set();
    const pieces=(p.immediateHistory||[]).filter(row=>{
      const id=String(row.mediaId||'');
      if(!id||(p.campaignResultId&&p.campaignResultId!==id)||seen.has(id)||!publishedPreviewSlides(s,[row],id).some(v=>v.published||v.receipt))return false;
      seen.add(id);return true;
    });
    body=`<section class="box stack"><h3>Resultados e interacciones</h3>
      ${p.campaignResultId?'<button type="button" data-action="pa-all-results">Ver todas las piezas del negocio</button>':''}
      ${btn('pa-reload','Actualizar resultados','RefreshCw',false,p.immediateHistoryState==='loading')}
      ${p.immediateHistoryState==='loading'?'<p role="status">Consultando publicaciones…</p>':
        p.immediateHistoryState==='error'?'<p role="alert">No se pudieron consultar las publicaciones.</p>':
        pieces.length?pieces.map(row=>`<button type="button" data-preview-published="${esc(row.mediaId)}">Ver resultados · ${esc(row.title||'Publicación')}</button>`).join(''):
        '<p class="muted">No hay métricas del proveedor verificadas para este negocio.</p>'}</section>`;
  }
  return `<section class="pa stack" aria-label="Pautar">${p.view==='schedule'&&p.campaignCalendar?'<details open><summary>Calendario de campaña</summary><p>'+esc(p.campaignCalendar)+'</p></details>':''}${grid(views,p.view,'view')}${body}</section>`;
}
// Offer only the destinations that accept this file; a hidden one can never stay selected.
function fitTargets(el,p,file,connected){
 for(const box of el.querySelectorAll('[data-ptarget]')){
  const reason=platformFit(box.dataset.ptarget.split(':')[0],file,p.type);
  const row=box.closest('label');row.hidden=!!reason;row.style.display=reason?'none':'';
  if(!reason)continue;
  box.checked=false;
  if(p.targets.includes(box.dataset.ptarget)){
   p.targets=p.targets.filter(key=>key!==box.dataset.ptarget);p.immediateResult=null;p.immediateSignature=null;
   const send=el.querySelector('[data-action="pa-send-immediate"]');if(send)send.disabled=true;
  }
 }
 const summary=platformSummary(file,p.type,connected);
 const list=el.querySelector('[data-fit-platforms]'),note=el.querySelector('[data-fit-reasons]');
 if(list)list.textContent=summary.fits;
 if(note)note.textContent=summary.rejects;
}
export function bindPautar(root,s,ctx) {
  const el = root.querySelector('.pa');
  const info=el?.querySelector?.('[data-format-info]'),shown=info&&el.querySelector('.pa-piece :is(img,video)');
  if(shown){
   const video=shown.tagName==='VIDEO';
   const measure=()=>{
    const file={width:video?shown.videoWidth:shown.naturalWidth,height:video?shown.videoHeight:shown.naturalHeight,kind:video?'video':'image'};
    info.textContent=formatInfo(file.width,file.height);
    fitTargets(el,s.pauta,file,destinations(s).map(a=>a.platform));
   };
   shown.addEventListener(video?'loadedmetadata':'load',measure);measure();
  }
  if (!el) return;
  const p = s.pauta;
  const business=s.active, tenant=s.tenant;
  let saveSchedule, cancelSchedule, checkImmediate, sendImmediate, authorizePublication, preview, makeCopies;
  if(business?.brandId&&tenant?.id){
    const api=studioClient(String(tenant.id),String(business.brandId),business.key);
    const alive=()=>ctx.sameSession()&&s.pauta===p&&s.active?.key===business.key&&String(s.active?.brandId)===String(business.brandId);
    const redraw=()=>{if(alive()&&ctx.live())ctx.render()};
    makeCopies=async()=>{
     const item=media(s,p);if(!item?.url||p.sizing)return;
     p.sizing=true;redraw();
     try{await makeSizeCopies(api,item.url,item.name);if(alive()){p.galleryState=null;ctx.notice('Copias por medida guardadas en Galería.')}}
     catch(e){if(alive())ctx.notice(e.message)}
     finally{p.sizing=false;redraw()}
    };
    preview=async(row=null,mode=null)=>{
      const id=String((row||p).mediaId||'');
      if(!id)return ctx.notice('Selecciona contenido de la galería.');
      try{
        const result=await api.source(id);
        if(!alive()||!ctx.live()||!el.isConnected)return;
        if(String(result.item?.id)!==id)throw Error('Contenido no disponible.');
        openPreview(el,s,p,result.item,mode||(row||p.view==='schedule'?'scheduled':'now'),{alive:()=>alive()&&ctx.live(),initialRow:row,
          loadHistory:async()=>(await immediateApi()).rows||[],loadSchedules:async()=>(await scheduleApi()).rows||[],
          loadResults:body=>immediateApi('/results',body)});
      }catch(e){if(alive())ctx.notice('No se pudo recuperar la vista previa.');}
    };
    const scheduleApi=async(suffix='',body)=>{
      const path='/api/comunity/tenants/'+encodeURIComponent(tenant.id)+'/cp16/publication-schedules'+suffix;
      const r=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'x-cp-business':business.key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(45000)});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.ok)throw Error(d.code==='INVALID_SCHEDULE_TIME'?'Elige una fecha futura y válida.':d.code==='CHANNEL_REQUIRED'?'El destino ya no está autorizado.':d.code==='MEDIA_FORMAT_INVALID'?'El formato no es compatible.':d.code==='SCHEDULE_DUPLICATE'?'Ya existe una programación idéntica.':'No se confirmó la programación. Vuelve a intentar.');
      return d;
    };
    const payloadImmediate=()=>({mediaId:p.mediaId,type:p.type,text:p.text.trim(),targets:[...p.targets],consent:p.immediateConsent===true,privacy:p.immediatePrivacy||'',...(p.targets.some(t=>t.startsWith('whatsapp:'))?{recipient:p.whatsappRecipient||''}:{}),...(p.targets.some(t=>t.startsWith('youtube:'))?{youtubeAudience:p.youtubeAudience||''}:{})});
    const immediateApi=async(suffix='',body)=>{
      const path='/api/comunity/tenants/'+encodeURIComponent(tenant.id)+'/cp16/publication-immediate'+suffix;
      const r=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{'x-cp-business':business.key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});
      const result=await r.json().catch(()=>({}));
      if(!r.ok||!result.ok)throw Error('No se pudo confirmar la operación. Consulta Publicadas antes de reintentar.');
      return result;
    };
    authorizePublication=async(platform='facebook',accountId)=>{
      if(p.immediateChecking||!confirm('¿Solicitar permiso para publicar en '+(platform==='instagram'?'la cuenta de Instagram':'la página de Facebook')+' de este negocio? No se publicará contenido todavía.'))return;
      p.immediateChecking=true;redraw();
      try{
        const path='/api/comunity/tenants/'+encodeURIComponent(tenant.id)+'/cp16/publication-meta-consent';
        const r=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','x-cp-business':business.key},body:JSON.stringify({consent:true,platform,...(platform==='instagram'?{accountId}:{})}),signal:AbortSignal.timeout(15000)});
        const d=await r.json();
        if(!r.ok||!d.ok)throw Error('No fue posible iniciar la autorización de Meta.');
        const url=new URL(d.authUrl);
        if(url.protocol!=='https:'||url.hostname!=='www.facebook.com'||!/^\/v\d+\.\d+\/dialog\/oauth$/.test(url.pathname)||url.username||url.password||url.port)throw Error('Autorización no válida.');
        if(alive()){sessionStorage.setItem('cp16-return',String(tenant.id));location.assign(url.href);}
      }catch(e){if(alive())ctx.notice(e.message);}
      finally{if(alive()){p.immediateChecking=false;redraw();}}
    };
    const refreshImmediate=async()=>{
      p.immediateHistoryState='loading';
      try{const d=await immediateApi();if(alive()){p.immediateHistory=d.rows;p.immediateHistoryState='ready';}}
      catch{if(alive())p.immediateHistoryState='error';}finally{redraw();}
    };
    if(['published','stats'].includes(p.view)&&!p.immediateHistoryState)void refreshImmediate();
    sendImmediate=async()=>{
      if(p.immediateChecking||!p.immediateConsent||!p.immediateResult?.dispatchEnabled)return;
      const payload=payloadImmediate();
      if(p.immediateSignature!==JSON.stringify(payload))return ctx.notice('Revisa nuevamente la publicación.');
      if(!confirm(payload.privacy==='PRIVATE_MESSAGE'?'¿Enviar el mensaje privado con la plantilla aprobada al número autorizado seleccionado?':'¿Publicar ahora en los destinos autorizados? La publicación será pública.'))return;
      p.immediateChecking=true;redraw();
      try{const result=await immediateApi('/send',{...payload,sendConsent:true,confirmedDestinations:Object.fromEntries((p.immediateResult?.targets||[]).filter(r=>r.destinationConfirmation).map(r=>[r.target,r.destinationConfirmation]))});
       if(alive()){p.immediateResult=result;p.immediateHistoryState=null;ctx.notice(result.published?'Publicación confirmada.':'Consulta el resultado individual de cada destino.');}}
      catch(e){if(alive()){p.immediateResult=null;ctx.notice(e.message);}}
      finally{if(alive()){p.immediateChecking=false;redraw();}}
    };
    checkImmediate=async()=>{
      if(p.immediateChecking)return;
      try{
        if(!media(s,p)||!p.targets.length||p.immediateConsent!==true)throw Error('Selecciona contenido, redes y confirma la revisión.');
        if(p.targets.some(t=>t.startsWith('tiktok:'))&&p.immediatePrivacy!=='SELF_ONLY')throw Error('Selecciona la privacidad de prueba de TikTok.');
        const payload=payloadImmediate();
        p.immediateChecking=true;p.immediateResult=null;redraw();
        const result=await immediateApi('/check',payload);
        if(!Array.isArray(result.targets))throw Error('No se pudo verificar la publicación.');
        if(alive()&&JSON.stringify(payloadImmediate())===JSON.stringify(payload)){p.immediateResult=result;p.immediateSignature=JSON.stringify(payload);}
      }catch(e){if(alive())ctx.notice(e.message);}
      finally{if(alive()){p.immediateChecking=false;redraw();}}
    };
    const refreshSchedules=async()=>{
      p.publicationState='loading';
      try{const d=await scheduleApi();if(alive()){p.publicationRows=d.rows;p.publicationState='ready';}}
      catch{if(alive())p.publicationState='error';}finally{redraw();}
    };
    if(p.view==='schedule'&&!p.publicationState)void refreshSchedules();
    saveSchedule=async()=>{
      if(p.saving)return;
      try{
        if(!media(s,p)||!p.targets.length)throw Error('Selecciona contenido y al menos una cuenta.');
        const timing=scheduledInstant(p.date,p.hour,p.minute,p.period,p.zone);
        if(Date.parse(timing.scheduledAt)<=Date.now())throw Error('Elige una fecha futura.');
        const payload={mediaId:p.mediaId,text:p.text.trim(),targets:[...p.targets],type:p.type,zone:p.zone,frequency:p.frequency,...timing,...(p.editId?{id:p.editId,version:p.editVersion}:{})};
        const signature=JSON.stringify(payload);
        if(p.scheduleAttempt?.signature!==signature)p.scheduleAttempt={signature,id:crypto.randomUUID()};
        p.saving=true;redraw();
        const result=await scheduleApi('',{...payload,requestId:p.scheduleAttempt.id});
        if(!alive())return;
        if(!result.saved||result.automaticDispatch!==false)throw Error('Guardado no confirmado.');
        p.scheduleAttempt=null;p.editId=null;p.editVersion=null;
        ctx.notice(result.duplicate?'Esta programación ya existe. No se creó otra.':'Programación guardada. El envío automático sigue bloqueado.');
        await refreshSchedules();
      }catch(e){if(alive())ctx.notice(e.message);}
      finally{if(alive()){p.saving=false;redraw();}}
    };
    cancelSchedule=async row=>{
      if(p.saving||!confirm('¿Cancelar esta programación?'))return;
      p.saving=true;redraw();
      try{await scheduleApi('/'+encodeURIComponent(row.id)+'/cancel',{version:row.version});if(alive()){if(p.editId===row.id){p.editId=null;p.editVersion=null;}await refreshSchedules();}}
      catch(e){if(alive())ctx.notice(e.message);}finally{if(alive()){p.saving=false;redraw();}}
    };
    if(!p.galleryState){
      p.galleryState='loading';
      void refreshPautaMedia(s,p,api,alive).then(ok=>{if(ok)p.galleryState='ready';}).catch(()=>{if(alive())p.galleryState='error';}).finally(redraw);
    }
    if(p.view==='schedule'&&!p.calendarState){
      p.calendarState='loading';
      void request('tenants/'+encodeURIComponent(tenant.id)+'/calendar').then(result=>{
        if(!alive())return;
        p.rows=calendarRowsForBrand(result.rows,business.brandId);p.calendarState='ready';
      }).catch(()=>{if(alive()){p.rows=[];p.calendarState='error'}}).finally(redraw);
    }
    const selected=media(s,p);
    if(selected&&!selected.url&&p.sourceId!==String(selected.id)){
      const id=String(selected.id);p.sourceId=id;p.sourceError=false;
      void api.source(id).then(result=>{
        if(!alive()||p.mediaId!==id)return;
        if(String(result.item?.id)!==id||typeof result.item?.url!=='string')throw Error('Vista previa no disponible.');
        s.items=s.items.map(item=>String(item.id)===id?{...item,url:result.item.url}:item);
      }).catch(()=>{if(alive()&&p.mediaId===id)p.sourceError=true;}).finally(redraw);
    }
  }
  const consent=el.querySelector('[data-immediate-consent]');
  const invalidateImmediate=()=>{p.immediateResult=null;p.immediateSignature=null;const send=el.querySelector('[data-action="pa-send-immediate"]');if(send)send.disabled=true;};
  if(consent)consent.onchange=()=>{p.immediateConsent=consent.checked;invalidateImmediate();ctx.render();};
  for (const input of el.querySelectorAll('[data-pfield]')) {
    const key=input.dataset.pfield;
    input.oninput=()=>{
      if (key!=='date') p[key]=input.value;
      if(p.view!=='schedule'&&['text','mediaId','immediatePrivacy','youtubeAudience','whatsappRecipient'].includes(key)){p.immediateConsent=false;invalidateImmediate();if(consent)consent.checked=false;}
      if (key==='budget'||key==='days') el.querySelector('[data-ptotal]').textContent=estimate(p);
    };
    input.onchange=()=>{
      if (key==='date' && !/^\d{4}-\d{2}-\d{2}$/.test(input.value)) { input.value=p.date; return; }
      p[key]=input.value;
      if(key==='mediaId'){p.sourceId=null;p.sourceError=false;}
      if (['date','zone','mediaId','type','audience'].includes(key)) ctx.render();
    };
  }
  for (const box of el.querySelectorAll('[data-ptarget]')) {
    box.onchange=()=>{ p.targets=[...el.querySelectorAll('[data-ptarget]:checked')].map(b=>b.dataset.ptarget);
      if(p.view!=='schedule'&&p.view!=='campaign'){p.immediateConsent=false;p.immediateResult=null;ctx.render();}
    };
  }
  el.onclick=e=>{
    const button=e.target.closest('button');
    if (!button || button.disabled) return;
    const {action='',pmonth,pday,premove,pedit,pcancel} = button.dataset;
    if(action==='pa-preview'){void preview?.();return;}
    if(button.dataset.previewPublished){void preview?.({mediaId:button.dataset.previewPublished},'published');return;}
    if(button.dataset.previewRow){const row=p.publicationRows?.find(r=>r.id===button.dataset.previewRow);if(row)void preview?.(row);return;}
    if(action==='pa-meta-permission'){void authorizePublication?.();return;}
    if(action==='pa-meta-permission-ig'){void authorizePublication?.('instagram',button.dataset.account);return;}
    if(action==='pa-sizes'){void makeCopies?.();return;}
    if(action==='pa-send-immediate'){void sendImmediate?.();return;}
    if(action==='pa-check-immediate'){void checkImmediate?.();return;}
    if(action==='pa-save-schedule'){void saveSchedule?.();return;}
    if(pcancel){const row=p.publicationRows?.find(r=>r.id===pcancel);if(row)void cancelSchedule?.(row);return;}
    if(pedit){const row=p.publicationRows?.find(r=>r.id===pedit);if(!row||p.saving)return;const [date,clock]=row.localTime.split('T'),[h,m]=clock.split(':').map(Number);Object.assign(p,{editId:row.id,editVersion:row.version,date,hour:String(h%12||12),minute:String(m),period:h>=12?'PM':'AM',mediaId:row.mediaId,text:row.text,targets:row.targets,type:row.type,zone:row.zone,frequency:row.frequency});ctx.render();return;}

    if (action.startsWith('pa-view-')) {
      p.view=action.slice(8);p.immediateConsent=false;p.immediateResult=null;
      if (views.slice(0,4).some(([name])=>name===p.view)) p.type=p.view;
    } else if(action==='pa-all-results'){p.campaignResultId=null;}
    else if(action==='pa-reload'){p.galleryState=null;p.sourceId=null;p.sourceError=false;p.immediateHistoryState=null;}
    else if(action==='pa-calendar-reload'){p.calendarState=null;p.rows=[];p.publicationState=null;}
    else if (action.startsWith('pa-step-')) p.section=action.slice(8);
    else if (pmonth) {
      const [year,month]=p.date.split('-').map(Number);
      p.date=new Date(Date.UTC(year,month-1+Number(pmonth),1)).toISOString().slice(0,10);
    } else if (pday) p.date=pday;
    else if (premove!=null) p.places.splice(Number(premove),1);
    else if (action==='pa-add') {
      const name=p.location.trim(), radius=Number(p.radius);
      if (!name || !Number.isSafeInteger(radius) || radius<1) return ctx.notice('Escribe una ubicación y un radio válido.');
      const place=p.places.find(v=>v.name.toLowerCase()===name.toLowerCase());
      if (place) place.radius=radius;
      else p.places.push({name,radius});
      p.location='';
    } else return;
    ctx.render();
  };
}

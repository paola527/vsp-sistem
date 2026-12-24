import {singleBrand,flyerPresets,visualStyles,splitStyledIdea,styledIdea} from './design.mjs';
import {request} from './session.mjs';
import {studioClient,balance,confirmRevision,pollVideo,formatFor,toolsRow,kitFields,bindDesign,shareImage,stopVoice,makeSizeCopies} from './flyer.mjs';
import { esc, icon, networks, logo, labels } from './ui.mjs';

const formats = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime';
const normalize = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function action(id, label, glyph, {disabled=false, selected=false, primary=false, compact=false}={}) {
  return `<button type="button" data-studio="${id}" class="est-act ${primary?'primary':''} ${selected?'selected':''}"
    ${disabled?'disabled':''} aria-label="${esc(label)}" ${compact?`title="${esc(label)}"`:''}>
    ${icon(glyph,compact?24:21)}${compact?'':`<span>${esc(label)}</span>`}</button>`;
}

function platforms(s, key) {
  const choices = s.studio[key]||[];
  return `<div class="est-net" role="group" aria-label="Plataformas">${networks.map(p=>{
    const blocked = key==='targets' && !s.accounts.some(a=>a.platform===p);
    return `<label title="${labels[p]}${blocked?' · Sin conexión verificada':''}">
      ${logo(p,24)}<input type="checkbox" aria-label="${labels[p]}" data-channel="${key}" value="${p}"
        ${!blocked&&choices.includes(p)?'checked':''} ${blocked?'disabled':''}></label>`;
  }).join('')}</div>`;
}

function media(item, small=false) {
  const video = item.type==='video';
  const valid = video ? /^data:video\/(mp4|webm|quicktime);base64,/ : /^data:image\/(png|jpeg|webp);base64,/;
  if (!valid.test(item.url) && !/^\/api\/comunity\//.test(item.url)) return '<span class="muted">Vista previa no disponible</span>';
  const src = esc(item.url);
  const name = esc(item.name);
  return video
    ? `<video src="${src}" playsinline preload="metadata" ${small?'muted':'controls'} aria-label="${name}"></video>`
    : `<img src="${src}" alt="${name}" ${small?'loading="lazy"':''} decoding="async">`;
}

function progress(label) {
  return `<div role="status" class="est-wait">${icon('Hourglass',34)}${esc(label)}</div>`;
}

function videoControls(d,item){
  const job=d.videoJob;
  if(!job||job.creationId!==String(item.creationId||item.id))return '';
  const busy=!!d.busy;
  return `<div class="stack"><small role="status">${esc(job.state==='ready'?'Video IA de cinco segundos listo.':job.state==='failed'?'Generación no completada.':'Solicitud de video registrada; consulta el resultado sin duplicar cargos.')}</small>
    ${job.result?media(job.result)+(job.saved?action('gallery','Ver en Galería','Images',{disabled:busy}):action('video-save','Guardar video','Save',{disabled:busy}))+action('video-regenerate','Regenerar video','RefreshCw',{disabled:busy}):
      job.state==='failed'?action('video-regenerate','Regenerar video','RefreshCw',{disabled:busy}):action('video-resume','Consultar video','RefreshCw',{disabled:busy})}
    </div>`;
}
function creator(s) {
  const d=s.studio,preview=d.preview,busy=!!d.busy,imported=!!preview?.imported,guest=!!s.guest;
  if(guest&&d.claimed&&!preview)return '<div class="est-create quick-studio"><div class="idea-head"><h2>Guardado en galería</h2></div><small>Tus diseños ya están guardados en tu galería personal.</small></div>';
  const saved=!!preview?.saved;
  const editing=!!d.editingPrompt,canRevise=!!d.quota?.remaining&&(!preview||preview.revisions<5);
  const canSave=guest ? !!preview&&!d.claimed : imported||!!d.quota?.remaining;
  return `<div class="est-create quick-studio" aria-busy="${busy}">
    <div class="idea-head"><small>${esc(guest?'Prueba gratuita':s.active?.name||singleBrand(s)?.name||s.tenant?.name)}</small>
     <h2>${editing?'¿Qué quieres cambiar?':saved?'Guardado en galería':preview?'Tu diseño':d.evProduct?'Describe tu producto':'¿Qué quieres anunciar?'}</h2></div>
    ${preview?`<div class="est-media">${media(preview)}</div><div class="flyer-motion"></div>`:''}
    ${busy?progress(d.busy):''}
    ${!preview||editing?`<div class="idea-box">
      <textarea data-field="prompt" maxlength="1800" rows="4" aria-label="${editing?'Edita el prompt del diseño actual':'Describe tu flyer'}"
       placeholder="${editing?'Cambia el fondo a azul y destaca el precio':d.evProduct?'Ej. Hamburguesa con queso sobre fondo beige, sin texto':'Ej. Dos cafés por el precio de uno este viernes de 4 a 6'}" ${busy?'disabled':''}>${esc(d.prompt)}</textarea>
      ${toolsRow}
      <label class="est-style-picker" for="est-visual-style">🎨 Estilo visual · Elige tu estilo<select id="est-visual-style" aria-label="Seleccionar estilo visual del flyer" data-field="visualStyle" ${busy?'disabled':''}>${visualStyles.map(v=>`<option value="${esc(v)}" ${v===(d.visualStyle||'')?'selected':''}>${v||'Automático · según tu idea'}</option>`).join('')}</select></label>
      ${action('generate',editing?'Aplicar cambio':'Crear imagen','Sparkles',{primary:true,disabled:busy||!canRevise})}
      ${editing?action('cancel-edit','Cancelar','X',{disabled:busy}):''}
    </div>`:''}
    ${preview&&!editing?`<div class="idea-actions">
      ${imported||saved?'':action('edit','Editar','Pencil',{disabled:busy||!canRevise})+action('regenerate','Regenerar','RefreshCw',{disabled:busy||!canRevise})}
      ${preview.type==='image'?action('animate-preview','Animar','WandSparkles',{disabled:busy||(!guest&&!saved)}):''}
      ${saved?action('share-saved','Compartir por WhatsApp','MessageCircle',{primary:true,disabled:busy}):
       action('save','Guardar en galería','Save',{primary:true,disabled:busy||!canSave})}
      ${saved?action('download','Descargar imagen','Download',{disabled:busy}):''}
      ${saved&&!guest&&s.active?action('publish-saved','Publicar ahora','Send',{disabled:busy}):''}
    </div>
    ${!guest&&preview?videoControls(d,preview):''}
    ${!guest&&preview?.type==='image'&&!saved?'<small>Guarda el flyer para animarlo con IA.</small>':''}
    ${imported?'<small>Al importar se conserva el original sin usar saldo.</small>':''}
    ${guest&&d.claimed?'':action('new','Nueva imagen','Plus',{disabled:busy})}`:''}
    <div class="idea-foot">
     <small role="status">${esc(guest?(d.claimed?'Diseños transferidos a tu galería.':d.quota?d.quota.remaining+' de 3 generaciones gratuitas disponibles':'Consultando generaciones gratuitas…'):balance(d.quota,preview?.revisions))}</small>
     ${!imported&&d.quota?.plan?'<small>Solo usas un flyer al guardar.</small>':''}
     ${d.quota&&!d.quota.plan&&s.tenant?.role==='owner'?`<a data-plan-link target="_blank" rel="noopener" href="/landing?cuenta=${encodeURIComponent(s.tenant.id)}#planes">Elegir plan o aplicar cupón</a>`:''}
    </div>
    ${guest?`    <details class="idea-more" ${d.more?'open':''}><summary>Opciones y borradores</summary>
     <div class="stack">
      ${d.drafts?.length?`<label>Borradores<select data-draft ${busy?'disabled':''}><option value="">Elegir diseño</option>${d.drafts.map(x=>`<option value="${esc(x.id)}" ${x.id===preview?.id?'selected':''}>${esc(splitStyledIdea(x.name).idea)}</option>`).join('')}</select></label>`:''}
      ${preview&&!saved&&!guest?`<label>Nombre en galería<input data-field="name" maxlength="140" value="${esc(d.name)}"></label>`:''}
      ${action('refresh','Actualizar saldo y borradores','RefreshCw',{disabled:busy})}
      <label>Formato<select data-field="ratio"><option value="">Automático</option>${['1:1','4:5','9:16','16:9'].map(r=>`<option ${d.ratio===r?'selected':''}>${r}</option>`).join('')}</select></label>
      ${platforms(s,'channels')}
      ${kitFields}
      ${guest?`<fieldset class="brand-kit"><legend>Detalles de esta imagen</legend><label>Llamada a la acción<input data-field="cta" maxlength="28" value="${esc(d.cta||'')}" placeholder="Ej. Reserva hoy"></label><label>Color de fondo<input data-field="background" type="color" value="${esc(d.background||'#234c46')}"></label><label>Tono<select data-field="tone">${['','Profesional','Cercano','Promocional'].map(t=>`<option value="${t}" ${t===(d.tone||'')?'selected':''}>${t||'Automático'}</option>`).join('')}</select></label></fieldset>`:''}
      ${!preview&&s.active?action('files','Importar foto o video sin generar','Files',{disabled:busy})+'<input hidden type="file" data-source="files" accept="'+formats+'">':''}
      <a href="https://flow.google.com/" target="_blank" rel="noopener noreferrer">Abrir Google Flow</a>
     </div>
    </details>`:''}</div>`;
}

// The brand gallery already returns the complete media. Only use the current brand.
export function brandMedia(creations,brandId){
  return creations.filter(c=>String(c.brand_id)===String(brandId)&&!c.cp16_business&&(c.video_url||c.image_url))
   .map(c=>({id:String(c.id),creationId:String(c.id),name:splitStyledIdea(c.idea||c.fb_caption||'Flyer').idea,
     type:c.video_url?'video':'image',url:c.video_url||c.image_url,motion:c.motion}));
}
const creativeModes=[
 {name:'Motor creativo',label:'Flyers · 6 estilos',info:'Elige un estilo para tu flyer. Puedes cambiarlo en el editor.',idea:'Hamburguesa artesanal con queso y papas sobre fondo rojo. Titular grande «2×1». Sin más texto.'},
 {name:'Foto de producto',label:'Sube una foto o describe',style:'Fotografía hiperrealista',info:'Usa tu foto como referencia o escribe lo que quieres mostrar.',idea:'Solo una hamburguesa artesanal con queso sobre fondo beige liso. Luz de estudio y sombra suave. Sin textos, logos, personas ni acompañamientos.'},
 {name:'Historia para redes',label:'Imagen vertical',style:'Lifestyle natural HD',info:'Crea una imagen vertical para compartir como historia.',idea:'Historia vertical 9:16 para redes. Una mujer adulta sonriente sostiene una hamburguesa con queso en una cafetería. Deja márgenes superior e inferior libres. Sin texto.'},
 {name:'Animar flyer',label:'Movimiento · 5 s',info:'Elige un flyer guardado. Confirma el costo antes de animarlo.'},
 {name:'VSP Animations',label:'Video corto con diálogo · 9 s',info:'Inventa personajes, escribe el diálogo y valida tu guion. El video con voz requiere acceso a Gemini.'},
 {name:'Campaña completa',label:'20 piezas · Publicación conjunta'}
];
function creativeChoices(d,hasCampaign){
 const modes=hasCampaign?creativeModes:creativeModes.slice(0,-1);
 const i=d.creativeChoice,mode=modes[i],locked=d.busy?'disabled':'';
 const button=(title,op)=>`<button type="button" data-ev-use="${op}" ${locked}>${title}</button>`;
 let actions='';
 if(mode?.idea){
  if(d.preview)actions='<small>Conservamos tu diseño actual. Selecciona Nueva imagen cuando quieras empezar otro.</small>';
  else if(i===0)actions=flyerPresets.map((name,index)=>button(name,'style-'+index)).join('');
  else if(i===1)actions=button('Subir mi foto','photo')+button('Describir producto','describe');
  else actions=button('Crear historia','story');
 }else if(i===3){
  actions='<small role="status">'+esc(d.animationNote||'Consultando disponibilidad…')+'</small>';
  if(d.canAnimate)actions+=button('Elegir en galería','gallery');
  else actions+=button('Revisar disponibilidad','check');
 }
 return `<p>¿Qué quieres crear?</p>
 <div class="ev-grid" role="group" aria-label="Formatos creativos">${modes.map((m,n)=>`<button type="button" data-ev="${n}" aria-pressed="${i===n}" ${locked}><span aria-hidden="true"></span><b>${m.name}</b><small>${m.label}</small></button>`).join('')}</div>
 <small data-engine-status role="status" hidden></small>
 ${hasCampaign?'<div data-campaign-slot tabindex="-1"'+(i===5?'':' hidden')+'></div>':''}
 <div class="ev-card" tabindex="-1" aria-live="polite" ${mode?.info?'':'hidden'}>${mode?.info?`<strong>${mode.name}</strong><p>${mode.info}</p><div class="ev-actions">${actions}</div>`:''}</div>`;
}
function bindCreativeChoices(root,panel,d,ctx,api,s,current){
 const field=key=>(root.isConnected?root:root.ownerDocument.getElementById('work'))?.querySelector(key);
 const check=async()=>{
  const token=Symbol();
  d.animationCheck=token;d.canAnimate=false;d.animationNote='';
  ctx.render();
  let config;
  try{config=await api.videoConfig(true)}catch{}
  if(!current()||d.animationCheck!==token||d.creativeChoice!==3)return;
  d.canAnimate=config?.enabled===true&&Number.isSafeInteger(config.cost)&&config.cost>0;
  d.animationNote=d.canAnimate?config.cost+' crédito'+(config.cost===1?'':'s')+' VSP por animación completada.':config?'Animación temporalmente desactivada. No se hizo ningún cargo.':'No se pudo consultar el motor. Vuelve a intentar.';
  ctx.render();
 };
 panel.querySelectorAll('[data-ev]').forEach(button=>button.onclick=()=>{
  if(d.busy||d.working)return;
  d.creativeChoice=Number(button.dataset.ev);
  d.fruit.open=true;
  if(d.creativeChoice===3)void check();else ctx.render();
  const card=field(d.creativeChoice===5?'[data-campaign-slot]':'.ev-card');
  card?.focus({preventScroll:true});card?.scrollIntoView({block:'nearest'});
 });
 panel.querySelectorAll('[data-ev-use]').forEach(use=>use.onclick=()=>{
  if(d.busy||d.working)return;
  const op=use.dataset.evUse,mode=creativeModes[d.creativeChoice];
  if(op==='check')return check();
  if(op==='gallery'&&d.canAnimate){s.item=null;d.galleryLoaded=false;return ctx.go('gallery')}
  if(!mode?.idea||d.preview)return;
  const product=op==='photo'||op==='describe';
  if(!d.prompt.trim()||d.prompt===d.evExample)d.evExample=d.prompt=op==='photo'?'Fotografía de estudio del producto de la foto adjunta. Conserva el producto, sin texto adicional.':op==='describe'?'':mode.idea;
  d.visualStyle=mode.style||flyerPresets[Number(op.slice(6))];
  d.evProduct=product;
  if(op==='story')d.ratio='9:16';
  else if(product)d.ratio='1:1';
  else d.ratio='';
  ctx.render();
  const input=field('[data-field="prompt"]');
  input?.focus();
  if(op==='photo')field('[data-pick]')?.click();
 });
}
function fruitPanel(s){
 if(!s.active||s.guest||!['owner','admin'].includes(s.tenant?.role))return '';
 const d=s.studio,busy=!!d.busy,locked=busy?'disabled':'';
 const f=d.fruit??={text:'¿Quién se llevó mi anillo?\n¡Lo guardé dentro de la tarta!\n¿Y quién se comió la tarta?',title:'El anillo perdido',ratio:'9:16',clips:[]};
 const direct=f.access??(s.providerAdmin===true||s.tenant?.fruitDirect===true);
 const custom=!!f.visual?.trim();
 const videos=(s.items||[]).filter(v=>v.type==='video'&&/^\d{16}$/.test(String(v.id))&&Number(v.id)>=8000000000000000);
 return `<details data-fruit-panel ${f.open!==false?'open':''}><summary>Espacio Creativo Visual</summary>
  ${creativeChoices(d,!!s.active.brandId)}
  <div class="stack ev-script" ${d.creativeChoice===4||f.requestId?'':'hidden'}>
  ${direct?`<strong>Gemini Omni · ${s.providerAdmin?'Súper Admin':'Acceso autorizado'}</strong>
  <a class="est-act" href="https://aistudio.google.com/billing" target="_blank" rel="noopener noreferrer">Ver saldo de Gemini en Google ↗</a>
  <small>El saldo de Google es independiente de los créditos VSP. Generar con Google puede tener costo.</small>
  ${action('fruit-ring','Ver y guardar El anillo perdido · IA real · 3 s','Video',{disabled:busy})}
  <small>Recuperar la prueba no genera otro cargo. Para un video nuevo escribe hasta 500 caracteres en 9:16, valida y elige Usar saldo de Google.</small>`:''}
  ${action('fruit-balance',f.checking?'Consultando créditos VSP…':'Consultar créditos VSP del negocio','RefreshCw',{disabled:busy})}
  <div data-wallet-status role="status" aria-live="polite">${f.checking?'Consultando…':esc(f.walletNote||'')}</div>
  ${f.wallet?.enabled?`<strong role="status">${f.wallet.live?'VSP Animations':'Prueba'} · ${f.wallet.available} créditos disponibles${Number.isSafeInteger(f.wallet.general)?' ('+f.wallet.video+' de video y '+f.wallet.general+' generales compartidos)':''} · ${f.wallet.live?'1 por cada 3 s de IA vertical (3 créditos por 9 s)':'1 por cada 5 s o fracción'}</strong>
   ${f.wallet.price?action('fruit-buy',(f.wallet.pending?'Continuar':'Comprar')+' · '+f.wallet.price.units+' créditos por $'+(f.wallet.price.cents/100).toFixed(2)+(f.wallet.live?' MXN':' MXN de prueba'),'Video',{disabled:busy}):''}
   ${f.wallet.price?`<small>${f.wallet.live?'Pago real en Stripe. Los créditos son exclusivos de este negocio y marca.':'Sin cargos reales.'} Al volver de Stripe, consulta el saldo para confirmar el pago.</small>`:'<small>Compras desactivadas. Puedes usar el saldo de este negocio.</small>'}`:f.wallet?'<small>La tienda VSP está desactivada. El saldo de este negocio no está disponible.</small>':''}
  <p>Describe personajes, acciones y diálogo en hasta 500 caracteres. Con acceso a Gemini puedes solicitar 9 segundos de video vertical con sonido.</p>
  <label>Título<input data-fruit="title" maxlength="120" value="${esc(f.title)}" ${locked}></label>
  <label>Formato<select data-fruit="ratio" ${locked}>${['9:16','16:9','1:1','3:4','4:3'].map(r=>`<option ${r===f.ratio?'selected':''}>${r}</option>`).join('')}</select></label>
  <label>Personajes y escena para Gemini (opcional)<input data-fruit="visual" maxlength="70" placeholder="Una pizza con un tenedor en una pizzería" value="${esc(f.visual||'')}" ${locked}></label>
  <label>Guion<textarea rows="5" data-fruit="text" maxlength="180000" aria-describedby="fruit-count" ${locked}>${esc(f.text)}</textarea><small id="fruit-count" data-fruit-count aria-live="polite">${f.text.trimStart().startsWith('{')?'Guion importado':f.text.length+'/500 caracteres'}</small></label>
  <small>Pulsa Validar guion para ver las opciones. Para usar tus personajes elige Gemini. El montaje local con texto solo muestra Manzana y Pera y es silencioso.</small>
  ${action('fruit-check','Validar guion','FileText',{disabled:busy})}
  ${f.summary?`<strong data-fruit-summary role="status">${f.summary.scenes} ${f.summary.scenes===1?"escena":"escenas"} · ${f.summary.seconds} s · ${f.summary.frames} fotogramas previstos en el guion</strong>
   ${f.summary.seconds>120||f.summary.scenes>30?'<small>Para exportar, divide el guion en episodios de hasta 30 escenas y 120 segundos.</small>':
    f.script.scenes.map((v,i)=>`<label>Escena ${i+1} · ${esc(v.duration)} · ${esc(String(v.caption??v.beat??'').slice(0,60))}
     <select data-fruit-clip="${i}" ${locked}><option value="">Sin clip de Galería</option>${videos.map(x=>`<option value="${esc(x.id)}" ${f.clips[i]===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>`).join('')+
    (custom&&!f.requestId?'<small>Los personajes personalizados requieren Gemini. El montaje local está desactivado para este guion.</small>':action('fruit-create',f.requestId?'Consultar video':'Montaje local · guardar MP4'+(f.wallet?.enabled&&!f.wallet.live?' · '+Math.ceil(f.summary.seconds/5)+' créditos de prueba':''),'Video',{disabled:busy,primary:true}))}
    ${custom&&!direct&&!f.wallet?.live?'<strong role="status">Esta cuenta no tiene acceso a Gemini en este negocio. Revisa tu cuenta y vuelve a validar.</strong>':''}
    ${custom&&direct&&(!fruitOmniReady(f))?'<strong>Usa formato 9:16, 9 segundos y hasta 500 caracteres.</strong>':''}
    ${direct&&fruitOmniReady(f)&&!f.requestId?action('fruit-direct','Usar saldo de Google · Gemini Omni · '+f.summary.seconds+' s','Video',{disabled:busy,primary:true}):''}
    ${f.wallet?.live&&f.wallet.omni&&fruitOmniReady(f)&&!f.requestId?action('fruit-omni','Crear con Gemini Omni · 3 créditos · 9 s','Video',{disabled:busy||f.wallet.available<3}):''}` :''}
  </div></details>`;
}
function fruitOmniReady(f){
 const scenes=f.script?.scenes||[];
 return f.summary?.seconds===9&&f.script?.metadata?.aspect_ratio==='9:16'&&((scenes.length===1&&scenes[0].duration==='9s')||(scenes.length===3&&scenes.every(s=>s.duration==='3s')))&&scenes.map(s=>String(s.caption||s.motion_prompt||'').trim()).join('\n').length<=500;
}
export function fruitScript(f){
 const value=f.text.trim();
 if(value.startsWith('{')){
  try{const script=JSON.parse(value);if(f.visual?.trim()&&script?.metadata)script.metadata.visual=f.visual.trim();return script}catch{throw Error('Revisa el guion importado o escribe una frase por línea sin llaves.')}
 }
 if(!value||f.text.length>500)throw Error('Escribe un guion de 1 a 500 caracteres.');
 const visual=f.visual?.trim()||(value==='¿Quién se llevó mi anillo?\n¡Lo guardé dentro de la tarta!\n¿Y quién se comió la tarta?'?'Manzana y Pera':'');
 return {metadata:{visual,title:f.title.trim()||'VSP Animations',aspect_ratio:f.ratio},
  scenes:[{scene:1,duration:'9s',caption:value,speaker:0,
   media_prompt:visual||value,motion_prompt:value}]};
}

function videoExport(root,s,current){
  const item=s.item, status=root.querySelector('[data-video-status]');
  if(!status||item?.type!=='video')return;
  let file,working=false;
  const live=()=>current()&&s.item===item&&status.isConnected;
  const say=text=>{if(live())status.textContent=text};
  return async mode=>{
    if(working||!live())return;
    working=true;
    try{
      if(!file){
        say('Preparando el video…');
        const src=item.url||'';
        let blob;
        const inline=/^data:(video\/(?:mp4|webm|quicktime));base64,/.exec(src);
        if(inline){
          const parts=[];
          for(let i=inline[0].length;i<src.length;i+=65536){
            const chunk=atob(src.slice(i,i+65536));
            const bytes=new Uint8Array(chunk.length);
            for(let j=0;j<chunk.length;j++)bytes[j]=chunk.charCodeAt(j);
            parts.push(bytes);
          }
          blob=new Blob(parts,{type:inline[1]});
        }else{
          const url=new URL(src,location.origin);
          if(url.origin!==location.origin||!url.pathname.startsWith('/api/comunity/'))throw Error();
          const res=await fetch(url,{credentials:'same-origin',redirect:'error',cache:'no-store'});
          if(res.status!==200)throw Error();
          blob=await res.blob();
        }
        if(!live())return;
        const type=blob.type.split(';')[0];
        const ext={'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'}[type];
        if(!ext||!blob.size)throw Error();
        const name=String(item.name||'Video VSP').replace(/[^\p{L}\p{N} _-]/gu,' ').trim().slice(0,80);
        file=new File([blob],(name||'Video VSP')+'.'+ext,{type});
      }
      if(mode==='video-download'){
        const link=document.createElement('a');
        link.href=URL.createObjectURL(file);
        link.download=file.name;
        document.body.append(link);
        try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000)}
        say('Descarga solicitada. En iPhone abre el archivo en Archivos y elige Compartir → Guardar video.');
        return;
      }
      const data={files:[file]};
      if(!navigator.share||!navigator.canShare?.(data)){
        say('Este navegador no permite compartir el archivo. Usa Descargar video.');
        return;
      }
      if(navigator.userActivation?.isActive===false){
        say('Video listo. Vuelve a pulsar el botón para abrir el menú.');
        return;
      }
      say(mode==='video-photos'?'Elige Guardar video en el menú del dispositivo.':'Elige dónde compartir el video.');
      await navigator.share(data);
      say('');
    }catch(error){
      say(error.name==='AbortError'?'Acción cancelada.':file&&mode!=='video-download'?'No se pudo abrir el menú. Usa Descargar video.':'No se pudo preparar el video. Vuelve a abrirlo en Galería.');
    }finally{working=false}
  };
}

function gallery(s) {
  const d = s.studio;
  if (!s.item) return `<div class="stack">
    ${d.busy?progress(d.busy):action('refresh','Actualizar galería','RefreshCw')}
    <label class="est-search">${icon('Search',22)}
      <input type="search" data-field="search" placeholder="Buscar campaña..." aria-label="Buscar campaña" value="${esc(d.search)}">
    </label>
    <div class="est-gallery">${s.items.map((item,i)=>`
      <button type="button" data-piece="${i}" aria-label="${esc(item.name)}" title="${esc(item.name)}">
        <span>${item.url?media(item,true):icon(item.type==='video'?'Play':'Images',32)}${item.type==='video'?icon('Play',18):''}</span>
        <b>${esc(item.name)}</b>
      </button>`).join('')}</div>
    <div class="est-empty muted" role="status" ${s.items.length?'hidden':''}>
      ${icon('GalleryHorizontal',38)}<span>${s.items.length?'Ninguna pieza coincide con la búsqueda.':'Guarda tu primer flyer desde Crear.'}</span>
    </div>
  </div>`;

  const item=s.item;
  return `<div class="stack">
    <div class="est-heading">
      ${action('back','Volver a Galería','ArrowLeft',{compact:true,disabled:!!d.busy})}
      <strong title="${esc(item.name)}">${esc(item.name)}</strong>
      ${singleBrand(s)?'':platforms(s,'targets')}
    </div>
    <div class="est-media">${media(item)}</div>
    ${item.type==='video'&&item.url?`<div class="stack">
      ${action('video-share','Compartir video','Send',{disabled:!!d.busy})}
      ${action('video-photos','Guardar en Fotos','Download',{disabled:!!d.busy})}
      ${action('video-download','Descargar video','Download',{disabled:!!d.busy})}
      <small class="muted" data-video-status role="status">En iPhone, elige «Guardar video» en el menú Compartir.</small>
    </div>`:''}
    ${item.type==='image'?action('share','Compartir por WhatsApp','MessageCircle',{disabled:!!d.busy})+action('download','Descargar imagen','Download',{disabled:!!d.busy}):''}
    ${action('version',item.creationId?'Nueva pieza a partir del título':'Editar','Pencil',{disabled:!!d.busy})}
    ${singleBrand(s)?`<div class="stack">
      ${item.type==='image'?action('animate','Animar','WandSparkles',{disabled:!!d.busy}):''}
      <details><summary>Más opciones</summary><a href="/?negocio=${encodeURIComponent(s.tenant.id)}#cv-gallery">Clonar o programar desde la galería del negocio</a></details>
    </div>`:`<div class="est-actions est-tools">
      ${action('animate','Animar','WandSparkles',{disabled:item.type!=='image'||!!d.busy,selected:d.animate})}
      ${action('schedule','Programar','CalendarClock',{disabled:!!d.busy})}
      ${action('campaign','Pautar','Megaphone',{disabled:!!d.busy})}
      ${action('publish','Publicar ahora','Send',{disabled:!!d.busy})}
      ${action('agent','Agente IA','Bot',{disabled:!!d.busy})}
    </div>`}
    <div class="flyer-motion"></div>
    ${videoControls(d,item)}
  </div>`;
}

export function estudio(s) {
  s.studio ??= {  channels:[], targets:[], prompt:'', search:'', motion:'' };
  if(s.screen!=='ads')return gallery(s);
  const panel=fruitPanel(s);
  return creator(s)+(panel?'<div class="stack">'+panel+'</div>':'');
}

async function readFile(file) {
  if (!file.size || file.size>10*1024*1024 || !formats.split(',').includes(file.type))
    throw Error('Elige una imagen PNG, JPG o WebP, o un video MP4, WebM o MOV de hasta 10 MB.');
  const url = await new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = ()=>resolve(reader.result);
    reader.onerror = ()=>reject(Error('No se pudo abrir el archivo.'));
    reader.readAsDataURL(file);
  });
  const type = file.type.startsWith('video/')?'video':'image';
  const probe = document.createElement(type==='image'?'img':'video');
  await new Promise((resolve,reject)=>{
    const fail = ()=>reject(Error('Este archivo no se puede reproducir en tu dispositivo.'));
    const timer = setTimeout(fail,15000);
    probe.addEventListener(type==='image'?'load':'loadedmetadata',()=>{
      clearTimeout(timer);
      if (type==='image'?probe.naturalWidth>0:probe.videoWidth>0) resolve();
      else fail();
    },{once:true});
    probe.onerror = ()=>{clearTimeout(timer);fail();};
    probe.preload='metadata';
    probe.src=url;
  });
  return {name:file.name.slice(0,140), type, url, imported:true};
}

export function bindEstudio(root,s,ctx) {
  const d = s.studio;
  const filter = ()=>{
    let count=0;
    root.querySelectorAll('[data-piece]').forEach(el=>{
      el.hidden = !normalize(s.items[el.dataset.piece].name).includes(normalize(d.search));
      if (!el.hidden) count++;
    });
    const empty = root.querySelector('.est-empty');
    if (empty) empty.hidden = !!count;
  };
  filter();
  root.querySelectorAll('[data-field]').forEach(input=>{
    input.oninput=()=>{
      d[input.dataset.field]=input.value;
      if(input.dataset.field==='prompt')d.evExample=null;
      if(input.dataset.field==='search') filter();
    };
    if(input.dataset.field==='visualStyle')input.onchange=input.oninput;
  });
  root.querySelectorAll('[data-channel]').forEach(input=>{
    input.onchange=()=>{
      const key=input.dataset.channel;
      d[key]=Array.from(root.querySelectorAll(`[data-channel="${key}"]:checked`),el=>el.value);
    };
  });
  root.querySelectorAll('[data-source]').forEach(input=>{
    input.onchange=async()=>{
      const file=input.files[0];
      if(!file||d.busy)return;
      d.attach=false;
      d.busy='Preparando vista previa…';
      ctx.render();
      try {
        const item=await readFile(file);
        if(s.studio===d&&ctx.sameSession()){d.preview=item;d.name=item.name;d.editingPrompt=false;d.photo=undefined;}
      } catch(error){if(s.studio===d)ctx.notice(error.message);}
      finally{if(s.studio===d){d.busy='';ctx.render();}}
    };
  });
  const brand=singleBrand(s);
  if(!s.active&&!brand&&!ctx.api)return;
  const api=d.client??=ctx.api??studioClient(String(s.tenant.id),String(brand?.id??s.active?.brandId),s.active?.key);
  const same=()=>s.studio===d&&ctx.sameSession();
  const current=()=>same()&&ctx.live();
  const task=async(label,work)=>{
    if(d.busy||d.working)return;
    stopVoice(d);d.busy=label;ctx.render();
    try{await work()}
    catch(error){
      if(current())ctx.notice(error.message);
      if(error.status===409&&current())await list(false).catch(()=>{});
    }
    finally{
      d.busy='';
      if(same()&&['ads','gallery'].includes(s.screen))ctx.render();
    }
  };
  const runVideo=(item,retry=false,regenerate=false)=>{
    if(!item||item.type!=='image')return;
    const creationId=String(item.creationId||item.id);
    if(!item.creationId&&!item.saved)return ctx.notice('Guarda primero un flyer generado y aprobado.');
    if(!/^[1-9]\d{0,18}$/.test(creationId)||!api.videoConfig)return ctx.notice('Este origen no admite video IA.');
    const storageKey='cp16-video:'+s.tenant.id+':'+(s.active?.key||brand?.id)+':'+creationId;
    let previous=d.videoJob;
    if(!previous||previous.creationId!==creationId){try{previous=JSON.parse(sessionStorage.getItem(storageKey)||'null')}catch{}}
    const persist=job=>{if(same()){d.videoJob=job;try{sessionStorage.setItem(storageKey,JSON.stringify({...job,result:undefined}))}catch{}}};
    if(previous?.creationId!==creationId)previous=null;
    if(previous?.state==='failed')regenerate=true;
    if(regenerate&&previous&&!['failed','ready'].includes(previous.state))return ctx.notice('Consulta primero la generación pendiente.');
    return task('Procesando video IA…',async()=>{
      let job=previous;
      const start=async job=>{
        try{return await api.videoStart(job)}
        catch(e){
          if(['FRUIT_BUSY','FRUIT_INSUFFICIENT','FRUIT_STORE_OFFLINE','FRUIT_QUOTE_REQUIRED','VIDEO_PRICE_CHANGED','VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED','INSUFFICIENT_CREDITS','VIDEO_SCOPE_FORBIDDEN','INVALID_VIDEO_SCOPE','VIDEO_JOB_NOT_FOUND'].includes(e.code)){
            job.state='failed';persist(job);
          }
          throw e;
        }
      };
      if(!job||regenerate){
        const local=!!s.active&&BigInt(creationId)>=8000000000000000n;
        const config=await api.videoConfig(local);
        if(!current())return;
        if(config.enabled!==true||!Number.isSafeInteger(config.cost)||config.cost<1)throw Error('El motor de video IA o su tarifa todavía no están habilitados.');
        if(!confirm((local?'Generar un video con Gemini Omni':'Generar video IA')+' de 5 segundos consume '+config.cost+' crédito'+(config.cost===1?'':'s')+' VSP si se completa correctamente.'+(local?' Se reserva primero el saldo de video y después el general.':'')+' ¿Continuar?'))return;
        const prompt='Movimiento suave del flyer; conservar exactamente la marca, textos y logotipo.';
        job={local,requestId:crypto.randomUUID(),confirmedCost:config.cost,creationId,prompt,aspectRatio:item.aspectRatio==='16:9'?'16:9':'9:16',state:'starting'};
        persist(job);
        const started=await start(job);
        if(!same())return;
        job.state=started.state;persist(job);
      }else if(job.state==='starting'){
        const started=await start(job);
        if(!same())return;
        job.state=started.state;persist(job);
      }
      try{
        const result=await pollVideo(api,job,{alive:same});
        if(!same())return;
        if(result){job.state='ready';job.result=result;job.saved=!!result.saved;
          if(job.saved)d.galleryLoaded=false;
          persist(job);ctx.notice(job.saved?'Video guardado en Galería.':'Video IA listo para reproducir y guardar.');}
        else {persist(job);ctx.notice('Video aún pendiente. Consulta el mismo trabajo sin volver a generar.');}
      }catch(error){if(error.terminal||error.code==='FRUIT_JOB_NOT_FOUND'){job.state='failed';persist(job)}throw error}
    });
  };
  const display=item=>{
    const recovered=splitStyledIdea(item.idea||d.prompt);
    Object.assign(d,{preview:item,name:(item.revisions&&d.name?d.name:recovered.idea).slice(0,140),
      quota:item.quota,editingPrompt:false,photo:undefined,more:false,visualStyle:recovered.visualStyle});
    if(item.idea)d.prompt=recovered.idea;
    if(s.guest)Object.assign(d,{cta:'',background:'',tone:''});
    if(item.aspectRatio)d.ratio=item.aspectRatio;
    requestAnimationFrame(()=>{if(current()&&d.preview===item)root.querySelector('.est-media')?.scrollIntoView({block:'nearest'})});
  };
  const list=async(restore)=>{
    const data=await api.list();
    if(!same())return;
    d.drafts=data.drafts;d.quota=data.quota;d.kit=data.kit;d.kitDraft=null;
    if(s.guest)d.claimed=!!data.claimed;
    if(restore&&!d.preview&&!d.prompt.trim()&&d.drafts.length){
      const item=await api.recover(d.drafts[0].id);
      if(same())display(item);
    }
  };
  const reload=async()=>{
    if(brand){
      const {creations}=await request('tenants/'+encodeURIComponent(s.tenant.id)+'/creations');
      if(same())s.items=brandMedia(creations,brand.id);
      return;
    }
    const result=await api.gallery();
    if(same())s.items=result.items.map(item=>item.id===d.lastSaved?.id?{...item,url:d.lastSaved.url}:item);
  };
  if(s.screen==='ads'&&!d.quota&&!d.requested&&!d.busy){
    d.requested=true;void task('Buscando borradores…',()=>list(true));return;
  }
  if(s.screen==='gallery'&&!d.galleryLoaded&&!d.busy){
    d.galleryLoaded=true;void task('Abriendo galería…',reload);return;
  }
  const panel=root.querySelector('[data-fruit-panel]');
  if(panel){
    const f=d.fruit;
    bindCreativeChoices(root,panel,d,ctx,api,s,current);
    panel.ontoggle=()=>{if(panel.isConnected)f.open=panel.open};
    panel.querySelectorAll('[data-fruit]').forEach(input=>{
      input.oninput=()=>{
        f[input.dataset.fruit]=input.value;f.open=true;f.summary=null;f.requestId=null;
        if(input.dataset.fruit==='text'){
          const count=panel.querySelector('[data-fruit-count]');
          if(count)count.textContent=input.value.trimStart().startsWith('{')?'Guion importado':input.value.length+'/500 caracteres';
        }
        panel.querySelector('[data-studio="fruit-direct"]')?.remove();
        panel.querySelector('[data-studio="fruit-omni"]')?.remove();
        const create=panel.querySelector('[data-studio="fruit-create"]');
        if(create)create.disabled=true;
        panel.querySelectorAll('[data-fruit-clip],[data-fruit-summary]').forEach(el=>el.hidden=true);
      };
    });
    panel.querySelectorAll('[data-fruit-clip]').forEach(input=>{
      input.onchange=()=>{f.clips[input.dataset.fruitClip]=input.value||null;f.requestId=null};
    });
  }
  const walletTask=buy=>{
    const f=d.fruit;
    f.open=true;f.checking=true;f.walletNote='';
    return task('Consultando créditos VSP…',async()=>{
      try{
        const wallet=await api.fruitWallet(buy?'buy':'balance',f.wallet?.price?.cents,f.wallet?.live);
        if(!current())return;
        f.wallet=wallet;
        f.walletNote='Consulta VSP completada · '+new Date().toLocaleTimeString('es-MX',{hour12:false});
        if(buy&&wallet.url&&new URL(wallet.url).origin==='https://checkout.stripe.com')location.assign(wallet.url);
      }catch(e){
        f.wallet=null;
        f.walletNote='No se pudo confirmar el saldo VSP. '+e.message;
      }finally{f.checking=false}
    });
  };
  const fruitTask=(create,omni=false,direct=false)=>{
    const f=d.fruit;
    f.open=true;
    return task(omni?'Generando con Gemini Omni…':create?'Preparando el video…':'Validando el guion…',async()=>{
      if(!create){
        const script=fruitScript(f);
        const {summary,fruitDirect}=await api.fruit({action:'validate',script});
        const [wallet]=await Promise.all([
          api.fruitWallet('balance').catch(()=>null),
          reload().catch(()=>{if(current())ctx.notice('No se pudieron actualizar los clips de Galería.')})
        ]);
        if(same())Object.assign(f,{access:fruitDirect,wallet,walletNote:wallet?'':'Saldo VSP sin confirmar.',script,summary,clips:script.scenes.map(()=>null),requestId:null});
        return;
      }
      if(!f.summary)return;
      if(!omni&&!f.requestId&&f.visual?.trim())throw Error('Para usar tus personajes elige Gemini.');
      if(omni&&(f.clips.some(Boolean)||(!direct&&!f.wallet?.live)))throw Error('Para usar IA, elige Sin clip de Galería.');
      if(direct&&!confirm('Generar un video nuevo de '+f.summary.seconds+' segundos a 360p con el saldo real de Gemini API. Google puede cobrar incluso si falla el guardado. ¿Autorizar este consumo?'))return;
      if(omni&&!direct&&!confirm('Enviar esta escena a Gemini Omni y descontar 3 créditos al guardarla en Galería. Si faltan créditos de video se usará el saldo general. ¿Continuar?'))return;
      const retry=!!f.requestId;
      f.requestId??=crypto.randomUUID();
      let job;
      try{
        job=retry?await api.fruitStatus(f.requestId):await api.fruit({action:'render',omni,direct,confirm:direct?'GEMINI_'+f.summary.seconds+'S':undefined,credits:f.wallet?.enabled?Math.ceil(f.summary.seconds/(f.wallet.live?3:5)):undefined,script:f.script,clips:f.clips,requestId:f.requestId});
        for(let i=0;i<155&&job.state==='processing';i++){
          await new Promise(resolve=>setTimeout(resolve,3000));
          if(!current())return;
          job=await api.fruitStatus(f.requestId);
        }
      }catch(e){if([400,402,403,404,409,429,503].includes(e.status))f.requestId=null;throw e}
      if(!current())return;
      if(job.state==='processing')return ctx.notice('El montaje continúa. Consulta el video en unos minutos.');
      f.requestId=null;
      if(job.state!=='saved'||!job.mediaId){
        const errors={INVALID_CLIP:'Usa MP4 H.264 de hasta 1080p que cubran la duración de cada escena.',CLIP_UNAVAILABLE:'Selecciona un MP4 disponible en este negocio.',CLIPS_TOO_LARGE:'Reduce el peso total de los clips.',OUTPUT_TOO_LARGE:'El video supera 10 MB. Divide el episodio.',SAVE_FAILED:'No se pudo confirmar el guardado. Actualiza la galería.'};
        throw Error(errors[job.code]||'No se pudo terminar el montaje. Se conserva tu guion.');
      }
      f.wallet=null;f.summary=null;
      await reload();
      if(!current())return;
      const {item}=await api.source(job.mediaId);
      if(current()&&item?.type==='video'&&String(job.mediaId)===String(item.id)){
        s.item=item;f.open=true;d.galleryLoaded=true;ctx.go('gallery');ctx.notice('Video de VSP Animations guardado en Galería.');
      }
    });
  };
  const more=root.querySelector('.idea-more');
  if(more)more.ontoggle=()=>{if(more.isConnected)d.more=more.open};
  if(s.screen==='ads'){
    const zone=root.querySelector('.quick-studio');
    zone.inert=!!d.busy;
    if(!d.busy)bindDesign(zone,{state:d,input:root.querySelector('[data-field=prompt]'),api,live:current,
     note:ctx.notice,lock:busy=>zone.inert=busy});
  }
  const planLink=root.querySelector('[data-plan-link]');
  if(planLink)planLink.onclick=()=>{
    const resume=()=>{
      if(document.hidden)return;
      document.removeEventListener('visibilitychange',resume);
      if(current()&&!d.busy)void task('Actualizando saldo…',()=>list(false));
    };
    document.addEventListener('visibilitychange',resume);
  };
  const selector=root.querySelector('[data-draft]');
  if(selector)selector.onchange=()=>{
    if(!selector.value)return;
    void task('Abriendo borrador…',async()=>{
      const item=await api.recover(selector.value);
      if(current())display(item);
    });
  };
  root.querySelectorAll('[data-piece]').forEach(piece=>{
    piece.onclick=()=>task('Abriendo pieza…',async()=>{
      const selected=s.items[piece.dataset.piece];
      const {item}=brand?{item:selected}:await api.source(selected.id);
      if(!current())return;
      s.item=item;
      Object.assign(d,{editing:false,animate:false,targets:[],video:null,motion:''});
    });
  });
  const exportVideo=videoExport(root,s,current);
  root.querySelectorAll('[data-studio]').forEach(button=>{
    button.onclick=()=>{
      if(d.busy||d.working||!current())return;
      const id=button.dataset.studio;
      switch(id){
        case 'fruit-balance':return walletTask(false);
        case 'fruit-buy':return walletTask(true);
        case 'fruit-check': return fruitTask(false);
        case 'fruit-direct':return fruitTask(true,true,true);
        case 'fruit-ring':return task('Recuperando video de Gemini…',async()=>{
          const r=await api.ring();
          if(!current())return;
          await reload();
          if(!current())return;
          const {item}=await api.source(r.mediaId);
          if(current()){s.item=item;d.fruit.open=true;d.galleryLoaded=true;ctx.go('gallery');ctx.notice('Gemini Omni · '+(r.tokens||'—')+' tokens · Guardado en Galería.')}
        });
        case 'fruit-omni': return fruitTask(true,true);
        case 'fruit-create': return fruitTask(true);
        case 'download':{
          const fromGallery=s.screen==='gallery';
          const url=(fromGallery?s.item:d.preview)?.url||'';
          const format=/^data:image\/(png|jpeg|webp);base64,/.exec(url);
          if((fromGallery||d.preview?.saved)&&format){
            const link=document.createElement('a');link.href=url;link.download='flyer-vsp.'+format[1];link.click();
          }
          return;
        }
        case 'video-share':case 'video-photos':case 'video-download':return exportVideo?.(id);
        case 'share': return shareImage(s.item.url,ctx.notice);
        case 'share-saved': if(d.preview?.saved)return shareImage(d.preview.url,ctx.notice);return;
        case 'refresh': return task('Actualizando…',s.screen==='gallery'?reload:()=>list(false));
        case 'new': d.evProduct=false;stopVoice(d);Object.assign(d,{preview:null,name:'',prompt:'',editingPrompt:false,photo:undefined,ratio:'',more:false});if(s.guest)Object.assign(d,{cta:'',background:'',tone:''});break;
        case 'cancel-edit': stopVoice(d);{const prior=splitStyledIdea(d.preview.idea);Object.assign(d,{prompt:prior.idea,visualStyle:prior.visualStyle,editingPrompt:false,photo:undefined});}break;
        case 'files': return root.querySelector('[data-source="'+id+'"]').click();
        case 'edit':
          if(d.preview.imported){d.preview=null;break}
          if(!confirmRevision())return;
          {const prior=splitStyledIdea(d.preview.idea||d.prompt);d.editingPrompt=true;d.prompt=prior.idea;d.visualStyle=prior.visualStyle;}ctx.render();root.querySelector('[data-field=prompt]')?.focus();return;
        case 'gallery': s.item=null;d.galleryLoaded=false;return ctx.go('gallery');
        case 'back': s.item=null;break;
        case 'version':
          if(s.item.creationId){
            Object.assign(d,{preview:null,prompt:s.item.name,editingPrompt:false,requested:false,photo:undefined,ratio:''});
            return ctx.go('ads');
          }
          return ctx.notice('La pieza importada se conserva. Adjunta una nueva versión desde Crear.');
        case 'animate': case 'animate-preview': {
          const item=id==='animate'?s.item:d.preview;
          if(s.guest)return ctx.notice('La animación IA aún no está disponible en la prueba gratuita. Tu flyer se conserva sin consumir otra generación.');
          return runVideo(item);
        }
        case 'video-resume': case 'video-regenerate':
          return runVideo(s.screen==='gallery'?s.item:d.preview,true,id==='video-regenerate');
        case 'video-save':return task('Guardando video…',async()=>{
          const job=d.videoJob;
          if(!job?.result||job.saved)return;
          const result=await api.save(job.result,job.result.name);
          if(!same())return;
          if(!result.saved)throw Error('Guardado del video no confirmado.');
          job.saved=true;d.galleryLoaded=false;ctx.notice('Video guardado en galería.');
        });
        case 'publish-saved': {
          if(s.guest||!s.active||!d.preview?.saved||!d.preview?.approved)return;
          const item={...d.preview,id:String(d.preview.id)};
          s.items=[item,...(s.items||[]).filter(x=>String(x.id)!==item.id)];
          s.item=item;
          // Images use the approved per-network screen; video keeps the existing composer.
          if(item.type!=='video')return ctx.go('redes');
          s.intent='publish';return ctx.go('pautar');
        }
        case 'schedule': case 'campaign': case 'publish':
          if(s.pauta?.saving||s.pauta?.immediateChecking)return ctx.notice('Espera a que termine el envío o la programación.');
          if(s.pauta?.editId&& !confirm('¿Salir de la edición de la programación para usar esta pieza?'))return;
          if(s.pauta?.editId)s.pauta=null;
          if(id==='publish'&&s.item&&s.item.type!=='video'&&s.active?.brandId&&!s.campaignTransfer)return ctx.go('redes');
          s.intent=id;return ctx.go('pautar');
        case 'agent': return ctx.go('agent');
        case 'generate': case 'regenerate':{
          if(d.evProduct&&!d.photo&&d.prompt.startsWith('Fotografía de estudio del producto de la foto adjunta.'))return ctx.notice('Adjunta tu foto o describe el producto.');
          if(!d.prompt.trim()&&!d.editingPrompt)return ctx.notice('Describe tu flyer antes de generarlo.');
          const prior=d.preview;
          const original=splitStyledIdea(prior?.idea||'');
          const editing=!!prior&&d.editingPrompt;
          const changedText=editing&&d.prompt.trim()!==original.idea.trim()&&!!d.prompt.trim();
          const changedStyle=editing&&(d.visualStyle||'')!==original.visualStyle;
          const fresh=id==='regenerate'||(editing&&!changedText&&!changedStyle&&!d.photo);
          const mode=changedStyle?'style_transform':fresh?'fresh_regeneration':editing?'content_edit':'create';
          if(prior&&!d.editingPrompt&&!confirmRevision())return;
          const channels=d.channels.length?d.channels:s.active?s.accounts.map(a=>a.platform):[];
          const ratio=formatFor(d.prompt,channels,d.ratio);
          const text=s.guest&&id==='regenerate'?splitStyledIdea(prior.idea).idea:s.guest?[d.prompt.trim(),d.cta&&'CTA: '+d.cta,d.background&&'Color: '+d.background,d.tone&&'Tono: '+d.tone].filter(Boolean).join('\n'):d.prompt.trim();
          const effectiveText=editing&&!changedText?original.idea:d.evProduct&&!prior?'Foto de producto. Muestra únicamente el producto descrito, sin texto publicitario. '+text:text;
          const styleTransform=mode==='style_transform';
          return task('Creando tu imagen…',async()=>{
            const styled=styledIdea(effectiveText,d.visualStyle);
            const item=await api.generate(styled,ratio,prior?.id,d.photo,fresh||styleTransform,mode);
            if(!same())return;
            d.drafts=s.guest?item.drafts:[{id:item.id,name:effectiveText.slice(0,80)},...d.drafts.filter(x=>x.id!==prior?.id)];
            display(item);
          });
        }
        case 'save':return task('Guardando en galería…',async()=>{
          const item=d.preview;
          if(item.imported)await api.upload(item,d.name.trim()||item.name);
          else{
            const result=await api.save(item,d.name);
            if(!same())return;
            if(s.guest&&result.pending)return;
            if(!result.saved)throw Error('No se pudo confirmar el guardado. Comprueba tu galería.');
            if(s.guest)d.claimed=true;
            d.lastSaved={id:item.id,url:item.url};
            d.quota=result.quota;d.drafts=d.drafts.filter(x=>x.id!==item.id);
            item.saved=true;item.approved=true;d.galleryLoaded=false;d.more=false;
            s.item=null;
            return;
          }
          let note='Guardado en galería.';
          if(!s.guest&&/^data:image\//.test(item.url||'')){
            try{await makeSizeCopies(api,item.url,d.name.trim()||item.name);note='Guardado en galería con sus copias por medida.'}
            catch{note='Flyer guardado. Las copias por medida no se crearon; hazlo en Pautar.'}
          }
          if(!current())return;
          Object.assign(d,{preview:null,prompt:'',editingPrompt:false,galleryLoaded:false,photo:undefined,ratio:'',more:false,name:''});
          s.item=null;ctx.notice(note);d.busy='';ctx.go('gallery');
        });
      }
      ctx.render();
    };
  });
}

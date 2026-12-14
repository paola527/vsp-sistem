import { esc, icon, networks, logo, labels } from './ui.mjs';

const formats = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime';
const normalize = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function action(id, label, glyph, {disabled=false, selected=false, primary=false, compact=false}={}) {
  return `<button type="button" data-studio="${id}" class="est-act ${primary?'primary':''} ${selected?'selected':''}"
    ${disabled?'disabled':''} aria-label="${esc(label)}" ${compact?`title="${esc(label)}"`:''}>
    ${icon(glyph,compact?24:21)}${compact?'':`<span>${esc(label)}</span>`}</button>`;
}

function platforms(s, key) {
  const choices = s.studio[key];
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

function creator(s) {
  const d = s.studio;
  const prompt = `<div class="est-prompt">
    <textarea data-field="prompt" aria-label="Describe tu flyer" placeholder="Describe tu flyer. Incluye el mensaje, los colores y la promoción que quieres destacar.">${esc(d.prompt)}</textarea>
    ${action('clip','Adjuntar','Paperclip',{compact:true,selected:d.attach})}
    ${d.attach?`<div class="est-pop">
      ${action('photos','Fotos y videos','Images')}${action('files','Archivos','Files')}
      <input hidden type="file" data-source="photos" accept="image/*,video/*">
      <input hidden type="file" data-source="files" accept="${formats}">
    </div>`:''}
  </div>`;
  const preview = d.preview;
  const imported = preview?.imported;
  return `<div class="stack est-create">
    <div class="grid2">
      ${action('open','Generar flyer','ImagePlus',{selected:d.open,disabled:!!d.busy})}
      ${action('platforms','Seleccionar plataformas','Share2',{disabled:!d.open||!!d.busy,selected:d.open&&d.platforms})}
    </div>
    ${!d.open?'':`
      ${d.platforms?platforms(s,'channels'):''}
      ${d.busy?progress(d.busy):preview?`
        <div class="est-media">${media(preview)}</div>
        <label>Nombre de la pieza<input data-field="name" maxlength="140" value="${esc(d.name)}"></label>
        ${imported?'<small class="muted">Importación sin créditos de generación. El original se conserva.</small>':''}
      `:prompt}
      ${!imported?'<small class="muted">La publicidad se creará automáticamente en los formatos y tamaños correspondientes a las plataformas seleccionadas arriba.</small>':''}
      <div class="est-actions est-creative">
        ${action('generate','Generar','WandSparkles',{primary:!preview,disabled:!!preview||!!d.busy})}
        ${action('edit','Editar','Pencil',{disabled:!preview||!!d.busy})}
        ${action('regenerate','Regenerar','RefreshCw',{disabled:!preview||imported||!!d.busy})}
        ${action('save','Guardar','Save',{primary:!!preview,disabled:!preview||!!d.busy})}
      </div>`}
  </div>`;
}

function animation(d) {
  return `<div class="stack box est-anim">
    <label>Instrucciones de animación
      <textarea rows="3" data-field="motion" maxlength="300" placeholder="Describe el movimiento para los cinco segundos de video.">${esc(d.motion)}</textarea>
    </label>
    ${d.busy?progress(d.busy):d.video?`<div class="est-media">${media(d.video)}</div>`:''}
    <div class="grid3">
      ${d.video?action('play','Reproducir','Play'):action('start','Animar','WandSparkles',{disabled:!!d.busy,primary:true})}
      ${action('redo','Regenerar','RefreshCw',{disabled:!d.video||!!d.busy})}
      ${action('save-video','Guardar','Save',{disabled:!d.video||!!d.busy,primary:!!d.video})}
    </div>
  </div>`;
}

function gallery(s) {
  const d = s.studio;
  if (!s.item) return `<div class="stack">
    <label class="est-search">${icon('Search',22)}
      <input type="search" data-field="search" placeholder="Buscar campaña..." aria-label="Buscar campaña" value="${esc(d.search)}">
    </label>
    <div class="est-gallery">${s.items.map((item,i)=>`
      <button type="button" data-piece="${i}" aria-label="${esc(item.name)}" title="${esc(item.name)}">
        <span>${media(item,true)}${item.type==='video'?icon('Play',18):''}</span>
        <b>${esc(item.name)}</b>
      </button>`).join('')}</div>
    <div class="est-empty muted" role="status" ${s.items.length?'hidden':''}>
      ${icon('GalleryHorizontal',38)}<span>${s.items.length?'Ninguna pieza coincide con la búsqueda.':'Guarda tu primer flyer o adjunta una foto o un video desde Publicidad.'}</span>
    </div>
  </div>`;

  const item=s.item;
  return `<div class="stack">
    <div class="est-heading">
      ${action('back','Volver a Galería','ArrowLeft',{compact:true,disabled:!!d.busy})}
      <strong title="${esc(item.name)}">${esc(item.name)}</strong>
      ${platforms(s,'targets')}
    </div>
    <div class="est-media">${media(item)}</div>
    ${action('version','Editar','Pencil',{disabled:!!d.busy,selected:d.editing})}
    ${d.editing?`<div class="stack box">
      <label>Nombre de la nueva versión<input data-field="version" maxlength="140" value="${esc(d.version)}"></label>
      <small class="muted">Guardar crea una copia. La pieza original permanece en Galería.</small>
      ${action('save-version','Guardar','Save',{primary:true,disabled:!!d.busy})}
    </div>`:''}
    <div class="est-actions est-tools">
      ${action('animate','Animar','WandSparkles',{disabled:item.type!=='image'||!!d.busy,selected:d.animate})}
      ${action('schedule','Programar','CalendarClock',{disabled:!!d.busy})}
      ${action('campaign','Pautar','Megaphone',{disabled:!!d.busy})}
      ${action('publish','Publicar','Send',{disabled:!!d.busy})}
      ${action('agent','Agente IA','Bot',{disabled:!!d.busy})}
    </div>
    ${d.animate?animation(d):''}
  </div>`;
}

export function estudio(s) {
  s.studio ??= { open:false, platforms:false, attach:false, channels:[], targets:[], prompt:'', search:'', motion:'' };
  return s.screen==='ads' ? creator(s) : gallery(s);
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
      if(input.dataset.field==='search') filter();
    };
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
        if(s.studio===d){d.preview=item;d.name=item.name;}
      } catch(error){if(s.studio===d)ctx.notice(error.message);}
      finally{if(s.studio===d){d.busy='';ctx.render();}}
    };
  });
  root.querySelectorAll('[data-piece]').forEach(piece=>{
    piece.onclick=()=>{
      s.item=s.items[piece.dataset.piece];
      Object.assign(d,{editing:false,animate:false,targets:[],video:null,motion:''});
      ctx.render();
    };
  });
  root.querySelectorAll('[data-studio]').forEach(button=>{
    button.onclick=()=>{
      if(d.busy)return;
      const id=button.dataset.studio;
      switch(id){
        case 'open': d.open=!d.open;d.attach=false;break;
        case 'platforms': d.platforms=!d.platforms;d.attach=false;break;
        case 'clip': d.attach=!d.attach;break;
        case 'photos': case 'files': return root.querySelector(`[data-source="${id}"]`).click();
        case 'edit': d.preview=null;break;
        case 'back': s.item=null;break;
        case 'version': d.editing=!d.editing;d.animate=false;d.version=(s.item.name+' · copia').slice(0,140);break;
        case 'animate': d.animate=!d.animate; d.editing=false;break;
        case 'play': return root.querySelector('.est-anim video')?.play().catch(()=>ctx.notice('No se pudo reproducir el video.'));
        case 'schedule': case 'campaign': case 'publish': s.intent=id;return ctx.go('pautar');
        case 'agent': return ctx.go('agent');
        case 'generate': case 'regenerate':
          if(!d.channels.length){d.platforms=true;ctx.render();return ctx.notice('Selecciona al menos una plataforma.');}
          if(!d.prompt.trim())return ctx.notice('Describe tu flyer antes de generarlo.');
          return ctx.notice('La generación está pendiente de integración.');
        case 'start': case 'redo':
          if(!d.motion.trim())return ctx.notice('Describe el movimiento del video.');
          return ctx.notice('El motor de animación aún no está habilitado.');
        case 'save': case 'save-video': case 'save-version':
          return ctx.notice('El guardado todavía no está conectado a tu negocio.');
      }
      ctx.render();
    };
  });
}

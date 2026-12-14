import {studioClient,balance,confirmRevision,animate} from './flyer.mjs';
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
    <textarea data-field="prompt" maxlength="2000" aria-label="Describe tu flyer" placeholder="Describe tu flyer. Incluye el mensaje, los colores y la promoción que quieres destacar.">${esc(d.prompt)}</textarea>
    ${d.preview?'':action('clip','Adjuntar','Paperclip',{compact:true,selected:d.attach})}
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
      <div class="box stack">
        <strong role="status">${esc(balance(d.quota,preview?.revisions))}</strong>
        <small>Editar y regenerar comparten cinco revisiones. Solo consumes un flyer al guardarlo.</small>
        ${d.quota&&!d.quota.plan&&s.tenant?.role==='owner'?`<a data-plan-link target="_blank" rel="noopener" href="/landing?cuenta=${encodeURIComponent(s.tenant.id)}#planes">Elegir plan o aplicar cupón</a>`:''}
        ${action('refresh','Actualizar saldo y borradores','RefreshCw',{disabled:!!d.busy})}
        ${d.drafts?.length?`<label>Recuperar borrador<select data-draft ${d.busy?'disabled':''}><option value="">Elegir diseño</option>${d.drafts.map(x=>`<option value="${esc(x.id)}" ${x.id===preview?.id?'selected':''}>#${esc(x.id)} · ${esc(x.name)}</option>`).join('')}</select></label>`:''}
      </div>
      ${d.busy?progress(d.busy):''}
      ${preview?`<div class="est-media">${media(preview)}</div>
        <label>Nombre de la pieza<input data-field="name" maxlength="140" value="${esc(d.name)}"></label>
        ${imported?'<small>El original se conserva. La importación no consume flyers.</small>':''}
        ${preview.type==='image'?action('animate-preview','Animar','WandSparkles',{disabled:!!d.busy}):''}
        <div class="flyer-motion"></div>
        ${action('new','Nuevo flyer','ImagePlus',{disabled:!!d.busy})}`:''}
      ${(!preview||d.editingPrompt)&&!d.busy?`${prompt}
        <label>Proporción<select data-field="ratio">${['1:1','4:5','9:16','16:9'].map(r=>`<option ${d.ratio===r?'selected':''}>${r}</option>`).join('')}</select></label>`:''}
      <div class="est-actions est-creative">
        ${action('generate',d.editingPrompt?'Aplicar edición':'Generar','WandSparkles',{primary:!preview||d.editingPrompt,disabled:!!d.busy||!!preview&&!d.editingPrompt||!d.quota?.remaining||preview?.revisions>=5})}
        ${action('edit','Editar','Pencil',{disabled:!preview||!!d.busy||preview?.revisions>=5||!imported&&!d.quota?.remaining})}
        ${action('regenerate','Regenerar','RefreshCw',{disabled:!preview||imported||!!d.busy||preview?.revisions>=5||!d.quota?.remaining})}
        ${action('save','Guardar','Save',{primary:!!preview,disabled:!preview||!!d.busy||!imported&&!d.quota?.remaining})}
      </div>
      <details><summary>Alternativa voluntaria</summary><a href="https://flow.google.com/" target="_blank" rel="noopener noreferrer">Abrir Google Flow</a></details>`}
  </div>`;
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
    ${action('version',item.creationId?'Nueva pieza a partir del título':'Editar','Pencil',{disabled:!!d.busy})}
    <div class="est-actions est-tools">
      ${action('animate',item.motion==='reveal'?'Reproducir animación':'Animar','WandSparkles',{disabled:item.type!=='image'||!!d.busy,selected:d.animate})}
      ${action('schedule','Programar','CalendarClock',{disabled:!!d.busy})}
      ${action('campaign','Pautar','Megaphone',{disabled:!!d.busy})}
      ${action('publish','Publicar','Send',{disabled:!!d.busy})}
      ${action('agent','Agente IA','Bot',{disabled:!!d.busy})}
    </div>
    <div class="flyer-motion"></div>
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
        if(s.studio===d){d.preview=item;d.name=item.name;d.editingPrompt=false;}
      } catch(error){if(s.studio===d)ctx.notice(error.message);}
      finally{if(s.studio===d){d.busy='';ctx.render();}}
    };
  });
  const api=d.client??=studioClient(String(s.tenant.id),String(s.active.brandId),s.active.key);
  const current=()=>s.studio===d&&ctx.live();
  const task=async(label,work)=>{
    if(d.busy)return;
    d.busy=label;ctx.render();
    try{await work()}
    catch(error){
      if(current())ctx.notice(error.message);
      if(error.status===409&&current())await list(false).catch(()=>{});
    }
    finally{d.busy='';if(current())ctx.render()}
  };
  const display=item=>{
    Object.assign(d,{preview:item,name:(item.idea||d.prompt).slice(0,140),quota:item.quota,editingPrompt:false,attach:false});
    if(item.idea)d.prompt=item.idea;
    if(item.aspectRatio)d.ratio=item.aspectRatio;
  };
  const list=async(restore)=>{
    const data=await api.list();
    if(!current())return;
    d.drafts=data.drafts;d.quota=data.quota;
    if(restore&&!d.preview&&!d.prompt.trim()&&d.drafts.length){
      const item=await api.recover(d.drafts[0].id);
      if(current())display(item);
    }
  };
  const reload=async()=>{
    const result=await api.gallery();
    if(current())s.items=result.items.map(item=>item.id===d.lastSaved?.id?{...item,url:d.lastSaved.url}:item);
  };
  if(s.screen==='ads'&&d.open&&!d.quota&&!d.requested){
    d.requested=true;void task('Buscando borradores…',()=>list(true));return;
  }
  if(s.screen==='gallery'&&!d.galleryLoaded&&!d.busy){
    d.galleryLoaded=true;void task('Abriendo galería…',reload);return;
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
      const {item}=await api.source(s.items[piece.dataset.piece].id);
      if(!current())return;
      s.item=item;
      Object.assign(d,{editing:false,animate:false,targets:[],video:null,motion:''});
    });
  });
  root.querySelectorAll('[data-studio]').forEach(button=>{
    button.onclick=()=>{
      if(d.busy||!current())return;
      const id=button.dataset.studio;
      switch(id){
        case 'open': d.open=!d.open;d.attach=false;if(d.open)d.requested=false;break;
        case 'refresh': return task('Actualizando…',s.screen==='gallery'?reload:()=>list(false));
        case 'new': Object.assign(d,{preview:null,name:'',prompt:'',editingPrompt:false,attach:false});break;
        case 'platforms': d.platforms=!d.platforms;d.attach=false;break;
        case 'clip': d.attach=!d.attach;break;
        case 'photos': case 'files': return root.querySelector('[data-source="'+id+'"]').click();
        case 'edit':
          if(d.preview.imported){d.preview=null;break}
          if(!confirmRevision())return;
          d.editingPrompt=true;ctx.render();root.querySelector('[data-field=prompt]')?.focus();return;
        case 'back': s.item=null;break;
        case 'version':
          if(s.item.creationId){
            Object.assign(d,{open:true,preview:null,prompt:s.item.name,editingPrompt:false,requested:false});
            return ctx.go('ads');
          }
          return ctx.notice('La pieza importada se conserva. Adjunta una nueva versión desde Publicidad.');
        case 'animate': case 'animate-preview': {
          const item=id==='animate'?s.item:d.preview,host=root.querySelector('.flyer-motion');
          button.disabled=true;
          item.motion='reveal';
          animate(item.url,host).then(()=>{
            if(current()&&host.isConnected)ctx.notice('Animación local lista.');
          }).catch(()=>{if(current())ctx.notice('No se pudo reproducir la animación.')}).finally(()=>button.disabled=false);
          return;
        }
        case 'schedule': case 'campaign': case 'publish': s.intent=id;return ctx.go('pautar');
        case 'agent': return ctx.go('agent');
        case 'generate': case 'regenerate':{
          if(!d.prompt.trim())return ctx.notice('Describe tu flyer antes de generarlo.');
          const prior=d.preview;
          if(prior&&!d.editingPrompt&&!confirmRevision())return;
          const ratio=d.ratio||'1:1';
          return task('Generando imagen con Gemini…',async()=>{
            const item=await api.generate(d.prompt.trim(),ratio,prior?.id);
            if(!current())return;
            d.drafts=[{id:item.id,name:d.prompt.slice(0,80)},...d.drafts.filter(x=>x.id!==prior?.id)];
            display(item);
          });
        }
        case 'save':return task('Guardando en galería…',async()=>{
          const item=d.preview;
          if(item.imported)await api.upload(item,d.name.trim()||item.name);
          else{
            const result=await api.save(item,d.name);
            if(!current())return;
            d.lastSaved={id:item.id,url:item.url};
            d.quota=result.quota;d.drafts=d.drafts.filter(x=>x.id!==item.id);
          }
          if(!current())return;
          Object.assign(d,{preview:null,prompt:'',editingPrompt:false,galleryLoaded:false});
          s.item=null;ctx.notice('Guardado en galería.');d.busy='';ctx.go('gallery');
        });
      }
      ctx.render();
    };
  });
}

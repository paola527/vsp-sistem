const byId = id => document.getElementById(id);
const brands = ['Marca 1', 'Marca 2'];
const seed = [
  { title: 'Colección de temporada', brand: 'Marca 1', network: 'Instagram', conversions: 0, cost: 4500, income: 13500 },
  { title: 'Búsqueda de marca', brand: 'Marca 2', network: 'Google Ads', conversions: 0, cost: 3200, income: 12800 },
  { title: 'Lanzamiento de catálogo', brand: 'Marca 1', network: 'Meta Ads', conversions: 0, cost: 2300, income: 6900 }
];
const key = 'vsp-sistem.panel.v1';
let state = { rows: seed.slice(), currency: 'MXN', brands: brands.slice(), accounts: [] };

try {
  const saved = JSON.parse(localStorage.getItem(key));
  if (saved && Array.isArray(saved.rows) && ['MXN', 'USD', 'EUR'].includes(saved.currency)) {
    state = {
      rows: saved.rows,
      currency: saved.currency,
      brands: Array.isArray(saved.brands) && saved.brands.length ? saved.brands : brands.slice(),
      accounts: Array.isArray(saved.accounts) ? saved.accounts : []
    };
  }
} catch {
  byId('status').textContent = 'Almacenamiento local restringido.';
}

function updateBrands() {
  state.brands ??= brands.slice();
  byId('accountBrand').replaceChildren(...state.brands.map(b => new Option(b, b)));
  const selected = byId('filter').value;
  byId('filter').replaceChildren(new Option('Todas las cuentas', ''), ...state.brands.map(b => new Option(b, b)));
  byId('filter').value = state.brands.includes(selected) ? selected : '';
  byId('form').elements.brand.replaceChildren(...state.brands.map(b => new Option(b, b)));
}

byId('brandForm').onsubmit = event => {
  event.preventDefault();
  const input = event.target.elements.brandName;
  const name = input.value.trim();
  if (!name || state.brands.some(b => b.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    input.setCustomValidity('Escribe un nombre nuevo para la marca.');
    input.reportValidity();
    return;
  }
  state.brands.push(name);
  updateBrands();
  byId('filter').value = name;
  input.value = '';
  byId('status').textContent = 'Marca agregada.';
  save();
  render();
};

byId('brandForm').elements.brandName.oninput = event => event.target.setCustomValidity('');

const pad = n => String(n).padStart(2, '0');
function calendarKey(date) {
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

const currentDate = new Date();
let month = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);

function selectDate(key) {
  byId('day').value = key;
  if (key) month = new Date(key + 'T12:00:00');
  month.setDate(1);
  render();
}

function drawMonth(rows) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const counts = new Map();
  for (const campaign of rows) {
    if (!campaign.scheduled) continue;
    const cKey = campaign.scheduled.slice(0, 10);
    counts.set(cKey, (counts.get(cKey) || 0) + 1);
  }
  byId('monthTitle').textContent = month.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  const grid = byId('monthGrid');
  grid.replaceChildren();
  for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
  for (let d = 1; d <= days; d++) {
    const cKey = calendarKey(new Date(month.getFullYear(), month.getMonth(), d));
    const button = document.createElement('button');
    button.type = 'button';
    const count = counts.get(cKey) || 0;
    button.textContent = d;
    if (count) {
      const marker = document.createElement('small');
      marker.textContent = count;
      button.append(marker);
    }
    button.setAttribute('aria-label', cKey + ' · ' + count + ' campañas');
    button.setAttribute('aria-pressed', String(cKey === byId('day').value));
    if (cKey === calendarKey(new Date())) button.setAttribute('aria-current', 'date');
    button.onclick = () => selectDate(cKey);
    grid.append(button);
  }
  byId('agendaTitle').textContent = byId('day').value
    ? 'Campañas del ' + byId('day').value.split('-').reverse().join('/')
    : 'Todas las campañas';
}

for (const [id, step] of [['prevMonth', -1], ['nextMonth', 1]]) {
  byId(id).onclick = () => {
    month = new Date(month.getFullYear(), month.getMonth() + step, 1);
    byId('day').value = '';
    render();
  };
}
byId('today').onclick = () => selectDate(calendarKey(new Date()));
byId('allDays').onclick = () => selectDate('');
byId('day').onchange = () => selectDate(byId('day').value);

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    byId('status').textContent = 'Los cambios solo estarán disponibles durante esta sesión.';
  }
}

function row(title, detail, value) {
  const div = document.createElement('div');
  div.className = 'row';
  const group = document.createElement('div');
  for (const [tag, content] of [['strong', title], ['span', detail]]) {
    const node = document.createElement(tag);
    node.textContent = content;
    group.append(node);
  }
  const amount = document.createElement('em');
  amount.textContent = value;
  div.append(group, amount);
  return div;
}

function render() {
  const brand = byId('filter').value;
  if (brand) byId('accountBrand').value = brand;
  showDirectory(brand);
  const rows = state.rows.filter(r => !brand || r.brand === brand);
  const money = n => new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: state.currency,
    currencyDisplay: 'code'
  }).format(n / ({ MXN: 1, USD: 20, EUR: 22 }[state.currency]));
  const cost = rows.reduce((sum, r) => sum + Number(r.cost || 0), 0);
  byId('currency').value = state.currency;
  byId('spend').textContent = money(cost);
  byId('roas').textContent = cost ? (rows.reduce((sum, r) => sum + Number(r.income || 0), 0) / cost).toFixed(2) + '×' : '—';
  byId('count').textContent = rows.length;
  byId('conversions').textContent = rows.reduce((sum, r) => sum + Number(r.conversions || 0), 0);
  const day = byId('day').value;
  drawMonth(rows);
  const visible = rows.filter(r => !day || r.scheduled?.slice(0, 10) === day);
  byId('rows').replaceChildren(...visible.map(r => {
    const detail = [r.brand, r.network, r.accountId, r.scheduled?.replace('T', ' ')].filter(Boolean).join(' · ');
    const item = row(r.title, detail, money(Number(r.cost || 0)));
    if (r.image) {
      const img = document.createElement('img');
      img.src = r.image;
      img.alt = 'Creativo de ' + r.title;
      img.width = 64;
      item.firstChild.append(img);
    }
    return item;
  }));
  if (!visible.length) byId('rows').textContent = 'Sin campañas para esta selección.';
  byId('accounts').replaceChildren(...state.brands.filter(b => !brand || b === brand).map(b => {
    const campaigns = rows.filter(r => r.brand === b);
    return row(b, [...new Set(campaigns.map(r => r.network))].join(' · ') || 'Sin redes registradas', campaigns.length + ' camp.');
  }));
}

byId('filter').onchange = render;
byId('currency').onchange = e => {
  state.currency = e.target.value;
  save();
  render();
};

byId('new').onclick = () => {
  byId('form').reset();
  byId('form').elements.brand.value = byId('filter').value || state.brands[0] || brands[0];
  if (byId('day').value) byId('form').elements.scheduled.value = byId('day').value + 'T09:00';
  byId('modal').showModal();
};

byId('cancel').onclick = () => byId('modal').close();

byId('form').onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  data.title = data.title.trim();
  if (!data.title) {
    event.target.elements.title.focus();
    return;
  }
  const file = byId('picture').files[0];
  if (file) {
    if (file.size > 300000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('Elige una imagen PNG, JPEG o WebP de hasta 300 KB.');
      return;
    }
    const submit = event.submitter;
    if (submit) submit.disabled = true;
    try {
      data.image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    } catch {
      alert('No se pudo leer la imagen.');
      return;
    } finally {
      if (submit) submit.disabled = false;
    }
  }
  const scheduledDate = data.scheduled ? data.scheduled.slice(0, 10) : '';
  if (scheduledDate) {
    byId('day').value = scheduledDate;
    month = new Date(scheduledDate.slice(0, 7) + '-01T12:00:00');
  }
  state.rows.unshift({
    ...data,
    conversions: Number(data.conversions || 0),
    cost: Number(data.cost || 0),
    income: Number(data.income || 0)
  });
  if (byId('filter').value) byId('filter').value = data.brand;
  byId('status').textContent = 'Campaña guardada.';
  save();
  render();
  byId('modal').close();
};

byId('reset').onclick = () => {
  if (!confirm('¿Eliminar las campañas locales y recuperar los datos de ejemplo?')) return;
  state = { rows: seed.slice(), currency: 'MXN', brands: brands.slice(), accounts: [] };
  updateBrands();
  byId('day').value = '';
  byId('filter').value = '';
  byId('status').textContent = 'Datos de ejemplo restablecidos.';
  save();
  render();
};

updateBrands();
render();

const managers = [
  ['Facebook e Instagram', 'https://adsmanager.facebook.com/'],
  ['Google y YouTube', 'https://ads.google.com/ups/routing?source=206&subid=xs-ip-gemini-adlt'],
  ['TikTok', 'https://ads.tiktok.com/'],
  ['LinkedIn', 'https://www.linkedin.com/campaignmanager/'],
  ['X', 'https://ads.x.com/']
];
for (const [name, url] of managers) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = name + ' ↗';
  document.getElementById('channels').append(link);
}

function showDirectory(brand) {
  const entries = (state.accounts || []).filter(a => !brand || a.brand === brand);
  byId('directory').replaceChildren(...entries.map(a => {
    const item = row(a.alias, a.brand + ' · ' + a.provider, '');
    for (const [label, url] of [['Perfil', a.profile], ['Administrador', a.manager]]) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      item.lastChild.append(link, ' ');
    }
    return item;
  }));
}

byId('adAccount').onsubmit = event => {
  event.preventDefault();
  const account = {
    brand: byId('accountBrand').value,
    provider: byId('provider').value,
    alias: byId('alias').value.trim()
  };
  const domains = account.provider === 'Facebook' ? ['facebook.com', 'instagram.com', 'meta.com'] : ['tiktok.com'];
  for (const field of ['profile', 'manager']) {
    const url = new URL(byId(field).value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !domains.some(d => url.hostname === d || url.hostname.endsWith('.' + d))) {
      alert('Usa el enlace HTTPS oficial de la plataforma seleccionada.');
      return;
    }
    account[field] = url.href;
  }
  state.accounts ??= [];
  const i = state.accounts.findIndex(a => a.brand === account.brand && a.provider === account.provider && a.manager === account.manager);
  if (i < 0) state.accounts.push(account);
  else state.accounts[i] = account;
  byId('filter').value = account.brand;
  byId('status').textContent = 'Cuenta registrada.';
  save();
  render();
  event.target.reset();
  byId('accountBrand').value = account.brand;
};

const art=byId('art'),ctx=art.getContext('2d'),brief=byId('brief');
const RENDER_API_BASE='https://vsp-sistem.onrender.com';
const MAX_ATTEMPTS=3;
let assetUrl='',currentBlob=null,attemptCount=0,referenceDataUrl='',busy=false,referenceReading=false;
const refEmpty='Sin archivo adjunto (PNG, JPG o WebP · máx. 1.5 MB)';
function setStep(step){
  for(const [id,n] of [['brief',1],['vspScreenPreview',2],['vspScreenDone',3]])byId(id).hidden=step!==n;
  document.querySelectorAll('[data-vsp-pill]').forEach(p=>{const active=Number(p.dataset.vspPill)===step;p.classList.toggle('active',active);if(active)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');});
}
function syncStudioBrands(){
  const select=byId('vspBrand'), prior=select.value;
  const names=[...new Set(['VSP SISTEM',...state.brands,'OMMI Cevichería','Farma Diab'])];
  select.replaceChildren(...names.map(n=>new Option(n,n)));
  select.value=names.includes(prior)?prior:(byId('filter').value||'VSP SISTEM');
}
function updateRegenUi(){
  const remaining=Math.max(0,MAX_ATTEMPTS-attemptCount);
  byId('vspAttemptBadge').textContent='Intento '+attemptCount+' de '+MAX_ATTEMPTS;
  byId('vspBtnRegen').disabled=busy||remaining===0;
  byId('vspBtnRegen').textContent=remaining?'Regenerar (quedan '+remaining+')':'Límite de 3 intentos alcanzado';
  byId('vspBtnGenerate').disabled=busy||referenceReading||remaining===0;
  byId('vspBtnBack').disabled=busy;
  byId('vspBtnSave').disabled=busy||!currentBlob||!byId('approve').checked;
}
function resetPreview(){
  byId('approve').checked=false;byId('approve').disabled=true;byId('export').hidden=true;byId('export').removeAttribute('href');
  byId('clip').pause();byId('clip').removeAttribute('src');byId('clip').hidden=true;art.hidden=true;
  if(assetUrl.startsWith('blob:'))URL.revokeObjectURL(assetUrl);
  assetUrl='';currentBlob=null;updateRegenUi();
}
function dataUrlToBlob(value){
  const m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(value||''));
  if(!m)throw Error('Formato de imagen inválido.');
  const bin=atob(m[2].replace(/\s/g,'')),bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  return new Blob([bytes],{type:m[1]});
}
function loadImage(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('No se pudo cargar la imagen generada.'));img.src=src;});}
function canvasPng(){return new Promise((resolve,reject)=>art.toBlob(b=>b?resolve(b):reject(Error('No se pudo preparar PNG.')),'image/png'));}
let creativeToken = '';
async function loadCreativeLogin() {
  const status = byId('creative-access');
  try {
    const res = await fetch(new URL('/api/creative-login', RENDER_API_BASE));
    const { clientId } = await res.json();
    if (!clientId) throw Error();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    google.accounts.id.initialize({ client_id: clientId, callback: result => {
      creativeToken = result.credential;
      status.textContent = 'Sesión iniciada.';
    } });
    google.accounts.id.renderButton(byId('creative-login'), { type: 'standard' });
    status.textContent = 'Inicia sesión con tu cuenta autorizada para generar.';
  } catch {
    status.textContent = 'Acceso de Google no disponible. Revisa la configuración del servidor.';
  }
}
loadCreativeLogin();


async function generate(){
  if(busy||referenceReading||attemptCount>=MAX_ATTEMPTS)return;
  const prompt=byId('copy').value.trim();if(!prompt)return;
  if(!creativeToken){byId('hint').textContent='Inicia sesión con Google antes de generar.';return;}
  if(byId('kind').value!=='image'){byId('hint').textContent='Seedance no disponible.';return;}
  busy=true;resetPreview();attemptCount++;setStep(2);updateRegenUi();
  const controls=[...brief.elements,byId('filter')];controls.forEach(el=>el.disabled=true);
  try{
    byId('hint').textContent='Generando diseño con IA (intento '+attemptCount+' de 3)…';
    const res=await fetch(new URL('/api/byteplus/flyer',RENDER_API_BASE),{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+creativeToken},
      body:JSON.stringify({prompt:prompt+'\nMarca: '+byId('vspBrand').value+'\nCTA: '+byId('cta').value.trim()+'\nColor: '+byId('color').value,referenceImage:referenceDataUrl||null})
    });
    const data=await res.json().catch(()=>({error:'Servidor HTTP '+res.status}));
    if(!res.ok||!data.ok||!data.imageUrl)throw Error(data.error||'No se pudo generar el diseño.');
    const source=URL.createObjectURL(dataUrlToBlob(data.imageUrl));
    try{const image=await loadImage(source);art.width=image.naturalWidth;art.height=image.naturalHeight;ctx.drawImage(image,0,0);currentBlob=await canvasPng();}finally{URL.revokeObjectURL(source);}
    assetUrl=URL.createObjectURL(currentBlob);art.hidden=false;
    byId('export').href=assetUrl;byId('export').download='vsp-anuncio-'+Date.now()+'.png';byId('approve').disabled=false;
    byId('hint').textContent='Revisa el resultado. Aprueba para guardar o regenerar.';
  }catch(e){resetPreview();byId('hint').textContent=e.message;}
  finally{busy=false;controls.forEach(el=>el.disabled=false);updateRegenUi();}
}
async function saveFile(){
  if(!currentBlob||!assetUrl||!byId('approve').checked||busy)return;
  const name='vsp-anuncio-'+Date.now()+'.png';
  try{
    const file=new File([currentBlob],name,{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      try{await navigator.share({files:[file],title:'Diseño VSP SISTEM'});setStep(3);byId('hint').textContent='Operación de compartir terminada. Verifica que la imagen esté en Fotos o Archivos.';return;}
      catch(e){if(e.name==='AbortError'){byId('hint').textContent='Guardado cancelado.';return;}}
    }
    const link=document.createElement('a');link.href=assetUrl;link.download=name;document.body.append(link);link.click();link.remove();setStep(3);byId('hint').textContent='Descarga solicitada. Comprueba el archivo en tu dispositivo.';
  }catch(e){byId('hint').textContent=e.message;}
}
brief.onsubmit=e=>{e.preventDefault();generate();};
byId('copy').oninput=()=>{byId('copy-count').textContent=byId('copy').value.length+' / 300 caracteres';};
byId('vspRefImage').onchange=async e=>{
  const file=e.target.files?.[0];referenceDataUrl='';byId('vspRefName').textContent=refEmpty;
  if(!file)return;
  if(file.size>1500000||!['image/png','image/jpeg','image/webp'].includes(file.type)){e.target.value='';byId('hint').textContent='Imagen inválida o mayor a 1.5 MB.';return;}
  referenceReading=true;updateRegenUi();
  try{referenceDataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(Error('No se pudo leer el adjunto.'));reader.readAsDataURL(file);});byId('vspRefName').textContent='Adjunto: '+file.name;}
  catch(e){byId('hint').textContent=e.message;}finally{referenceReading=false;updateRegenUi();}
};
byId('vspBtnRegen').onclick=generate;
byId('approve').onchange=()=>{byId('export').hidden=!byId('approve').checked;updateRegenUi();};
byId('vspBtnSave').onclick=saveFile;
byId('vspBtnBack').onclick=()=>{resetPreview();setStep(1);byId('hint').textContent=attemptCount>=MAX_ATTEMPTS?'Límite alcanzado. Crea otra imagen desde el botón siguiente.':'Edita tu prompt. Se conserva el conteo de intentos.';if(attemptCount>=MAX_ATTEMPTS)setStep(3);};
byId('vspBtnNew').onclick=()=>{brief.reset();attemptCount=0;referenceDataUrl='';byId('vspRefName').textContent=refEmpty;byId('copy-count').textContent='0 / 300 caracteres';resetPreview();syncStudioBrands();setStep(1);byId('hint').textContent='Describe tu nueva idea.';};
byId('vspBtnReturn').onclick=()=>setStep(assetUrl?2:1);
byId('filter').addEventListener('change',()=>{if(!busy){syncStudioBrands();if(byId('filter').value)byId('vspBrand').value=byId('filter').value;}});
byId('brandForm').addEventListener('submit',()=>syncStudioBrands());
syncStudioBrands();setStep(1);updateRegenUi();

const sectionLinks = [...document.querySelectorAll('.section-nav a')];
function markSection(hash) {
  const current = sectionLinks.find(link => link.hash === hash) || sectionLinks[0];
  for (const link of sectionLinks) {
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
markSection(location.hash);
window.addEventListener('hashchange', () => markSection(location.hash));
byId('copy').addEventListener('input', event => {
  const field = event.target;
  byId('copy-count').textContent = field.value.length + ' / ' + field.maxLength + ' caracteres';
});

/* VSP Social. No tokens stored in localStorage. */
let socialSession='',socialPages=[],socialImage='',socialBusy=false,socialPopup=null,socialRead=0;
const socialOrigin=new URL(RENDER_API_BASE).origin;
const socialStatus=message=>{byId('socialStatus').textContent=message;};
async function socialRequest(path,body){
  if(!creativeToken)throw Error('Inicia sesión con Google.');
  const res=await fetch(new URL('/api/social/'+path,RENDER_API_BASE),{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+creativeToken,'Content-Type':'application/json','X-VSP-Social-Session':socialSession},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await res.json().catch(()=>({error:'Servidor HTTP '+res.status}));
  if(!res.ok||!data.ok)throw Error(data.error||'Error de Meta');
  return data;
}
function socialSetImage(value){socialImage=value;byId('socialPreview').hidden=!value;byId('socialRemove').hidden=!value;if(value)byId('socialPreview').src=value;else byId('socialPreview').removeAttribute('src');byId('socialWhen').disabled=Boolean(value);if(value)byId('socialWhen').value='';}
function socialReadImage(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(Error('No se pudo leer la imagen.'));r.readAsDataURL(blob);});}
function socialSelected(){return socialPages.find(p=>String(p.id)===byId('socialPage').value);}
function socialIdentity(){const p=socialSelected();byId('socialPageName').textContent=p?.name||'';byId('socialAvatar').hidden=!p?.picture;if(p?.picture)byId('socialAvatar').src=p.picture;else byId('socialAvatar').removeAttribute('src');byId('socialPublish').disabled=!p||socialBusy;}
async function socialLoadPages(){
 const data=await socialRequest('pages');socialPages=data.pages||[];byId('socialPage').replaceChildren(...socialPages.map(p=>new Option(p.name,p.id)));
 byId('socialWorkspace').hidden=false;byId('socialDisconnect').hidden=false;socialIdentity();socialStatus(socialPages.length?'Facebook conectado. Selecciona tu página.':'No hay páginas autorizadas en esta cuenta.');
}
function socialTab(tab){byId('socialCompose').hidden=tab!=='compose';byId('socialFeed').hidden=tab!=='feed';document.querySelectorAll('[data-social-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.socialTab===tab)));if(tab==='feed')socialFeed();}
async function socialFeed(){
 const page=socialSelected(),root=byId('socialPosts'),rev=++socialRead;root.replaceChildren();if(!page)return;
 try{const data=await socialRequest('pages/'+encodeURIComponent(page.id)+'/posts');if(rev!==socialRead)return;for(const p of data.posts||[]){
 const card=document.createElement('article'),head=document.createElement('strong'),date=document.createElement('small'),message=document.createElement('p');head.textContent=page.name;date.textContent=p.created_time?new Date(p.created_time).toLocaleString('es-MX'):'';message.textContent=p.message||'';card.append(head,date,message);
 if(typeof p.full_picture==='string'&&p.full_picture.startsWith('https://')){const img=document.createElement('img');img.src=p.full_picture;img.alt='Imagen de publicación';img.loading='lazy';card.append(img);}
 if(typeof p.permalink_url==='string'&&p.permalink_url.startsWith('https://')){const link=document.createElement('a');link.href=p.permalink_url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Ver publicación original';card.append(link);}root.append(card);}
 if(!root.children.length)root.textContent='No hay publicaciones disponibles.';
 }catch(e){if(rev===socialRead)socialStatus(e.message);}
}
byId('socialConnect').onclick=async()=>{
 if(!creativeToken){socialStatus('Primero inicia sesión con Google.');return;}
 if(socialPopup&&!socialPopup.closed){socialPopup.focus();return;}
 const popup=window.open('about:blank','vspSocialLogin','width=560,height=720');if(!popup){socialStatus('Permite ventanas emergentes para conectar Facebook.');return;}
 socialPopup=popup;byId('socialConnect').disabled=true;
 try{const data=await socialRequest('connect',{});popup.location.href=data.authUrl;socialStatus('Autoriza tus páginas en Facebook y regresa a VSP.');}
 catch(e){popup.close();socialStatus(e.message);}finally{byId('socialConnect').disabled=false;}
};
window.addEventListener('message',async e=>{
 if(e.origin!==socialOrigin||e.source!==socialPopup||e.data?.type!=='VSP_SOCIAL_CONNECTED'||!/^[a-f0-9]{64}$/.test(e.data.sessionId||''))return;
 socialSession=e.data.sessionId;try{await socialLoadPages();}catch(err){socialStatus(err.message);}
});
byId('socialDisconnect').onclick=async()=>{try{await socialRequest('disconnect',{});socialSession='';socialPages=[];socialRead++;socialSetImage('');byId('socialWorkspace').hidden=true;byId('socialDisconnect').hidden=true;socialStatus('Facebook desconectado.');}catch(e){socialStatus(e.message);}};
byId('socialPage').onchange=()=>{socialIdentity();if(!byId('socialFeed').hidden)socialFeed();};
document.querySelectorAll('[data-social-tab]').forEach(b=>b.onclick=()=>socialTab(b.dataset.socialTab));
byId('socialRefresh').onclick=socialFeed;
byId('socialFile').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>8*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){e.target.value='';socialStatus('Usa PNG, JPG o WebP hasta 8 MB.');return;}try{socialSetImage(await socialReadImage(file));}catch(err){socialStatus(err.message);}};
byId('socialRemove').onclick=()=>{byId('socialFile').value='';socialSetImage('');};
byId('socialUseFlyer').onclick=async()=>{if(!currentBlob||!byId('approve').checked){socialStatus('Primero genera y aprueba un flyer en Creación.');return;}if(currentBlob.size>8*1024*1024){socialStatus('El flyer supera 8 MB.');return;}try{socialSetImage(await socialReadImage(currentBlob));socialStatus('Flyer aprobado adjuntado.');}catch(e){socialStatus(e.message);}};
byId('socialPublish').onclick=async()=>{
 if(socialBusy)return;const page=socialSelected(),message=byId('socialMessage').value.trim(),when=byId('socialWhen').value;
 if(!page||(!message&&!socialImage)){socialStatus('Selecciona una página y agrega contenido.');return;}
 if(!confirm((when?'¿Programar':'¿Publicar')+' este contenido en '+page.name+'?'))return;
 socialBusy=true;socialIdentity();
 try{const data=await socialRequest('pages/'+encodeURIComponent(page.id)+'/publish',{message,image:socialImage||null,scheduledFor:when?new Date(when).toISOString():null});socialStatus((data.status==='scheduled'?'Programada':'Publicada')+' por Meta. ID: '+data.id);byId('socialMessage').value='';byId('socialWhen').value='';byId('socialFile').value='';socialSetImage('');}
 catch(e){socialStatus(e.message+' No se confirmó publicación. Revisa la página antes de reintentar.');}
 finally{socialBusy=false;socialIdentity();}
};
socialTab('compose');

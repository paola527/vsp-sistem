import {stopVoice,singleBrand} from './design.mjs';
 import {request} from './session.mjs';
 import {labels,esc} from './ui.mjs';
 export function scope(s){
  return 'tenants/'+encodeURIComponent(s.tenant.id)+'/';
 }
 export function switchBusiness(s,active){
  stopVoice(s.studio);
  Object.assign(s,{active,accounts:active?active.accounts:s.options.flatMap(x=>x.accounts),studio:null,campaign:null,campaignTransfer:null,items:[],item:null,intent:null,pauta:null,page:0,agent:null,agentLoaded:false,agentLoading:false,agentError:'',response:'',epoch:(s.epoch||0)+1});
 }
 export function resumeBusiness(s){
  if(!s.canManage||!s.limit||s.occupied>s.limit)return false;
  const choices=s.options.filter(v=>v.managed&&v.brandId);
  let last;
  try{last=sessionStorage.getItem('cp16-active:'+s.tenant.id)}catch{}
  const choice=choices.length===1?choices[0]:choices.find(v=>v.key===last);
  if(!choice)return false;
  s.choices=choices;switchBusiness(s,choice);
  return true;
 }
 export function reconcile(s,data){
  if(String(s.tenant?.id)!==data.tenantId||!Array.isArray(data.options)||!Array.isArray(data.networks))throw Error('No se pudo verificar la cuenta.');
  const brand=['ads','gallery'].includes(s.screen)&&singleBrand(s);
  const options=data.options,limit=data.limit==='unlimited'?Infinity:data.limit,choices=options.filter(v=>v.managed&&v.brandId);
  const active=data.canManage&&data.occupied<=limit&&choices.find(v=>v.key===s.active?.key&&v.brandId===s.active?.brandId);
  Object.assign(s,{registry:data.networks,options,choices,limit,plan:data.plan,canManage:data.canManage,occupied:data.occupied});
  if(brand&&brand.id===singleBrand(s)?.id){
   s.accounts=options.flatMap(x=>x.accounts);
   return;
  }
  if(!active||JSON.stringify(active.accounts)!==JSON.stringify(s.accounts))switchBusiness(s,active||null);
  if(s.screen==='choose-plan')return;
  if(!options.length||!data.canManage)s.screen='net';
  else if(!s.active&&s.screen!=='net')s.screen='business';
 }
 export async function refresh(s,render,auto=false){
  if(!s.tenant)return;
  const epoch=s.epoch,was=s.accounts.length,seq=s.sequence=(s.sequence||0)+1;
  s.loading=true;
  if(s.screen==='net')render();
  try{
   const data=await request(scope(s)+'cp16/context');
   if(s.sequence!==seq)return;
   reconcile(s,data);
   if(s.screen!=='choose-plan'&&(auto||!was)&&s.options.length&&!(['ads','gallery'].includes(s.screen)&&singleBrand(s)))s.screen='business';
  }catch(e){
   if(s.sequence!==seq)return;
   Object.assign(s,{registry:null,options:[],choices:[],screen:'net'});switchBusiness(s,null);throw e;
  }finally{
   if(s.sequence===seq){s.loading=false;if(epoch!==s.epoch||s.screen==='net'||s.screen==='business'||(!s.active&&!['ads','gallery'].includes(s.screen)))render()}
  }
 }
 export async function choose(s,form,render,go){
  const indices=new FormData(form).getAll('choice');
  if(form.id==='choose'){
   const keys=indices.map(i=>s.options[i]?.key);
   if(keys.some(k=>!k)||new Set(keys).size!==keys.length)throw Error('Selección inválida.');
   if(keys.length){
    if(!new FormData(form).has('definitive'))throw Error('Acepta la selección definitiva de tus páginas.');
    if(s.occupied+keys.filter(k=>!s.options.find(v=>v.key===k)?.managed).length>s.limit)throw Error('La selección supera el cupo de tu plan.');
    await request(scope(s)+'cp16/select','POST',{keys,brandId:s.brand,confirmed:true});
    await refresh(s,render);
    if(keys.some(k=>!s.options.some(v=>v.key===k&&v.managed)))throw Error('La asignación no se ha confirmado.');
   }
   s.choices=s.options.filter(v=>v.managed&&v.brandId);
   if(s.choices.length>1){switchBusiness(s,null);go('active');return}
  }else if(!indices.length)throw Error('Selecciona un negocio para continuar.');
  const choice=form.id==='choose'?s.choices[0]:s.choices[indices[0]];
  if(!choice||!s.canManage||!s.limit||s.occupied>s.limit)throw Error('Comprueba los permisos y el cupo contratado.');
  switchBusiness(s,choice);
  try{sessionStorage.setItem('cp16-active:'+s.tenant.id,choice.key)}catch{}
  go('ads');
 }
 const linkExamples={facebook:'https://www.facebook.com/TuPagina',instagram:'https://www.instagram.com/tu_cuenta/',tiktok:'https://www.tiktok.com/@tu_cuenta',youtube:'https://www.youtube.com/@TuCanal',telegram:'https://t.me/TuBot'};
 export function accountLinkForm(platform){
  return '<form class="stack" method="dialog"><h2>Enlazar '+esc(labels[platform])+'</h2><label>Introduce el enlace de tu cuenta<input type="url" name="accountLink" inputmode="url" autocomplete="off" maxlength="1000" required placeholder="'+esc(linkExamples[platform])+'"></label><small>Pega el enlace completo del perfil, página, canal o bot que deseas vincular. Después te pediremos la autorización oficial.</small><button value="ok" class="primary">Continuar</button><button formnovalidate value="cancel">Cancelar</button></form>';
 }
 function accountLink(platform){
  const box=document.createElement('dialog');box.innerHTML=accountLinkForm(platform);document.body.append(box);
  return new Promise(resolve=>{
   box.onclose=()=>{const value=box.querySelector('input').value.trim();box.remove();resolve(box.returnValue==='ok'?value:null)};
   box.showModal();
  });
 }
 function telegram(){
  const box=document.createElement('dialog');
  box.innerHTML='<form class="stack" method="dialog"><h2>Enlazar Telegram</h2><label>Token de tu bot<input type="password" autocomplete="off" required maxlength="150"></label><small>Usa el token emitido por BotFather. No lo compartas en el chat.</small><button value="ok" class="primary">Enlazar</button><button formnovalidate value="">Cancelar</button></form>';
  document.body.append(box);
  return new Promise(resolve=>{
   box.onclose=()=>{const input=box.querySelector('input'),value=input.value.trim();input.value='';box.remove();resolve(box.returnValue==='ok'?value:null)};
   box.showModal();
  });
 }
 export async function networkAction(s,action,render,notice){
  const [op,key]=action.split('-'),path=scope(s),platform=op==='unlink'?s.manage:key;
  const entry=s.registry?.find(n=>n.platform===platform);
  if(op==='verify')return refresh(s,render);
  if(!entry)return;
  const meta=['facebook','instagram'].includes(platform);
  if(op==='connect'&&entry.accounts.length){s.manage=s.manage===platform?null:platform;render();return}
  if(op==='unlink'){
   const a=entry.accounts[Number(key)],connected=a.validity==='disconnected';
   if(!confirm(`${connected?'¿Volver a enlazar':'¿Desenlazar'} ${a.name} en ${meta?'CP-UI-16':'este negocio'}? Se conservan los archivos y el permiso en ${labels[platform]}.`))return;
   await request(path+(meta?'cp16/meta-link':'networks/'+platform+'/disconnect'),'POST',{accountId:a.accountId,platform,confirm:true,connected});
   s.manage=null;
   await refresh(s,render);
   notice(connected?'Se volvió a consultar la autorización.':'Cuenta desenlazada localmente.');return;
  }
  // Meta authorizes the full page inventory in its official OAuth dialog.
  const accountUrl=meta?undefined:await accountLink(platform);if(!meta&&!accountUrl)return;
  if(platform==='telegram'){
   const botToken=await telegram();if(!botToken)return;
   await request(path+'networks/telegram/connect','POST',{botToken,accountUrl,interface:'cp16'});return refresh(s,render,true);
  }
  const result=await request(path+(meta?'meta/connect':'networks/'+platform+'/connect'),'POST',{brandId:s.brand,interface:'cp16',platform,...(meta?{}:{accountUrl})});
  const url=new URL(result.authUrl);
  const valid=meta?url.hostname==='www.facebook.com'&&/^\/v\d+\.\d+\/dialog\/oauth$/.test(url.pathname):
   platform==='youtube'?url.hostname==='accounts.google.com'&&url.pathname==='/o/oauth2/v2/auth':
   platform==='tiktok'&&url.hostname==='www.tiktok.com'&&url.pathname==='/v2/auth/authorize/';
  if(!valid||url.protocol!=='https:'||url.username||url.password||url.port)throw Error('Autorización no válida.');
  sessionStorage.setItem('cp16-return',String(s.tenant.id));
  location.assign(url.href);
 }
 export function profile(s){
  const role={admin:'Administrador',owner:'Titular',member:'Miembro'};
  return `<p>${esc(s.viewer||s.email||'Sesión verificada')}</p><p>${esc(s.tenant?.name)} · ${esc(role[s.tenant?.role]||'Sin permiso de gestión')}</p>
  <p>${esc(s.plan||'Cupo por confirmar')} · ${s.limit===Infinity?'Ilimitado':s.limit?`${s.occupied} de ${s.limit} negocios`:'Sin capacidad confirmada'}</p><small>${esc(s.tenant?.credits??0)} créditos</small>`;
 }

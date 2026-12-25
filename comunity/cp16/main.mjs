import {mountCampaign} from './campaign.mjs';
import {stopVoice} from './design.mjs';
import {plans as tiers} from './prices.mjs';
import {wordmark,icon,esc,btn} from './ui.mjs';
 import {welcome,access,menu,tabs,enabled,panel,settingsView,homeView,networkView,businessView,agentView,planView} from './views.mjs';
 import {paint} from './globe.mjs';
 import {estudio,bindEstudio} from './estudio.mjs';
 import {pautar,bindPautar} from './pautar.mjs';
import {redes,bindRedes} from './redes.mjs';
 import {request,submitAccess} from './session.mjs';
 import {scope,refresh,choose,networkAction,profile} from './connections.mjs';
 const app=document.querySelector('#app'),dialog=document.querySelector('#menu'),toast=document.querySelector('#notice');
 const initial=()=>({screen:'welcome',signed:false,tenants:[],accounts:[],choices:[],options:[],items:[],item:null,active:null});
 let s=initial(),timer;
 function notice(message){toast.textContent=message;toast.hidden=false;clearTimeout(timer);timer=setTimeout(()=>toast.hidden=true,6200)}
 function go(screen){
  if(!s.signed&&!['welcome','access','confirm','reset'].includes(screen))return;
  if(tabs.some(([key])=>key===screen)&&!enabled(s,screen))return;
  if(s.studio?.working){notice('Espera a que termine de prepararse la foto o la marca.');return}
  stopVoice(s.studio);
  s.screen=screen;render();window.scrollTo(0,0);
 }
 function render(){
  const state=s,screen=s.screen;
  document.body.className=screen==='welcome'?'welcome':'';
  if(screen==='welcome'){
   app.innerHTML=welcome();paint(app.querySelector('canvas'));
   if(window===window.top)app.querySelector('.cta').onclick=e=>{e.preventDefault();go('access')};
   return;
  }
  if(!s.signed){
   app.innerHTML=access(s);
   const check=app.querySelector('[name=new]');
   if(check)check.onchange=()=>{s.email=app.querySelector('[name=email]').value;s.register=check.checked;render()};
   return;
  }
  if(screen==='choose-plan'){app.innerHTML=planView(s,tiers);return;}
  const view={home:homeView,net:networkView,business:businessView,active:businessView,ads:estudio,gallery:estudio,pautar,redes,agent:agentView}[screen];
  app.innerHTML=panel(s)+`<div id="work" class="stack">${['home','ads'].includes(screen)?'':'<h2>'+(screen==='redes'?'Elige tus redes':tabs.find(t=>t[0]===screen)[1])+'</h2>'}${view(s)}</div>`;
  const work=app.querySelector('#work');
  const ctx={go,notice,render,sameSession:()=>s===state,live:()=>s===state&&s.screen===screen};
  if(screen==='ads'||screen==='gallery')bindEstudio(work,s,ctx);
  if(['ads','gallery'].includes(screen)&&s.active?.brandId)mountCampaign(work,s,ctx);
  if(screen==='pautar')bindPautar(work,s,ctx);
  if(screen==='redes')bindRedes(work,s,ctx);
  if(screen==='agent'&&s.active&&!s.agentLoaded&&!s.agentLoading)void loadAgent(s);
 }
 document.querySelector('#top').innerHTML=wordmark+`<button type="button" id="hamb" aria-label="Menú" aria-haspopup="dialog">${icon('Menu',29)}</button>`;
 function openMenu(){
  dialog.innerHTML=menu(s);
  dialog.querySelector('#close').onclick=()=>dialog.close();
  if(!dialog.open)dialog.showModal();
 }
 function info(title,html){
  dialog.innerHTML=`<section class="stack"><h2>${esc(title)}</h2>${html}${btn('menu','Volver al menú','ArrowLeft')}</section>`;
 }
 document.querySelector('#hamb').onclick=openMenu;
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
 document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-action]');if(!button||button.disabled)return;
  const key=button.dataset.action;
  if(key==='menu')return openMenu();
  if(key==='help')return info('Ayuda y soporte','<p>Ingresa con tu correo. Si es tu primera vez, marca la casilla de registro. En Redes, autoriza una cuenta y confirma tu negocio. Si necesitas ayuda, contacta al administrador de tu cuenta sin compartir contraseñas ni códigos.</p>');
  if(key==='about')return info('COMUNITY VSP®','<p>La herramienta de los Community Managers</p><small>CP-UI-16 · STAGE</small>');
  if(['access','reset'].includes(key)){s.register=false;s.email=app.querySelector('[name=email]')?.value;go(key);return}
  if(key==='my-business'){go(s.active?'active':s.options.length&&s.limit?'business':'net');return}
  if(key==='calendar'&&s.tenant){location.assign('/?negocio='+encodeURIComponent(s.tenant.id)+'#calendario');return}
  if(['ads','gallery'].includes(key)&&!enabled(s,key)&&s.tenant?.brands?.length){
   if(s.options.filter(v=>v.managed).length>1&&!s.active&&s.limit){go('business');return}
   location.assign('/?negocio='+encodeURIComponent(s.tenant.id)+(key==='ads'?'#studio':'#cv-gallery'));return
  }
  if(tabs.some(t=>t[0]===key)){dialog.close();go(key);if(key==='net')run(()=>refresh(s,render));return}
  if(!s.signed)return;
  if(key==='agent-retry'&&s.screen==='agent'){s.agentError='';s.agentLoaded=false;s.agentLoading=false;render();return}
  if(key==='choose-plan'){dialog.close();return run(async()=>{if(!s.tenant)throw Error('Primero registra tu negocio.');const data=await request(scope(s)+'cp16/plan-request');s.requestedCapacity=data.requestedCapacity;go('choose-plan')});}
  if(key==='profile')return info('Mi cuenta',profile(s));
  if(key==='settings')return info('Configuración',settingsView(s));
  if(key==='manage'){dialog.close();go('net');run(()=>refresh(s,render));return}
  if(key==='plans')return run(async()=>{
    const {plans}=await request('store/catalog');
    info('Planes de crédito',profile(s)+'<small>Precios propuestos. Sin cargos.</small>'+plans.map(p=>'<p>'+esc(p.flyers)+' flyers · '+esc(p.animations)+' animaciones · $'+esc(p.priceMinor/100)+' MXN al mes</p>').join(''));
  });
  if(key==='password'||key==='logout'){
   if(key==='password'&&!confirm('¿Cerrar la sesión y pedir un código para cambiar la contraseña?'))return;
   dialog.close();return run(async()=>{await request('logout','POST',{});sessionStorage.removeItem('cp16-return');stopVoice(s.studio);
    for(const t of s.tenants)sessionStorage.removeItem('cp16-active:'+t.id);
    s=initial();go(key==='password'?'reset':'welcome')});
  }
  if(/^(connect-|authorize-|unlink-|verify$)/.test(key))run(()=>networkAction(s,key,render,notice));
 });
 async function run(fn){
  if(app.inert)return;
  app.inert=true;
  try{await fn()}
  catch(e){
   if(e.status===401&&s.signed){dialog.close();s=initial();go('access')}
   notice(e.message);
  }
  finally{app.inert=false}
 }
 async function selectTenant(id){
  stopVoice(s.studio);
  const tenant=s.tenants.find(t=>String(t.id)===id)||s.tenants[0];
  s={...initial(),signed:true,tenants:s.tenants,viewer:s.viewer,providerAdmin:s.providerAdmin,tenant,brand:tenant?.brands?.[0]?.id};
  go('net');
  await refresh(s,render);
  go('net');
 }
 async function open(){
  const data=await request('tenants');
  if(location.hash==='#acceso'&&new URLSearchParams(location.search).get('studio')==='1'&&data.tenants.length){
   location.replace('/landing#crear');return;
  }
  const requested=Number(new URLSearchParams(location.search).get('capacity'));
  if(location.hash==='#acceso'&&tiers.some(p=>p.capacity===requested)&&data.tenants.length){
   location.replace('/landing?capacity='+requested+'#registro');return;
  }
  const params=new URLSearchParams(location.search);
  const conflict=location.hash==='#redes'&&params.get('meta')==='conflict';
  const existing=conflict&&data.tenants.find(t=>String(t.id)===params.get('negocio')&&['owner','admin'].includes(t.role)&&t.brands?.some(b=>String(b.id)===params.get('marca')));
  const target=location.hash==='#redes'?(existing?String(existing.id):sessionStorage.getItem('cp16-return')):null;
  sessionStorage.removeItem('cp16-return');
  s={...initial(),signed:true,tenants:data.tenants,viewer:data.viewer,providerAdmin:data.providerAdmin===true};
  await selectTenant(target);
  if(params.get('meta')==='authorized'&&location.hash==='#redes'){
   if(s.options.length&&s.canManage)go('business');
   history.replaceState(null,'','/cp-ui-16#redes');
  }
  if(conflict){
   if(existing&&String(s.tenant?.id)===String(existing.id)){s.brand=params.get('marca');if(s.screen==='net')render();}
   notice(existing?'Estas páginas ya pertenecen a un negocio autorizado de tu cuenta. Se abrió ese negocio; verifica su conexión existente.':'Una página ya está vinculada en otro negocio o marca. No se modificó su propietario. Selecciona el negocio autorizado en Redes.');
   history.replaceState(null,'','/cp-ui-16#redes');
  }
 }
 function agentTarget(state){
  const a=state.active?.accounts?.[state.page||0];
  if(!a||a.validity!=='identity_verified')throw Error('Selecciona una página verificada.');
  return {a,business:state.active.key,epoch:state.epoch,path:scope(state)+'cp16/agents/'+encodeURIComponent(a.platform)+'/'+encodeURIComponent(a.accountId)};
 }
 async function agentRequest(target,method='GET',body,simulate=false){
  const headers={'x-cp-business':target.business,Accept:'application/json'};
  if(body)headers['Content-Type']='application/json';
  const res=await fetch('/api/comunity/'+target.path+(simulate?'/simulate':''),{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(75000),body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok)throw Object.assign(Error(data.code==='ACTIVE_AGENT_CHANGE_REQUIRES_CONFIRMATION'?'El agente está activo. No se modificó su configuración.':data.code==='SAVE_AGENT_FIRST'?'Guarda primero las instrucciones.':'No se pudo completar la operación del agente.'),{status:res.status});
  return data;
 }
 function agentCurrent(state,target){return s===state&&s.epoch===target.epoch&&s.active?.key===target.business&&s.active.accounts[s.page||0]?.accountId===target.a.accountId&&s.active.accounts[s.page||0]?.platform===target.a.platform}
 async function loadAgent(state){
  let target;try{target=agentTarget(state)}catch(e){notice(e.message);return}
  state.agentLoading=true;state.agentLoaded=false;
  try{const d=await agentRequest(target);if(agentCurrent(state,target)){state.agent=d.agent;state.agentLoaded=true;}}
  catch(e){if(agentCurrent(state,target)){state.agentError=e.message;state.agentLoaded=true;notice(e.message)}}
  finally{if(agentCurrent(state,target)){state.agentLoading=false;if(state.screen==='agent')render()}}
 }
 app.onchange=e=>{
  if(e.target.name==='page'&&s.screen==='agent'){
   Object.assign(s,{page:Number(e.target.value),agent:null,response:'',agentLoaded:false,agentLoading:false,agentError:''});render();return;
  }
  if(e.target.name==='tenant')run(()=>selectTenant(e.target.value));
  if(e.target.name==='brand')s.brand=e.target.value;
 };
 app.onsubmit=event=>{
  event.preventDefault();
  const form=event.target;
  if(form.id==='access')return run(()=>submitAccess(s,form,open,go,notice));
  if(!s.signed)return;
  if(form.id==='plan-request')return run(async()=>{const capacity=Number(new FormData(form).get('capacity'));const data=await request(scope(s)+'cp16/plan-request','POST',{capacity});if(data.requestedCapacity===capacity)location.assign('/landing?cuenta='+encodeURIComponent(s.tenant.id)+'&capacity='+capacity+'#registro');});
  if(form.id==='onboard')return run(async()=>{
   const id=s.tenant?.id;
   await request(s.tenant?scope(s)+'brands':'onboard','POST',{name:new FormData(form).get('name')});
   s.tenants=(await request('tenants')).tenants;await selectTenant(id);
  });
  if(form.id==='training'||form.id==='simulator')return run(async()=>{
   const state=s,target=agentTarget(state),data=new FormData(form);
   if(!state.agentLoaded||state.agentError)throw Error('Recupera primero la configuración de la página.');
   if(form.id==='training'){
    const config=Object.fromEntries(['business_profile','catalog_and_prices','faq_and_rules','whatsapp_handoff','tone'].map(k=>[k,String(data.get(k)||'')]));
    config.daily_reply_limit=Number(data.get('daily_reply_limit'));
    const result=await agentRequest(target,'PUT',config);
    if(agentCurrent(state,target)){state.agent=result.agent;state.response='';notice('Instrucciones guardadas. Sin activar respuestas.');if(state.screen==='agent')render()}
   }else{
    const result=await agentRequest(target,'POST',{message:String(data.get('message')||'')},true);
    if(agentCurrent(state,target)){state.response=result.response;if(state.screen==='agent')render()}
   }
  });
  if(['choose','active'].includes(form.id))run(()=>choose(s,form,render,go));
 };
 function recheck(){
  if(s.signed&&s.tenant&&!s.loading&&!app.inert&&!document.hidden&&!dialog.open)refresh(s,render).catch(e=>{
   if(e.status===401){s=initial();go('access')}
   notice(e.message);
  });
 }
 document.addEventListener('visibilitychange',recheck);
 setInterval(()=>{if(s.active)recheck()},120000);
 if(location.hash==='#acceso'&&window===window.top)s.screen='access';
 render();
 if(window===window.top)run(async()=>{try{await open()}catch(e){if(e.status!==401)throw e}});

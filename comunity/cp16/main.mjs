import {wordmark,icon,esc,btn} from './ui.mjs';
 import {welcome,access,menu,tabs,enabled,panel,networkView,businessView,agentView} from './views.mjs';
 import {paint} from './globe.mjs';
 import {estudio,bindEstudio} from './estudio.mjs';
 import {pautar,bindPautar} from './pautar.mjs';
 const app=document.querySelector('#app'),dialog=document.querySelector('#menu'),toast=document.querySelector('#notice');
 const initial=()=>({screen:'welcome',signed:false,tenants:[],accounts:[],choices:[],options:[],items:[],item:null,active:null});
 let s=initial(),timer;
 function notice(message){toast.textContent=message;toast.hidden=false;clearTimeout(timer);timer=setTimeout(()=>toast.hidden=true,6200)}
 function go(screen){
  if(!s.signed&&!['welcome','access','confirm','reset'].includes(screen))return;
  if(tabs.some(([key])=>key===screen)&&!enabled(s,screen))return;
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
  const view={net:networkView,business:businessView,active:businessView,ads:estudio,gallery:estudio,pautar,agent:agentView}[screen];
  app.innerHTML=panel(s)+`<div id="work" class="stack"><h2>${tabs.find(t=>t[0]===screen)[1]}</h2>${view(s)}</div>`;
  const work=app.querySelector('#work');
  const ctx={go,notice,render,live:()=>s===state&&s.screen===screen};
  if(screen==='ads'||screen==='gallery')bindEstudio(work,s,ctx);
  if(screen==='pautar')bindPautar(work,s,ctx);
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
  if(tabs.some(t=>t[0]===key))go(key);
 });
 app.onsubmit=event=>{event.preventDefault();notice('Interfaz en revisión. El acceso aún no está habilitado aquí.')};
 if(location.hash==='#acceso'&&window===window.top)s.screen='access';
 render();

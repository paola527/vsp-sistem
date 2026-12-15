import {estudio,bindEstudio} from '/cp-ui-16/estudio.mjs';
import {guestStudioClient} from '/cp-ui-16/flyer.mjs';
import {request} from '/cp-ui-16/session.mjs';
const $=id=>document.getElementById(id),host=$('guest-studio'),status=$('guest-status');
const shadow=host.attachShadow({mode:'open'});
const styles=['main.css','estudio.css','design.css'].map(name=>{
 const link=document.createElement('link');link.rel='stylesheet';link.href='/cp-ui-16/'+name;return link;
});
const root=document.createElement('div');root.id='studio';
shadow.append(...styles,root);host.replaceChildren();
const state={screen:'ads',guest:true,accounts:[],items:[],studio:{channels:[],targets:[],prompt:'',search:'',motion:''}};
const d=state.studio;
let accountBusy=false;
const note=m=>status.textContent=m;
const api=guestStudioClient(openSave);
function render(){
 root.innerHTML=estudio(state);
 $('guest-gallery').hidden=!d.claimed;
 bindEstudio(root,state,{api,render,notice:note,sameSession:()=>true,live:()=>root.isConnected,go:()=>{}});
}
function finish(){
 Object.assign(d,{claimed:true,quota:{remaining:0,limit:3},drafts:[]});
 if(d.preview)Object.assign(d.preview,{saved:true,approved:true});
 $('guest-account').hidden=true;note('Tus diseños ya están guardados en tu galería personal.');
 render();return {saved:true,quota:d.quota};
}
async function claim(){
 const result=await api.claim(JSON.parse($('guest-destination').value));
 if(!result.claimed)throw Error('Transferencia no confirmada.');
 return finish();
}
async function destinations(preferred){
 const data=await request('tenants');
 const list=data.tenants.filter(t=>['owner','admin'].includes(t.role)).flatMap(t=>(t.brands||[]).map(b=>({tenantId:String(t.id),brandId:String(b.id),name:t.name+' · '+b.name})));
 const candidates=preferred?list.filter(t=>t.tenantId===String(preferred)):list;
 if(!candidates.length)throw Error('No se encontró una marca autorizada. Tus diseños se conservan.');
 $('guest-destination').replaceChildren(...candidates.map(x=>new Option(x.name,JSON.stringify({tenantId:x.tenantId,brandId:x.brandId}))));
 $('guest-destination-label').hidden=false;$('guest-claim').hidden=false;$('guest-register').hidden=true;$('guest-login-toggle').hidden=true;$('guest-login').hidden=true;
 if(candidates.length===1)return claim();
 note('Selecciona la galería donde guardar tus diseños.');return {pending:true};
}
async function openSave(){
 $('guest-account').hidden=false;
 try{return await destinations()}catch(e){
  if(e.status!==401)throw e;
  $('guest-register').hidden=false;$('guest-login-toggle').hidden=false;note('Regístrate aquí para guardar todos tus diseños.');return {pending:true};
 }finally{if(!$('guest-account').hidden)$('guest-account').scrollIntoView({block:'nearest'})}
}
async function account(work){
 if(accountBusy||d.busy||d.working)return;
 accountBusy=true;$('guest-account').inert=true;host.inert=true;
 try{await work()}catch(e){note(e.message)}finally{accountBusy=false;$('guest-account').inert=false;host.inert=false}
}
$('guest-login-toggle').onclick=()=>{$('guest-login').hidden=false;$('guest-register').hidden=true};
$('guest-register').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);void account(async()=>{const data=await request('register','POST',{name:f.get('name').trim(),email:f.get('email').trim(),password:f.get('password')});form.reset();await destinations(data.tenantId)})};
$('guest-login').onsubmit=e=>{e.preventDefault();const f=new FormData(e.currentTarget);void account(async()=>{await request('login','POST',{email:f.get('email').trim(),password:f.get('password')});await destinations()})};
$('guest-claim').onclick=()=>void account(claim);
render();

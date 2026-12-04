(()=>{
const byId=id=>document.getElementById(id);
const RENDER_API_BASE='https://vsp-sistem.onrender.com';
const getToken=()=>window.VSPCreative?.getToken()||'';
/* VSP Social. No tokens stored in localStorage. */
let socialSession='',socialPages=[],socialImage='',socialBusy=false,socialPopup=null,socialRead=0;
const socialOrigin=new URL(RENDER_API_BASE).origin;
const socialStatus=message=>{byId('socialStatus').textContent=message;};
async function socialRequest(path,body){
  if(!getToken())throw Error('Inicia sesión con Google.');
  const res=await fetch(new URL('/api/social/'+path,RENDER_API_BASE),{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+getToken(),'Content-Type':'application/json','X-VSP-Social-Session':socialSession},...(body===undefined?{}:{body:JSON.stringify(body)})});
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
 if(!getToken()){socialStatus('Primero inicia sesión con Google.');return;}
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
byId('socialUseFlyer').onclick=async()=>{const flyer=window.VSPCreative?.getApprovedFlyer();if(!flyer){socialStatus('Primero genera y aprueba un flyer en Creación.');return;}if(flyer.size>8*1024*1024){socialStatus('El flyer supera 8 MB.');return;}try{socialSetImage(await socialReadImage(flyer));socialStatus('Flyer aprobado adjuntado.');}catch(e){socialStatus(e.message);}};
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

})();

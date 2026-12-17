import {singleBrand} from './design.mjs';
import {esc,icon,logo,btn,networks,labels} from './ui.mjs';
 export const tabs=[['home','Inicio','Store'],['net','Redes','Share2'],['business','Mis negocios','Store'],['active','Negocio activo','Building2'],['ads','Publicidad','Megaphone'],['gallery','Galería','Images'],['pautar','Pautar','CalendarDays'],['agent','Agente IA','Bot']];
 export function welcome(){
 return `<canvas width="500" height="500" role="img" aria-label="Planeta digital en movimiento"></canvas>
 <a class="cta" href="/cp-ui-16#acceso" target="_top"><span class="wave">${icon('Hand',29)}</span>Regístrate o ingresa</a>
 <div class="socials">Publica en tus redes sociales<div class="row">${networks.slice(0,4).map(p=>`<i>${logo(p,27)}</i>`).join('')}</div></div>`;
 }
 export function access(s){
 const confirm=s.screen==='confirm', reset=confirm||s.screen==='reset';
 return `<div class="stack access">
 <h1>${reset?'Recupera tu contraseña':s.register?'Crea tu cuenta':'Ingresa a tu cuenta'}</h1>
 ${confirm?'<p class="muted">Si el correo está registrado, revisa tu bandeja de entrada e ingresa el código que recibiste.</p>':''}
 <form id="access" class="stack">
 <label>Correo electrónico<input required name="email" type="email" autocomplete="email" maxlength="254" value="${esc(s.email)}" ${confirm?'readonly':''}></label>
 ${s.register&&!reset?'<label>Nombre del negocio<input name="name" required minlength="2" maxlength="140" autocomplete="organization"></label>':''}
 ${confirm?'<label>Código de ocho dígitos<input name="code" required pattern="[0-9]{8}" maxlength="8" inputmode="numeric" autocomplete="one-time-code"></label>':''}
 ${s.screen==='reset'?'':`<label>${confirm?'Nueva contraseña':'Contraseña'}<input name="password" type="password" required ${s.register||confirm?'minlength="12" maxlength="256" autocomplete="new-password" placeholder="Mínimo 12 caracteres"':'maxlength="1024" autocomplete="current-password"'}></label>`}
 ${reset?`<button class="primary">${confirm?'Guardar contraseña':'Enviar código'}</button>${btn('access','Volver al acceso','ArrowLeft')}`:`<label class="checked"><input type="checkbox" name="new" ${s.register?'checked':''}>Registrarme y elegir plan</label>
 <div class="grid3"><button class="primary">${s.register?'Crear cuenta y continuar':'Ingresar'}</button>${btn('reset','¿Olvidaste tu contraseña?')}</div>`}
 </form></div>`;
 }
 function draftLink(s){
  const t=s.tenant;
  if(!t||!['owner','admin'].includes(t.role)||!t.brands?.length)return '';
  return `<a href="/?negocio=${encodeURIComponent(t.id)}#studio">Abrir estudio y recuperar borradores de marca</a>`;
 }
 export function planView(s,tiers){
 return `<section class="stack"><h2>Elegir plan</h2>${draftLink(s)}<p>Selecciona el número de negocios que necesitas administrar.</p><form id="plan-request" class="stack">${tiers.map(({capacity:n,mxn})=>`<label class="choose"><span>COMUNITY V${n} · $${mxn.toLocaleString("es-MX")} MXN/mes<small>${n} ${n===1?'negocio':'negocios'} · ${n*2} flyers</small></span><input type="radio" required name="capacity" value="${n}" ${s.requestedCapacity===n?'checked':''}></label>`).join('')}<button class="primary">Continuar con la suscripción</button></form><p class="muted">${s.requestedCapacity?'Plan guardado · COMUNITY V'+s.requestedCapacity+'. Continúa para aplicar tu cupón o renovar.':'Puedes aplicar tu cupón antes de pagar.'}</p>${btn('net','Volver a Redes')}</section>`;
 }
 export function enabled(s,tab){
 if(tab==='net'||tab==='home')return true;
 if(['ads','gallery'].includes(tab)&&singleBrand(s))return true;
 if(!s.accounts.length)return false;
 if(tab==='business')return true;
 if(tab==='active')return !!s.choices.length;
 return !!s.active && s.choices.some(b=>b.key===s.active.key);
 }
 export function panel(s){
  const tile=([key,label,glyph])=>btn(key,label,glyph,key===s.screen,!enabled(s,key));
  const active=s.active?tile(['active',s.active.name,'Building2']):'<button type="button" data-action="active" disabled aria-label="Sin negocio activo"></button>';
  return '<nav id="panel" aria-label="Panel principal"><div class="grid3">'+
   [['net','Redes','Share2'],['business','Mis negocios','Store']].map(tile).join('')+active+
   '</div><div class="grid4">'+[['ads','Publicidad','Megaphone'],['gallery','Galería','Images'],['pautar','Pautar','CalendarDays'],['agent','Agente IA','Bot']].map(tile).join('')+'</div></nav>'+
    (s.signed&&s.providerAdmin===true&&['home','net'].includes(s.screen)?'<a class="box row" target="_blank" rel="noopener noreferrer" href="/api/comunity/super-admin/proveedores#enlazar">Súper Admin · Enlazar créditos y proveedores ↗</a>':'');
 }
 export function homeView(s){
  return `<section class="box stack"><h2>${esc(s.active?.name||s.tenant?.name||'Mi negocio')}</h2>
  ${btn('ads','Crear una imagen','Sparkles',false,!enabled(s,'ads')&&!s.tenant?.brands?.length)}
  ${s.active?btn('active','Cambiar de negocio','Building2'):btn('my-business','Mi negocio','Building2')}</section>`;
 }
 export function settingsView(s){
  return tabs.filter(([key])=>['net','business','active','pautar','agent'].includes(key))
    .map(([key,label,glyph])=>btn(key,label,glyph,false,!enabled(s,key))).join('')+draftLink(s);
 }
 export function networkView(s){
 const t=s.tenant;
 const picker=(name,label,list,selected)=>`<label>${label}<select name="${name}">${list.map(o=>`<option value="${esc(o.id)}" ${String(o.id)===String(selected)?'selected':''}>${esc(o.name)}</option>`).join('')}</select></label>`;
 return `<section class="stack">
 ${draftLink(s)}
 ${s.tenants.length>1?picker('tenant','Cuenta de trabajo',s.tenants,t?.id):''}
 ${t?.brands?.length>1?picker('brand','Marca',t.brands,s.brand):''}
 ${!t||!t.brands?.length?`<form class="stack" id="onboard"><label>${t?'Nombre de tu marca':'Nombre de tu negocio'}<input name="name" minlength="2" maxlength="100" required></label><button class="primary">Guardar</button></form>`:''}
 <div class="box">${networks.map(platform=>{
 const entry=s.registry?.find(n=>n.platform===platform),accounts=entry?.accounts||[],valid=accounts.some(x=>x.validity==='identity_verified');
 return `<div class="netrow stack">
 <div class="row between"><div class="row">${logo(platform,28)}<strong>${labels[platform]}</strong></div>
 <div class="row">${btn('connect-'+platform,accounts.length?'Administrar':'Enlazar','',false,!t||s.loading||!entry||(!accounts.length&&entry.linkAvailable===false))}
 ${valid?`<span class="valid" aria-label="Conexión verificada">${icon('CircleCheck',24)}</span>`:''}</div></div>
 ${entry?.linkAvailable===false&&!valid?'<small>Autorización del proveedor pendiente.</small>':''}
 ${s.manage===platform?`<div class="stack">${accounts.map((a,i)=>`<div class="row between"><span>${esc(a.name)} <small>${a.validity==='identity_verified'?'Verificada':'Sin verificar'}</small></span>
 ${btn('unlink-'+i,a.validity==='disconnected'?'Volver a enlazar':'Desenlazar','Unlink',false,t?.role!=='owner')}</div>`).join('')}
 ${btn('authorize-'+platform,'Enlazar','Link2',false,entry?.linkAvailable===false)}</div>`:''}</div>`;
 }).join('')}
 <div class="netrow stack"><div class="row between"><div class="row">${icon('Video',28)}<strong>Google Flow</strong></div>${t?'<a href="https://flow.google.com/" target="_blank" rel="noopener noreferrer">Enlazar</a>':''}</div><small>Abre Google Flow con tu propia cuenta de Google. La conexión automática con Community VSP aún no está disponible.</small></div></div>
 ${s.loading?'<p role="status">Verificando conexiones…</p>':s.accounts.length?'':`<p class="muted">Enlaza una red para elegir tus negocios.</p>`}
 ${t?btn('verify','Verificar conexiones','RefreshCw',false,s.loading):''}
 </section>`;
 }
 export function businessView(s){
 const many=s.limit!==1, change=s.screen==='active';
 const options=change?s.choices:s.options;
 const full=s.limit!==Infinity&&Number.isFinite(s.limit)&&(s.occupied||0)>=s.limit;
 const additions=options.some(v=>!v.managed)&&!full;
 return `<form class="stack" id="${change?'active':'choose'}">
 <p>${change||!many?'Seleccione el negocio con el que va a trabajar.':'Seleccione los negocios con los que va a trabajar.'}</p>
 <p class="muted">${esc(s.plan)} · ${s.limit===Infinity?'Sin límite de negocios':s.limit?`${s.occupied||0} de ${s.limit} cupos ocupados`:'Cupo por confirmar'}</p>
 ${!change?'<h3>Confirmar selección definitiva</h3><p>Una vez confirmadas, estas páginas no podrán sustituirse por otras. Podrás incorporar páginas adicionales al ampliar tu plan. Todo tu trabajo permanecerá guardado.</p>':''}
 ${!s.limit?btn('choose-plan','Elegir plan','CreditCard'):''}
 ${s.canManage?'':'<p class="notice">Se requieren permisos de administración para confirmar negocios.</p>'}
 ${options.map((v,i)=>`<label class="choose">${logo(v.platform)}<span>${esc(v.name)}<small>${labels[v.platform]}</small></span>
 <input type="${change?'radio':'checkbox'}" name="choice" value="${i}" ${change?s.active?.key===v.key?'checked':'':v.managed?'checked disabled':full?'disabled':''}>
 ${!change&&v.managed?'<small>Vinculación definitiva</small>':''}</label>`).join('')}
 ${!change&&additions?'<label><input type="checkbox" name="definitive">Acepto la selección definitiva de mis páginas.</label>':''}
 ${options.length?`<button class="primary" ${!s.limit||!s.canManage?'disabled':''}>${change?'Abrir negocio':additions?'Confirmar selección':'Continuar con mis páginas'}</button>`:'<p class="muted">No hay páginas o cuentas validadas para seleccionar.</p>'}
 ${!change&&full?'<p class="muted">Cupo completo. Desconectar una red no libera su lugar.</p>':''}
 ${change&&!full?btn('business','Agregar negocio','Plus'):''}</form>`;
 }
 export function agentView(s){
 const a=s.agent||{}, ready=s.agentLoaded&&!s.agentError&&!s.agentLoading;
 return `<section class="stack"><p class="muted">Capacita al agente de la página seleccionada y prueba sus respuestas sin enviar mensajes.</p>
 <form id="training" class="stack">
 ${!ready?`<p role="status">${esc(s.agentError||'Recuperando configuración…')}</p>${s.agentError?btn('agent-retry','Volver a consultar','RefreshCw'):''}`:''}
 <label>Página autorizada<select name="page">${(s.active?.accounts||s.accounts||[]).map((v,i)=>`<option value="${i}" ${i===s.page?'selected':''}>${labels[v.platform]} · ${esc(v.name)}</option>`).join('')}</select></label>
 ${[['business_profile','Perfil del negocio'],['catalog_and_prices','Catálogo y precios'],['faq_and_rules','Preguntas frecuentes e instrucciones']].map(([k,l])=>`<label>${l}<textarea name="${k}" maxlength="8000">${esc(a[k])}</textarea></label>`).join('')}
 <div class="fields"><label>Tono<input name="tone" maxlength="120" value="${esc(a.tone||'Amable y directo')}" required></label>
 <label>Respuestas diarias<input type="number" min="1" max="1000" name="daily_reply_limit" value="${esc(a.daily_reply_limit??150)}" required></label></div>
 <label>Contacto para atención personal<input name="whatsapp_handoff" maxlength="250" value="${esc(a.whatsapp_handoff)}"></label>
 <label class="checked"><input type="checkbox" name="activate" ${a.enabled?'checked':''} disabled>Respuestas automáticas activas</label>
 <small>La activación se mantiene protegida; guardar instrucciones no activa envíos.</small>
 <button class="primary" ${!ready||a.enabled?'disabled':''}>Guardar y vincular</button></form>
 <form id="simulator" class="box stack"><h3>Simulador</h3><label>Mensaje de prueba<textarea name="message" required maxlength="2000"></textarea></label><button ${!ready||!s.agent?'disabled':''}>Simular respuesta</button><output>${esc(s.response)}</output></form></section>`;
 }
 export function menu(s){
 const list=s.signed?[['profile','Mi cuenta','UserRound'],['settings','Configuración','Settings'],['password','Seguridad y contraseña','LockKeyhole'],['choose-plan','Elegir plan','CreditCard'],['plans','Planes de crédito','CreditCard']]:[];
 return `<div class="stack"><div class="row between"><h2>Menú</h2><button type="button" id="close" aria-label="Cerrar">${icon('X')}</button></div>
 <nav class="stack">${list.map(a=>btn(...a)).join('')}
 ${s.signed&&s.providerAdmin===true?'<a href="/api/comunity/super-admin/proveedores" target="_blank" rel="noopener noreferrer">Súper Admin · Compras y proveedores ↗</a>':''}
 <a href="/privacy.html" target="_blank" rel="noopener">${icon('ShieldCheck')}Aviso de privacidad</a>
 <a href="/terms.html" target="_blank" rel="noopener">${icon('BookOpen')}Términos</a>
 ${btn('help','Ayuda y soporte','CircleHelp')}${btn('about','Acerca de','Info')}${s.signed?btn('logout','Cerrar sesión','LogOut'):''}</nav></div>`;
 }

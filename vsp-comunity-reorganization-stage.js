/* AJ-COMUNITY-01 / ESPN: adaptador visual STAGE, sin modificar productores de datos. */
(function () {
  'use strict';
  if (location.hostname !== 'vsp-sistem-bridge-stage.onrender.com') return;

  const $ = id => document.getElementById(id);
  const make = (tag, value, cls) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = String(value);
    if (cls) node.className = cls;
    return node;
  };
  const btn = (label, action) => {
    const node = make('button', label, 'secondary');
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const root = $('vsp-main');
  const workspace = $('cv-workspace');
  const tenantContent = $('cv-tenant-content');
  const nav = document.querySelector('.vsp-carousel');
  if (!root || !workspace || !tenantContent || !nav || !$('cv-page') || !$('cv-tenant')) return;

  const css = make('style');
  css.id = 'vsp-aj-comunity-01-style';
  css.textContent = [
    '.vsp-unit-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,275px),1fr));gap:12px;margin:8px 0 20px}',
    '.vsp-unit-card{border:1px solid #d7dfe6;border-radius:12px;padding:0 13px;background:#fff;min-width:0}',
    '.vsp-unit-card[open]{border-color:#0f4c5c}',
    '.vsp-unit-card>summary{overflow-wrap:anywhere;cursor:pointer;font-weight:700;padding:13px 0}',
    '.vsp-unit-card small{display:block;color:#536674;font-weight:400;margin-top:3px}',
    '.vsp-unit-body{padding:3px 0 14px}',
    '.vsp-unit-actions{display:flex;flex-wrap:wrap;gap:7px;margin:9px 0}',
    '.vsp-unit-actions button{width:auto;font-size:.86rem;padding:7px 10px}',
    '.vsp-unit-note{padding:10px;background:#edf3f6;border-radius:9px;margin:10px 0}',
    '#cv-unit-dashboard{grid-column:1/-1}',
    '#cv-unit-dashboard>details{border:1px solid #d7dfe6;border-radius:10px;padding:12px;margin:12px 0}',
    '#cv-unit-dashboard>details>summary{cursor:pointer;font-weight:700}',
    '#cv-page-folders{display:none}',
    '#cv-account-panel,#cv-admin{display:none}',
    '#vsp-main[data-vsp-pane="account"] #cv-account-panel{display:block}',
    '#vsp-main[data-vsp-pane="account"] #cv-tenant-content{display:none!important}',
    '#vsp-main[data-vsp-pane="admin"] #cv-tenant-content>:not(#cv-admin){display:none!important}',
    '#vsp-main[data-vsp-pane="admin"][data-vsp-admin="true"] #cv-admin{display:block;grid-column:1/-1}',
    '.vsp-carousel a[hidden],#cv-header-logout[hidden]{display:none!important}',
    '#cv-header-user{font-size:.78rem;opacity:.95}',
    'header>div{flex-wrap:wrap}',
    '#vsp-main>.top label:has(#filter){display:none}',
    '@media(max-width:620px){header{align-items:flex-start;flex-wrap:wrap}header>div{width:100%}.vsp-unit-grid{grid-template-columns:1fr}}'
  ].join('\n');
  document.head.append(css);

  const mainNav = nav.querySelector('a[href="#comunity"]');
  if (mainNav) mainNav.textContent = 'Inicio';
  const rename = {'#cv-accounts':'Redes','#studio':'Crear','#calendario':'Calendario','#cv-agent':'Agente inteligente','#tienda':'Planes y créditos'};
  for (const [hash,label] of Object.entries(rename)) {
    const anchor=nav.querySelector('a[href="'+hash+'"]');
    if(anchor) anchor.textContent=label;
  }
  const accountNav=make('a','Mi negocio');
  accountNav.href='#cv-my-account';
  nav.append(accountNav);
  const settings=make('details'),links=make('div');
  settings.append(make('summary','Configuración'),links);
  for(const target of ['#cv-accounts','#cv-agent','#publicidad-pausada','#tienda','#cv-admin']){
    const a=nav.querySelector('a[href="'+target+'"]');
    if(a)links.append(a);
  }
  nav.append(settings);
  const adminNav=nav.querySelector('a[href="#cv-admin"]');
  if(adminNav) adminNav.hidden=true;
  const providers=make('a','Compras y proveedores ↗');
  providers.hidden=true;
  providers.href='/api/comunity/super-admin/proveedores';
  providers.target='_blank';providers.rel='noopener noreferrer';
  $('cv-admin')?.prepend(providers);

  const heading = document.querySelector('#cv-register h3');
  if (heading) heading.textContent='Crear cuenta y negocio';
  const existingAccountLabel=document.querySelector('#vsp-main>.top label');
  if(existingAccountLabel && existingAccountLabel.querySelector('#filter'))existingAccountLabel.hidden=true;

  const account=make('section',undefined,'cv-card');
  account.id='cv-account-panel';
  account.append(make('h2','Mi cuenta'),make('p','Sesión, negocios autorizados y acceso a invitaciones existentes.'));
  workspace.prepend(account);
  const existingTop=workspace.querySelector(':scope>.top');
  if(existingTop)account.append(existingTop);
  if($('cv-transfer-accept'))account.append($('cv-transfer-accept'));
  if($('cv-admin') && $('cv-transfer-prepare'))$('cv-admin').append($('cv-transfer-prepare'));

  const dashboard=make('section',undefined,'cv-card');
  dashboard.id='cv-unit-dashboard';
  dashboard.append(make('h2','Mis páginas, perfiles y negocios'));
  dashboard.append(make('p','Unidades autorizadas, con su agente, galería y herramientas. No se crean registros ni agentes duplicados.'));
  const businessCards=make('div',undefined,'vsp-unit-grid');businessCards.id='cv-business-cards';
  const pageCards=make('div',undefined,'vsp-unit-grid');pageCards.id='cv-page-cards';
  const profileCards=make('div',undefined,'vsp-unit-grid');profileCards.id='cv-profile-cards';
  dashboard.append(make('h3','Negocios'),businessCards,make('h3','Páginas de Facebook'),pageCards);
  dashboard.append(make('h3','Perfiles de Instagram vinculados'),profileCards);
  dashboard.append(make('p','Los perfiles personales de creador y la mensajería requieren permisos verificables de Meta. No se conectan mediante IDs o claves introducidos manualmente.'));

  const metaTools=make('details');metaTools.id='cv-meta-tools';
  metaTools.append(make('summary','Redes'));
  const metaContent=make('div');metaContent.id='cv-meta-tools-content';metaTools.append(metaContent);
  const general=make('details');general.id='cv-general-content';
  general.append(make('summary','Contenido general del negocio'));
  const parking=make('div');parking.id='cv-operational-parking';general.append(parking);
  dashboard.append(metaTools,general);
  tenantContent.prepend(dashboard);

  const accounts=$('cv-accounts');
  if(accounts){
    const h=accounts.querySelector('h3');
    if(h)h.textContent='Redes';
    const compatibility=make('details');compatibility.id='cv-legacy-records';
    compatibility.append(make('summary','Registros internos históricos (compatibilidad)'));
    compatibility.append(make('p','Conservados para las conexiones existentes. No son categorías operativas visibles.'));
    for(const id of ['cv-brands','cv-brand'])if($(id))compatibility.append($(id));
    const formLabel=compatibility.querySelector('#cv-brand label');
    if(formLabel && formLabel.firstChild?.nodeType===3)formLabel.firstChild.textContent='Alias de registro interno';
    const formButton=compatibility.querySelector('#cv-brand button[type="submit"]');
    if(formButton)formButton.textContent='Guardar registro interno';
    accounts.insertBefore(compatibility,$('cv-pages'));
    const selectorLabel=$('cv-bridge-brand')?.closest('label');
    if(selectorLabel && selectorLabel.firstChild?.nodeType===3)selectorLabel.firstChild.textContent='Registro interno asociado para la conexión';
    metaContent.append(accounts);
  }
  if($('cv-instagram-card'))metaContent.append($('cv-instagram-card'));
  if($('cv-gallery-brand')?.closest('label')?.firstChild?.nodeType===3)
    $('cv-gallery-brand').closest('label').firstChild.textContent='Registro interno';

  function parkSections() {
    for(const id of ['cv-agent','cv-gallery']){
      const node=$(id);
      if(node && node.parentElement!==parking)parking.append(node);
    }
  }
  parkSections();

  const headerRight=document.querySelector('header>div');
  const metaState=make('span','Meta · Sin verificar');metaState.id='cv-header-meta-state';
  const userState=make('span','Acceso');userState.id='cv-header-user';
  const metaBtn=btn('Conectar Meta',()=>{if(!$('cv-bridge-connect').disabled)$('cv-bridge-connect').click();});
  metaBtn.id='cv-header-meta-connect';metaBtn.disabled=true;
  const accountBtn=btn('Mi cuenta',()=>openAccount());accountBtn.id='cv-header-account';
  const logoutBtn=btn('Cerrar sesión',()=>$('cv-logout').click());logoutBtn.id='cv-header-logout';logoutBtn.hidden=true;
  if(headerRight){
    const oldMeta=[...headerRight.children].find(el=>el.tagName==='SPAN' && el.textContent.trim()==='Conexión Meta');
    if(oldMeta)oldMeta.replaceWith(metaState);else headerRight.prepend(metaState);
    headerRight.append(metaBtn,accountBtn,userState,logoutBtn);
  }

  let selectedUnit='';
  let lastTenant='';
  let authorizedAdmin=false;
  let adminCheckVersion=0;
  const currentTenant=()=>String($('cv-tenant')?.value||'');
  const memoryKey=()=> 'vsp-stage-ui-expanded:'+currentTenant();
  function readExpanded(){try{return sessionStorage.getItem(memoryKey())||'';}catch{return '';}}
  function saveExpanded(id){try{if(id)sessionStorage.setItem(memoryKey(),id);else sessionStorage.removeItem(memoryKey());}catch{}}
  function syncHeader(){
    const active=!workspace.hidden;
    if(headerRight){
      userState.textContent=active?'Usuario · Sesión activa':'Acceso';
      logoutBtn.hidden=!active;
      const connected=active && String($('cv-meta-account')?.textContent||'').startsWith('Titular Meta verificado:');
      metaState.textContent=connected?'Meta · Titular verificado':'Meta · Sin verificar';
      metaBtn.disabled=!active || Boolean($('cv-bridge-connect')?.disabled);
    }
  }
  function goHash(hash) {
    const target=nav.querySelector('a[href="'+hash+'"]');
    if(target)target.click();
  }
  function setPane(pane) {
    if(pane==='admin' && !authorizedAdmin)pane='units';
    root.dataset.vspPane=pane;
    root.dataset.vspAdmin=authorizedAdmin?'true':'false';
    accountNav.classList.toggle('is-active',pane==='account');
    if(pane==='account' && mainNav) mainNav.classList.remove('is-active');
  }
  function openAccount() {
    if(mainNav)mainNav.click();
    history.replaceState(null,'','#cv-my-account');
    setPane('account');
    account.scrollIntoView({block:'nearest',behavior:'smooth'});
  }
  accountNav.addEventListener('click',event=>{event.preventDefault();openAccount();});
  nav.addEventListener('click',event=>{
    const anchor=event.target.closest('a');
    if(!anchor || anchor===accountNav)return;
    settings.open=false;
    const hash=anchor.getAttribute('href');
    queueMicrotask(()=>{
      if(hash==='#cv-admin'){setPane('admin');return;}
      setPane('units');
      if(hash==='#cv-accounts'){metaTools.open=true;accounts?.scrollIntoView({block:'nearest',behavior:'smooth'});}
      if(hash==='#cv-agent'||hash==='#cv-gallery'){
        const expanded=pageCards.querySelector('details[data-vsp-page][open]');
        const first=pageCards.querySelector('details[data-vsp-page]');
        if(!expanded && first)first.open=true;
        if(!first)general.open=true;
      }
    });
  },true);

  const businessNotice=make('p',undefined,'vsp-unit-note');
  businessNotice.setAttribute('role','status');
  businessNotice.style.overflowWrap='anywhere';
  businessNotice.hidden=true;
  metaContent.prepend(businessNotice);
  function buildBusinessCards(){
    businessNotice.hidden=true;
    businessCards.replaceChildren();
    const options=[...$('cv-tenant').options].filter(o=>o.value);
    if(!options.length){businessCards.append(make('p','No hay negocios autorizados para esta sesión.'));return;}
    for(const option of options){
      const card=make('details',undefined,'vsp-unit-card');
      const duplicate=options.some(other=>other!==option && other.textContent===option.textContent);
      const label=duplicate?'Negocio #'+option.value+' · '+option.textContent:option.textContent;
      card.append(make('summary',label));
      const body=make('div',undefined,'vsp-unit-body');
      const feedback=make('p','Negocio autorizado de esta sesión.');
      feedback.setAttribute('role','status');
      body.append(feedback);
      body.append(btn('Abrir negocio',()=>{
        const select=$('cv-tenant');
        if(select.disabled){
          feedback.textContent='Espera a que termine la carga y vuelve a tocar Abrir negocio.';
          return;
        }
        if(!Array.from(select.options).includes(option))return;
        select.value=option.value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
        businessNotice.textContent='Negocio seleccionado · '+label;
        businessNotice.hidden=false;
        goHash('#cv-accounts');
        metaTools.open=true;
        requestAnimationFrame(()=>{
          if(select.value!==option.value || !metaTools.open || workspace.hidden)return;
          metaTools.style.scrollMarginTop=((document.querySelector('header')?.offsetHeight||0)+12)+'px';
          metaTools.scrollIntoView({block:'start',behavior:'instant'});
        });
      }));
      card.append(body);businessCards.append(card);
    }
  }
  function buildProfiles(){
    profileCards.replaceChildren();
    const list=$('cv-instagram-accounts');
    const rows=list?[...list.querySelectorAll('li')]:[];
    const seen=new Set();
    for(const li of rows){
      const raw=li.textContent.trim();
      const match=/^@(.+?)\s*·\s*Facebook\s+([0-9]+)/.exec(raw);
      if(!match)continue;
      const key=match[1]+'|'+match[2];
      if(seen.has(key))continue;seen.add(key);
      const card=make('details',undefined,'vsp-unit-card');
      card.append(make('summary','Instagram · @'+match[1]));
      const body=make('div',undefined,'vsp-unit-body');
      body.append(make('p','Perfil profesional confirmado por la integración existente.'));
      body.append(btn('Abrir página vinculada',()=>{
        const page=[...pageCards.querySelectorAll('[data-vsp-page]')].find(el=>el.dataset.vspPage===match[2]);
        if(page)page.open=true;
        else metaTools.open=true;
      }));
      card.append(body);profileCards.append(card);
    }
    if(!seen.size)profileCards.append(make('p','No hay perfiles profesionales confirmados por Meta para este negocio.'));
  }
  function copyActivity(){
    const history=pageCards.querySelector('[data-vsp-unit-history="'+selectedUnit+'"]');
    if(!history || !selectedUnit)return;
    history.replaceChildren();
    const cards=[...$('cv-creations').querySelectorAll('.cv-creation')].slice(0,12);
    if(!cards.length){history.append(make('p','Sin contenidos registrados para esta página.'));return;}
    for(const item of cards){
      const title=item.querySelector('strong')?.textContent||'Contenido';
      const status=item.querySelector('span')?.textContent||'Estado no disponible';
      history.append(make('p',title+' · '+status));
    }
  }
  function activateUnit(card,id,change) {
    if(!card.open)return;
    if(change && $('cv-page').disabled && $('cv-page').value!==id){card.open=false;return;}
    for(const sibling of pageCards.querySelectorAll('[data-vsp-page][open]'))if(sibling!==card)sibling.open=false;
    selectedUnit=id;saveExpanded(id);
    const select=$('cv-page');
    if([...select.options].some(x=>x.value===id)){
      if(select.value!==id){if(select.disabled){card.open=false;return;}select.value=id;if(change)select.dispatchEvent(new Event('change',{bubbles:true}));}
      else if(change&&!select.disabled)select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    const galleryPage=$('cv-gallery-page');
    if([...galleryPage.options].some(x=>x.value===id)){galleryPage.value=id;galleryPage.dispatchEvent(new Event('change',{bubbles:true}));}
    const publication=$('cv-publication-page');
    if([...publication.options].some(x=>x.value===id))publication.value=id;
    const adForm=$('vsp-paused-ad-form');
    if(adForm?.elements?.fbPageId)adForm.elements.fbPageId.value=id;
    const slot=card.querySelector('[data-vsp-tools]');
    if(slot){for(const name of ['cv-agent','cv-gallery'])if($(name))slot.append($(name));}
    general.open=false;
    copyActivity();
  }
  function buildPages(){
    parkSections();pageCards.replaceChildren();selectedUnit='';
    const options=[...$('cv-page').options].filter(o=>o.value);
    const seen=new Set(),saved=readExpanded();
    let savedCard=null;
    for(const option of options){
      const id=String(option.value);
      if(seen.has(id))continue;seen.add(id);
      const card=make('details',undefined,'vsp-unit-card');card.dataset.vspPage=id;
      const heading=make('summary',option.textContent);
      heading.append(make('small','Página autorizada · Facebook'));
      card.append(heading);
      const body=make('div',undefined,'vsp-unit-body');
      const actions=make('div',undefined,'vsp-unit-actions');
      for(const [label,hash] of [['Crear contenido','#studio'],['Calendario y publicaciones','#calendario'],['Publicidad','#publicidad-pausada'],['Resultados','#tienda']]){
        actions.append(btn(label,()=>{
          if($('cv-page').disabled)return;
          if(!card.open)card.open=true;
          activateUnit(card,id,true);
          goHash(hash);
        }));
      }
      body.append(actions,make('p','Agente inteligente · Configuración y simulación con el registro existente de esta página.','vsp-unit-note'));
      const slot=make('div');slot.dataset.vspTools='true';body.append(slot);
      const messages=make('details');messages.append(make('summary','Mensajes y comentarios'));
      messages.append(make('p','Lectura y respuestas de Facebook e Instagram sujetas a permisos, webhooks y autorizaciones verificados. No se enviarán mensajes sin habilitación.'));
      body.append(messages);
      const history=make('details');history.append(make('summary','Historial de contenido'));
      const activity=make('div');activity.setAttribute('data-vsp-unit-history',id);history.append(activity);
      body.append(history);card.append(body);pageCards.append(card);
      card.addEventListener('toggle',()=>{
        if(card.open)activateUnit(card,id,true);
        else if(selectedUnit===id){selectedUnit='';saveExpanded('');parkSections();}
      });
      if(saved===id)savedCard=card;
    }
    if(savedCard){savedCard.open=true;activateUnit(savedCard,saved,false);}
    if(!seen.size)pageCards.append(make('p','Conecta Meta y selecciona las páginas autorizadas que deseas administrar.'));
  }

  const pageSelectObserver=new MutationObserver(()=>buildPages());
  pageSelectObserver.observe($('cv-page'),{childList:true});
  const tenantObserver=new MutationObserver(()=>{
    buildBusinessCards();
    const now=currentTenant();
    if(lastTenant!==now){lastTenant=now;selectedUnit='';}
    syncHeader();
  });
  tenantObserver.observe($('cv-tenant'),{childList:true});
  const profileObserver=new MutationObserver(()=>buildProfiles());
  if($('cv-instagram-accounts'))profileObserver.observe($('cv-instagram-accounts'),{childList:true,subtree:true});
  const metaObserver=new MutationObserver(()=>syncHeader());
  if($('cv-meta-account'))metaObserver.observe($('cv-meta-account'),{childList:true,characterData:true,subtree:true});
  function revealGallery(){
    const gallery=$('cv-gallery');
    if(!gallery||workspace.hidden||location.hash!=='#cv-gallery')return;
    for(let p=gallery.parentElement;p&&p!==root;p=p.parentElement){
      if(p.tagName==='DETAILS')p.open=true;
    }
    gallery.scrollIntoView?.({block:'nearest'});
  }
  const activityObserver=new MutationObserver(()=>{copyActivity();revealGallery()});
  if($('cv-creations'))activityObserver.observe($('cv-creations'),{childList:true});

  async function checkAdminPermission() {
    const request=++adminCheckVersion;
    authorizedAdmin=false;
    if(adminNav)adminNav.hidden=true;
    setPane('units');
    if(workspace.hidden)return;
    try{
      const response=await fetch('/api/comunity/super-admin/tenants',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
      const body=await response.json().catch(()=>null);
      if(request!==adminCheckVersion || workspace.hidden)return;
      authorizedAdmin=response.status===200 && body?.ok===true && Array.isArray(body.tenants);
    }catch{authorizedAdmin=false;}
    providers.hidden=!authorizedAdmin;
    if(adminNav)adminNav.hidden=!authorizedAdmin;
    root.dataset.vspAdmin=authorizedAdmin?'true':'false';
  }
  const authObserver=new MutationObserver(()=>{
    syncHeader();
    if(workspace.hidden){providers.hidden=true;++adminCheckVersion;authorizedAdmin=false;if(adminNav)adminNav.hidden=true;setPane('units');}
    else{void checkAdminPermission();revealGallery()}
  });
  authObserver.observe(workspace,{attributes:true,attributeFilter:['hidden']});
  $('cv-tenant').addEventListener('change',()=>{businessNotice.hidden=true;selectedUnit='';parkSections();});
  // Existing handler executes first; no changes to its session revocation or request semantics.
  if(location.hash==='#cv-my-account')openAccount();
  else setPane('units');
  buildBusinessCards();buildPages();buildProfiles();syncHeader();revealGallery();
  if(!workspace.hidden)void checkAdminPermission();
})();
'use strict';
const express=require('express');
const crypto=require('node:crypto');
const {Pool}=require('pg');
const P=require('./granja/providers');
const O=require('./granja/operations');
const {createVault,createStore}=require('./granja/store');
const PUBLIC_ORIGIN='https://granja-mundial.onrender.com';
const PREFIX='/api/granja-mundial';
const TTL=30*60*1000, FLOW_TTL=10*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tenantPattern=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const platformLabels={'Facebook Page':'facebook','Instagram':'instagram','WhatsApp Business':'whatsapp','YouTube':'youtube','TikTok':'tiktok','Telegram':'telegram'};
const supportedLabels=[...Object.keys(platformLabels),'Web / API','Google Maps / Reseñas'];
const msgCodes=new Set(['PLATAFORMA_INVALIDA','PROVEEDOR_NO_CONFIGURADO','PROVEEDOR_NO_DISPONIBLE','PROVEEDOR_RECHAZO_SOLICITUD','TOKEN_INVALIDO','AUTORIZACION_CADUCADA','PERMISOS_INSUFICIENTES','IDENTIDAD_INVALIDA','PAGINACION_INVALIDA','PAGINACION_INCOMPLETA','WABA_INVALIDA','WABA_NO_AUTORIZADA','CODIGO_INVALIDO','CREDENCIAL_NO_VERIFICABLE','CUENTA_NO_ENLAZADA','CUENTA_EN_OTRO_NEGOCIO','BASE_NO_CONFIGURADA','CIFRADO_NO_CONFIGURADO','CAPACIDAD_AGOTADA','PLAN_INACTIVO','CUENTA_NO_AUTORIZADA','NOMBRE_REQUERIDO','DATOS_INVALIDOS','ESTADO_INVALIDO','BOT_NO_ENCONTRADO','SIN_CUENTAS_AUTORIZADAS','FLUJO_INVALIDO','SESION_REQUERIDA','CUENTA_NO_VERIFICADA','TAREA_NO_HABILITADA','PREVIA_NO_HABILITADA','PREVIA_NO_DISPONIBLE','OPERACION_EN_CURSO','ARCHIVO_INVALIDO','ARCHIVO_LIMITE','ARCHIVO_TIPO_INVALIDO','ARCHIVO_NO_ENCONTRADO','ARCHIVO_PROGRAMADO','FECHA_HORA_INVALIDA','FECHA_PASADA','ACCION_INVALIDA','ACCION_NO_EDITABLE','CALENDARIO_LIMITE','PAGINA_DUPLICADA','PAGINAS_INVALIDAS','ACCION_DUPLICADA']);
const fail=P.invalid;
const bounded=(s,max=2000)=>typeof s==='string'?s.trim().slice(0,max):'';
const digest=s=>crypto.createHash('sha256').update(s).digest();
const validLink=l=>l&&l.validity==='identity_verified'&&(l.expiresAt===null||l.expiresAt>Date.now());

function createGranjaRouter({env=process.env,origin=PUBLIC_ORIGIN,store:providedStore,request=fetch,secureCookie=true}={}) {
  const router=express.Router();
  const vault=createVault(env.GRANJA_ENCRYPTION_KEY);
  const pool=providedStore?null:env.DATABASE_URL?new Pool({connectionString:env.DATABASE_URL,max:3,connectionTimeoutMillis:5000,statement_timeout:12000,idleTimeoutMillis:10000}):null;
  if(pool)pool.on('error',()=>console.warn('GRANJA_DATABASE_CONNECTION_LOST'));
  const store=providedStore||createStore(pool,vault);
  const sessions=new Map(),attempts=new Map(),locks=new Set();
  const candidateKey=env.GRANJA_ADMIN_KEY||env.SUPER_ADMIN_KEY;
  const key=typeof candidateKey==='string'&&candidateKey.length>=16&&candidateKey!=='complete-admin-2026'?candidateKey:null;
  const configured=p=>P.configuration(p,env,origin);
  const passwordEqual=s=>key&&typeof s==='string'&&s.length<=512&&crypto.timingSafeEqual(digest(s),digest(key));
  const cookieName='granja_session';
  const cookie=(id,age)=>cookieName+'='+id+'; Max-Age='+age+'; Path='+PREFIX+'; HttpOnly; SameSite=Lax'+(secureCookie?'; Secure':'');
  const sid=req=>String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  function session(req){const id=sid(req);const s=sessions.get(id);if(!s||s.expiresAt<=Date.now()){sessions.delete(id);return null;}return s;}
  function cleanup(){
    const now=Date.now();for(const [id,s] of sessions){if(s.expiresAt<=now)sessions.delete(id);else{if(s.flow&&s.flow.until<=now)s.flow=null;if(s.pending&&s.pending.until<=now)s.pending=null;}}
    for(const [ip,a] of attempts)if(a.until<=now)attempts.delete(ip);
  }
  function route(fn){return (req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);}
  function requireSession(req,res,next){const s=session(req);if(!s)return res.status(401).json({ok:false,error:'SESION_REQUERIDA'});req.granjaSession=s;next();}
  function requireVault(){if(!vault)throw fail('CIFRADO_NO_CONFIGURADO');}
  function validPlatform(p){if(!P.platforms.includes(p))throw fail('PLATAFORMA_INVALIDA');const c=configured(p);if(!c)throw fail('PROVEEDOR_NO_CONFIGURADO');return c;}
  function idOf(req){if(!uuid.test(req.params.id||''))throw fail('BOT_NO_ENCONTRADO');return req.params.id;}
  async function botOf(req){const b=await store.getBot(req.granjaSession.tenant,idOf(req));if(!b)throw fail('BOT_NO_ENCONTRADO');return b;}
  function limitLogin(req){cleanup();const ip=req.ip||'unknown';if(!attempts.has(ip)&&attempts.size>=1000)return false;const a=attempts.get(ip)||{n:0,until:Date.now()+60000};a.n++;attempts.set(ip,a);return a.n<=5;}
  async function lock(k,fn){if(locks.has(k))throw fail('OPERACION_EN_CURSO');locks.add(k);try{return await fn();}finally{locks.delete(k);}}
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer');
    if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('Origin')!==origin)return res.status(403).json({ok:false,error:'ORIGEN_NO_AUTORIZADO'});
    next();
  });
  const smallJson=express.json({limit:'32kb'}),fileJson=express.json({limit:'17mb'});
  let uploads=0;
  // Autenticación y origen antes de aceptar un cuerpo grande. Límite de dos cargas simultáneas.
  router.use((req,res,next)=>{
    const isBotSave=req.method==='POST'&&req.path==='/bots'||req.method==='PUT'&&/^\/bots\/[0-9a-f-]+$/i.test(req.path);
    if(!isBotSave)return smallJson(req,res,next);
    return requireSession(req,res,()=>{
      if(uploads>=2)return res.status(429).json({ok:false,error:'OPERACION_EN_CURSO'});
      uploads++;
      const done=()=>{res.off('finish',done);res.off('close',done);uploads--;};
      res.once('finish',done);res.once('close',done);
      fileJson(req,res,next);
    });
  });
  router.get('/health',route(async(_req,res)=>res.json({ok:true,service:'granja-mundial',databaseReachable:await store.health(),adminConfigured:Boolean(key),encryptionConfigured:Boolean(vault),platforms:P.platforms,externalActionsEnabled:false})));
  router.post('/session',route(async(req,res)=>{
    if(!key)return res.status(503).json({ok:false,error:'ADMIN_NO_CONFIGURADO'});
    if(!limitLogin(req))return res.status(429).json({ok:false,error:'DEMASIADOS_INTENTOS'});
    const tenant=req.body?.tenantId;
    if(!passwordEqual(req.body?.password))return res.status(401).json({ok:false,error:'ACCESO_DENEGADO'});
    if(typeof tenant!=='string'||!tenantPattern.test(tenant))throw fail('DATOS_INVALIDOS');
    cleanup();if(sessions.size>=100)return res.status(503).json({ok:false,error:'SESIONES_AGOTADAS'});
    sessions.delete(sid(req));const id=crypto.randomBytes(32).toString('base64url');
    sessions.set(id,{id,tenant,expiresAt:Date.now()+TTL,flow:null,pending:null});
    res.set('Set-Cookie',cookie(id,TTL/1000)).json({ok:true,tenantId:tenant,role:'farm_admin'});
  }));
  router.get('/session',requireSession,(req,res)=>res.json({ok:true,tenantId:req.granjaSession.tenant,role:'farm_admin'}));
  router.post('/session/logout',requireSession,(req,res)=>{sessions.delete(req.granjaSession.id);res.set('Set-Cookie',cookie('',0)).json({ok:true});});

  function pendingAccounts(s){
    if(!s.pending||s.pending.until<=Date.now()){s.pending=null;return null;}
    return {platform:s.pending.platform,accounts:s.pending.accounts,expiresAt:s.pending.until};
  }
  router.get('/connections',requireSession,route(async(req,res)=>{
    const s=req.granjaSession;
    const accounts=await store.listLinks(s.tenant);
    res.json({ok:true,tenantId:s.tenant,encryptionConfigured:Boolean(vault),connections:P.platforms.map(p=>{
      const cfg=configured(p);
      return {platform:p,label:P.labels[p],mode:p==='telegram'||p==='whatsapp'?'token':'oauth',configured:Boolean(cfg),callback:cfg?.mode==='oauth'?cfg.redirectUri:null,accounts:accounts.filter(a=>a.platform===p).map(a=>({...a,validity:a.validity==='identity_verified'&&a.expiresAt!==null&&a.expiresAt<=Date.now()?'expired':a.validity}))};
    }),pending:pendingAccounts(s)});
  }));
  router.post('/connections/:platform/begin',requireSession,route(async(req,res)=>{
    requireVault();const c=validPlatform(req.params.platform);
    if(c.mode!=='oauth')throw fail('PLATAFORMA_INVALIDA');
    if(!await store.health())throw fail('BASE_NO_CONFIGURADA');
    const s=req.granjaSession, f=P.begin(c);s.pending=null;s.flow={...f,platform:c.platform,until:Date.now()+FLOW_TTL};
    res.json({ok:true,authUrl:f.url});
  }));
  router.get('/oauth/:platform/callback',route(async(req,res)=>{
    // Cookie Lax para el retorno oficial. No hay fallback de tenant ni de state.
    const s=session(req), f=s?.flow;
    const done=code=>res.redirect(303,'/granja-mundial.html?connection='+encodeURIComponent(code));
    if(!s||!f||f.until<=Date.now()||f.platform!==req.params.platform||typeof req.query.state!=='string'||req.query.state!==f.state)return done('FLUJO_INVALIDO');
    s.flow=null;
    if(req.query.error)return done('AUTORIZACION_CANCELADA');
    try {
      requireVault();const c=validPlatform(f.platform);
      const g=await P.exchange(c,req.query.code,f.verifier,request), accounts=await P.discover(c,g,request);
      if(!accounts.length)throw fail('SIN_CUENTAS_AUTORIZADAS');
      if(!sessions.has(s.id)||s.expiresAt<=Date.now())throw fail('SESION_REQUERIDA');
      s.pending={platform:c.platform,grant:g,accounts,until:Date.now()+FLOW_TTL};
      return done('SELECCIONAR_CUENTA');
    }catch(e){return done(msgCodes.has(e.code)?e.code:'PROVEEDOR_NO_DISPONIBLE');}
  }));
  router.post('/connections/:platform/token',requireSession,route(async(req,res)=>{
    requireVault();const c=validPlatform(req.params.platform);
    if(c.mode!=='token')throw fail('PLATAFORMA_INVALIDA');
    if(!await store.health())throw fail('BASE_NO_CONFIGURADA');
    const s=req.granjaSession;s.flow=null;s.pending=null;
    const g=await P.authorizeToken(c,req.body?.token,req.body?.wabaId,request);
    const accounts=await P.discover(c,g,request);
    if(!accounts.length)throw fail('SIN_CUENTAS_AUTORIZADAS');
    s.pending={platform:c.platform,grant:g,accounts,until:Date.now()+FLOW_TTL};
    res.json({ok:true,pending:pendingAccounts(s)});
  }));
  router.post('/connections/:platform/select',requireSession,route(async(req,res)=>{
    requireVault();const s=req.granjaSession,p=s.pending;
    if(!p||p.until<=Date.now()||p.platform!==req.params.platform)throw fail('FLUJO_INVALIDO');
    if(p.grant.expiresAt!==null&&p.grant.expiresAt<=Date.now())throw fail('AUTORIZACION_CADUCADA');
    const a=p.accounts.find(v=>v.accountId===req.body?.accountId);
    if(!a||req.body?.confirm!==true)throw fail('CUENTA_NO_AUTORIZADA');
    const k=JSON.stringify([s.tenant,p.platform,a.accountId]);
    const l=await lock(k,async()=>{
      if(s.pending!==p)throw fail('FLUJO_INVALIDO');
      // Exactamente una cuenta por consentimiento aplicado; no reasignar ni borrar otras.
      const current=(await P.discover(validPlatform(p.platform),p.grant,request)).find(x=>x.accountId===a.accountId);
      if(!current)throw fail('CUENTA_NO_AUTORIZADA');
      const l=await store.saveLink(s.tenant,p.platform,current,p.grant);s.pending=null;return l;
    });
    res.json({ok:true,account:l});
  }));

  async function checkLink(tenant,platform,accountId) {
    requireVault();const c=validPlatform(platform);
    if(typeof accountId!=='string'||!accountId||accountId.length>256)throw fail('CUENTA_NO_ENLAZADA');
    return lock(JSON.stringify([tenant,platform,accountId]),async()=>{
      const gOld=await store.grant(tenant,platform,accountId);
      let g=gOld;
      try {
        if(g.expiresAt!==null&&g.expiresAt<=Date.now()+30000){
          g=await P.refresh(c,g,request);
          await store.updateGrant(tenant,platform,accountId,g);
        }
        const a=(await P.discover(c,g,request)).find(x=>x.accountId===accountId);
        if(!a)throw fail('CUENTA_NO_AUTORIZADA');
        return await store.saveLink(tenant,platform,a,g);
      }catch(e){
        await store.invalidate(tenant,platform,accountId,['AUTORIZACION_CADUCADA','TOKEN_INVALIDO','CUENTA_NO_AUTORIZADA','PERMISOS_INSUFICIENTES'].includes(e.code)?'revoked_or_expired':'unconfirmed');
        throw e;
      }
    });
  }
  router.post('/connections/:platform/verify',requireSession,route(async(req,res)=>{
    const account=await checkLink(req.granjaSession.tenant,req.params.platform,req.body?.accountId);
    res.json({ok:true,account,kind:'identity_check'});
  }));
  router.post('/connections/:platform/disconnect',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant,p=req.params.platform,id=req.body?.accountId;
    if(!P.platforms.includes(p)||typeof id!=='string'||!id||id.length>256||req.body?.confirm!==true)throw fail('DATOS_INVALIDOS');
    const removed=await lock(JSON.stringify([tenant,p,id]),()=>store.invalidate(tenant,p,id,'disconnected',true));
    if(!removed)throw fail('CUENTA_NO_ENLAZADA');
    res.json({ok:true,localOnly:true});
  }));

  function botFields(body,previous={}){
    const name=bounded(body.name??previous.name,140);if(!name)throw fail('NOMBRE_REQUERIDO');
    const platform=body.platform??previous.platform;
    if(!supportedLabels.includes(platform))throw fail('PLATAFORMA_INVALIDA');
    const rate=Number(body.rateLimitPerMin??previous.rateLimitPerMin??30);
    if(!Number.isInteger(rate)||rate<1||rate>500)throw fail('DATOS_INVALIDOS');
    const pageUrl=bounded(body.pageUrl??previous.pageUrl,1000);
    if(pageUrl){try{const u=new URL(pageUrl);if(u.protocol!=='https:'||u.username||u.password)throw Error();}catch{throw fail('DATOS_INVALIDOS');}}
    const fields={name,platform,rateLimitPerMin:rate,pageUrl};
    for(const [k,max] of Object.entries({purpose:200,pageName:256,instructions:4000,faqs:4000,goal:800,task:800,schedule:120}))fields[k]=bounded(body[k]??previous[k],max);
    fields.accountId=bounded(body.accountId??previous.accountId,256);
    if(!platformLabels[platform]&&fields.accountId)throw fail('CUENTA_NO_AUTORIZADA');
    return fields;
  }
  async function checkBinding(tenant,fields){
    if(!fields.accountId)return null;
    const a=await store.getLink(tenant,platformLabels[fields.platform],fields.accountId);
    if(!a)throw fail('CUENTA_NO_AUTORIZADA');
    return a;
  }
  // Se conserva el contrato de planes del antiguo módulo, ahora sólo como límites locales
  // y sin atribuir al negocio una suscripción comercial que no ha sido comprobada.
  router.get('/tenants/:tenantId/plan',requireSession,route(async(req,res)=>{
    if(req.params.tenantId!==req.granjaSession.tenant)return res.status(403).json({ok:false,error:'NEGOCIO_NO_AUTORIZADO'});
    res.json({ok:true,...await store.getPlan(req.granjaSession.tenant),billing:false});
  }));
  router.post('/tenants/:tenantId/plan',requireSession,route(async(req,res)=>{
    if(req.params.tenantId!==req.granjaSession.tenant)return res.status(403).json({ok:false,error:'NEGOCIO_NO_AUTORIZADO'});
    if(req.body?.confirm!==true)throw fail('DATOS_INVALIDOS');
    res.json({ok:true,...await store.setPlan(req.granjaSession.tenant,req.body.plan,req.body.active),billing:false});
  }));
  router.get('/bots',requireSession,route(async(req,res)=>{
    // No confiar en ?tenantId=...: la autoridad es la sesión.
    const tenant=req.granjaSession.tenant;
    if(req.query.tenantId!==undefined&&req.query.tenantId!==tenant)return res.status(403).json({ok:false,error:'NEGOCIO_NO_AUTORIZADO'});
    const [bots,links]=await Promise.all([store.listBots(tenant),store.listLinks(tenant)]);
    const linkByKey=new Map(links.map(a=>[JSON.stringify([a.platform,a.accountId]),a]));
    res.json({ok:true,tenantId:tenant,bots:bots.map(b=>{
      const a=linkByKey.get(JSON.stringify([platformLabels[b.platform],b.accountId]));
      return {...b,connectionState:validLink(a)?'identity_verified':a?.validity==='identity_verified'?'expired':a?.validity||'unlinked'};
    })});
  }));
  router.post('/bots',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant, f=botFields(req.body||{}), a=await checkBinding(tenant,f),files=O.filesOf(req.body?.files);
    const bot={...f,id:crypto.randomUUID(),tenantId:tenant,status:req.body?.status==='running'&&validLink(a)?'running':'paused',
      runs:0,errors:0,version:1,versions:[{version:1,at:new Date().toISOString(),instructions:f.instructions}],connectionChecks:0,lastResult:'Sin ejecución de tareas'};
    res.status(201).json({ok:true,bot:await store.createBot(tenant,bot,files)});
  }));
  router.put('/bots/:id',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant,b=await botOf(req),f=botFields(req.body||{},b);
    const a=await checkBinding(tenant,f), changed=b.instructions!==f.instructions;
    const version=(b.version||1)+(changed?1:0);
    const requested=req.body?.status, sameBinding=f.platform===b.platform&&f.accountId===b.accountId;
    if(requested!==undefined&&!['running','paused'].includes(requested))throw fail('ESTADO_INVALIDO');
    if(requested==='running'&&!validLink(a))throw fail('CUENTA_NO_VERIFICADA');
    const status=requested!==undefined?{status:requested}:!sameBinding?{status:'paused'}:{};
    const patch={...f,...status,version,versions:changed?[...(b.versions||[]).slice(-19),{version,at:new Date().toISOString(),instructions:f.instructions}]:b.versions};
    const bot=await store.updateBot(tenant,b.id,patch,O.filesOf(req.body?.files));if(!bot)throw fail('BOT_NO_ENCONTRADO');res.json({ok:true,bot});
  }));
  router.get('/bots/:id/files',requireSession,route(async(req,res)=>{
    const b=await botOf(req);
    res.json({ok:true,files:await store.listFiles(req.granjaSession.tenant,b.id)});
  }));
  router.get('/bots/:id/files/:fileId',requireSession,route(async(req,res)=>{
    const b=await botOf(req);
    if(!uuid.test(req.params.fileId||''))throw fail('ARCHIVO_NO_ENCONTRADO');
    const f=await store.getFile(req.granjaSession.tenant,b.id,req.params.fileId);
    res.attachment(f.name).set('Content-Type','application/octet-stream').set('X-Content-Type-Options','nosniff').send(f.bytes);
  }));
  router.delete('/bots/:id/files/:fileId',requireSession,route(async(req,res)=>{
    const b=await botOf(req);
    if(req.body?.confirm!==true)throw fail('DATOS_INVALIDOS');
    if(!uuid.test(req.params.fileId||'')||!await store.removeFile(req.granjaSession.tenant,b.id,req.params.fileId))throw fail('ARCHIVO_NO_ENCONTRADO');
    res.json({ok:true});
  }));
  function calendarInput(body){
    const fields=O.actionFields(body);
    if(!uuid.test(fields.botId))throw fail('BOT_NO_ENCONTRADO');
    return fields;
  }
  function calendarId(req){if(!uuid.test(req.params.id||''))throw fail('ACCION_NO_EDITABLE');return req.params.id;}
  router.get('/calendar',requireSession,route(async(req,res)=>{
    res.json({ok:true,tenantId:req.granjaSession.tenant,timezone:O.ZONE,actions:await store.listCalendar(req.granjaSession.tenant,req.query.month),externalActionsEnabled:false});
  }));
  router.post('/calendar',requireSession,route(async(req,res)=>{
    const actions=await store.createActions(req.granjaSession.tenant,calendarInput(req.body));
    res.status(201).json({ok:true,action:actions[0],actions,batchId:actions[0].batchId,externalActionsEnabled:false});
  }));
  router.put('/calendar/:id',requireSession,route(async(req,res)=>{
    res.json({ok:true,action:await store.editAction(req.granjaSession.tenant,calendarId(req),calendarInput(req.body)),externalActionsEnabled:false});
  }));
  router.post('/calendar/:id/status',requireSession,route(async(req,res)=>{
    if(req.body?.confirm!==true||!['completada','cancelada'].includes(req.body.status))throw fail('DATOS_INVALIDOS');
    res.json({ok:true,action:await store.finishAction(req.granjaSession.tenant,calendarId(req),req.body.status),externalActionsEnabled:false});
  }));
  router.post('/bots/:id/clone',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant,b=await botOf(req);
    const copy={...b,id:crypto.randomUUID(),name:bounded(b.name,132)+' (Copia)',status:'paused',runs:0,errors:0,connectionChecks:0,lastResult:'Sin ejecución de tareas'};
    delete copy.lastCheckAt;
    res.status(201).json({ok:true,bot:await store.createBot(tenant,copy)});
  }));
  router.post('/bots/:id/status',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant,b=await botOf(req),status=req.body?.status;
    if(!['running','paused'].includes(status))throw fail('ESTADO_INVALIDO');
    if(status==='running'&&!validLink(await checkBinding(tenant,b)))throw fail('CUENTA_NO_VERIFICADA');
    const bot=await store.updateBot(tenant,b.id,{status});if(!bot)throw fail('BOT_NO_ENCONTRADO');
    res.json({ok:true,bot,workerEnabled:false});
  }));
  router.post('/bots/:id/run',requireSession,route(async(req,res)=>{
    // "Ejecutar" sólo acepta una acción explícita de verificación. No inventa tareas, respuestas ni publicaciones.
    if(req.body?.action!=='verify_connection')throw fail('TAREA_NO_HABILITADA');
    const tenant=req.granjaSession.tenant,b=await botOf(req);
    if(!b.accountId||!platformLabels[b.platform])throw fail('CUENTA_NO_ENLAZADA');
    const account=await checkLink(tenant,platformLabels[b.platform],b.accountId);
    const bot=await store.updateBot(tenant,b.id,{lastCheckAt:new Date().toISOString(),lastResult:'Identidad de cuenta verificada; ninguna tarea externa ejecutada.'});
    if(!bot)throw fail('BOT_NO_ENCONTRADO');res.json({ok:true,bot,account,kind:'identity_check'});
  }));
  router.post(['/bots/:id/preview','/bots/:id/test'],requireSession,route(async(req,res)=>{
    const b=await botOf(req),message=bounded(req.body?.message,2000);
    if(!message)throw fail('DATOS_INVALIDOS');
    if(/\b(asesor|humano|queja|reclamo|reembolso|demanda|enojado)\b|mal servicio/i.test(message))return res.json({ok:true,kind:'handoff',reply:'La regla de atención solicita intervención humana. No se envió ningún mensaje.'});
    // No se activa por tener una API key: requiere consentimiento/configuración explícitos.
    const model=bounded(env.GEMINI_TEXT_MODEL,100);
    if(env.GRANJA_GEMINI_PREVIEW_ENABLED!=='true'||!env.GEMINI_API_KEY||!/^gemini-[a-zA-Z0-9._-]+$/.test(model))throw fail('PREVIA_NO_HABILITADA');
    let r,data;
    try{r=await request('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},redirect:'error',signal:AbortSignal.timeout(15000),
      body:JSON.stringify({systemInstruction:{parts:[{text:'Borrador interno. Usa sólo datos del negocio proporcionados. No inventes información ni acciones. '+b.instructions+'\nFAQ: '+b.faqs}]},contents:[{role:'user',parts:[{text:message}]}],generationConfig:{maxOutputTokens:400}})});
      data=await r.json();}catch{throw fail('PREVIA_NO_DISPONIBLE');}
    const reply=data?.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join('').trim();
    if(!r.ok||!reply)throw fail('PREVIA_NO_DISPONIBLE');
    res.json({ok:true,kind:'draft',reply});
  }));
  router.delete('/bots/:id',requireSession,route(async(req,res)=>{
    const tenant=req.granjaSession.tenant,id=idOf(req);
    if(req.body?.confirm!==true)throw fail('DATOS_INVALIDOS');
    if(!await store.removeBot(tenant,id))throw fail('BOT_NO_ENCONTRADO');
    res.json({ok:true,removedId:id});
  }));
  router.use((err,_req,res,_next)=>{
    const code=msgCodes.has(err.code)?err.code:err.type==='entity.too.large'?'ARCHIVO_LIMITE':err.type==='entity.parse.failed'?'DATOS_INVALIDOS':'SERVICIO_NO_DISPONIBLE';
    const status=err.type==='entity.too.large'?413:['BOT_NO_ENCONTRADO','CUENTA_NO_ENLAZADA','ARCHIVO_NO_ENCONTRADO'].includes(code)?404:['CUENTA_EN_OTRO_NEGOCIO','CUENTA_NO_VERIFICADA','TAREA_NO_HABILITADA','PREVIA_NO_HABILITADA','OPERACION_EN_CURSO','CAPACIDAD_AGOTADA','PLAN_INACTIVO','ACCION_NO_EDITABLE','ARCHIVO_LIMITE','CALENDARIO_LIMITE','ARCHIVO_PROGRAMADO','PAGINA_DUPLICADA','ACCION_DUPLICADA'].includes(code)?409:['BASE_NO_CONFIGURADA','CIFRADO_NO_CONFIGURADO','PROVEEDOR_NO_CONFIGURADO','SERVICIO_NO_DISPONIBLE','PROVEEDOR_NO_DISPONIBLE','PREVIA_NO_DISPONIBLE'].includes(code)?503:400;
    res.status(status).json({ok:false,error:code});
  });
  return router;
}
// Autoridad del módulo existente; las rutas se montan una sola vez en /api/granja-mundial.
// No se activa el webhook legado ni su fallback simulado: sólo la identidad de redes.
function createGranjaMundialModule(options){return {router:createGranjaRouter(options)};}
module.exports={createGranjaMundialModule,createGranjaRouter,PUBLIC_ORIGIN,PREFIX};

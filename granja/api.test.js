'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const P=require('./providers');
const {createVault,createStore}=require('./store');
const {createGranjaRouter,PUBLIC_ORIGIN}=require('../granja-mundial-module');
const env={
  SUPER_ADMIN_KEY:'test-only-admin-password-123',GRANJA_ENCRYPTION_KEY:'ab'.repeat(32),
  META_APP_ID:'123',META_APP_SECRET:'test-meta-app-secret',YOUTUBE_CLIENT_ID:'test-yt-id',YOUTUBE_CLIENT_SECRET:'test-yt-secret',
  TIKTOK_CLIENT_ID:'test-tiktok-id',TIKTOK_CLIENT_SECRET:'test-tiktok-secret'
};
const TELEGRAM_TOKEN='12345:abcdefghijklmnopqrstuvwxyz_12345';
const WA_TOKEN='test-wa-token';
const YT_ID='UC'+'a'.repeat(22);
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
function stubProvider(){
  const calls=[];
  let invalidMeta=false, telegramRevoked=false;
  const request=async(raw,opts={})=>{
    const u=new URL(raw);calls.push({host:u.hostname,path:u.pathname,method:opts.method||'GET'});
    if(u.hostname==='graph.facebook.com'){
      if(u.pathname.endsWith('/oauth/access_token'))return response({access_token:'test-meta-token'});
      if(u.pathname.endsWith('/debug_token')){
        if(invalidMeta)return response({data:{is_valid:false}});
        const wa=u.searchParams.get('input_token')===WA_TOKEN;
        return response({data:{is_valid:true,app_id:'123',expires_at:Math.floor(Date.now()/1000)+3600,scopes:wa?['whatsapp_business_management','whatsapp_business_messaging']:['pages_show_list','pages_read_engagement','instagram_basic'],granular_scopes:wa?['whatsapp_business_management','whatsapp_business_messaging'].map(scope=>({scope,target_ids:['555']})):[]}});
      }
      if(u.pathname.endsWith('/me/accounts'))return response({data:[{id:'111',name:'Página de prueba',instagram_business_account:{id:'222',username:'negocio_prueba'}},{id:'112',name:'Otra página'}]});
      if(u.pathname.endsWith('/555/phone_numbers'))return response({data:[{id:'666',verified_name:'Negocio WA',display_phone_number:'test'}]});
    }
    if(u.hostname==='oauth2.googleapis.com')return response({access_token:'test-yt-token',refresh_token:'test-yt-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/youtube.readonly',token_type:'Bearer'});
    if(u.hostname==='youtube.googleapis.com')return response({items:[{id:YT_ID,snippet:{title:'Canal de prueba'}}]});
    if(u.hostname==='open.tiktokapis.com'){
      if(u.pathname.includes('/oauth/token'))return response({access_token:'test-tt-token',refresh_token:'test-tt-refresh',expires_in:3600,scope:'user.info.basic',token_type:'Bearer'});
      if(u.pathname.includes('/user/info'))return response({data:{user:{open_id:'tt-account',display_name:'Perfil de prueba'}},error:{code:'ok'}});
    }
    if(u.hostname==='api.telegram.org'){
      if(telegramRevoked)return response({ok:false,error_code:401},401);
      return response({ok:true,result:{id:777,is_bot:true,username:'test_bot'}});
    }
    throw new Error('unexpected network '+u.hostname+' '+u.pathname);
  };
  return {request,calls,revokeTelegram:()=>telegramRevoked=true,invalidateMeta:()=>invalidMeta=true};
}
test('OAuth: callbacks pertenecen a Granja, estado aleatorio, scopes mínimos; faltan credenciales no inicia',()=>{
  for(const platform of ['facebook','instagram','youtube','tiktok']){
    const c=P.configuration(platform,env,PUBLIC_ORIGIN),one=P.begin(c),two=P.begin(c);
    assert.notEqual(one.state,two.state);
    const u=new URL(one.url);
    assert.equal(u.searchParams.get('redirect_uri'),PUBLIC_ORIGIN+'/api/granja-mundial/oauth/'+platform+'/callback');
    assert.equal(u.searchParams.get('state'),one.state);
    assert.ok(!one.url.includes(c.clientSecret));
    assert.ok(!u.searchParams.get('scope').includes('publish'));
    if(platform==='youtube')assert.equal(u.searchParams.get('code_challenge_method'),'S256');
  }
  assert.equal(P.configuration('tiktok',{},PUBLIC_ORIGIN),null);
});
test('cifrado autenticado vincula credencial a negocio, plataforma y cuenta',()=>{
  const v=createVault(env.GRANJA_ENCRYPTION_KEY),g={accessToken:'test-token',expiresAt:null};
  const sealed=v.seal(g,'a','telegram','1');
  assert.ok(!sealed.includes('test-token'));
  assert.deepEqual(v.open(sealed,'a','telegram','1'),g);
  assert.throws(()=>v.open(sealed,'b','telegram','1'),/CREDENCIAL_NO_VERIFICABLE/);
  assert.throws(()=>v.open(sealed,'a','facebook','1'),/CREDENCIAL_NO_VERIFICABLE/);
  assert.throws(()=>v.open(sealed,'a','telegram','2'),/CREDENCIAL_NO_VERIFICABLE/);
  assert.equal(createVault('weak'),null);
});
test('proveedores: los seis adaptadores consultan identidad con respuestas controladas',async()=>{
  const provider=stubProvider();
  for(const p of ['facebook','instagram','youtube','tiktok','telegram','whatsapp']){
    const c=P.configuration(p,env,PUBLIC_ORIGIN);
    const g=c.mode==='oauth'?await P.exchange(c,'test-code','test-pkce',provider.request):await P.authorizeToken(c,p==='telegram'?TELEGRAM_TOKEN:WA_TOKEN,'555',provider.request);
    const a=await P.discover(c,g,provider.request);
    assert.ok(a.length>0,p);assert.ok(a.every(x=>typeof x.accountId==='string'&&x.name),p);
  }
  assert.ok(provider.calls.every(x=>!x.path.includes('/messages')&&!x.path.includes('/feed')&&!x.path.includes('/publish')));
  const c=P.configuration('whatsapp',env,PUBLIC_ORIGIN),g=await P.authorizeToken(c,WA_TOKEN,'999',provider.request);
  await assert.rejects(P.discover(c,g,provider.request),/WABA_NO_AUTORIZADA/);
  provider.invalidateMeta();
  await assert.rejects(P.exchange(P.configuration('facebook',env,PUBLIC_ORIGIN),'code','',provider.request),/TOKEN_INVALIDO/);
});
test('rechaza tokens incompletos y permisos denegados',async()=>{
  const c=P.configuration('tiktok',env,PUBLIC_ORIGIN);
  await assert.rejects(P.exchange(c,'test','',async()=>response({access_token:'x',expires_in:3600,scope:'video.list'})),/PERMISOS_INSUFICIENTES/);
  const tel=P.configuration('telegram',env,PUBLIC_ORIGIN);
  await assert.rejects(P.discover(tel,{accessToken:'broken'},()=>{throw Error('unexpected')}),/TOKEN_INVALIDO/);
});
let PGlite;
try{({PGlite}=require('@electric-sql/pglite'));}catch{}
test('Express + motor PostgreSQL local: autorización, cuentas, persistencia, aislamiento y no simulación', {skip:!PGlite},async(t)=>{
  const db=new PGlite();await db.waitReady;t.after(()=>db.close());
  const query=async(...args)=>{const q=await db.query(...args);return {...q,rowCount:q.affectedRows??q.rows.length};};
  const pool={query,connect:async()=>({query,release(){}})};
  const vault=createVault(env.GRANJA_ENCRYPTION_KEY),store=createStore(pool,vault),provider=stubProvider();
  const app=express();app.use('/api/granja-mundial',createGranjaRouter({env,store,request:provider.request,secureCookie:false}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
  const base='http://127.0.0.1:'+server.address().port+'/api/granja-mundial';
  const api=async(path,{method='GET',body,cookie='',origin=PUBLIC_ORIGIN}={})=>{
    const r=await fetch(base+path,{method,redirect:'manual',headers:{Origin:origin,Cookie:cookie,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=r.headers.get('content-type')?.includes('json')?await r.json():null;
    return {status:r.status,data,location:r.headers.get('location'),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const post=(path,body,cookie,origin)=>api(path,{method:'POST',body,cookie,origin});
  assert.equal((await api('/health')).data.databaseReachable,true);
  assert.equal((await api('/bots')).status,401);
  assert.equal((await post('/session',{tenantId:'a',password:env.SUPER_ADMIN_KEY},'','https://attacker.invalid')).status,403);
  const a=await post('/session',{tenantId:'a',password:env.SUPER_ADMIN_KEY});
  assert.equal(a.status,200);const ac=a.cookie;
  assert.equal((await api('/bots?tenantId=b',{cookie:ac})).status,403);
  assert.deepEqual((await api('/bots?tenantId=a',{cookie:ac})).data.bots,[]);
  const before=provider.calls.length;
  assert.equal((await api('/oauth/youtube/callback?state=bogus&code=test',{cookie:ac})).location,'/granja-mundial.html?connection=FLUJO_INVALIDO');
  assert.equal(provider.calls.length,before);
  for(const p of ['facebook','instagram','youtube','tiktok','telegram','whatsapp']){
    const c=P.configuration(p,env,PUBLIC_ORIGIN);
    if(c.mode==='oauth'){
      const start=await post('/connections/'+p+'/begin',{},ac);assert.equal(start.status,200,p);
      const state=new URL(start.data.authUrl).searchParams.get('state');
      const callback='/oauth/'+p+'/callback?state='+encodeURIComponent(state)+'&code=test';
      assert.equal((await api(callback,{cookie:ac})).location,'/granja-mundial.html?connection=SELECCIONAR_CUENTA',p);
      assert.equal((await api(callback,{cookie:ac})).location,'/granja-mundial.html?connection=FLUJO_INVALIDO');
    }else{
      const r=await post('/connections/'+p+'/token',{token:p==='telegram'?TELEGRAM_TOKEN:WA_TOKEN,wabaId:'555'},ac);
      assert.equal(r.status,200,JSON.stringify(r.data));
    }
    const pending=(await api('/connections',{cookie:ac})).data.pending;
    assert.equal(pending.platform,p);
    assert.ok(!JSON.stringify(pending).includes('accessToken'));
    assert.equal((await post('/connections/'+p+'/select',{accountId:'unowned',confirm:true},ac)).status,400);
    const selected=await post('/connections/'+p+'/select',{accountId:pending.accounts[0].accountId,confirm:true},ac);
    assert.equal(selected.status,200,JSON.stringify(selected.data));
  }
  const links=(await api('/connections',{cookie:ac})).data.connections;
  assert.equal(links.flatMap(x=>x.accounts).length,6);
  assert.ok(!JSON.stringify(links).includes('test-yt-token'));
  assert.ok(!JSON.stringify(links).includes(TELEGRAM_TOKEN));
  const raw=await query('SELECT credential_encrypted FROM vsp_granja_links_v1');
  assert.equal(raw.rows.length,6);assert.ok(raw.rows.every(x=>!x.credential_encrypted.includes('test-')));
  const limits=await api('/tenants/a/plan',{cookie:ac});assert.equal(limits.data.tenant.plan,null);assert.equal(limits.data.limits.maxBots,1000);assert.equal(limits.data.billing,false);
  assert.equal((await api('/tenants/b/plan',{cookie:ac})).status,403);
  assert.equal((await post('/tenants/a/plan',{plan:'starter'},ac)).status,400);
  const c=await post('/bots',{name:'Mi bot',platform:'Telegram',accountId:'777',status:'running',instructions:'Atiende',rateLimitPerMin:30},ac);
  assert.equal(c.status,201);assert.equal(c.data.bot.runs,0);assert.equal(c.data.bot.status,'running');
  const id=c.data.bot.id;
  const clone=await post('/bots/'+id+'/clone',{},ac);assert.equal(clone.status,201);assert.notEqual(clone.data.bot.id,id);assert.equal(clone.data.bot.status,'paused');
  assert.equal((await api('/bots/'+clone.data.bot.id,{method:'DELETE',body:{confirm:true},cookie:ac})).status,200);
  assert.equal((await post('/tenants/a/plan',{plan:'starter',confirm:true},ac)).status,409); // existing bot's 30/min exceeds starter limit

  const b=await post('/session',{tenantId:'b',password:env.SUPER_ADMIN_KEY});assert.equal(b.status,200);const bc=b.cookie;
  assert.deepEqual((await api('/bots',{cookie:bc})).data.bots,[]);
  assert.equal((await post('/bots',{name:'No autorizado',platform:'Telegram',accountId:'777'},bc)).status,400);
  assert.equal((await post('/bots/'+id+'/status',{status:'running'},bc)).status,404);
  assert.equal((await post('/connections/telegram/token',{token:TELEGRAM_TOKEN},bc)).status,200);
  assert.equal((await post('/connections/telegram/select',{accountId:'777',confirm:true},bc)).status,409);
  assert.equal((await post('/bots/'+id+'/run',{},ac)).status,409);
  const verified=await post('/bots/'+id+'/run',{action:'verify_connection'},ac);
  assert.equal(verified.status,200);assert.equal(verified.data.kind,'identity_check');assert.equal(verified.data.bot.runs,0);
  assert.equal((await post('/bots/'+id+'/preview',{message:'hola'},ac)).status,409);
  const handoff=await post('/bots/'+id+'/preview',{message:'necesito un asesor'},ac);
  assert.equal(handoff.data.kind,'handoff');
  const edited=await api('/bots/'+id,{method:'PUT',body:{instructions:'Actualizado'},cookie:ac});
  assert.equal(edited.data.bot.version,2);assert.equal(edited.data.bot.versions.length,2);
  const restarted=createStore(pool,vault);
  assert.equal((await restarted.getBot('a',id)).instructions,'Actualizado');
  assert.equal((await restarted.listLinks('a')).length,6);
  provider.revokeTelegram();
  assert.equal((await post('/connections/telegram/verify',{accountId:'777'},ac)).status,400);
  assert.equal((await post('/bots/'+id+'/status',{status:'running'},ac)).status,409);
  assert.equal((await restarted.getBot('a',id)).status,'paused');
  assert.equal((await post('/connections/telegram/disconnect',{accountId:'777',confirm:true},bc)).status,404);
  assert.equal((await post('/connections/telegram/disconnect',{accountId:'777',confirm:true},ac)).status,200);
  assert.equal((await restarted.getLink('a','telegram','777')).validity,'disconnected');
  await assert.rejects(restarted.grant('a','telegram','777'),/CUENTA_NO_ENLAZADA/);
  assert.equal((await api('/bots/'+id,{method:'DELETE',body:{},cookie:ac})).status,400);
  assert.equal((await api('/bots/'+id,{method:'DELETE',body:{confirm:true},cookie:ac})).status,200);
  assert.deepEqual(await restarted.listBots('a'),[]);
  assert.ok(provider.calls.every(x=>!x.path.includes('/messages')&&!x.path.includes('/feed')&&!x.path.includes('/publish')));
});

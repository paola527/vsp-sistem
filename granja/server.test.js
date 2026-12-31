'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createFarmApp}=require('./server');
const {PUBLIC_ORIGIN,PREFIX}=require('../granja-mundial-module');

test('servidor Granja exclusivo: mismo inicio de sesión, sin ficheros privados ni rutas heredadas',async(t)=>{
  let outbound=0;
  const env={SUPER_ADMIN_KEY:'test-password-fallback-123',GRANJA_ENCRYPTION_KEY:'bc'.repeat(32)};
  const app=createFarmApp({env,store:{health:async()=>true,listBots:async()=>[],listLinks:async()=>[]},request:async()=>{outbound++;throw Error('network not allowed')},secureCookie:true});
  const s=app.listen(0,'127.0.0.1');
  await new Promise(r=>s.once('listening',r));t.after(()=>new Promise(r=>s.close(r)));
  const base='http://127.0.0.1:'+s.address().port;
  const get=(path,options={})=>fetch(base+path,{redirect:'manual',...options});
  const page=await get('/granja-mundial.html');
  assert.equal(page.status,200);
  assert.match(await page.text(),/Granja Mundial/i);
  assert.equal((await get('/')).headers.get('location'),'/granja-mundial.html');
  assert.equal((await get('/comunity-bot-farm.html')).headers.get('location'),'/granja-mundial.html');
  for(const path of ['/package.json','/package-lock.json','/vsp-meta-login-server.js','/granja/store.js','/granja-mundial-module.js','/vsp-store.json','/.env','/comunity/module.js'])assert.equal((await get(path)).status,404,path);
  for(const path of ['/api/publish/now','/api/publish/schedule','/api/bot-farm/bots','/api/meta/webhook','/api/meta/callback']){
    for(const method of ['GET','POST','PUT','DELETE'])assert.equal((await get(path,{method})).status,410,path);
  }
  const healthResponse=await get('/health');assert.equal(healthResponse.status,200);
  const health=await healthResponse.json();assert.equal(health.adminConfigured,true);assert.equal(health.encryptionConfigured,true);assert.equal(health.externalActionsEnabled,false);
  assert.equal((await get(PREFIX+'/bots')).status,401);
  const params={method:'POST',headers:{Origin:PUBLIC_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({tenantId:'test',password:env.SUPER_ADMIN_KEY})};
  assert.equal((await get(PREFIX+'/session',{...params,headers:{...params.headers,Origin:'https://example.invalid'}})).status,403);
  const login=await get(PREFIX+'/session',params);
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);assert.match(cookie,/; Secure/);
  const sessionCookie=cookie.split(';')[0];
  assert.equal((await get(PREFIX+'/bots',{headers:{Cookie:sessionCookie}})).status,200);
  assert.equal((await get(PREFIX+'/bots?tenantId=other',{headers:{Cookie:sessionCookie}})).status,403);
  assert.equal((await get(PREFIX+'/session/logout',{method:'POST',headers:{Origin:PUBLIC_ORIGIN,Cookie:sessionCookie}})).status,200);
  assert.equal((await get(PREFIX+'/bots',{headers:{Cookie:sessionCookie}})).status,401);
  assert.equal(outbound,0);
});

test('arranque configurado en Render activa solo el servicio dedicado',async(t)=>{
  const {spawn}=require('node:child_process');
  const port=await new Promise((resolve,reject)=>{
    const s=require('node:net').createServer();
    s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  });
  const child=spawn(process.execPath,[require('node:path').resolve(__dirname,'../vsp-meta-login-server.js')],{env:{...process.env,RENDER_SERVICE_ID:'srv-dcloo540916s73a0vuu0',PORT:String(port),DATABASE_URL:'',SUPER_ADMIN_KEY:'test-only-admin-password',GRANJA_ENCRYPTION_KEY:'bc'.repeat(32)},stdio:['ignore','pipe','pipe']});
  t.after(()=>child.kill());
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('servidor no inició')),7000);
    child.stdout.on('data',d=>{if(d.toString().includes('Granja Mundial escuchando')){clearTimeout(timer);resolve();}});
    child.on('error',e=>{clearTimeout(timer);reject(e);});
    child.on('exit',code=>{clearTimeout(timer);reject(Error('salida '+code));});
  });
  const origin='http://127.0.0.1:'+port;
  assert.equal((await fetch(origin+'/granja-mundial.html')).status,200);
  assert.equal((await fetch(origin+'/api/publish/now',{method:'POST'})).status,410);
  assert.equal((await fetch(origin+'/granja/store.js')).status,404);
  const health=await (await fetch(origin+'/api/granja-mundial/health')).json();
  assert.equal(health.adminConfigured,true);
  assert.equal(health.encryptionConfigured,true);
  assert.equal(health.externalActionsEnabled,false);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {attachUnifiedStage}=require('../vsp-stage-unified-wiring');
test('ESPN password recovery is bounded and routed to Comunity Floot without session',async()=>{
 const previous=global.fetch,secret=process.env.VSP_SOCIAL_BRIDGE_SECRET;
 process.env.VSP_SOCIAL_BRIDGE_SECRET='recovery-test-bridge-secret-32-characters';
 let server;const calls=[];
 try {
  global.fetch=async(url,init)=>{
   assert.match(String(url),/sandbox\.floot\.app/);
   const data=JSON.parse(init.body);calls.push(data);
   if(data.operation==='password_reset_request')return {status:200,json:async()=>({ok:true})};
   if(data.operation==='password_reset_confirm'&&data.code==='12345678')return {status:200,json:async()=>({ok:true,passwordReset:true})};
   if(data.operation==='password_reset_confirm')return {status:400,json:async()=>({ok:false,code:'CODE_INVALID_OR_EXPIRED'})};
   return {status:400,json:async()=>({ok:false})};
  };
  const app=express();app.use(express.json());attachUnifiedStage({app,pool:{query:async()=>({rows:[]})}});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  async function post(path,body){
   const response=await previous(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
   return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')};
  }
  assert.equal((await post('/api/comunity/password-reset/request',{email:'invalid'})).status,400);
  const request=await post('/api/comunity/password-reset/request',{email:'example@company.mx'});
  assert.equal(request.status,200);assert.equal(request.data.ok,true);
  assert.equal((await post('/api/comunity/password-reset/confirm',{email:'example@company.mx',code:'wrong',newPassword:'new-password-123456'})).status,400);
  assert.equal((await post('/api/comunity/password-reset/confirm',{email:'example@company.mx',code:'87654321',newPassword:'new-password-123456'})).status,400);
  const confirm=await post('/api/comunity/password-reset/confirm',{email:'example@company.mx',code:'12345678',newPassword:'new-password-123456'});
  assert.equal(confirm.status,200);assert.equal(confirm.data.passwordReset,true);
  assert.match(confirm.cookie||'',/vsp_stage_session=/);
  assert.equal(calls.filter(a=>a.operation==='password_reset_request').length,1);
  assert.equal(calls.filter(a=>a.operation==='password_reset_confirm').length,2);
  assert.ok(calls.every(a=>!('session' in a)));
  console.log('ESPN recovery validation/request/confirm/session clearance OK (Floot mocked)');
 }finally{
  if(server)await new Promise(r=>server.close(r));
  global.fetch=previous;
  if(secret===undefined)delete process.env.VSP_SOCIAL_BRIDGE_SECRET;else process.env.VSP_SOCIAL_BRIDGE_SECRET=secret;
 }
});

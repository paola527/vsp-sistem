'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const { mountMetaWebhook, ROUTE } = require('./stage-meta-webhook');
test('STAGE Meta callback: challenge, signature, malformed body and diagnostic-only receipt', async () => {
  const app = express();
  const logs = [];
  const env = { META_WEBHOOK_VERIFY_TOKEN: 'synthetic-token', META_APP_SECRET: 'synthetic-secret' };
  mountMetaWebhook(app, {env,logger:{info:x=>logs.push(JSON.parse(x))}});
  app.use(express.json());
  const server = app.listen(0,'127.0.0.1');
  try {
    if (!server.listening) await new Promise(resolve=>server.once('listening',resolve));
    const url = 'http://127.0.0.1:'+server.address().port+ROUTE;
    const q = '?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=';
    assert.equal((await fetch(url+q+'wrong')).status,403);
    const verified = await fetch(url+q+'synthetic-token');
    assert.equal(verified.status,200); assert.equal(await verified.text(),'12345');
    assert.equal((await fetch(url+'?hub.mode=subscribe&hub.verify_token=synthetic-token')).status,400);
    const body=JSON.stringify({object:'page',entry:[{id:'P',changes:[{field:'feed',value:{item:'comment',verb:'add',comment_id:'C',from:{id:'U'},message:'private-test-content'}}]}]});
    const sign=b=>'sha256='+crypto.createHmac('sha256',env.META_APP_SECRET).update(b).digest('hex');
    const post=(b,s)=>fetch(url,{method:'POST',headers:{'content-type':'application/json','X-Hub-Signature-256':s},body:b});
    assert.equal((await post(body,'sha256='+'0'.repeat(64))).status,403);
    assert.equal((await post(body+' ',sign(body))).status,403);
    assert.equal((await post('{',sign('{'))).status,400);
    assert.equal((await post(body,sign(body))).status,200);
    assert.deepEqual(logs,[{event:'stage_meta_webhook_diagnostic',comments:1,messenger:0,automaticReplies:false}]);
    delete env.META_WEBHOOK_VERIFY_TOKEN;
    assert.equal((await fetch(url+q+'synthetic-token')).status,503);
    delete env.META_APP_SECRET;
    assert.equal((await post(body,'invalid')).status,503);
  } finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
});

test('VP09 WhatsApp webhook uses WhatsApp app signature and never dispatches agent replies',async()=>{
 const app=express(),received=[];const env={META_APP_SECRET:'meta-test',VSP_WHATSAPP_APP_SECRET:'wa-test'};
 mountMetaWebhook(app,{env,whatsappDispatch:async body=>received.push(body),dispatch:async()=>{throw Error('must not dispatch')}});
 const server=app.listen(0,'127.0.0.1');
 try{
  if(!server.listening)await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+ROUTE;
  const body=JSON.stringify({object:'whatsapp_business_account',entry:[]});
  const post=secret=>fetch(url,{method:'POST',headers:{'content-type':'application/json','X-Hub-Signature-256':'sha256='+crypto.createHmac('sha256',secret).update(body).digest('hex')},body});
  assert.equal((await post(env.META_APP_SECRET)).status,403);assert.equal(received.length,0);
  assert.equal((await post(env.VSP_WHATSAPP_APP_SECRET)).status,200);assert.equal(received.length,1);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
});

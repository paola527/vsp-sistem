'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {mountMetaWebhook,verifyWebhookSignature}=require('../meta-webhook');

const secret='synthetic-app-secret';
function signature(raw, key=secret) {
 return 'sha256='+crypto.createHmac('sha256',key).update(raw).digest('hex');
}
function mock() {
 const routes={};
 const app={
  get:(path,fn)=>{routes['GET '+path]=fn},
  post:(path,middleware,fn)=>{routes['POST '+path]=fn}
 };
 const response=()=>{
  const output={status:200,body:null};
  const res={set:()=>res,type:()=>res,status:n=>{output.status=n;return res},sendStatus:n=>{output.status=n;return res},send:value=>{output.body=value;return res}};
  return {res,output};
 };
 return {app,routes,response};
}
test('cryptographic signature uses raw bytes and rejects tampering or missing signatures',()=>{
 const raw=Buffer.from('{"object":"page","entry":[]}');
 assert.equal(verifyWebhookSignature(raw,signature(raw),secret),true);
 assert.equal(verifyWebhookSignature(Buffer.concat([raw,Buffer.from(' ')]),signature(raw),secret),false);
 assert.equal(verifyWebhookSignature(raw,signature(raw,'other'),secret),false);
 assert.equal(verifyWebhookSignature(raw,'sha1=x',secret),false);
 assert.equal(verifyWebhookSignature(raw,undefined,secret),false);
});
test('Meta verification challenge requires correct token and configuration',()=>{
 const s=mock();mountMetaWebhook(s.app,{appSecret:secret,verifyToken:'verify-test-token',rawParser:()=>{},dispatch:async()=>{}});
 let {res,output}=s.response();
 s.routes['GET /api/meta/webhook']({query:{'hub.mode':'subscribe','hub.verify_token':'wrong','hub.challenge':'1234'}},res);
 assert.equal(output.status,403);
 ({res,output}=s.response());
 s.routes['GET /api/meta/webhook']({query:{'hub.mode':'subscribe','hub.verify_token':'verify-test-token','hub.challenge':'1234'}},res);
 assert.equal(output.status,200);assert.equal(output.body,'1234');
});
test('validated events only acknowledge after durable receiver succeeds',async()=>{
 const s=mock();let received=0;
 mountMetaWebhook(s.app,{appSecret:secret,verifyToken:'test',rawParser:()=>{},dispatch:async()=>{received++;}});
 const raw=Buffer.from('{"object":"page","entry":[]}');
 const call=async(body=raw, sig=signature(raw))=>{
  const {res,output}=s.response();await s.routes['POST /api/meta/webhook']({body,get:()=>sig},res);return output.status;
 };
 assert.equal(await call(),200);assert.equal(received,1);
 assert.equal(await call(Buffer.from('{"object":"page","entry":[1]}')),401);assert.equal(received,1);
 assert.equal(await call(Buffer.from('{"object":"user","entry":[]}'),signature(Buffer.from('{"object":"user","entry":[]}'))),400);
 const t=mock();mountMetaWebhook(t.app,{appSecret:secret,verifyToken:'test',rawParser:()=>{},dispatch:async()=>{throw Error('receiver down')}});
 const {res,output}=t.response();
 await t.routes['POST /api/meta/webhook']({body:raw,get:()=>signature(raw)},res);
 assert.equal(output.status,503);
});

test('rejects missing app secret and lacks no fallback success',async()=>{
 const s=mock();mountMetaWebhook(s.app,{appSecret:'',verifyToken:'test',rawParser:()=>{},dispatch:async()=>{}});
 let {res,output}=s.response();
 s.routes['GET /api/meta/webhook']({query:{'hub.mode':'subscribe','hub.verify_token':'test','hub.challenge':'5'}},res);
 assert.equal(output.status,503);
 ({res,output}=s.response());
 const raw=Buffer.from('{"object":"page","entry":[]}');
 await s.routes['POST /api/meta/webhook']({body:raw,get:()=>signature(raw)},res);
 assert.equal(output.status,503);
});

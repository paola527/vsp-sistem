'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const express=require('express');
const {
  config,readinessHandler,checkoutHandler,verifySignature,mountWebhook
}=require('./stripe-test');
const keys={
  STRIPE_TEST_SECRET_KEY:'sk_test_123456789',
  STRIPE_TEST_WEBHOOK_SECRET:'whsec_123456789',
  STRIPE_TEST_PRICE_VSP_199:'price_abc123',
  STRIPE_TEST_PRICE_VSP_399:'price_def456',
  VSP_STRIPE_TEST_CHECKOUT_ENABLED:'true'
};
const tenant={id:'11'};
function responseMock(){
 return {code:200,headers:{},status(n){this.code=n;return this;},set(k,v){this.headers[k]=v;return this;},json(d){this.body=d;return this;}};
}
test('ESPN M35 fail closed: only test secrets, two distinct prices, database and feature switch',()=>{
 assert.equal(config({},{}).enabled,false);
 assert.equal(config({...keys,STRIPE_TEST_SECRET_KEY:'sk_live_123'},{}).enabled,false);
 assert.equal(config({...keys,STRIPE_TEST_PRICE_VSP_199:keys.STRIPE_TEST_PRICE_VSP_399},{}).enabled,false);
 assert.equal(config(keys,null).enabled,false);
 assert.equal(config(keys,{}).enabled,true);
 const r=responseMock();readinessHandler({},keys)({},r);
 assert.deepEqual([r.body.enabled,r.body.mode,r.body.grantsCredits],[true,'test',false]);
 assert.equal(r.headers['Cache-Control'],'no-store');
});
test('ESPN M35 checkout rejects unauthorized tenant, QA and unknown plan',async()=>{
 const f=checkoutHandler({},keys,()=>{throw Error('unreachable')});
 const res=async(session,body)=>{const r=responseMock();await f({params:{tenantId:'11'},vspSession:session,body},r);return r;};
 assert.equal((await res({source:'qa',tenants:[tenant]},{planId:'vsp-199'})).code,403);
 assert.equal((await res({source:'comunity',tenants:[{id:'22'}]},{planId:'vsp-199'})).code,403);
 assert.equal((await res({source:'comunity',tenants:[tenant]},{planId:'fake'})).code,400);
 assert.equal((await res({source:'comunity',tenants:[tenant]},{planId:'vsp-199'})).code,400);
});
test('ESPN M35 checkout validates server-side price and Stripe TEST session before redirect',async()=>{
 const calls=[];
 const performFetch=async(url,opts)=>{
   calls.push({url:String(url),opts});
   if(String(url).includes('/prices/'))return {ok:true,json:async()=>({id:'price_abc123',active:true,livemode:false,currency:'mxn',unit_amount:19900,recurring:{interval:'month',interval_count:1}})};
   return {ok:true,json:async()=>({id:'cs_test_demo',livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_demo'})};
 };
 const req={params:{tenantId:'11'},vspSession:{source:'comunity',tenants:[tenant]},body:{planId:'vsp-199',requestId:'123e4567-e89b-12d3-a456-426614174000'}};
 const r=responseMock();await checkoutHandler({},keys,performFetch)(req,r);
 assert.equal(r.code,200);assert.equal(r.body.mode,'test');
 assert.equal(r.body.grantsCredits,false);
 assert.match(r.body.checkoutUrl,/^https:\/\/checkout\.stripe\.com\//);
 assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.opts.headers.Authorization==='Bearer sk_test_123456789'));
 const fields=new URLSearchParams(calls[1].opts.body);
 assert.equal(fields.get('line_items[0][price]'),'price_abc123');
 assert.equal(fields.get('client_reference_id'),'11');
 assert.equal(fields.get('mode'),'subscription');
 assert.match(calls[1].opts.headers['Idempotency-Key'],/^[a-f0-9]{64}$/);
 const wrong=await checkoutHandler({},keys,async()=>({ok:true,json:async()=>({id:'price_abc123',active:true,livemode:true,currency:'mxn',unit_amount:19900,recurring:{interval:'month',interval_count:1}})}))(req,responseMock());
 assert.equal(wrong.code,409);
});
test('ESPN M35 invalid checkout domain cannot be returned to browser',async()=>{
 const mocked=async(url)=>({ok:true,json:async()=>String(url).includes('/prices/')?
  {id:'price_abc123',active:true,livemode:false,currency:'mxn',unit_amount:19900,recurring:{interval:'month',interval_count:1}}:
  {id:'cs_test_demo',livemode:false,url:'https://malicious.example/test'}});
 const req={params:{tenantId:'11'},vspSession:{source:'comunity',tenants:[tenant]},body:{planId:'vsp-199',requestId:'123e4567-e89b-12d3-a456-426614174000'}};
 const r=responseMock();await checkoutHandler({},keys,mocked)(req,r);assert.equal(r.code,502);
});
test('ESPN M35 webhook HMAC raw-body signature, replay window and idempotence',async()=>{
 const raw=Buffer.from(JSON.stringify({id:'evt_abc123',livemode:false,type:'invoice.paid',data:{object:{metadata:{vsp_tenant_id:'11'},subscription:'sub_demo'}}}));
 const now=Math.floor(Date.now()/1000);
 const signature=(t,payload)=>'t='+t+',v1='+crypto.createHmac('sha256',keys.STRIPE_TEST_WEBHOOK_SECRET).update(t+'.').update(payload).digest('hex');
 const header=signature(now,raw);
 assert.equal(verifySignature(raw,header,keys.STRIPE_TEST_WEBHOOK_SECRET,now),true);
 assert.equal(verifySignature(Buffer.from(raw.toString().replace('paid','void')),header,keys.STRIPE_TEST_WEBHOOK_SECRET,now),false);
 assert.equal(verifySignature(raw,signature(now-600,raw),keys.STRIPE_TEST_WEBHOOK_SECRET,now),false);
 const ids=new Set();const pool={query:async(sql,args)=>{
  if(sql.includes('CREATE TABLE'))return {rows:[]};
  if(sql.includes('INSERT INTO')){
   const id=args[0];const exists=ids.has(id);ids.add(id);
   return {rows:exists?[]:[{event_id:id}]};
  }throw Error('unexpected SQL');
 }};
 const app=express();mountWebhook(app,pool,keys);app.use(express.json());
 const server=app.listen(0,'127.0.0.1');await new Promise(ok=>server.once('listening',ok));
 try{
  const url='http://127.0.0.1:'+server.address().port+'/api/comunity/stripe-test/webhook';
  const post=async(buf,sig)=>{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':sig},body:buf});return {status:r.status,data:await r.json()};};
  assert.equal((await post(raw,'t=1,v1=bad')).status,400);
  const first=await post(raw,header);assert.equal(first.status,200);assert.equal(first.data.duplicate,false);
  const second=await post(raw,header);assert.equal(second.status,200);assert.equal(second.data.duplicate,true);
  assert.equal(first.data.grantsCredits,false);
  assert.equal(ids.size,1);
  const live=Buffer.from(JSON.stringify({id:'evt_live',livemode:true,type:'invoice.paid',data:{object:{}}}));
  assert.equal((await post(live,signature(now,live))).status,400);
 }finally{await new Promise(ok=>server.close(ok));}
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGeminiCreativeHandler,extractImage}=require('../gemini-creative');
const tinyPng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X9UAAAAASUVORK5CYII=';
function response(){return {statusCode:200,headers:{},status(n){this.statusCode=n;return this;},set(k,v){this.headers[k]=v;return this;},json(o){this.body=o;return this;}};}
function handler({fetcher=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:tinyPng}}]}}]})}),key='test-only',model='gemini-2.5-flash-image'}={}){
  return createGeminiCreativeHandler({getKey:()=>key,getModel:()=>model,fetcher,timeoutMs:500});
}
test('valid Gemini image is returned in the same imageUrl contract used by frontend',async()=>{
  let calls=0;
  const f=handler({fetcher:async(url,opts)=>{
    calls++;
    assert.match(url,/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash-image:generateContent$/);
    assert.equal(opts.headers['x-goog-api-key'],'test-only');
    assert.equal(opts.method,'POST');
    assert.deepEqual(JSON.parse(opts.body).generationConfig.responseModalities,['IMAGE']);
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:tinyPng}}]}}]})};
  }});
  const r=response();await f({body:{prompt:'Ceviche servido en mesa'}},r);
  assert.equal(calls,1);assert.equal(r.statusCode,200);assert.equal(r.body.ok,true);
  assert.equal(r.body.provider,'gemini');assert.ok(r.body.imageUrl.startsWith('data:image/png;base64,'));
  assert.ok(r.body.id);assert.equal(r.headers['Cache-Control'],'no-store');
});
test('empty prompt rejected without provider call',async()=>{
  const r=response();await handler({fetcher:()=>{throw Error('must not fetch');}})({body:{prompt:' '}},r);
  assert.equal(r.statusCode,400);
});
test('missing key returns 503, no provider call',async()=>{
  const r=response();await handler({key:'',fetcher:()=>{throw Error('must not fetch');}})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,503);
});
test('invalid model is rejected before fetch',async()=>{
  const r=response();await handler({model:'https://bad.invalid/x',fetcher:()=>{throw Error('must not fetch');}})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,503);
});
test('quota error is 429 and does not expose credentials',async()=>{
  const r=response();await handler({fetcher:async()=>({ok:false,status:429})})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,429);assert.ok(!JSON.stringify(r.body).includes('test-only'));
});
test('provider authorization error is sanitized',async()=>{
  const r=response();await handler({fetcher:async()=>({ok:false,status:403})})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,502);assert.equal(r.body.providerStatus,403);
});
test('text-only answer does not report a generated image',async()=>{
  const r=response();await handler({fetcher:async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'No image'}]}}]})})})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,502);assert.equal(r.body.ok,undefined);
});
test('rejects empty, wrong magic and unsupported MIME',()=>{
  assert.equal(extractImage({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:Buffer.from('not an image').toString('base64')}}]}}]}),null);
  assert.equal(extractImage({candidates:[{content:{parts:[{inlineData:{mimeType:'application/octet-stream',data:tinyPng}}]}}]}),null);
  assert.equal(extractImage({candidates:[]}),null);
});
test('network rejection returns a safe error',async()=>{
  const r=response();await handler({fetcher:async()=>{throw Error('secret detail');}})({body:{prompt:'test'}},r);
  assert.equal(r.statusCode,502);assert.ok(!JSON.stringify(r.body).includes('secret detail'));
});

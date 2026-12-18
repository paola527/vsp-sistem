'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {askKimi} = require('./kimi');
const env = {MOONSHOT_API_KEY:'test-only'};
const reply = (content, finish_reason='stop') => ({ok:true,json:async()=>({choices:[{finish_reason,message:{content}}]})});

test('Kimi conserva el texto y separa credenciales del cuerpo',async()=>{
  const request = async (url, opts)=>{
    assert.equal(url,'https://api.moonshot.ai/v1/chat/completions');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.Authorization,'Bearer test-only');
    assert.ok(!opts.body.includes('test-only'));
    assert.equal(JSON.parse(opts.body).messages[1].content,'Pollo $180');
    return reply(' listo ');
  };
  assert.equal(await askKimi('Editar','Pollo $180',{env,request}),'listo');
});
test('Kimi sin clave o entrada válida no llama al proveedor',async()=>{
  let calls=0;
  const request=async()=>{calls++};
  await assert.rejects(askKimi('a','b',{env:{},request}));
  for(const input of [' ','x'.repeat(32001)]) await assert.rejects(askKimi('a',input,{env,request}));
  assert.equal(calls,0);
});
test('Kimi rechaza errores, truncamiento y texto vacío',async()=>{
  for(const response of [{ok:false,status:429},reply('texto','length'),reply(' '),reply(null)])
    await assert.rejects(askKimi('a','b',{env,request:async()=>response}));
});

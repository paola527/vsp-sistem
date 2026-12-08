'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sendResetEmail}=require('./brevo-reset-transport');
const env={VSP_RESET_MAIL_API_KEY:'test-secret',BREVO_SENDER_EMAIL:'sender@example.test'};
const input={email:'recipient@example.test',code:'01234567'};
test('Brevo accepts eight digits including leading zeros and uses configured sender',async()=>{
 const result=await sendResetEmail(input,{env,fetchImpl:async(url,opts)=>{
  assert.equal(url,'https://api.brevo.com/v3/smtp/email');
  assert.equal(opts.headers['api-key'],'test-secret');
  assert.equal(opts.redirect,'error');
  const body=JSON.parse(opts.body);
  assert.equal(body.sender.email,env.BREVO_SENDER_EMAIL);
  assert.equal(body.to[0].email,input.email);
  assert.match(body.textContent,/01234567/);
  return {ok:true,json:async()=>({messageId:'test-id'})};
 }});
 assert.deepEqual(result,{ok:true,messageId:'test-id'});
});
test('Brevo fails closed on invalid input or missing configuration',async()=>{
 const fetchImpl=async()=>{throw Error('unexpected call')};
 assert.equal((await sendResetEmail(input,{env:{},fetchImpl})).code,'BREVO_NOT_CONFIGURED');
 assert.equal((await sendResetEmail({...input,code:'123'},{env,fetchImpl})).code,'INVALID_RESET_MAIL');
});
test('Brevo rejects HTTP failures, missing acknowledgment and transport exceptions',async()=>{
 for(const [fetchImpl,code] of [[async()=>({ok:false,status:401}),'BREVO_HTTP_401'],[async()=>({ok:true,json:async()=>({})}),'BREVO_ACCEPTANCE_UNCONFIRMED'],[async()=>{throw Error('network')},'BREVO_TRANSPORT_FAILED']]){
  assert.deepEqual(await sendResetEmail(input,{env,fetchImpl}),{ok:false,code});
 }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyMetaSignature, extractMetaEvents } = require('./security');

test('webhook must reject altered body or untrusted signature', () => {
  const raw = Buffer.from('{"object":"page","entry":[]}');
  const secret = 'synthetic-test-secret';
  const sig = 'sha256=' + crypto.createHmac('sha256',secret).update(raw).digest('hex');
  assert.equal(verifyMetaSignature(raw,sig,secret),true);
  assert.equal(verifyMetaSignature(Buffer.concat([raw,Buffer.from(' ')]),sig,secret),false);
  assert.equal(verifyMetaSignature(raw,'sha256='+'0'.repeat(64),secret),false);
});
test('webhook filtering is bounded and excludes echo messages', () => {
  const messages = Array.from({length:102},(_,i)=>({sender:{id:i===1?'PAGE':'USER'},message:{mid:'mid'+i,text:'Hola',is_echo:i===0}}));
  const rows = extractMetaEvents({object:'page',entry:[{id:'PAGE',messaging:messages}]});
  assert.equal(rows.length,98);
  assert.ok(rows.every(x=>x.channel==='messenger' && x.pageId==='PAGE'));
});
test('webhook parser rejects invalid payload', () => {
  assert.deepEqual(extractMetaEvents({object:'user',entry:[]}),[]);
});

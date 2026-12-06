'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {safeEqual,verifyMetaSignature,extractMetaEvents}=require('./security');
test('Meta requires authentic HMAC over exact bytes',()=>{
  const secret='test-secret-not-a-real-credential';
  const raw=Buffer.from(JSON.stringify({object:'page',entry:[]}));
  const sig='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
  assert.equal(verifyMetaSignature(raw,sig,secret),true);
  assert.equal(verifyMetaSignature(Buffer.from(raw.toString()+' '),sig,secret),false);
  assert.equal(verifyMetaSignature(raw,sig,'wrong'),false);
  assert.equal(verifyMetaSignature(raw,'sha256=not-hex',secret),false);
  assert.equal(verifyMetaSignature(raw,sig,''),false);
});
test('safe compare handles unequal lengths without throws',()=>{
  assert.equal(safeEqual('abc','abc'),true);
  assert.equal(safeEqual('abc','ab'),false);
  assert.equal(safeEqual(null,'ab'),false);
});
test('Messenger extracts messages and skips echoes',()=>{
 const body={object:'page',entry:[{id:'PAGE',messaging:[
   {sender:{id:'PERSON'},message:{mid:'m1',text:'Hola'}},
   {sender:{id:'PAGE'},message:{mid:'m2',text:'Echo'}},
   {sender:{id:'PERSON'},message:{mid:'m3',text:'Echo',is_echo:true}},
   {sender:{id:'PERSON'},message:{mid:'m4',attachments:[]}}
 ]}]};
 assert.deepEqual(extractMetaEvents(body),[{pageId:'PAGE',channel:'messenger',eventId:'m1',sender:'PERSON',message:'Hola'}]);
});
test('Only new comments are accepted',()=>{
 const body={object:'page',entry:[{id:'PAGE',changes:[
 {field:'feed',value:{item:'comment',verb:'add',comment_id:'c1',from:{id:'PERSON'},message:'¿Precio?'}},
 {field:'feed',value:{item:'comment',verb:'edit',comment_id:'c2',from:{id:'PERSON'},message:'Editado'}},
 {field:'feed',value:{item:'post',verb:'add',comment_id:'c3',from:{id:'PERSON'},message:'No'}},
 {field:'feed',value:{item:'comment',verb:'add',comment_id:'c4',from:{id:'PAGE'},message:'Propio'}}
 ]}]};
 assert.deepEqual(extractMetaEvents(body),[{pageId:'PAGE',channel:'comment',eventId:'c1',sender:'PERSON',message:'¿Precio?'}]);
});
test('Invalid page payload produces no events',()=>{assert.deepEqual(extractMetaEvents({object:'user',entry:[]}),[]);assert.deepEqual(extractMetaEvents(null),[])});

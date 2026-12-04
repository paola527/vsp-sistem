'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createVault,equalSecret,mountBridge}=require('../social-bridge');
test('encrypted persistence, isolation, removal and wrong key',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vsp-bridge-'));
 try{
 const file=path.join(dir,'vault.json'),key='a'.repeat(64);
 const vault=createVault({file,key});
 vault.set('101',{token:'test-only-token'});
 assert.equal(createVault({file,key}).get('101').token,'test-only-token');
 assert.equal(vault.get('102'),null);
 assert.ok(!fs.readFileSync(file,'utf8').includes('test-only-token'));
 assert.throws(()=>createVault({file,key:'b'.repeat(64)}).get('101'));
 assert.throws(()=>vault.get('__proto__'));
 vault.remove('101');assert.equal(vault.get('101'),null);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('secret mismatch and correct match',()=>{
 assert.equal(equalSecret('wrong','x'.repeat(32)),false);
 assert.equal(equalSecret('x'.repeat(32),'x'.repeat(32)),true);
});
test('bridge denies unauthorized service and unlinked identity; returns only safe pages',async()=>{
 let handler;const secret='s'.repeat(40);
 mountBridge({post:(route,fn)=>{assert.equal(route,'/api/social-bridge/pages');handler=fn;}},{serviceSecret:secret,verifyIdentity:async t=>t==='valid'?'101':t==='other'?'102':null,vault:{get:id=>id==='101'?{token:'private'}:null},graph:async(route,token)=>{assert.equal(token,'private');return {data:[{id:'22',name:'Test',access_token:'hidden'}]};}});
 async function call(auth,identityToken){const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};await handler({get:()=>auth,body:{identityToken}},res);return out;}
 assert.equal((await call('bad','valid')).status,401);
 assert.equal((await call('Bearer '+secret,'bad')).status,401);
 assert.equal((await call('Bearer '+secret,'other')).status,409);
 assert.deepEqual((await call('Bearer '+secret,'valid')).body,{connected:true,data:[{id:'22',name:'Test'}]});
});

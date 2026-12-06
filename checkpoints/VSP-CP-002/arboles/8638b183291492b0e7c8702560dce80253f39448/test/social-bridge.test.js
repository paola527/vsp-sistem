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
 mountBridge({post:(route,fn)=>{if(route==='/api/social-bridge/pages')handler=fn;}},{serviceSecret:secret,verifyIdentity:async t=>t==='valid'?'101':t==='other'?'102':null,vault:{get:id=>id==='101'?{token:'private'}:null},graph:async(route,token)=>{assert.equal(token,'private');return {data:[{id:'22',name:'Test',access_token:'hidden'}]};}});
 async function call(auth,identityToken){const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};await handler({get:()=>auth,body:{identityToken}},res);return out;}
 assert.equal((await call('bad','valid')).status,401);
 assert.equal((await call('Bearer '+secret,'bad')).status,401);
 assert.equal((await call('Bearer '+secret,'other')).status,409);
 assert.deepEqual((await call('Bearer '+secret,'valid')).body,{connected:true,data:[{id:'22',name:'Test'}]});
});

test('remote vault encrypts, survives adapter recreation and binds ciphertext to subject',async()=>{
 const rows=new Map(), key='c'.repeat(64),serviceSecret='s'.repeat(40);
 const fetcher=async(url,options)=>{
 assert.equal(options.headers.Authorization,'Bearer '+serviceSecret);
 const b=JSON.parse(options.body);
 if(b.op==='set'){rows.set(b.subject,b.ciphertext);return {ok:true,json:async()=>({ok:true})};}
 return {ok:true,json:async()=>({ciphertext:rows.get(b.subject)??null})};
 };
 const cfg={url:'https://example.invalid/vault',key,serviceSecret,fetcher};
 const {createRemoteVault}=require('../social-bridge');
 await createRemoteVault(cfg).set('101',{token:'test-token-remote'});
 assert.ok(!rows.get('101').includes('test-token-remote'));
 assert.deepEqual(await createRemoteVault(cfg).get('101'),{token:'test-token-remote'});
 assert.equal(await createRemoteVault(cfg).get('102'),null);
 rows.set('102',rows.get('101'));
 await assert.rejects(()=>createRemoteVault(cfg).get('102'));
 await assert.rejects(()=>createRemoteVault({...cfg,key:'d'.repeat(64)}).get('101'));
});

test('expired authorization requests reauthentication without accessing Graph',async()=>{
 let handler, calls=0;const secret='s'.repeat(40);
 mountBridge({post:(route,fn)=>{if(route==='/api/social-bridge/pages')handler=fn;}},{serviceSecret:secret,verifyIdentity:async()=> '101',vault:{get:async()=>({token:'test-only',expiresAt:Date.now()-1000})},graph:async()=>{calls++;throw Error('Must not call Graph');}});
 const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};
 await handler({get:()=> 'Bearer '+secret,body:{identityToken:'synthetic'}},res);
 assert.equal(out.status,409);assert.deepEqual(out.body,{connected:false,reason:'REAUTH_REQUIRED'});assert.equal(calls,0);
});

test('bridge distinguishes revoked authorization, missing permissions and temporary errors',async()=>{
 let handler,metaCode=190;const secret='s'.repeat(40);
 mountBridge({post:(route,fn)=>{if(route==='/api/social-bridge/pages')handler=fn;}},{serviceSecret:secret,verifyIdentity:async()=> '101',vault:{get:async()=>({token:'synthetic'})},graph:async()=>{const e=new Error('private detail');e.metaCode=metaCode;throw e;}});
 async function call(code){metaCode=code;const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};await handler({get:()=> 'Bearer '+secret,body:{identityToken:'synthetic'}},res);return out;}
 assert.deepEqual(await call(190),{status:409,body:{connected:false,reason:'REAUTH_REQUIRED'}});
 for(const code of [10,200])assert.deepEqual(await call(code),{status:403,body:{connected:false,reason:'PERMISSIONS_REQUIRED'}});
 assert.deepEqual(await call(0),{status:502,body:{error:'Connection could not be verified'}});
});

test('linked pages require trusted service and isolate stored subjects',async()=>{
 const routes=new Map(),secret='s'.repeat(40);
 mountBridge({post:(route,fn)=>routes.set(route,fn)},{serviceSecret:secret,verifyIdentity:async()=>null,vault:{get:async id=>id==='101'?{token:'a'}:id==='102'?{token:'b'}:null},graph:async(_,token)=>({data:[{id:token==='a'?'11':'22',name:'Synthetic page'}]})});
 async function call(subject,auth='Bearer '+secret){const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};await routes.get('/api/social-bridge/linked-pages')({get:()=>auth,body:{subject}},res);return out;}
 assert.equal((await call('101','invalid')).status,401);
 assert.equal((await call('0')).status,401);
 assert.equal((await call('__proto__')).status,401);
 assert.equal((await call('103')).status,409);
 assert.equal((await call('101')).body.data[0].id,'11');
 assert.equal((await call('102')).body.data[0].id,'22');
});

test('central module reads authorize page before querying and reject unsupported operations',async()=>{
 const routes=new Map(),secret='s'.repeat(40),calls=[];
 mountBridge({post:(route,fn)=>routes.set(route,fn)},{serviceSecret:secret,verifyIdentity:async()=>null,vault:{get:async id=>id==='101'?{token:'user-a'}:null},graph:async(route,token)=>{calls.push([route,token]);if(route==='me/accounts')return {data:[{id:'11',access_token:'page-a'}]};return {data:[{id:'synthetic-item'}]};}});
 async function call(body,auth='Bearer '+secret){const out={status:200};const res={set:()=>res,sendStatus:n=>{out.status=n;return res;},status:n=>{out.status=n;return res;},json:v=>{out.body=v;return res;}};await routes.get('/api/social-bridge/linked-read')({get:()=>auth,body},res);return out;}
 const req={subject:'101',page:'11',op:'posts'};
 assert.equal((await call(req,'invalid')).status,401);
 assert.equal((await call({...req,op:'publish'})).status,400);
 assert.equal((await call({...req,subject:'102'})).status,409);
 assert.equal((await call({...req,page:'22'})).status,403);
 assert.equal(calls.length,1);
 for(const [op,edge] of Object.entries({posts:'feed',media:'photos',videos:'videos',scheduled:'scheduled_posts',messages:'conversations'})){
 assert.deepEqual((await call({...req,op})).body,{connected:true,data:[{id:'synthetic-item'}]});
 assert.deepEqual(calls.at(-1),['11/'+edge,'page-a']);
 }
});

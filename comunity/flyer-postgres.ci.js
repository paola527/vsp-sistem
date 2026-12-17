'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {stripTypeScriptTypes}=require('node:module');
const {Kysely,PostgresDialect}=require('kysely');
const {Pool}=require('pg');
const file=path=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../floot-comunity',path),'utf8');
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const imageUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
async function setup(t){
 const url=process.env.DATABASE_URL;
 assert.equal(process.env.NODE_ENV,'test');
 assert.ok(['postgresql://comunity_test:local_ephemeral_ci_only@127.0.0.1:5432/comunity_test',
   'postgresql://comunity_test@127.0.0.1:5461/postgres'].includes(url));
 const schema='gf_'+randomUUID().replaceAll('-','');
 const admin=new Pool({connectionString:url,max:1});
 await admin.query('CREATE SCHEMA '+schema);
 const pool=new Pool({connectionString:url,options:'-c search_path='+schema,max:10});
 const db=new Kysely({dialect:new PostgresDialect({pool})});
 t.after(async()=>{await db.destroy();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end()});
 const {flyers}=await import(data(stripTypeScriptTypes(file('helpers/comunityFlyers.tsx'))
   .replace('"kysely"',JSON.stringify(require('node:url').pathToFileURL(require.resolve('kysely')).href))
   .replace('"./comunityCp16Prices"',JSON.stringify(data(file('helpers/comunityCp16Prices.tsx'))))));
 await pool.query(`CREATE TABLE comunity_tenants(id bigint primary key,credits int);
 CREATE TABLE comunity_tenant_users(tenant_id bigint,user_id bigint, role text);
 CREATE TABLE comunity_brands(tenant_id bigint,id bigint,name text default 'Marca');
 CREATE TABLE comunity_pages(tenant_id bigint,brand_id bigint,fb_page_id text);
 CREATE TABLE comunity_tenant_page_limits(tenant_id bigint primary key,cp16_capacity int,cp16_until timestamptz);
 CREATE TABLE comunity_creations(id bigint GENERATED ALWAYS AS IDENTITY,tenant_id bigint,brand_id bigint,
  created_at timestamptz default now(),idea text,fb_caption text,fb_status text,ai_generated boolean,
  aspect_ratio text,image_url text,video_url text,cp16_business text,fb_page_id text,cp16_title text);
 CREATE TABLE comunity_flyer_receipts(tenant_id text,request_id text,creation_id text,payload_hash text,
  approved_at timestamptz,saved_at timestamptz,primary key(tenant_id,request_id));
 INSERT INTO comunity_tenants VALUES(1,0),(2,12);
 INSERT INTO comunity_tenant_users VALUES(1,1,'owner'),(2,2,'owner'),(1,3,'reader');
 INSERT INTO comunity_brands(tenant_id,id) VALUES(1,10),(1,11),(2,20);
 INSERT INTO comunity_pages VALUES(1,10,'33'),(1,10,'34');
 INSERT INTO comunity_creations(tenant_id,brand_id,idea,image_url) VALUES(1,10,'legacy','${imageUrl}');
 INSERT INTO comunity_flyer_receipts VALUES('1','legacy','1','old',null,null)`);
 for(let i=0;i<2;i++)await pool.query(file('flyers.sql'));
 const call=(operation,params={},user='1')=>flyers(db,user,{operation:'flyer_'+operation,tenantId:'1',brandId:'10',...params});
 const input=parentId=>({requestId:randomUUID(),idea:'Nuevo diseño',aspectRatio:'1:1',parentId});
 const create=async (params={})=>{
  const b={...input(),...params};
  assert.equal((await call('lookup',b)).found,false);
  const r=await call('commit',{...b,imageUrl});assert.equal(r.ok,true);return {creationId:r.id};
 };
 const activate=n=>pool.query("INSERT INTO comunity_tenant_page_limits VALUES(1,$1,now()+interval '1 hour')",[n]);
 return {call,input,create,activate,pool,db};
}
for(const [capacity,total] of [[1,2],[3,6],[5,10],[8,16],[10,20]])test('V'+capacity+' · '+total+' saves, five revisions and atomic last slot',async t=>{
 const {call,input,create,activate,pool}=await setup(t);
 await activate(capacity);
 let current=await create();
 for(let i=1;i<=5;i++){
  const b=input(current.creationId);
  const requests=[b,input(current.creationId)];
  const pair=await Promise.all(requests.map(request=>call('lookup',request)));
  assert.equal(pair.filter(r=>r.code==='GENERATION_IN_PROGRESS').length,1);
  const winner=requests[pair.findIndex(r=>r.ok)];
  const next=await call('commit',{...winner,imageUrl});
  assert.equal(next.revisions,i);assert.equal(next.quota.remaining,total);
  assert.equal((await call('lookup',winner)).replayed,true);
  assert.equal((await call('lookup',{...winner,idea:'otra'})).code,'REQUEST_CONFLICT');
  assert.equal((await call('approve',current)).ok,false);
  current={creationId:next.id};
 }
 assert.equal((await call('lookup',input(current.creationId))).code,'REVISION_LIMIT');
 assert.equal((await call('recover',current)).revisions,5);
 assert.equal((await call('save',current)).code,'APPROVAL_REQUIRED');
 assert.equal((await call('approve',current)).quota.remaining,total);
 const saves=await Promise.all(Array.from({length:12},()=>call('save',{...current,motion:'reveal'})));
 assert.equal(saves.filter(x=>x.replayed===false).length,1);
 assert.equal(saves.filter(x=>x.replayed===true).length,11);
 assert.equal((await call('recover',current)).ok,false);
 for(let n=1;n<total-1;n++){
  const item=await create();await call('approve',item);
  assert.equal((await call('save',item)).quota.remaining,total-n-1);
 }
 const a=await create(),b=await create();await call('approve',a);await call('approve',b);
 const final=await Promise.all([call('save',a),call('save',b)]);
 assert.equal(final.filter(x=>x.ok).length,1);
 assert.equal(final.filter(x=>x.code==='FLYER_QUOTA_EXHAUSTED').length,1);
 assert.equal((await call('save',current)).replayed,true);
 await pool.query("UPDATE comunity_tenant_page_limits SET cp16_until=now()+interval '30 days'");
 assert.equal((await call('drafts')).quota.remaining,0);
 assert.equal((await call('lookup',input())).code,'FLYER_QUOTA_EXHAUSTED');
 assert.equal((await pool.query("SELECT sum(credits) as balance FROM comunity_tenants")).rows[0].balance,'12');
 assert.equal((await pool.query("SELECT count(*)::int n FROM comunity_flyer_receipts WHERE charged_at IS NOT NULL")).rows[0].n,total);
});
test('unassigned, expired, legacy drafts, failed generation, cross-account and business isolation',async t=>{
 const {call,input,create,activate,pool}=await setup(t);
 assert.equal((await call('drafts')).quota.plan,null);
 assert.equal((await call('recover',{creationId:'1'})).imageUrl,imageUrl);
 assert.equal((await call('lookup',input())).code,'SUBSCRIPTION_UNCONFIRMED');
 assert.equal((await call('drafts',{},'3')).status,403);
 assert.equal((await call('drafts',{tenantId:'2',brandId:'20'})).status,403);
 assert.equal((await call('drafts',{brandId:'20'})).status,403);
 await activate(1);
 const item=await create({businessKey:'facebook:33'});
 for(const op of ['approve','recover','save']){
  for(const businessKey of [null,'facebook:34','facebook:90'])
   assert.equal((await call(op,{...item,businessKey})).ok,false);
 }
 assert.equal((await call('lookup',{...input(item.creationId),businessKey:'facebook:34'})).ok,false);
 assert.equal((await call('recover',{...item,businessKey:'facebook:33'})).ok,true);
 const b=input('1');await call('lookup',b);await call('release',b);
 assert.equal((await call('commit',{...b,imageUrl})).ok,false);
 assert.equal((await call('recover',{creationId:'1'})).revisions,0);
 await call('approve',{creationId:'1'});
 await pool.query("UPDATE comunity_tenant_page_limits SET cp16_until=now()-interval '1 hour'");
 assert.equal((await call('save',{creationId:'1'})).code,'SUBSCRIPTION_UNCONFIRMED');
 assert.equal((await call('drafts')).drafts.length,1);
});
test('CP16 gallery reads an approved saved flyer only from its selected business',async t=>{
 const {pool,db,call,create}=await setup(t);
 const {cp16}=await import(data(stripTypeScriptTypes(file('helpers/comunityCp16.tsx'))
   .replace('"kysely"',JSON.stringify(require('node:url').pathToFileURL(require.resolve('kysely')).href))
   .replace('import {simulateAgentReply} from "./comunitySimulation";','')));
 await pool.query(`ALTER TABLE comunity_tenant_page_limits ADD COLUMN unlimited_pages boolean DEFAULT false;
 ALTER TABLE comunity_creations ADD COLUMN cloned_from bigint;
 CREATE VIEW comunity_cp16_page_limits AS SELECT tenant_id,unlimited_pages,cp16_capacity AS max_pages FROM comunity_tenant_page_limits;
 CREATE TABLE comunity_channel_businesses(tenant_id bigint,brand_id bigint,platform text, account_id text);`);
 await pool.query("INSERT INTO comunity_tenant_page_limits(tenant_id,cp16_capacity,cp16_until) VALUES(1,3,now()+interval '1 hour')");
 const businessKey='facebook:33',other='facebook:34';
 const action=(key,mediaId)=>cp16(db,'1',{operation:mediaId?'cp16_source':'cp16_gallery',tenantId:'1',brandId:'10',businessKey:key,mediaId});
 const {creationId}=await create({businessKey});
 await call('approve',{creationId,businessKey});
 assert.deepEqual((await action(businessKey)).items,[]);
 assert.equal((await call('save',{businessKey,creationId,name:'Oferta',motion:'reveal'})).quota.remaining,5);
 const list=await action(businessKey);
 assert.equal(list.items[0].name,'Oferta');assert.equal(list.items[0].motion,'reveal');
 assert.equal((await action(businessKey,creationId)).item.url,imageUrl);
 assert.deepEqual((await action(other)).items,[]);
 assert.equal((await action(other,creationId)).status,404);
 assert.equal((await call('drafts',{businessKey:other})).quota.remaining,5);
});

test('Visual identity stays scoped to tenant, brand and managed business, independent of billing',async t=>{
 const {call,input,activate}=await setup(t);
 const key={businessKey:'facebook:33'};
 const kit={logo:imageUrl,color:'#224466',style:'Editorial'};
 assert.equal((await call('drafts',{saveIdentity:true,...key,...kit},'2')).status,403);
 assert.equal((await call('drafts',{saveIdentity:true,...key,...kit},'3')).status,403);
 assert.equal((await call('drafts',{saveIdentity:true,...key,...kit,brandId:'11'})).status,403);
 assert.equal((await call('drafts',{saveIdentity:true,...key,...kit,logo:'https://external.invalid'})).status,400);
 assert.deepEqual((await call('drafts',{saveIdentity:true,...key,...kit})).kit,kit);
 assert.deepEqual((await call('drafts',key)).kit,kit);
 for(const scope of [{},{brandId:'11'},{businessKey:'facebook:34'}])assert.equal((await call('drafts',scope)).kit,undefined);
 assert.equal((await call('lookup',{...key,...input()})).code,'SUBSCRIPTION_UNCONFIRMED');
 await activate(3);
 const job={...input(),...key,photoHash:'a'.repeat(64)};
 const offered=await call('lookup',job);
 assert.deepEqual(offered.kit,kit);assert.equal(offered.brandName,'Marca');
 assert.equal((await call('commit',{...job,imageUrl})).quota.remaining,6);
 assert.equal((await call('lookup',{...job,photoHash:'b'.repeat(64)})).code,'REQUEST_CONFLICT');
 assert.equal((await call('lookup',job)).replayed,true);
});


test('Landing guest: three real PostgreSQL reservations, safe retries, isolated visitor, and authenticated gallery transfer',async t=>{
 const {call,pool}=await setup(t);
 const express=require('express');
 const app=express();app.use(express.json({limit:'15mb'}));
 const base='/api/comunity/landing-creative',origin=process.env.RENDER_EXTERNAL_URL||'https://vsp-sistem-bridge-stage.onrender.com';
 let generations=0,failNext=false,failClaimOnce=true,seenSource=false,seenInput,useCanvas=false;
 const sharp=require('sharp');
 const canvas=await sharp({create:{width:600,height:600,channels:3,background:'#98b2dd'}}).png().toBuffer();
 require('./stage-guest-flyers').mountGuestFlyers({
  app,pool,geminiRouter:{generateFlyerImage:async (input)=>{
   seenInput=input;
   const {sourceImage}=input;
   generations++;if(sourceImage)seenSource=sourceImage===imageUrl;
   if(failNext){failNext=false;throw Error('provider failure')}
   return {mimeType:'image/png',base64:useCanvas?canvas.toString('base64'):imageUrl.split(',')[1]};
  }},
  authenticate:(req,res,next)=>{
   if(req.get('x-test-auth')!=='owner')return res.sendStatus(401);
   req.vspSession={tenants:[{id:'1',role:'owner',brands:[{id:'10'}]}]};next();
  },
  parse:()=>({source:'comunity',session:'fixture-only'}),
  call:async(_target,b)=>{
   if(failClaimOnce){failClaimOnce=false;return {status:503,data:{}}}
   const result=await call('guest_claim',b);
   return {status:result.status,data:result};
  }
 });
 const server=app.listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port+base;
 const newVisitor=async()=>{const r=await fetch(url);assert.equal(r.status,200);const body=await r.json();assert.equal(body.remaining,3);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/i);assert.match(cookie,/Secure/i);return cookie.split(';')[0]};
 const cookie=await newVisitor(),other=await newVisitor();
 const req=async(c,path='',body,auth=false)=>{const r=await fetch(url+path,{method:body?'POST':'GET',headers:{Cookie:c,...(body?{'Content-Type':'application/json',Origin:origin}:{}),...(auth?{'x-test-auth':'owner'}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json().catch(()=>null)}};
 const make=(parentId)=>({requestId:randomUUID(),idea:'Oferta de prueba',aspectRatio:'1:1',parentId});
 assert.equal((await req(cookie,'/style',{logo:'',color:'invalid',style:''})).status,400);
 assert.equal((await req(cookie,'/style',{logo:'',color:'#234c46',style:'Minimalista'})).status,200);
 assert.equal((await req(cookie)).body.kit.style,'Minimalista');
 assert.deepEqual((await req(other)).body.kit,{});
 const first=make();failNext=true;
 assert.equal((await req(cookie,'/generate',first)).status,502);
 assert.equal((await req(cookie)).body.remaining,3);
 const a=make();assert.equal((await req(cookie,'/generate',a)).body.remaining,2);
 assert.equal((await req(cookie,'/generate',a)).body.remaining,2);
 assert.equal(generations,2);
 assert.equal(seenInput.idea,a.idea);
 assert.equal(seenInput.aspectRatio,a.aspectRatio);
 assert.equal(Object.hasOwn(seenInput,'identity'),false);
 assert.equal((await req(other,'/generate',make(a.requestId))).status,404);
 const b=make(a.requestId);assert.equal((await req(cookie,'/generate',b)).body.remaining,1);
 assert.equal(seenSource,true);
 const logo='data:image/png;base64,'+(await sharp({create:{width:120,height:60,channels:4,background:'#e91b23'}}).png().toBuffer()).toString('base64');
 assert.equal((await req(cookie,'/style',{logo:'https://invalid.example/logo',color:'#123456',style:'Editorial'})).status,400);
 const identity=await req(cookie,'/style',{logo,color:'#123456',style:'Editorial'});
 assert.equal(identity.status,200);assert.match(identity.body.kit.logo,/^data:image\/webp;base64,/);
 assert.deepEqual((await req(cookie)).body.kit,identity.body.kit);
 assert.deepEqual((await req(other)).body.kit,{});
 useCanvas=true;
 const c={...make(),idea:'Oferta de prueba\nEstilo visual solicitado: Minimalista'};const generated=await req(cookie,'/generate',c);assert.equal(generated.body.remaining,0);
 assert.equal(seenInput.idea,c.idea);
 assert.equal(Object.hasOwn(seenInput,'identity'),false);
 const output=generated.body.pieces.find(p=>p.id===c.requestId).imageUrl;
 assert.deepEqual([...await sharp(Buffer.from(output.split(',')[1],'base64')).extract({left:517,top:542,width:1,height:1}).removeAlpha().raw().toBuffer()],[233,27,35]);
 assert.equal((await req(cookie,'/generate',make())).status,429);
 assert.equal((await req(other)).body.remaining,3);
 assert.equal((await req(other,'/motion',{id:c.requestId})).status,404);
 assert.equal((await req(cookie,'/motion',{id:c.requestId})).status,200);
 assert.equal((await req(cookie,'/claim',{tenantId:'1',brandId:'10'})).status,401);
 assert.equal((await req(cookie,'/claim',{tenantId:'2',brandId:'20'},true)).status,403);
 assert.equal((await req(cookie,'/claim',{tenantId:'1',brandId:'10'},true)).status,503);
 assert.equal((await req(cookie)).body.pieces.length,3);
 const claimed=await req(cookie,'/claim',{tenantId:'1',brandId:'10'},true);
 assert.equal(claimed.body.count,3);assert.equal(claimed.body.claimed,true);
 assert.equal((await req(cookie,'/claim',{tenantId:'1',brandId:'10'},true)).body.claimed,true);
 assert.equal((await req(cookie)).body.pieces.length,0);
 assert.equal((await pool.query("SELECT count(*)::int n FROM comunity_flyer_receipts WHERE saved_at IS NOT NULL AND charged_at IS NULL")).rows[0].n,3);
 assert.equal((await pool.query("SELECT count(*)::int n FROM comunity_flyer_receipts WHERE motion='reveal'")).rows[0].n,1);
 assert.equal((await pool.query("SELECT sum(credits) balance FROM comunity_tenants")).rows[0].balance,'12');
});

// Run the new Render authority through the same isolated PostgreSQL 16 CI job.
require("./render-creative.ci");

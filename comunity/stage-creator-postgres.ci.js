'use strict';
// Only an isolated local CI database. The provider boundary is replaced before any OAuth request.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {stripTypeScriptTypes}=require('node:module');
const {randomUUID}=require('node:crypto');
const {Pool}=require('pg');
const {Kysely,PostgresDialect}=require('kysely');
const {createStageApp}=require('../vsp-stage-entrypoint');
const {sessionKey}=require('./stage-meta-presence');
const origin='https://vsp-sistem-bridge-stage.onrender.com';
const url=process.env.DATABASE_URL;
const fixtureImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
async function isolate(t){
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(url,'postgresql://comunity_test:local_ephemeral_ci_only@127.0.0.1:5432/comunity_test');
  const schema='presence_test_'+randomUUID().replaceAll('-','');
  const admin=new Pool({connectionString:url,max:1});
  await admin.query('CREATE SCHEMA '+schema);
  const pool=new Pool({connectionString:url,options:'-c search_path='+schema,max:8});
  const db=new Kysely({dialect:new PostgresDialect({pool})});
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vsp-test-'));
  t.after(async()=>{await db.destroy();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end();fs.rmSync(tmp,{recursive:true,force:true});});
  const file=p=>fs.readFileSync(path.join(__dirname,'../floot-comunity',p),'utf8');
  // Use the verbatim Floot implementation with a temporary PostgreSQL adapter.
  for(const name of ['comunityManagePages','comunityPageCapacity']){
    const source=stripTypeScriptTypes(file('helpers/'+name+'.tsx'))
      .replace('import {db} from "./db";','const db=require("./db.cjs").db;')
      .replace('import {sql} from "kysely";','const {sql}=require('+JSON.stringify(require.resolve('kysely'))+');')
      .replace('import {pageCapacity} from "./comunityPageCapacity";','const {pageCapacity}=require("./comunityPageCapacity.cjs");')
      .replace('export async function managePages','exports.managePages=async function managePages')
      .replace('export function pageCapacity','exports.pageCapacity=function pageCapacity')
      .replace('export const isPagePlan','exports.isPagePlan');
    fs.writeFileSync(path.join(tmp,name+'.cjs'),source);
  }
  fs.writeFileSync(path.join(tmp,'db.cjs'),'module.exports={}');
  require(path.join(tmp,'db.cjs')).db=db;
  const {managePages}=require(path.join(tmp,'comunityManagePages.cjs'));
  await pool.query(`
    CREATE TABLE comunity_tenants(id bigint primary key);
    CREATE TABLE comunity_tenant_users(tenant_id bigint,user_id bigint,role text);
    CREATE TABLE comunity_brands(tenant_id bigint,id bigint primary key,unique(id,tenant_id));
    CREATE TABLE comunity_tenant_page_limits(tenant_id bigint primary key,max_pages integer,unlimited_pages boolean,updated_at timestamptz DEFAULT now());
    CREATE TABLE comunity_stripe_test_checkout_bindings(checkout_id text primary key,tenant_id bigint references comunity_tenants,
      plan_id text not null check(plan_id in ('vsp-199','vsp-399')),request_id uuid not null,customer_id text,
      subscription_id text unique,created_at timestamptz not null default now(),unique(tenant_id,request_id));
    CREATE TABLE comunity_meta_owner_profiles(tenant_id bigint,brand_id bigint,meta_user_id text);
    CREATE TABLE comunity_pages(tenant_id bigint,brand_id bigint,fb_page_id text,page_name text,unique(tenant_id,fb_page_id));
    CREATE TABLE comunity_page_folders(LIKE comunity_pages INCLUDING ALL);
    ALTER TABLE comunity_page_folders RENAME page_name TO folder_name;
    CREATE TABLE comunity_discovered_pages(tenant_id bigint,brand_id bigint,fb_page_id text,page_name text,ig_user_id text,ig_username text,unique(tenant_id,fb_page_id));
    CREATE TABLE comunity_instagram_accounts(tenant_id bigint,brand_id bigint,fb_page_id text,ig_user_id text unique,ig_username text);
    INSERT INTO comunity_tenants VALUES(1),(2);
    INSERT INTO comunity_tenant_users VALUES(1,11,'owner'),(2,22,'admin'),(1,33,'member');
    INSERT INTO comunity_brands VALUES(1,9),(2,8);
    INSERT INTO comunity_tenant_page_limits VALUES(1,1,false),(2,null,true);
    INSERT INTO comunity_meta_owner_profiles VALUES(1,9,'42'),(2,8,'43');
  `);
  await pool.query(file('page-reservations.sql'));await pool.query(file('page-reservations.sql'));
  await pool.query(file('cp16-businesses.sql'));await pool.query(file('cp16-businesses.sql'));
  await pool.query(file('cp16-subscriptions.sql'));await pool.query(file('cp16-subscriptions.sql'));
  await pool.query(file('er09-page-protection.sql'));await pool.query(file('er09-page-protection.sql'));
  const catalog=file('helpers/comunityCp16Prices.tsx').replace('export const plans','const plans');
  const billing=stripTypeScriptTypes(file('helpers/comunitySubscription.tsx'))
    .replace(/^import .*;$/gm,'').replaceAll('export function ','function ')
    .replace('export async function subscribe','exports.subscribe=async function subscribe');
  fs.writeFileSync(path.join(tmp,'billing.cjs'),"const {sql}=require("+JSON.stringify(require.resolve('kysely'))+");const {createHash,randomUUID}=require('node:crypto');"+catalog+billing);
  const {subscribe}=require(path.join(tmp,'billing.cjs'));
  return {pool,managePages,db,subscribe};
}

test('Floot PostgreSQL: all plans, capacity races, cross-business conflicts, holds, stale owners and rollback',async t=>{
  const {pool,managePages}=await isolate(t);
  const count=async table=>Number((await pool.query('SELECT COUNT(*) FROM '+table)).rows[0].count);
  const a={tenantId:'1',userId:'11',mode:'meta_select'},b={tenantId:'2',userId:'22',mode:'meta_select'};
  await pool.query(`INSERT INTO comunity_discovered_pages SELECT 1,9,i::text,'Example '||i,NULL,NULL FROM generate_series(1,24)i;
    INSERT INTO comunity_discovered_pages SELECT 2,8,i::text,'Example '||i,NULL,NULL FROM generate_series(1,150)i`);
  assert.equal((await managePages({...a,ids:['1'],userId:'33'})).status,403);
  assert.equal((await managePages({...a,ids:['1'],userId:'22'})).status,403);
  assert.equal((await managePages({...a,ids:['25']})).status,403);
  assert.equal((await managePages({...a,ids:['2','2']})).status,400);
  const hold={...a,mode:'meta_reserve',ids:[],brandId:'9',ownerId:'42',reservation:'a'.repeat(64)};
  assert.equal((await managePages({...hold,ownerId:'43'})).status,403);
  assert.equal((await managePages(hold)).added,0);
  assert.equal((await managePages(hold)).added,0);
  assert.equal((await managePages({...a,ids:['2']})).error,'PLAN_PAGE_LIMIT');
  assert.equal((await managePages({...hold,mode:'meta_select',ids:['1']})).added,1);
  assert.equal(await count('comunity_page_reservations'),0);
  assert.equal((await managePages({...a,ids:['1']})).added,0);
  assert.equal((await managePages({...b,ids:['1']})).error,'PAGE_LINKED_TO_OTHER_TENANT');
  for(const cap of [1,2,3,5,8]){
    await pool.query('UPDATE comunity_tenant_page_limits SET max_pages=$1 WHERE tenant_id=1',[cap]);
    const results=await Promise.all(Array.from({length:24},(_,i)=>managePages({...a,ids:[String(i+1)]})));
    assert.equal(await count('comunity_pages'),cap);
    assert.equal(await count('comunity_page_folders'),cap);
    assert.ok(results.some(x=>x.error==='PLAN_PAGE_LIMIT'));
  }
  const many=Array.from({length:105},(_,i)=>String(i+25));
  assert.equal((await managePages({...b,ids:many})).status,400);
  assert.equal((await managePages({...b,ids:many.slice(0,100)})).added,100);
  assert.equal((await managePages({...b,ids:many.slice(100)})).added,5);
  await pool.query("ALTER TABLE comunity_page_folders ADD CHECK(fb_page_id <> '131')");
  await assert.rejects(managePages({...b,ids:['130','131']}));
  assert.equal(await count('comunity_pages'),113);
  assert.equal(await count('comunity_page_folders'),113);
});

test('CP16 Floot PostgreSQL: one quota across Facebook/Instagram, channels and reservations',async t=>{
  const {pool,managePages}=await isolate(t);
  await pool.query(`INSERT INTO comunity_brands VALUES (1,10);
    INSERT INTO comunity_discovered_pages VALUES (1,9,'51','Page','79','profile'),(1,9,'52','Second page',NULL,NULL);
    UPDATE comunity_tenant_page_limits SET max_pages=3 WHERE tenant_id=1`);
  const cmd={mode:'meta_select',tenantId:'1',userId:'11',ids:[]};
  const channel=(platform,accountId,brandId='9')=>({platform,accountId,brandId});
  const bot=channel('telegram','999'),yt=channel('youtube','UCxx'),tt=channel('tiktok','tt-1');
  const select=(channels,extra={})=>managePages({...cmd,channels,...extra});
  const count=async table=>(await pool.query('SELECT 1 FROM '+table+' WHERE tenant_id=1')).rowCount;
  assert.equal((await select([bot],{userId:'33'})).status,403);
  assert.equal((await select([bot],{userId:'22'})).status,403);
  assert.equal((await select([channel('telegram','999','8')])).error,'BRAND_NOT_AUTHORIZED');
  for(const bad of [null,{},[bot,bot],[null],[channel('facebook','51')],[channel('instagram','79')],
    [channel('x','7')],[channel('telegram',' x')],[channel('youtube','')],[channel('youtube','X'.repeat(257))]]){
    assert.equal((await select(bad)).error,'INVALID_CHANNEL_SELECTION');
  }
  const hold={...cmd,mode:'meta_reserve',brandId:'9',ownerId:'42',reservation:'b'.repeat(64)};
  assert.equal((await select([bot],hold)).error,'INVALID_CHANNEL_SELECTION');
  assert.equal((await managePages(hold)).added,0);
  assert.equal((await select([yt,bot],{ids:['51']})).error,'PLAN_PAGE_LIMIT');
  assert.equal(await count('comunity_channel_businesses'),0);
  assert.equal(await count('comunity_pages'),0);
  assert.equal((await select([bot],{ids:['51']})).added,2);
  assert.equal(await count('comunity_instagram_accounts'),1);
  assert.equal((await select([bot],{ids:['51']})).added,0);
  assert.equal((await select([channel('telegram','999','10')])).error,'BRAND_CONFLICT');
  assert.equal((await select([yt])).error,'PLAN_PAGE_LIMIT');
  assert.equal((await managePages({...hold,mode:'meta_release'})).added,0);
  const race=await Promise.all([select([yt]),select([tt]),managePages(hold),managePages({...cmd,ids:['52']})]);
  assert.equal(race.filter(x=>x.error==='PLAN_PAGE_LIMIT').length,3);
  assert.equal(await count('comunity_channel_businesses')+await count('comunity_pages')+await count('comunity_page_reservations'),3);
  await managePages({...hold,mode:'meta_release'});
  await pool.query('UPDATE comunity_tenant_page_limits SET max_pages=5 WHERE tenant_id=1');
  await select([yt,tt],{ids:['52']});
  assert.equal(await count('comunity_channel_businesses'),3);
  assert.equal(await count('comunity_pages'),2);
  assert.equal((await managePages(hold)).error,'PLAN_PAGE_LIMIT');
  assert.equal((await select([channel('youtube','new')])).error,'PLAN_PAGE_LIMIT');
  await pool.query('UPDATE comunity_tenant_page_limits SET max_pages=8 WHERE tenant_id=1');
  const retry=await Promise.all(Array.from({length:12},()=>select([channel('youtube','retry')])));
  assert.equal(retry.filter(x=>x.added===1).length,1);
  assert.equal(retry.filter(x=>x.added===0).length,11);
  assert.equal((await select([channel('youtube','valid')],{ids:['888']})).error,'PAGE_NOT_IN_META_INVENTORY');
  assert.equal(await count('comunity_channel_businesses'),4);
  const unlimited={tenantId:'2',userId:'22'};
  assert.equal((await select(Array.from({length:12},(_,i)=>channel('youtube','UC'+i,'8')),unlimited)).added,12);
  assert.equal(await count('comunity_channel_businesses'),4);
});

test('HTTP + PostgreSQL: creator consent, OAuth, cipher, grants, idempotence, provider failures, link, selection, revocation',async t=>{
  const {pool,managePages}=await isolate(t);
  const request=global.fetch,env={...process.env};
  const auth='comunity.floot_built_app_session=fixture';
  let posts=0,behavior='ok',permissions=['pages_show_list','pages_manage_metadata'],valid=true,allowRead=true;
  const pages=[{id:'71',name:'Imported',access_token:'page-fixture-71',tasks:['MANAGE']}];
  const ops=[];
  Object.assign(process.env,{META_APP_ID:'123',META_APP_SECRET:'fixture-secret',META_REDIRECT_URI:origin+'/api/meta/callback',
    VSP_SOCIAL_BRIDGE_SECRET:'a'.repeat(48),RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag'});
  delete process.env.VSP_META_CREATION_APPROVED_APP_ID;
  delete process.env.DATABASE_URL;
  const app=createStageApp();app.locals.vspQaPool=pool;
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{global.fetch=request;process.env=env;await new Promise(r=>server.close(r));});
  const root='http://127.0.0.1:'+server.address().port;
  const bridge=async body=>{
    ops.push(body.operation);
    assert.doesNotMatch(JSON.stringify(body),/user-fixture|page-fixture/);
    const {operation,tenantId,brandId,ownerId,reservation}=body;
    if(operation==='overview')return {ok:true,tenants:[{id:'1',brands:[{id:'9'}]},{id:'2',brands:[{id:'8'}]}]};
    if(operation==='logout')return {ok:true};
    if(tenantId!=='1')return {ok:false};
    if(operation==='meta_import'){
      for(const page of body.pages)await pool.query('INSERT INTO comunity_discovered_pages VALUES(1,9,$1,$2,null,null) ON CONFLICT DO NOTHING',[page.id,page.name]);
      return {ok:true};
    }
    if(['meta_select','meta_reserve','meta_release'].includes(operation)){
      const result=await managePages({tenantId,userId:'11',mode:operation,ids:body.selectedPageIds||[],brandId,ownerId,reservation});
      if(result.error)return {ok:false,code:result.error};
      if(operation!=='meta_select')return {ok:true,reserved:operation==='meta_reserve'};
    }
    const rows=(await pool.query('SELECT d.*,p.fb_page_id IS NOT NULL AS selected FROM comunity_discovered_pages d LEFT JOIN comunity_pages p USING(tenant_id,fb_page_id) WHERE d.tenant_id=1')).rows;
    const limit=(await pool.query('SELECT max_pages FROM comunity_tenant_page_limits WHERE tenant_id=1')).rows[0];
    return {ok:true,canManagePages:true,pages:rows,selectedCount:rows.filter(p=>p.selected).length,planPageLimit:limit.max_pages};
  };
  global.fetch=async(input,init)=>{
    const u=new URL(input);
    assert.equal(init.redirect,'error');
    if(u.host==='7c2372a9-fa43-4713-bfa5-b514c19285ee.sandbox.floot.app'){
      const data=await bridge(JSON.parse(init.body));return Response.json(data,{status:data.ok?200:409});
    }
    assert.equal(u.origin,'https://graph.facebook.com');
    const edge=u.pathname.split('/').slice(2).join('/');
    const bearer=init.headers.Authorization;
    if(edge==='oauth/access_token')return Response.json({access_token:'user-fixture'});
    if(edge==='me')return Response.json(bearer==='Bearer user-fixture'?{id:'42',name:'Owner fixture'}:{id:bearer.split('-').pop()});
    if(edge==='debug_token'){
      assert.equal(bearer,'Bearer 123|fixture-secret');
      const token=u.searchParams.get('input_token');
      const data={is_valid:valid,app_id:'123',user_id:'42',type:'USER',expires_at:Math.floor(Date.now()/1000)+1800,data_access_expires_at:Math.floor(Date.now()/1000)+1800,scopes:permissions};
      if(token.startsWith('page-'))Object.assign(data,{type:'PAGE',profile_id:token.split('-').pop()});
      return Response.json({data});
    }
    if(edge==='me/permissions')return Response.json({data:permissions.map(permission=>({permission,status:'granted'}))});
    if(edge==='me/accounts')return Response.json({data:pages});
    if(edge==='71/subscribed_apps')return allowRead?Response.json({data:[]}):Response.json({error:{code:200}},{status:403});
    if(edge==='fb_page_categories')return Response.json({data:[{name:'Cafe',api_enum:'CAFE'}]});
    if(edge==='42/accounts'){
      posts++;assert.equal(init.method,'POST');assert.equal(bearer,'Bearer user-fixture');
      if(behavior==='timeout')throw Error('never echo user-fixture');
      if(behavior==='denied')return Response.json({error:{code:200}},{status:400});
      const params=new URLSearchParams(init.body);
      assert.equal(params.get('category_enum'),'CAFE');
      const picture=new URL(params.get('picture'));
      assert.equal(picture.origin,origin);
      assert.equal(JSON.parse(params.get('cover_photo')).url.startsWith(origin+'/api/meta/presence-media/'),true);
      const media=await request(root+picture.pathname);
      assert.equal(media.headers.get('content-type'),'image/png');
      assert.equal(Buffer.from(await media.arrayBuffer()).toString('base64'),fixtureImage.split(',')[1]);
      await new Promise(r=>setTimeout(r,120));
      if(behavior==='pending')return Response.json({id:'77'});
      pages.push({id:'72',name:params.get('name'),access_token:'page-fixture-72',tasks:['MANAGE']});
      return Response.json({id:'72'});
    }
    throw Error('unexpected graph edge');
  };
  const invoke=async(route,body,tenant='1',token=auth)=>{
    const r=await request(root+'/api/comunity/tenants/'+tenant+'/'+route,{method:body?'POST':'GET',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin},body:body?JSON.stringify(body):undefined});
    const data=await r.json();
    assert.doesNotMatch(JSON.stringify(data),/user-fixture|page-fixture|fixture-secret/);
    return {status:r.status,...data};
  };
  const cp=(action,body,tenant,token)=>invoke('meta-presence/'+action,body,tenant,token);
  async function authorize(){
    const r=await request(root+'/api/comunity/tenants/1/meta/connect',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({brandId:'9',presenceConsent:true})});
    const cookie=r.headers.get('set-cookie').split(';')[0];
    const u=new URL((await r.json()).authUrl);
    assert.equal(u.searchParams.get('scope'),'pages_show_list,pages_manage_metadata');
    assert.ok(u.searchParams.get('scope').includes('pages_manage_metadata'));
    const cb=root+'/api/meta/callback?code=fixture&state='+u.searchParams.get('state');
    assert.equal((await request(cb,{headers:{cookie}})).status,200);
    assert.equal((await request(cb,{headers:{cookie}})).status,400);
  }
  await authorize();
  const stored=(await pool.query('SELECT * FROM vsp_stage_meta_presence_grants')).rows[0];
  assert.equal(stored.session_hash,sessionKey(auth.split('.').slice(1).join('.')));
  assert.doesNotMatch(JSON.stringify(stored),/user-fixture|floot_built_app_session/);
  assert.equal((await cp('readiness',undefined,'2')).code,'CREATOR_CONSENT_REQUIRED');
  assert.equal((await cp('readiness',undefined,'1',auth+'2')).code,'CREATOR_CONSENT_REQUIRED');
  await pool.query("UPDATE vsp_stage_meta_presence_grants SET tenant_id='2'");
  assert.equal((await cp('readiness',undefined,'2')).status,403);
  await pool.query("UPDATE vsp_stage_meta_presence_grants SET tenant_id='1'");
  const status=await cp('readiness');
  assert.equal(status.canCreate,false);
  assert.equal(status.permissions.pages_show_list.usable,true);
  assert.equal(status.permissions.pages_manage_metadata.usable,true);
  const draft={name:'New cafe',category:'CAFE',about:'Local food',brandId:'9',logo:fixtureImage,cover:fixtureImage};
  assert.equal((await cp('prepare',draft)).code,'META_CREATION_AUTHORITY_UNVERIFIED');
  permissions=['pages_show_list'];
  assert.equal((await cp('readiness')).permissions.pages_manage_metadata.granted,false);
  permissions.push('pages_manage_metadata');
  allowRead=false;
  assert.deepEqual((await cp('readiness')).permissions.pages_manage_metadata,{requested:true,granted:true,usable:false});
  allowRead=true;
  Object.assign(process.env,{VSP_META_CREATION_APPROVED_APP_ID:'123',VSP_META_CREATION_APPROVAL_REF:'mock-evidence-ci'});
  assert.equal((await cp('categories',{})).categories[0].apiName,'CAFE');
  assert.equal((await cp('prepare',{...draft,logo:'https://invalid.test'})).status,400);
  assert.equal((await cp('prepare',{...draft,category:'MADE_UP'})).status,400);
  assert.equal((await cp('prepare',{...draft,name:'  IMPORTED '})).status,409);
  const ticket=await cp('prepare',draft);
  assert.equal(ticket.ownerName,'Owner fixture');
  const confirmed={...draft,confirmation:ticket.confirmation,consent:true};
  assert.equal((await cp('create',{...confirmed,consent:false})).status,400);
  assert.equal((await cp('create',{...confirmed,name:'Other'})).status,403);
  assert.equal((await cp('create',{...confirmed,confirmation:ticket.confirmation+'x'})).status,403);
  assert.equal(posts,0);
  const race=await Promise.all(Array.from({length:8},()=>cp('create',confirmed)));
  assert.ok(race.some(x=>x.linked),JSON.stringify(race));
  assert.ok(race.every(x=>x.linked||x.code==='RECONCILIATION_REQUIRED'||x.code==='PLAN_PAGE_LIMIT'));
  assert.equal(posts,1);
  const repeat=await cp('create',confirmed);
  assert.equal(repeat.replayed,true);assert.equal(repeat.linked,true);assert.equal(posts,1);
  assert.equal((await cp('prepare',{...draft,name:'Another'})).code,'PLAN_PAGE_LIMIT');
  assert.equal((await invoke('meta-page-selection',{selectedPageIds:['71']})).status,409);
  await pool.query('UPDATE comunity_tenant_page_limits SET max_pages=8 WHERE tenant_id=1');
  assert.equal((await invoke('meta-page-selection',{selectedPageIds:['71']})).selectedCount,2);
  const run=async(name,mode)=>{
    behavior=mode;
    const data={...draft,name};
    const {confirmation}=await cp('prepare',data);
    return cp('create',{...data,confirmation,consent:true});
  };
  assert.equal((await run('Unknown','timeout')).code,'META_CREATION_UNCERTAIN');
  assert.equal((await run(' UNKNOWN ','ok')).code,'DUPLICATE_PAGE_REQUEST');
  assert.equal((await run('Rejected','denied')).code,'META_CREATION_REJECTED');
  assert.equal((await run('Not yet visible','pending')).linked,false);
  assert.equal(posts,4);
  assert.equal((await pool.query('SELECT * FROM comunity_page_reservations')).rowCount,0);
  assert.equal((await cp('revoke',{})).localGrantRemoved,true);
  assert.equal((await cp('readiness')).code,'CREATOR_CONSENT_REQUIRED');
  await authorize();valid=false;
  assert.equal((await cp('readiness')).code,'GRANT_INVALID');
  assert.equal((await pool.query('SELECT * FROM vsp_stage_meta_presence_grants')).rowCount,0);
  assert.ok(ops.includes('meta_reserve')&&ops.includes('meta_release')&&ops.includes('meta_import'));
});

test('CP16 one redemption under concurrency, isolation, replay, expiry and original quota preservation',async t=>{
 const {pool,db,subscribe,managePages}=await isolate(t);
 const code=randomUUID(),hash=require('node:crypto').createHash('sha256').update(code.toUpperCase()).digest('hex');
 await pool.query("INSERT INTO comunity_cp16_coupons(code_hash) VALUES($1)",[hash]);
 await pool.query("INSERT INTO comunity_tenants VALUES(3); INSERT INTO comunity_tenant_users VALUES(3,44,'owner')");
 const redeem=(userId,tenantId,coupon=code,capacity=10)=>subscribe(db,userId,{tenantId,action:'redeem',coupon,capacity},null);
 assert.equal((await redeem('33','1')).status,403);
 assert.equal((await redeem('11','3')).status,403);
 assert.equal((await redeem('11','1',code,2)).status,400);
 assert.equal((await redeem('11','1','NO-SUCH-CODE')).code,'COUPON_UNAVAILABLE');
 const results=await Promise.all(Array.from({length:12},(_,i)=>i%2?redeem('11','1'):redeem('44','3')));
 const winners=results.filter(x=>x.active);
 assert.equal(new Set(winners.map(x=>x.tenantId)).size,1);assert.equal(winners.length,6);
 assert.ok(winners.every(x=>x.total===0&&x.source==='coupon'&&new Date(x.expires)>new Date()&&x.capacity===10));
 const id=winners[0].tenantId,user=id==='1'?'11':'44';
 assert.equal((await pool.query("SELECT c.days=15 AND l.cp16_until=c.redeemed_at+interval '360 hours' AS exact FROM comunity_cp16_coupons c JOIN comunity_tenant_page_limits l USING(tenant_id)")).rows[0].exact,true);
 assert.equal((await redeem(user,id,code,3)).state,'different');
 assert.equal((await pool.query('SELECT max_pages FROM comunity_cp16_page_limits WHERE tenant_id=$1',[id])).rows[0].max_pages,10);
 assert.equal((await pool.query('SELECT * FROM comunity_stripe_test_checkout_bindings')).rowCount,0);
 assert.equal((await pool.query('SELECT * FROM comunity_cp16_coupons WHERE redeemed_at IS NOT NULL')).rowCount,1);
 await pool.query("UPDATE comunity_tenant_page_limits SET cp16_until=now()-interval '1 second' WHERE tenant_id=$1",[id]);
 assert.equal((await pool.query('SELECT max_pages FROM comunity_cp16_page_limits WHERE tenant_id=$1',[id])).rows[0].max_pages,id==='1'?1:null);
 const renew=await subscribe(db,user,{tenantId:id,capacity:10,action:'status'},null);
 assert.equal(renew.renewal,true);assert.equal(renew.previousCapacity,10);assert.equal(renew.active,false);
 assert.equal((await redeem(user,id,code)).code,'COUPON_UNAVAILABLE');
 await pool.query("UPDATE comunity_tenant_page_limits SET max_pages=10 WHERE tenant_id=1; INSERT INTO comunity_discovered_pages SELECT 1,9,i::text,'Test',NULL,NULL FROM generate_series(1,11)i");
 const select=ids=>managePages({tenantId:'1',userId:'11',mode:'meta_select',ids});
 assert.equal((await select(Array.from({length:10},(_,i)=>String(i+1)))).added,10);
 assert.equal((await select(['11'])).error,'PLAN_PAGE_LIMIT');
});

test('CP16 Stripe TEST prices, order replay, server-only payment, cancellation and rejection of altered amounts',async t=>{
 const {db,pool,subscribe}=await isolate(t);
 for(const [n,mxn] of [[1,300],[3,499],[5,699],[8,899],[10,1100]]){
  const tenantId=String(100+n),userId=String(200+n);
  await pool.query('INSERT INTO comunity_tenants VALUES($1)',[tenantId]);
  await pool.query("INSERT INTO comunity_tenant_users VALUES($1,$2,'owner')",[tenantId,userId]);
  const meta={vsp_tenant_id:tenantId,vsp_plan_id:'cp16-v'+n};
  const s={id:'cs_test_'+n,livemode:false,mode:'subscription',currency:'mxn',status:'open',url:'https://checkout.stripe.com/c/pay/cs_test_'+n,
   client_reference_id:tenantId,metadata:meta,amount_total:mxn*100,payment_status:'unpaid'};
  const keys=new Set();
  const stripe=async(path,fields,key)=>{
   if(path==='checkout/sessions'){
    assert.equal(fields.get('line_items[0][price_data][unit_amount]'),String(mxn*100));
    assert.equal(fields.get('line_items[0][price_data][recurring][interval]'),'month');
    assert.equal(fields.get('metadata[vsp_tenant_id]'),tenantId);
    assert.match(fields.get('success_url'),/\/landing\?cuenta=/);
    keys.add(key);
   }
   if(path.endsWith('/expire'))return {...s,status:'expired'};
   return structuredClone(s);
  };
  const run=(action,provider=stripe)=>subscribe(db,userId,{tenantId,action,capacity:n,amount:1,confirmed:true},provider);
  assert.equal((await run('status')).active,false);
  assert.equal((await run('checkout',null)).status,503);
  const starts=await Promise.all([run('checkout'),run('checkout')]);
  assert.ok(starts.every(x=>x.state==='open'&&!x.active));assert.equal(keys.size,1);
  assert.equal((await run('cancel')).state,'ready');assert.equal((await run('checkout')).state,'open');
  s.status='complete';s.customer='cus_x';
  s.subscription={id:'sub_'+n,metadata:meta,status:'active',customer:s.customer,livemode:false,
   items:{data:[{current_period_end:Math.floor(Date.now()/1000)+900,quantity:1,price:{unit_amount:mxn*100,livemode:false,
    currency:'mxn',recurring:{interval:'month',interval_count:1}}}],has_more:false},
   latest_invoice:{status:'paid',livemode:false,amount_paid:mxn*100,currency:'mxn',customer:s.customer,subscription:'sub_'+n}};
  assert.equal((await run('status')).code,'PAYMENT_UNCONFIRMED');
  s.payment_status='paid';
  for(const override of [{livemode:true},{amount_total:5},{client_reference_id:'1'},{metadata:{}},{currency:'usd'},{subscription:null}]){
   assert.equal((await run('status',async()=>({...s,...override}))).ok,false);
  }
  assert.equal((await pool.query('SELECT 1 FROM comunity_cp16_page_limits WHERE tenant_id=$1',[tenantId])).rowCount,0);
  const result=await run('status');assert.equal(result.active,true);assert.equal(result.total,mxn*100);
  assert.equal((await run('status',null)).source,'stripe');
  assert.equal((await pool.query('SELECT max_pages FROM comunity_cp16_page_limits WHERE tenant_id=$1',[tenantId])).rows[0].max_pages,n);
 }
});

test('ER09 permanent page identities survive attempted substitution, deletion and plan expansion',async t=>{
 const {pool,managePages}=await isolate(t);
 const a={tenantId:'1',userId:'11',mode:'meta_select'};
 await pool.query("INSERT INTO comunity_discovered_pages VALUES (1,9,'1','A',NULL,NULL),(1,9,'2','B',NULL,NULL),(1,9,'3','C',NULL,NULL)");
 assert.equal((await managePages({...a,ids:['1']})).added,1);
 for(const q of ["DELETE FROM comunity_pages WHERE tenant_id=1","UPDATE comunity_pages SET fb_page_id='2' WHERE tenant_id=1","UPDATE comunity_pages SET brand_id=8 WHERE tenant_id=1","UPDATE comunity_pages SET tenant_id=2 WHERE tenant_id=1","TRUNCATE comunity_pages"])
  await assert.rejects(pool.query(q),e=>e.code==='23514'&&e.message.includes('DEFINITIVE_PAGE_BINDING'));
 await pool.query("UPDATE comunity_pages SET page_name='A renamed' WHERE tenant_id=1");
 assert.equal((await managePages({...a,ids:['2']})).error,'PLAN_PAGE_LIMIT');
 await pool.query("UPDATE comunity_tenant_page_limits SET max_pages=3 WHERE tenant_id=1");
 assert.equal((await managePages({...a,ids:['2','3']})).added,2);
 assert.deepEqual((await pool.query("SELECT fb_page_id FROM comunity_pages WHERE tenant_id=1 ORDER BY fb_page_id")).rows.map(x=>x.fb_page_id),['1','2','3']);
 assert.equal((await managePages({...a,ids:['1']})).added,0);
});

 test('CD01–03 permanent V10 coupon is restricted to preassigned tenant, owner and plan; ordinary billing remains untouched',async t=>{
 const {pool,db,subscribe}=await isolate(t);
 const code=randomUUID(),hash=require('node:crypto').createHash('sha256').update(code.toUpperCase()).digest('hex');
 await pool.query("INSERT INTO comunity_tenants VALUES(3); INSERT INTO comunity_tenant_users VALUES(3,44,'owner')");
 await pool.query('INSERT INTO comunity_cp16_coupons(code_hash,permanent_for_tenant) VALUES($1,1)',[hash]);
 let stripeCalls=0;const stripe=async()=>{stripeCalls++;throw Error('unexpected Stripe call')};
 const redeem=(userId,tenantId,capacity=10)=>subscribe(db,userId,{tenantId,capacity,action:'redeem',coupon:code},stripe);
 assert.equal((await redeem('44','3')).code,'COUPON_UNAVAILABLE');
 assert.equal((await redeem('33','1')).status,403);
 assert.equal((await redeem('11','1',3)).code,'COUPON_UNAVAILABLE');
 const r=await redeem('11','1');assert.equal(r.active,true);assert.equal(r.permanent,true);assert.equal(r.expires,null);assert.equal(r.total,0);
 const status=await subscribe(db,'11',{tenantId:'1',capacity:10,action:'status'},null);
 assert.equal(status.source,'coupon');assert.equal(status.permanent,true);assert.equal(status.expires,null);assert.equal(status.total,0);
 assert.equal((await pool.query("SELECT cp16_until='infinity'::timestamptz AS permanent FROM comunity_tenant_page_limits WHERE tenant_id=1")).rows[0].permanent,true);
 assert.equal((await pool.query('SELECT max_pages FROM comunity_cp16_page_limits WHERE tenant_id=1')).rows[0].max_pages,10);
 assert.equal((await pool.query('SELECT * FROM comunity_stripe_test_checkout_bindings')).rowCount,0);
 assert.equal(stripeCalls,0);
 });

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Pool}=require('pg');
const {randomUUID,randomBytes}=require('node:crypto');
const {ensure,subscribe,hashCode,issueV10}=require('./render-subscriptions');
const {renderFlyer}=require('./render-flyers');
const {generateWithPlan}=require('./stage-flyers');
const {exercise}=require('./render-creative-check');
const code=()=>randomBytes(16).toString('hex');
async function setup(t){
 const connectionString=process.env.DATABASE_URL;
 assert.equal(process.env.NODE_ENV,'test');
 assert.ok(['postgresql://comunity_test:local_ephemeral_ci_only@127.0.0.1:5432/comunity_test',
  'postgresql://comunity_test@127.0.0.1:5461/postgres'].includes(connectionString));
 const admin=new Pool({connectionString,max:1}),schema='creative_ci_'+randomUUID().replaceAll('-','');
 await admin.query('CREATE SCHEMA '+schema);
 const make=()=>new Pool({connectionString,options:'-c search_path='+schema,max:8});
 const pool=make(),other=make();
 t.after(async()=>{await pool.end();await other.end();await admin.query('DROP SCHEMA '+schema+' CASCADE');await admin.end()});
 await Promise.all([ensure(pool),ensure(other)]);
 const request=(tenant,capacity=10)=>pool.query('INSERT INTO vsp_cp16_plan_requests(tenant_id,capacity) VALUES($1,$2)',[tenant,capacity]);
 return {pool,other,request};
}
test('Render: V10 grant is permanent, private, charge-free, single-use across competing owners and restarts',async t=>{
 const {pool,other,request}=await setup(t);
 const secret=code(),args={action:'redeem',capacity:10,coupon:secret};
 await assert.rejects(issueV10(pool,hashCode(secret)),/INVALID_V10_CONFIG/);
 await assert.rejects(pool.query('INSERT INTO vsp_cp16_coupons(code_hash,capacity,permanent) VALUES($1,10,true)',[hashCode(secret)]),{code:'23514'});
 await issueV10(pool,hashCode(secret),'1');
 assert.equal((await subscribe(pool,'1',args)).code,'PLAN_CHANGED');
 await request('1');await request('2');await request('3',5);
 assert.equal((await subscribe(pool,'1',{...args,coupon:'BAD-CODE'})).code,'COUPON_UNAVAILABLE');
 assert.equal((await subscribe(pool,'3',{...args,capacity:5})).code,'COUPON_UNAVAILABLE');
 let contacts=0;
 const forbidden=async()=>{contacts++;throw Error('Coupon must never invoke payments')};
 assert.equal((await subscribe(pool,'2',args,forbidden)).code,'COUPON_UNAVAILABLE');
 const pair=await Promise.all(['1','2'].map(id=>subscribe(pool,id,args,forbidden)));
 assert.equal(pair.filter(x=>x.active).length,1);
 assert.equal(pair.filter(x=>x.code==='COUPON_UNAVAILABLE').length,1);
 const grant=pair.find(x=>x.active);
 const row=(await pool.query('SELECT redeemed_by,reserved_for FROM vsp_cp16_coupons WHERE code_hash=$1',[hashCode(secret)])).rows[0];
 assert.deepEqual(row,{redeemed_by:'1',reserved_for:'1'});
 assert.equal(grant.tenantId,'1');assert.equal(grant.total,0);assert.equal(grant.expires,null);assert.equal(grant.permanent,true);
 assert.equal(grant.cardRequired,false);assert.equal(grant.charges,false);
 assert.equal((await issueV10(other,hashCode(secret),'1')).redeemed,true);
 for(const action of ['status','checkout','cancel','redeem']){
  assert.deepEqual(await subscribe(other,grant.tenantId,{...args,action},forbidden),grant);
 }
 assert.equal(contacts,0);
 assert.equal((await subscribe(pool,grant.tenantId,{action:'status',capacity:5})).boundCapacity,10);
 assert.equal((await pool.query('SELECT * FROM vsp_cp16_subscriptions')).rowCount,1);
 await assert.rejects(pool.query('UPDATE vsp_cp16_subscriptions SET total_mxn=1'),{code:'23514'});
 await assert.rejects(pool.query('UPDATE vsp_cp16_subscriptions SET expires_at=now()'),{code:'23514'});
 const restricted=code();await issueV10(pool,hashCode(restricted),'9');
 const target=grant.tenantId==='1'?'2':'1';
 assert.equal((await subscribe(pool,target,{...args,coupon:restricted})).code,'COUPON_UNAVAILABLE');
 assert.equal((await subscribe(pool,target,{...args,action:'checkout'})).code,'TEST_NOT_READY');
});
test('Render: actual PostgreSQL receipt, full image decode, readback and no duplicate provider request',async t=>{
 const {pool}=await setup(t);
 let count=0;
 const bytes=await require('sharp')(randomBytes(512*512*3),{raw:{width:512,height:512,channels:3}}).png().toBuffer();
 const result=await exercise(pool,{generateFlyerImage:async()=>{
  count++;return {mimeType:'image/png',base64:bytes.toString('base64')};
 }});
 assert.equal(result.bytes,bytes.length);assert.equal(count,1);
 assert.equal(result.sha256,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
});
test('Render: 15-day trial, brand and business isolation, five revisions, lease fencing, failures and atomic last save',async t=>{
 const {pool,request}=await setup(t);
 const secret=code();await request('5',1);
 await pool.query('INSERT INTO vsp_cp16_coupons(code_hash,capacity) VALUES($1,1)',[hashCode(secret)]);
 const grant=await subscribe(pool,'5',{action:'redeem',capacity:1,coupon:secret});
 assert.equal(grant.permanent,false);
 assert.ok(Math.abs(grant.expires-Date.now()-360*3600000)<10000);
 const scope={tenantId:'5',brandId:'3',businessKey:'facebook:4'};
 const run=body=>renderFlyer(pool,{...scope,...body});
 const op=async(operation,body={})=>(await run({operation,...body})).data;
 const input=()=>({...scope,idea:'Prueba',aspectRatio:'4:5',requestId:randomUUID()});
 const b=input(),imageUrl='data:image/png;base64,AAAA';
 const a=await op('flyer_lookup',b);
 assert.equal(a.quota.remaining,2);
 await pool.query("UPDATE vsp_cp16_flyer_jobs SET expires_at=now()-interval '1 second'");
 const active=await op('flyer_lookup',b);
 await op('flyer_release',{...b,leaseId:a.leaseId});
 assert.equal((await op('flyer_commit',{...b,imageUrl,leaseId:a.leaseId})).code,'GENERATION_RESERVATION_EXPIRED');
 assert.equal((await op('flyer_lookup',b)).code,'GENERATION_IN_PROGRESS');
 let draft=await op('flyer_commit',{...b,imageUrl,leaseId:active.leaseId});
 assert.equal((await op('flyer_lookup',{...b,idea:'Cambiada'})).code,'REQUEST_CONFLICT');
 for(const change of [{tenantId:'1'},{brandId:'2'},{businessKey:''},{businessKey:'facebook:9'}]){
  assert.equal((await op('flyer_recover',{...change,creationId:draft.id})).ok,false);
 }
 const make=async parentId=>{
  const next={...input(),parentId};
  const lease=await op('flyer_lookup',next);
  if(parentId)assert.equal((await op('flyer_lookup',{...input(),parentId})).code,'GENERATION_IN_PROGRESS');
  return op('flyer_commit',{...next,leaseId:lease.leaseId,imageUrl});
 };
 for(let i=1;i<=5;i++){
  const previous=draft.id;draft=await make(previous);assert.equal(draft.revisions,i);
  assert.equal((await op('flyer_approve',{creationId:previous})).ok,false);
 }
 assert.equal((await op('flyer_lookup',{...input(),parentId:draft.id})).code,'REVISION_LIMIT');
 const save=id=>op('flyer_save',{creationId:id});
 assert.equal((await save(draft.id)).code,'APPROVAL_REQUIRED');
 await op('flyer_approve',{creationId:draft.id});
 const saves=await Promise.all(Array.from({length:20},()=>save(draft.id)));
 assert.equal(saves.filter(x=>x.replayed).length,19);
 const broken=input();
 for(const generateFlyerImage of [async()=>{throw Error('failed')},async()=>({mimeType:'image/png',base64:'AAAA'})]){
  assert.equal((await generateWithPlan(run,{generateFlyerImage},broken)).data.code,'IMAGE_GENERATION_FAILED');
  assert.equal((await pool.query('SELECT * FROM vsp_cp16_flyer_jobs')).rowCount,0);
 }
 const last=await Promise.all([make(),make()]);
 for(const item of last)await op('flyer_approve',{creationId:item.id});
 const result=await Promise.all(last.map(item=>save(item.id)));
 assert.equal(result.filter(r=>r.saved).length,1);
 assert.equal(result.filter(r=>r.code==='FLYER_QUOTA_EXHAUSTED').length,1);
 assert.equal((await op('flyer_lookup',input())).code,'FLYER_QUOTA_EXHAUSTED');
 await pool.query("UPDATE vsp_cp16_subscriptions SET activated_at=now()-interval '16 days',expires_at=now()-interval '1 day'");
 assert.equal((await op('flyer_drafts')).quota.plan,null);
 assert.equal((await op('flyer_lookup',input())).code,'SUBSCRIPTION_UNCONFIRMED');
});

test('Render: landing, owner-only subscription and authenticated generation through Express and PostgreSQL',async t=>{
 const {pool}=await setup(t),secret=code();
 await issueV10(pool,hashCode(secret),'7');
 const original=global.fetch,old={};
 for(const k of ['VSP_SOCIAL_BRIDGE_SECRET','GEMINI_API_KEY','GROQ_API_KEY']){
  old[k]=process.env[k];process.env[k]=k==='GROQ_API_KEY'?'':'only-for-http-integration-tests-2026';
 }
 const app=require('../vsp-stage-entrypoint').createStageApp();
 const unused=app.locals.vspQaPool;app.locals.vspQaPool=pool;
 const server=app.listen(0,'127.0.0.1');
 t.after(async()=>{
  server.close();global.fetch=original;await unused?.end();
  for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;
 });
 await new Promise(r=>server.once('listening',r));
 const root='http://127.0.0.1:'+server.address().port+'/api/comunity/';
 const origin=process.env.RENDER_EXTERNAL_URL||'https://vsp-sistem-bridge-stage.onrender.com';
 const headers={origin,'content-type':'application/json',cookie:'vsp_stage_session=comunity.floot_built_app_session=fixture.jwt.sig'};
 const ask=async(path,method='GET',body)=>{
  const response=await original(root+path,{headers,method,body:body&&JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw Object.assign(Error(data.code),{status:response.status});
  return data;
 };
 let calls=0,role='owner';const unexpected=[];
 const image=await require('sharp')({create:{width:600,height:600,channels:3,background:'#365b2b'}}).png().toBuffer();
 global.fetch=async(url,options)=>{
  if(url.startsWith('https://generativelanguage.googleapis.com/')){
   calls++;return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:image.toString('base64')}}]}}]});
  }
  const {operation}=JSON.parse(options.body);
  if(operation==='overview')return Response.json({ok:true,tenants:[{id:'7',name:'Demo',role,brands:[{id:'20'}]}]});
  if(operation==='flyer_gallery')return Response.json({ok:true,creations:[{id:'11'}]});
  unexpected.push(operation);throw Error('Unexpected external dependency');
 };
 const path='tenants/7/',sub=path+'cp16/subscription',flyer=path+'creative/flyer';
 const b={brandId:'20',requestId:randomUUID(),aspectRatio:'1:1',idea:'Taza',tenantId:'8',quota:{remaining:200}};
 await assert.rejects(ask(flyer,'POST',b),/SUBSCRIPTION_UNCONFIRMED/);
 assert.equal(calls,0);
 await ask(path+'cp16/plan-request','POST',{capacity:10});
 const redeem={capacity:10,action:'redeem',coupon:secret,tenantId:'8'};
 role='admin';await assert.rejects(ask(sub,'POST',redeem),/OWNER_CONFIRMATION_REQUIRED/);
 role='owner';await assert.rejects(ask('tenants/8/cp16/subscription','POST',redeem),/TENANT_NOT_AUTHORIZED/);
 await assert.rejects(ask(sub,'POST',{...redeem,coupon:'BAD-CODE'}),/COUPON_UNAVAILABLE/);
 const {JSDOM}=require('jsdom'),fs=require('node:fs'),join=require('node:path').join;
 const read=name=>fs.readFileSync(join(__dirname,'landing',name),'utf8');
 const dom=new JSDOM(read('index.html'),{url:origin+'/landing?capacity=10#registro',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const win=dom.window,el=id=>win.document.getElementById(id);
 win.HTMLElement.prototype.scrollIntoView=()=>{};
 win.request=ask;win.plans=(await import('./cp16/prices.mjs')).plans;
 win.eval(read('landing.mjs').replace(/^import .*;$/gm,''));
 const until=async fn=>{for(let i=0;i<200&&!fn();i++)await new Promise(r=>setTimeout(r,10));assert.ok(fn(),el('status').textContent)};
 await until(()=>!el('redeem').hidden);
 el('coupon').value=secret;
 el('redeem').dispatchEvent(new win.Event('submit',{cancelable:true}));
 await until(()=>!el('start').disabled);
 assert.match(el('chosen').textContent,/V10.*Gratis/);
 assert.match(el('terms').textContent,/Sin vencimiento/);assert.equal(el('total').textContent,'$0 MXN');
 assert.equal(el('pay').hidden,true);assert.equal(el('coupon').value,'');
 const status=await ask(sub,'POST',{action:'status',capacity:10});
 assert.equal(status.active,true);assert.equal(status.tenantId,'7');assert.equal(status.permanent,true);
 assert.equal((await ask(flyer+'/drafts?brandId=20')).quota.remaining,20);
 await assert.rejects(ask(flyer,'POST',{...b,brandId:'21'}),/BRAND_FORBIDDEN/);
 const result=await ask(flyer,'POST',b);assert.equal(result.imageUrl,'data:image/png;base64,'+image.toString('base64'));
 assert.equal((await ask(flyer,'POST',b)).replayed,true);assert.equal(calls,1);
 const base=flyer+'/'+result.id;
 await ask(base+'/approve','POST',{brandId:'20'});
 assert.equal((await ask(base+'/save','POST',{brandId:'20'})).quota.remaining,19);
 assert.deepEqual((await ask(path+'creations')).creations.map(r=>r.id),[result.id,'11']);
 assert.deepEqual(unexpected,[]);
});

test('Render CP16 Stripe TEST prices, order replay, server-only payment, cancellation and rejection of altered amounts',async t=>{
 const {pool,request}=await setup(t);
 for(const [n,mxn] of [[1,300],[3,499],[5,699],[8,899],[10,1100]]){
  const tenantId=String(100+n);
  await request(tenantId,n);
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
  const run=(action,provider=stripe)=>subscribe(pool,tenantId,{action,capacity:n,amount:1,confirmed:true},provider);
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
  assert.equal((await pool.query('SELECT 1 FROM vsp_cp16_test_checkouts WHERE tenant_id=$1 AND paid_until>now()',[tenantId])).rowCount,0);
  const result=await run('status');assert.equal(result.active,true);assert.equal(result.total,mxn*100);
  assert.equal((await run('status',null)).source,'stripe');
  assert.equal((await pool.query('SELECT capacity FROM vsp_cp16_test_checkouts WHERE tenant_id=$1 AND paid_until>now()',[tenantId])).rows[0].capacity,n);
 }
});

test('V10 email binding: wrong email, role and session rejected, one owner across logins',async t=>{
 const {pool}=await setup(t);
 const {provision,signedIn,activate}=require('./render-v10');
 const email='owner@example.test',target=require('node:crypto').createHash('sha256').update(email).digest('hex');
 const owners=[{id:'11',role:'owner'},{id:'22',role:'owner'}];
 assert.equal((await provision(pool,target)).assigned,false);
 await signedIn(pool,target,'other@example.test','a',owners.slice(0,1));
 await signedIn(pool,target,email,'b',[{id:'11',role:'admin'}]);
 await signedIn(pool,target,email,'c',owners);
 await activate(pool,target,'a','11');
 assert.equal((await provision(pool,target)).assigned,false);
 const success=await signedIn(pool,target,email,'d',owners.slice(1));
 assert.ok(success.ok);
 await activate(pool,target,'c','11');
 const result=await subscribe(pool,'22',{capacity:10,action:'status'});
 assert.ok(result.permanent&&result.active&&result.total===0&&result.expires===null);
 assert.equal((await subscribe(pool,'11',{capacity:10,action:'status'})).active,false);
 assert.equal((await provision(pool,target)).assigned,true);
});

test('Two account-bound V10 grants retain independent subscriptions and quotas',async t=>{
 const {pool}=await setup(t);
 const v=require('./render-v10'),digest=email=>require('node:crypto').createHash('sha256').update(email).digest('hex');
 const a='first@example.test',b='second@example.test';
 const env={VSP_V10_ACCOUNT_SHA256:digest(a),VSP_V10_ADDITIONAL_SHA256:digest(b)};
 const owners=[{id:'11',role:'owner'},{id:'22',role:'owner'}];
 await require('./render-creative-check').start(pool,env);
 assert.equal((await pool.query('SELECT count(*)::int n FROM vsp_cp16_v10_grants')).rows[0].n,2);
 await v.onLogin(pool,a,'first',owners.slice(0,1),env);
 await v.onLogin(pool,b,'second',owners,env);
 await v.activateSelected(pool,'unknown','22',env);
 assert.equal((await v.provision(pool,digest(b))).assigned,false);
 await v.activateSelected(pool,'second','22',env);
 await require('./render-creative-check').start(pool,env);
 for(const [index,email] of [a,b].entries()){
  const tenant=owners[index].id;
  assert.equal((await pool.query('SELECT tenant_id FROM vsp_cp16_v10_grants WHERE account_hash=$1',[digest(email)])).rows[0].tenant_id,tenant);
  const plan=await subscribe(pool,tenant,{action:'status',capacity:10});
  assert.ok(plan.active&&plan.permanent&&plan.total===0&&!plan.cardRequired&&!plan.charges&&plan.expires===null);
  const drafts=await require('./render-flyers').renderFlyer(pool,{operation:'flyer_drafts',tenantId:tenant,brandId:'7'});
  assert.equal(drafts.data.quota.remaining,20);
 }
});

test('Frutanovelas nine-second metered route persists locally, isolates scope and settles credits',async t=>{
 const {pool,other}=await setup(t);
 const credits=require('./fruta/credits'),provider=require('./fruta/omni'),express=require('express');
 const oldLive=process.env.VSP_FRUTA_LIVE_CREDITS,oldTest=process.env.VSP_FRUTA_TEST_CREDITS;
 process.env.VSP_FRUTA_LIVE_CREDITS='true';delete process.env.VSP_FRUTA_TEST_CREDITS;
 t.after(()=>{if(oldLive===undefined)delete process.env.VSP_FRUTA_LIVE_CREDITS;else process.env.VSP_FRUTA_LIVE_CREDITS=oldLive;
  if(oldTest===undefined)delete process.env.VSP_FRUTA_TEST_CREDITS;else process.env.VSP_FRUTA_TEST_CREDITS=oldTest;});
 const scope={tenantId:'91',brandId:'92',businessKey:'facebook:93'};
 await pool.query("INSERT INTO vsp_fruta_live_credits(tenant_id,brand_id,business_key,id,delta,state,cents,session_id,intent) VALUES($1,$2,$3,$4,6,'paid',1000,'fixture-session','fixture-intent')",
  [scope.tenantId,scope.brandId,scope.businessKey,randomUUID()]);
 t.mock.method(credits,'omniReady',()=>true);
 // Synthetic bytes, mocked media verification; this test proves storage and billing, not live audio.
 const video=Buffer.from('0000ftyp-local-storage-fixture');
 let calls=0,shouldFail=false;
 t.mock.method(provider,'scene',async(input,key,send,seconds)=>{
  calls++;assert.equal(seconds,9);assert.ok(input.endsWith('Z'));
  if(shouldFail)throw Error('fixture failure');return {video,tokens:1};
 });
 t.mock.method(provider,'verify',async(bytes,seconds)=>{assert.deepEqual(bytes,video);assert.equal(seconds,9);return '360x640 9s'});
 const app=express();app.use(express.json());app.locals.vspQaPool=pool;app.locals.renderFlyer=b=>renderFlyer(pool,b);
 const cp16={route:'/fixture',guard:[(req,res,next)=>{req.cp16={tenantId:req.get('x-tenant')||scope.tenantId};next()}]};
 const guard=(req,res,next)=>{req.flyer={tenantId:req.cp16.tenantId,brandId:req.get('x-brand')||scope.brandId,businessKey:req.get('x-business')||scope.businessKey};next()};
 require('./fruta/routes').mount({app,cp16,guard,stageFail:(res,status,stage,code)=>res.status(status).json({ok:false,code})});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/fixture/creative/frutanovelas';
 const call=async(body,id,headers={})=>{const r=await fetch(base+(id?'/'+id:''),{method:body?'POST':'GET',headers:{'content-type':'application/json',...headers},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json()}};
 const wait=async id=>{for(let i=0;i<100;i++){const r=await call(null,id);if(r.state!=='processing')return r;await new Promise(r=>setTimeout(r,20))}throw Error('job did not finish')};
 const {fruitScript}=await import('./cp16/estudio.mjs');
 const script=fruitScript({text:'a'.repeat(499)+'Z',visual:'Tarros',title:'Tarros',ratio:'9:16'});
 const b={action:'render',omni:true,script,clips:[null],requestId:randomUUID(),credits:3};
 assert.equal((await call({...b,credits:1})).code,'FRUIT_QUOTE_REQUIRED');assert.equal(calls,0);
 assert.equal((await call(b)).status,200);
 const saved=await wait(b.requestId);assert.equal(saved.state,'saved');assert.equal(calls,1);
 const retries=await Promise.all(Array.from({length:8},()=>call(b)));
 for(const retry of retries){assert.equal(retry.status,200);assert.equal(retry.mediaId,saved.mediaId)}
 assert.equal(calls,1);
 assert.equal((await call(null,b.requestId,{'x-business':'facebook:94'})).status,404);
 const read=async(change={},operation='cp16_source')=>(await renderFlyer(other,{...scope,mediaId:saved.mediaId,...change,operation})).data;
 assert.equal((await read()).item.url,'data:video/mp4;base64,'+video.toString('base64'));
 assert.equal((await read({},'cp16_gallery')).items[0].id,saved.mediaId);
 for(const change of [{tenantId:'99'},{brandId:'98'},{businessKey:'facebook:94'}]){
  assert.equal((await read(change)).code,'MEDIA_NOT_FOUND');assert.deepEqual((await read(change,'cp16_gallery')).items,[]);
 }
 const ledger=async id=>(await other.query('SELECT delta,state FROM vsp_fruta_live_credits WHERE id=$1',[id])).rows[0];
 assert.deepEqual(await ledger(b.requestId),{delta:-3,state:'spent'});
 const spent=async()=>(await other.query("SELECT count(*)::int AS charges,sum(delta)::int AS delta FROM vsp_fruta_live_credits WHERE state='spent'")).rows[0];
 assert.deepEqual(await spent(),{charges:1,delta:-3});
 shouldFail=true;const failed={...b,requestId:randomUUID()};
 assert.equal((await call(failed)).status,200);assert.equal((await wait(failed.requestId)).state,'failed');
 assert.deepEqual(await ledger(failed.requestId),{delta:-3,state:'released'});
 assert.deepEqual(await spent(),{charges:1,delta:-3});
 assert.equal((await read({},'cp16_gallery')).items.length,1);
 assert.equal((await other.query('SELECT count(*)::int AS n FROM vsp_cp16_media WHERE tenant_id=$1',[scope.tenantId])).rows[0].n,1);
 // Reuse the live ledger and the same authenticated media store for the five-second flyer.
 const videoApi=require('./stage-video');
 const inserted=await pool.query(`INSERT INTO vsp_cp16_media
  (tenant_id,brand_id,business_key,request_id,input_hash,kind,idea,media_url,approved_at,saved_at)
  VALUES($1,$2,$3,$4,'fixture','flyer','Tienda','data:image/png;base64,AAAA',now(),now()) RETURNING id::text`,
  [scope.tenantId,scope.brandId,scope.businessKey,randomUUID()]);
 const flyerId=inserted.rows[0].id;
 const animation={requestId:randomUUID(),action:'render',flyerId,clips:[null],credits:2};
 t.mock.method(videoApi,'flyerConfig',()=>({enabled:true,cost:2}));
 let starts=0;
 const run=videoApi.animateFlyer;
 const testVideo=await clip(true);
 assert.equal(await videoApi.validateMp4((await clip(false)).toString('base64')),false);
 t.mock.method(videoApi,'animateFlyer',url=>run(url,{
   startVideo:async source=>{assert.equal(source,'data:image/png;base64,AAAA');starts++;return {id:'job'}},
   readVideo:async()=>({id:'job',status:'succeeded',content:{video_url:'https://media.bytepluses.com/example.mp4'}})
  },async()=>new Response(testVideo),async()=>{}));
 assert.equal((await call({...animation,credits:1})).code,'VIDEO_PRICE_CHANGED');
 assert.equal((await call(animation,null,{'x-brand':'33'})).code,'VIDEO_SCOPE_FORBIDDEN');
 assert.equal((await call({...animation,flyerId:saved.mediaId})).code,'VIDEO_SCOPE_FORBIDDEN');
 assert.equal(starts,0);
 assert.equal((await call(animation)).status,200);
 const output=await wait(animation.requestId);
 assert.equal(output.state,'saved');
 assert.equal((await call(animation)).mediaId,output.mediaId);
 assert.equal(starts,1);
 assert.deepEqual(await ledger(animation.requestId),{delta:-2,state:'spent'});
 assert.notEqual(output.mediaId,saved.mediaId);
 assert.equal((await read({mediaId:output.mediaId,businessKey:'facebook:94'})).code,'MEDIA_NOT_FOUND');
 assert.equal((await read({mediaId:output.mediaId})).item.url,'data:video/mp4;base64,'+testVideo.toString('base64'));
 assert.deepEqual(await spent(),{charges:2,delta:-5});

});

test('Frutanovelas nine-second campaign: Kimi plan, scoped gallery and replay through Express',async t=>{
 const {pool,other}=await setup(t);
 const express=require('express'),app=express();
 app.use(express.json());app.locals.vspQaPool=pool;
 const scope={tenantId:'11',brandId:'3',businessKey:'facebook:45'};
 const saved=await renderFlyer(pool,{...scope,operation:'cp16_save',requestId:randomUUID(),name:'Oferta',url:'data:image/png;base64,AAAA'});
 const sourceId=saved.data.item.id;
 const env={VSP_KIMI_CREATIVE:process.env.VSP_KIMI_CREATIVE,MOONSHOT_API_KEY:process.env.MOONSHOT_API_KEY};
 process.env.VSP_KIMI_CREATIVE='true';process.env.MOONSHOT_API_KEY='fixture';
 t.after(()=>{for(const [k,v] of Object.entries(env))if(v===undefined)delete process.env[k];else process.env[k]=v});
 const cp16={route:'/test',guard:[(req,res,next)=>{
  req.vspSession={source:'comunity'};
  req.cp16={tenantId:req.get('x-tenant')||scope.tenantId,business:{
   key:req.get('x-business')||scope.businessKey,brandId:req.get('x-brand')||scope.brandId,
   accounts:[],name:'Negocio de prueba'}};
  next();
 }]};
 let calls=0;
 const plan={title:'Promo',flyer:'Café',dialogue:'Prueba el café',visual:'Taza de café',facebook:'Texto FB',instagram:'Texto IG',tiktok:'Guion',calendar:'Viernes',tracking:'Comentarios'};
 require('./campaign').mount({app,cp16,creative:(_,body)=>renderFlyer(pool,body),
  stageFail:(res,status,stage,code)=>res.status(status).json({ok:false,code}),
  ask:async(_,input)=>{calls++;assert.equal(JSON.parse(input).piece,'Oferta');return JSON.stringify(plan)}});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const path='http://127.0.0.1:'+server.address().port+'/test/creative/campaign';
 const send=async(body,headers={})=>(await fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json',...headers},body:body&&JSON.stringify(body)})).json();
 const body={goal:'Promover el café',brandId:scope.brandId,requestId:randomUUID(),sourceId};
 const first=await send(body);assert.deepEqual(first.plan,plan);
 assert.equal((await send(body)).videoRequest,first.videoRequest);
 assert.equal((await send({...body,goal:'Otro'})).code,'CAMPAIGN_CONFLICT');
 assert.equal((await send(body,{'x-business':'facebook:46'})).code,'MEDIA_NOT_FOUND');
 assert.equal(calls,1);
 app.locals.vspQaPool=other;
 for(const headers of [{'x-tenant':'12'},{'x-brand':'4'},{'x-business':'facebook:46'}])
  assert.deepEqual((await send(null,headers)).items,[]);
 assert.equal((await send()).items[0].sourceId,sourceId);
 assert.equal((await other.query('SELECT count(*)::int n FROM vsp_fruta_live_credits')).rows[0].n,0);
});

// Encode local test frames with the same H.264 tools used in STAGE.
async function clip(moving){
 const frames=await Promise.all([0,80,160,240].map(tone=>require('sharp')({create:{width:96,height:96,channels:3,background:{r:tone,g:tone,b:tone}}}).png().toBuffer()));
 const ffmpeg=require('node:path').join(require('node:path').dirname(require.resolve('@remotion/compositor-linux-x64-gnu')),'ffmpeg');
 return require('node:child_process').execFileSync(ffmpeg,['-v','error','-f','image2pipe','-framerate','12','-c:v','png','-i','pipe:0','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],
  {input:Buffer.concat(Array.from({length:60},(_,i)=>frames[moving?Math.floor(i/7)%4:0])),timeout:12000});
}

test('Frutanovelas nine-second partial campaign recovers only missing work and settles once after a restart',async t=>{
 const {pool,other}=await setup(t);
 const patch={VSP_KIMI_CREATIVE:'true',MOONSHOT_API_KEY:'fixture',GEMINI_API_KEY:'fixture',
  VSP_FRUTA_LIVE_CREDITS:'true',VSP_FRUTA_TEST_CREDITS:'false',VSP_FRUTA_OMNI_ENABLED:'true'};
 for(const [k,v] of Object.entries(patch)){
  const old=process.env[k];process.env[k]=v;
  t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old});
 }
 const express=require('express'),app=express(),credits=require('./fruta/credits');
 app.use(express.json());app.locals.vspQaPool=pool;
 const scope={tenantId:'10',brandId:'22',businessKey:'facebook:55'};
 const cp16={route:'/test',guard:[(req,res,next)=>{
  req.vspSession={source:'comunity'};
  req.flyer={...scope,businessKey:req.get('x-business')||scope.businessKey};
  req.cp16={tenantId:scope.tenantId,business:{key:req.flyer.businessKey,brandId:scope.brandId,accounts:[],name:'Café'}};
  next();
 }]};
 const stageFail=(res,status,stage,code)=>res.status(status).json({ok:false,code});
 let calls=0,fallbacks=0;
 require('./campaign').mount({app,cp16,stageFail,ask:async()=>{
  if(++calls===1)return JSON.stringify({facebook:'Conservar este texto',title:'Oferta'});
  throw Object.assign(Error('Kimi HTTP 429'),{code:'KIMI_RATE'});
 },backup:async()=>{
  if(++fallbacks===1)throw Error('offline');
  return JSON.stringify({title:'Otro título',flyer:'Taza',visual:'Taza',dialogue:'Hola',facebook:'Cambiar',instagram:'IG',tiktok:'TikTok',calendar:'Lunes',tracking:'Comentarios'});
 }});
 require('./fruta/routes').mount({app,cp16,guard:(req,res,next)=>next(),stageFail});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const send=async(path,body,business=scope.businessKey)=>{
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/test/creative/'+path,{method:body?'POST':'GET',
   headers:{'content-type':'application/json','x-business':business},body:body&&JSON.stringify(body)});
  return r.json();
 };
 const body={brandId:scope.brandId,goal:'Café de temporada',requestId:randomUUID()};
 const first=await send('campaign',body);
 assert.equal(first.missing.length,7);assert.equal(first.planner,'kimi');
 app.locals.vspQaPool=other;
 assert.deepEqual((await send('campaign')).items[0].plan,first.plan);
 assert.equal((await send('campaign',body)).videoRequest,first.videoRequest);assert.equal(calls,1);
 const restored=await send('campaign',{...body,resume:true});
 assert.deepEqual(restored.missing,[]);assert.equal(restored.planner,'mixed');
 assert.equal(restored.plan.title,'Oferta');assert.equal(restored.plan.facebook,'Conservar este texto');
 assert.equal(restored.flyerRequest,first.flyerRequest);assert.equal(restored.videoRequest,first.videoRequest);
 await send('campaign',{...body,resume:true});assert.equal(calls,2);assert.equal(fallbacks,2);
 const wallet=async business=>send('frutanovelas/credits',{action:'balance'},business);
 assert.equal((await wallet()).available,0);
 assert.equal((await send('frutanovelas/credits',{action:'buy',live:true})).code,'FRUIT_STORE_OFFLINE');
 await pool.query("INSERT INTO vsp_fruta_live_credits(tenant_id,brand_id,business_key,id,delta,state,cents,session_id,intent) VALUES($1,$2,$3,$4,3,'paid',1000,'fixture-session','fixture-intent')",
  [scope.tenantId,scope.brandId,scope.businessKey,randomUUID()]);
 assert.equal((await wallet()).available,3);assert.equal((await wallet('facebook:56')).available,0);
 const rotate='campaign/'+first.id+'/retry-video',retry={brandId:scope.brandId,videoRequest:first.videoRequest};
 const old=first.videoRequest;
 assert.equal(await credits.reserve(pool,scope,old,9),true);
 assert.equal((await send(rotate,retry)).code,'CAMPAIGN_CONFLICT');
 assert.equal((await send('frutanovelas/'+old)).state,'processing');
 assert.equal(await credits.ledger(other,scope,db=>credits.settle(db,scope,old,false)),true);
 assert.equal((await send('frutanovelas/'+old)).state,'failed');
 assert.equal((await send(rotate,retry,'facebook:56')).code,'CAMPAIGN_CONFLICT');
 const attempts=await Promise.all(Array.from({length:8},()=>send(rotate,retry)));
 assert.equal(attempts.filter(x=>x.ok).length,1);
 const next=attempts.find(x=>x.ok).videoRequest;assert.notEqual(next,old);
 const held=await Promise.all([pool,other].map(db=>credits.reserve(db,scope,next,9)));
 assert.equal(held.filter(Boolean).length,1);
 const piece={...scope,operation:'cp16_save',requestId:next,fruitDebit:true,name:'Prueba',url:'data:video/mp4;base64,AAAA'};
 const saved=await renderFlyer(pool,piece);
 assert.equal(saved.status,200);
 assert.equal((await renderFlyer(other,piece)).status,409);
 assert.equal((await wallet()).available,0);
 assert.equal((await send('frutanovelas/'+next)).mediaId,saved.data.item.id);
 assert.equal((await send('frutanovelas/'+next,null,'facebook:56')).code,'FRUIT_JOB_NOT_FOUND');
 const history=await send('campaign');
 assert.equal(history.items.length,1);assert.equal(history.items[0].videoId,saved.data.item.id);
 assert.equal((await send(rotate,{...retry,videoRequest:next})).code,'CAMPAIGN_CONFLICT');
});

test('Frutanovelas nine-second and flyer five-second ledger checks enforce an isolated schema, release and unique settlement',async t=>{
 const {pool}=await setup(t);
 const schema='sc_ledger_'+randomUUID().replaceAll('-','');
 const before=process.env.VSP_FRUTA_LIVE_CREDITS;
 process.env.VSP_FRUTA_LIVE_CREDITS='true';
 t.after(()=>{if(before===undefined)delete process.env.VSP_FRUTA_LIVE_CREDITS;else process.env.VSP_FRUTA_LIVE_CREDITS=before});
 const {exercise}=require('./credit-check');
 await assert.rejects(exercise(pool,schema));
 await pool.query('CREATE SCHEMA '+schema);
 const scratch=new Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path='+schema,max:2});
 try{
  assert.deepEqual((await exercise(scratch,schema)).debits,[-2,-3]);
  assert.equal((await pool.query('SELECT * FROM vsp_fruta_live_credits')).rowCount,0);
 }finally{await scratch.end();await pool.query('DROP SCHEMA '+schema+' CASCADE')}
});
test('Frutanovelas nine-second campaign shares a single planner request between two servers',async t=>{
 const {pool,other}=await setup(t);
 const settings={VSP_KIMI_CREATIVE:'true',MOONSHOT_API_KEY:'fixture',GEMINI_API_KEY:'',GOOGLE_API_KEY:''};
 for(const [k,v] of Object.entries(settings)){
  const old=process.env[k];process.env[k]=v;
  t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old});
 }
 const express=require('express');
 let start,release,calls=0;
 const started=new Promise(resolve=>{start=resolve}),hold=new Promise(resolve=>{release=resolve});
 const body={brandId:'2',requestId:randomUUID(),goal:'Café'};
 const endpoints=[];
 for(const db of [pool,other]){
  const app=express();app.use(express.json());app.locals.vspQaPool=db;
  const cp16={route:'/test',guard:[(req,res,next)=>{
   req.vspSession={source:'comunity'};
   req.cp16={tenantId:'1',business:{brandId:'2',key:'facebook:3',accounts:[],name:'Café'}};next();
  }]};
  require('./campaign').mount({app,cp16,stageFail:(res,status,stage,code)=>res.status(status).json({code}),
   ask:async()=>{calls++;start();await hold;return JSON.stringify({title:'Una sola solicitud'})}});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(()=>server.close());
  endpoints.push(async()=> (await fetch('http://127.0.0.1:'+server.address().port+'/test/creative/campaign',{
   method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).json());
 }
 const first=endpoints[0]();
 const timer=setTimeout(release,4000);
 try{
  await Promise.race([started,first]);
  assert.equal((await endpoints[1]()).code,'CAMPAIGN_BUSY');
 }finally{release();clearTimeout(timer)}
 const saved=await first;
 assert.ok(saved.ok);assert.equal((await endpoints[1]()).videoRequest,saved.videoRequest);
 assert.equal(calls,1);
});
test('Frutanovelas nine-second uncertain reply cannot rotate the job, duplicate a call or spend on timeout',async t=>{
 const {pool,other}=await setup(t);
 const credits=require('./fruta/credits'),provider=require('./fruta/omni'),express=require('express');
 const old=process.env.VSP_FRUTA_LIVE_CREDITS;
 process.env.VSP_FRUTA_LIVE_CREDITS='true';
 t.after(()=>{if(old===undefined)delete process.env.VSP_FRUTA_LIVE_CREDITS;else process.env.VSP_FRUTA_LIVE_CREDITS=old});
 const scope={tenantId:'8',brandId:'5',businessKey:'facebook:4'};
 const id=randomUUID(),requestId=randomUUID();
 await pool.query("INSERT INTO vsp_fruta_live_credits(tenant_id,brand_id,business_key,id,delta,state,cents,session_id,intent) VALUES('8','5','facebook:4',$1,6,'paid',1000,'fixture','fixture')",[randomUUID()]);
 await pool.query(`INSERT INTO vsp_cp16_campaigns(tenant_id,brand_id,business_key,id,goal,plan,profile,flyer_request,video_request)
  VALUES('8','5','facebook:4',$1,'Café','{}',false,$2,$3)`,[id,randomUUID(),requestId]);
 let calls=0;
 t.mock.method(credits,'omniReady',()=>true);
 t.mock.method(provider,'scene',async()=>{calls++;throw new DOMException('lost','TimeoutError')});
 const cp16={route:'/test',guard:[(req,res,next)=>{
  req.vspSession={source:'comunity'};req.flyer=scope;
  req.cp16={tenantId:'8',business:{brandId:'5',key:scope.businessKey}};next();
 }]};
 const stageFail=(res,status,stage,code)=>res.status(status).json({code});
 const start=async db=>{
  const app=express();app.use(express.json());app.locals.vspQaPool=db;
  require('./fruta/routes').mount({app,cp16,guard:(req,res,next)=>next(),stageFail});
  require('./campaign').mount({app,cp16,stageFail});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
  return async(path,body)=>(await fetch('http://127.0.0.1:'+server.address().port+'/test/creative/'+path,{
   method:body?'POST':'GET',headers:{'content-type':'application/json'},body:body&&JSON.stringify(body)})).json();
 };
 const send=await start(pool),again=await start(other);
 const {fruitScript}=await import('./cp16/estudio.mjs');
 const script=fruitScript({text:'Buenos días',visual:'Taza de café',title:'Café',ratio:'9:16'});
 const body={action:'render',omni:true,script,clips:[null],requestId,credits:3};
 assert.equal((await send('frutanovelas',body)).state,'processing');
 assert.equal((await send('frutanovelas/'+requestId)).state,'uncertain');
 await other.query("UPDATE vsp_fruta_live_credits SET expires=now()-interval '1 minute' WHERE id=$1",[requestId]);
 assert.equal((await again('frutanovelas/'+requestId)).state,'uncertain');
 assert.equal((await again('campaign/'+id+'/retry-video',{videoRequest:requestId,brandId:'5'})).code,'CAMPAIGN_CONFLICT');
 await again('frutanovelas',body);
 assert.equal(calls,1);
 assert.equal((await pool.query("SELECT * FROM vsp_fruta_live_credits WHERE state='spent'")).rowCount,0);
});

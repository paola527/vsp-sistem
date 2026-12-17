// Offline regression with synthetic sessions and an ephemeral PostgreSQL database.
const {PGlite}=require('@electric-sql/pglite');
const express=require('express'),assert=require('node:assert/strict');
const db=new PGlite(),pool={query:(...args)=>db.query(...args),connect:async()=>({query:(sql,args)=>sql.startsWith('-- Render')?db.exec(sql):db.query(sql,args),release(){}})};
const app=express();app.use(express.json({limit:'15mb'}));
const server=app.listen(0,'127.0.0.1');
const base='/api/comunity/tenants/:tenantId',origin='http://127.0.0.1',stageFail=(res,n,t,code)=>res.status(n).json({ok:false,code});
const authenticate=(req,res,next)=>{const id=req.params.tenantId;req.vspSession={tenantId:id,source:'comunity',tenants:[{id,role:'owner',brands:[{id:'3'}]}]};next()};
const access=(req,res,next)=>next();
const registry=async req=>({registry:{tenantId:req.params.tenantId,networks:[{platform:'telegram',accounts:['1','2'].map(accountId=>({accountId,validity:'identity_verified'}))}]},inventory:{planPageLimit:3,canManagePages:true,pages:[],channels:['1','2'].map(account_id=>({platform:'telegram',account_id,brand_id:'3'}))}});
app.locals.vspQaPool=pool;
app.locals.renderFlyer=b=>require('../render-flyers').renderFlyer(pool,b);
const cp16=require('../cp16-context').mount({app,base,registry,origin,stageFail,authenticate,access});
require('../stage-flyers').mountFlyers({app,cp16,base,guard:null,hasBrand:()=>true,stageFail,authenticate,access,creative:(req,b)=>app.locals.renderFlyer(b)});


async function req(path,body,biz='1',tenant='1',status=200){
 const r=await fetch(origin+':'+server.address().port+'/api/comunity/tenants/'+tenant+'/cp16/creative/'+path,{headers:{'x-cp-business':'telegram:'+biz,'Content-Type':'application/json',origin},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
 const d=await r.json();assert.equal(r.status,status,JSON.stringify(d).slice(0,160));return d;
}
async function main(){
 await require('node:events').once(server,'listening');
 const route='frutanovelas',script={metadata:{title:'Historia',aspect_ratio:'9:16'},scenes:[{scene:1,duration:'3s',media_prompt:'Dos frutas',motion_prompt:'Hablar',caption:'Había una vez'}]};
 const payload={action:'render',script,requestId:crypto.randomUUID(),clips:[null]};
 await req(route,payload,'9','1',403);
 await req(route,{...payload,brandId:'4'},'1','1',403);
 await req(route,{action:'validate',script:{...script,scenes:[]}},'1','1',400);
 console.log('access checks ok',await req(route,{action:'validate',script}));
 async function run(data,biz='1'){
  const r=await req(route,data,biz);
  assert.equal((await req(route,data,biz)).state,r.state);
  const path=route+'/'+data.requestId;
  await req(path,null,biz==='1'?'2':'1','1',404);
  await req(path,null,biz,'2',404);
  for(let i=0;i<90;i++){
   await new Promise(resolve=>setTimeout(resolve,1000));
   const d=await req(path,null,biz);
   if(d.state!=='processing')return d;
  }
  throw Error('timeout')
 }
 const c=require('./credits'),scope={tenantId:'1',brandId:'3',businessKey:'telegram:1'};
 const price=c.pricing({VSP_FRUTA_TEST_COST_CENTS:'100',VSP_FRUTA_TEST_MARKUP_PERCENT:'10'});
 assert.equal(price.cents,1100);
 let session;
 const stripe=async(path,body)=>{
  if(body)session={id:'cs_test_abc',livemode:false,metadata:{fruta_order:body.get('metadata[fruta_order]')},client_reference_id:body.get('client_reference_id'),currency:'mxn',amount_total:1100,mode:'payment',status:'open',payment_status:'unpaid',url:'https://checkout.stripe.com/test'};
  return session;
 };
 const wallet=(action='balance')=>c.purchase({pool,scope,price,stripe,action});
 assert.equal((await wallet('buy')).available,0);
 assert.equal(await c.reserve(pool,scope,crypto.randomUUID(),1),false);
 Object.assign(session,{status:'complete',payment_status:'paid',amount_total:10,payment_intent:'pi_demo'});
 await assert.rejects(wallet(),/PAYMENT_MISMATCH/);
 session.amount_total=1100;
 assert.equal((await wallet()).available,10);
 assert.equal((await wallet()).available,10);
 assert.equal(await c.reserve(pool,{...scope,businessKey:'telegram:2'},crypto.randomUUID(),1),false);
 const hold=crypto.randomUUID();
 assert.equal(await c.reserve(pool,scope,hold,46),true);
 assert.equal(await c.reserve(pool,scope,crypto.randomUUID(),1),false);
 assert.equal(await c.ledger(pool,scope,db=>c.settle(db,scope,hold,false)),true);
 assert.equal((await wallet()).available,10);
 process.env.VSP_FRUTA_TEST_CREDITS='true';
 payload.credits=1;
 await req(route,{...payload,credits:0},'1','1',409);
 console.log('Test payment, replay, amount mismatch, cross-business, hold and release passed');
 const first=await run(payload);console.log(first);assert.equal(first.state,'saved');
 const url='gallery/'+first.mediaId;
 await req(url,null,'2','1',404);await req(url,null,'1','2',404);
 assert.equal((await req('gallery')).items.length,1);
 assert.equal((await req('gallery',null,'2')).items.length,0);
 const fromClip={...payload,clips:[first.mediaId],requestId:crypto.randomUUID()};
 await req(route,fromClip,'2','1',402);
 assert.equal((await run({...fromClip,requestId:crypto.randomUUID(),clips:['8000000000000099']})).code,'CLIP_UNAVAILABLE');
 assert.equal((await wallet()).available,9);
 const second=await run({...fromClip,requestId:crypto.randomUUID()});console.log(second);assert.equal(second.state,'saved');
 assert.equal((await req('gallery')).items.length,2);
 assert.match((await req('gallery/'+second.mediaId)).item.url,/^data:video\/mp4;base64,/);
 assert.equal((await wallet()).available,8);
 await req(route,{...payload,omni:true},'1','1',503);
 process.env.VSP_FRUTA_TEST_CREDITS='false';
 process.env.VSP_FRUTA_LIVE_CREDITS='true';
 assert.equal((await wallet()).available,0);
 const mockLive=async(path,body)=>{
  if(body)session={...await stripe(path,body),id:'cs_live_mock',livemode:true};
  return session;
 };
 const realMode=action=>c.purchase({pool,scope,price,stripe:mockLive,action});
 assert.equal((await realMode('buy')).available,0);
 Object.assign(session,{status:'complete',payment_status:'paid',payment_intent:'pi_liveDemo',livemode:false});
 await assert.rejects(realMode('balance'),/PAYMENT_MISMATCH/);
 session.livemode=true;
 assert.equal((await realMode('balance')).available,10);
 assert.equal((await realMode('balance')).available,10);
 // Offline adapter fixture. Never consult a real provider, including when local secrets exist.
 const omni=require('./omni');
 let calls=0;
 omni.scene=async()=>{calls++;return {video:Buffer.from((await req(url)).item.url.split(',')[1],'base64')}};
 Object.assign(process.env,{VSP_FRUTA_OMNI_ENABLED:'true',GEMINI_API_KEY:'fixture',
  VSP_FRUTA_STRIPE_SECRET_KEY:'sk_'+'live_'+'x'.repeat(22),VSP_FRUTA_LIVE_COST_CENTS:'100',
  VSP_FRUTA_LIVE_MARGIN_BPS:'1000',VSP_FRUTA_LIVE_FEE_BPS:'0',VSP_FRUTA_LIVE_FIXED_FEE_CENTS:'0'});
 const ai={...payload,omni:true,requestId:crypto.randomUUID(),script:{...script,scenes:[{...script.scenes[0],duration:'3s'}]}};
 await req(route,ai,'2','1',402);
 assert.equal(calls,0);
 assert.equal((await run(ai)).state,'saved');
 assert.equal(calls,1);
 assert.equal((await realMode('balance')).available,9);
 console.log('Omni fixture to MP4, single debit, replay and isolation passed');
 console.log('PASS');
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});

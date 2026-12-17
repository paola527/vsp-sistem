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
 const route='frutanovelas',script={metadata:{title:'Historia',aspect_ratio:'9:16'},scenes:[{scene:1,duration:'1s',media_prompt:'Dos frutas',motion_prompt:'Hablar',caption:'Había una vez'}]};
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
 const first=await run(payload);console.log(first);assert.equal(first.state,'saved');
 const url='gallery/'+first.mediaId;
 await req(url,null,'2','1',404);await req(url,null,'1','2',404);
 assert.equal((await req('gallery')).items.length,1);
 assert.equal((await req('gallery',null,'2')).items.length,0);
 const fromClip={...payload,clips:[first.mediaId],requestId:crypto.randomUUID()};
 assert.equal((await run(fromClip,'2')).code,'CLIP_UNAVAILABLE');
 const second=await run({...fromClip,requestId:crypto.randomUUID()});console.log(second);assert.equal(second.state,'saved');
 assert.equal((await req('gallery')).items.length,2);
 assert.match((await req('gallery/'+second.mediaId)).item.url,/^data:video\/mp4;base64,/);
 console.log('PASS');
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});

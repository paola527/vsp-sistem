'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const credits=require('./fruta/credits');
const {renderFlyer}=require('./render-flyers');
test('CP16 reserves only the shortfall and reconciles after failure or lost response',async t=>{
 const sql=new PGlite();
 t.after(()=>sql.close());
 process.env.VSP_FRUTA_LIVE_CREDITS='true';
 delete process.env.VSP_FRUTA_TEST_CREDITS;
 const pool={connect:async()=>({release(){},async query(s,a){
  if(!a)return sql.exec(s);
  const r=await sql.query(s,a);
  return {...r,rowCount:r.affectedRows||r.rows.length};
 }})};
 const scope={tenantId:'101',brandId:'2',businessKey:'tiktok:fixture'};
 const held=new Map();
 let available=270;
 const bridge=async b=>{
  if(b.action==='hold'){
   assert.ok(available>=b.units);
   available-=b.units;held.set(b.token,b.units);
   return {token:b.token};
  }
  if(b.action==='resolve')for(const {ref,outcome} of b.results){
   if(outcome==='released')available+=held.get(ref)||0;
   held.delete(ref);
  }
  return {available,pending:[...held.keys()]};
 };
 const balance=()=>credits.combined(pool,scope,bridge);
 const reserve=(id,seconds=5,call=bridge)=>credits.reserve(pool,scope,id,seconds,call);
 const id=randomUUID();
 assert.equal(await reserve(id),true);
 assert.equal((await balance()).available,268);
 await assert.rejects(reserve(id),/HOLD_CONFLICT/);
 assert.equal(await credits.ledger(pool,scope,d=>credits.settle(d,scope,id,false)),true);
 let retries=0;
 await credits.finalize(pool,scope,id,async b=>{
  await bridge(b);if(++retries===1)throw Error('lost response');
 });
 assert.equal(retries,2);
 assert.equal(available,270);
 await credits.finalize(pool,scope,id,bridge);
 assert.equal((await balance()).available,270);
 const requestId=randomUUID();
 assert.equal(await reserve(requestId,9),true);
 const saved=await renderFlyer(pool,{...scope,operation:'cp16_save',requestId,name:'fixture',fruitDebit:true,url:'data:video/mp4;base64,dGVzdA=='});
 assert.equal(saved.status,200);
 assert.equal((await balance()).general,267);
 await assert.rejects(reserve(randomUUID(),5,async b=>{
  const r=await bridge(b);if(b.action==='hold')throw Error('lost');return r;
 }),/lost/);
 assert.equal((await balance()).general,267);
 await sql.exec("INSERT INTO vsp_fruta_live_credits(tenant_id,brand_id,business_key,id,delta,state,cents,intent,session_id) VALUES ('101','2','tiktok:fixture',gen_random_uuid(),1,'paid',10,'fixture','fixture')");
 assert.equal(await reserve(randomUUID()),true);
 assert.deepEqual(await balance(),{general:266,video:0,available:266});
 await sql.exec("UPDATE vsp_fruta_live_credits SET expires=now()-interval '1 minute' WHERE state='held'");
 assert.deepEqual(await balance(),{general:267,video:1,available:268});
 available=0;
 assert.equal(await reserve(randomUUID()),false);
 assert.equal((await balance()).available,1);
 assert.equal((await credits.combined(pool,{...scope,businessKey:'youtube:other'})).available,0);
});

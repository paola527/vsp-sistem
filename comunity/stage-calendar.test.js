'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {randomUUID}=require('node:crypto');
const {createStageCalendarRouter}=require('./stage-calendar');
const tenant={id:'7',name:'Own',brands:[{id:'b1',name:'Ommi'}]};
test('ESPN calendar: 401/403 membership, tenant isolation, validation and persistence',async()=>{
 const db=new Map();const sql=[];let server;
 const pool={query:async(q,args=[])=>{
   sql.push({q,args});
   if(/CREATE TABLE|ALTER TABLE/i.test(q))return {rows:[]};
   if(/INSERT INTO/i.test(q)){const [id,uuid,brandId,brand,title,network,scheduled,conversions,cost,income,request_hash]=args;const key=id+':'+uuid;if(db.has(key))return {rows:[]};db.set(key,{id:uuid,title,brandId,brand,network,scheduledAt:scheduled,conversions,cost,income,request_hash});return {rows:[{id:uuid}]};}
   if(/SELECT request_hash/i.test(q))return {rows:db.has(args[0]+':'+args[1])?[db.get(args[0]+':'+args[1])]:[]};
   if(/SELECT id::text/i.test(q))return {rows:[...db].filter(([key])=>key.startsWith(args[0]+':')).map(([,v])=>v)};
   throw Error('unexpected SQL');
 }};
 const app=express();app.use(express.json());app.use('/api/comunity/tenants/:tenantId/calendar',(req,res,next)=>{
  if(req.headers['x-identity']!=='yes')return res.status(401).json({ok:false});
  req.vspSession={source:'comunity',tenants:[tenant]};
  if(req.params.tenantId!=='7')return res.status(403).json({ok:false});
  next();
 },createStageCalendarRouter(pool));
 try{
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port+'/api/comunity/tenants/';
  const request=async(tenantId,method,body,authorized=true)=>{
    const headers={'content-type':'application/json'};if(authorized)headers['x-identity']='yes';
    const r=await fetch(base+tenantId+'/calendar',{method,headers,body:body?JSON.stringify(body):undefined});
    return {status:r.status,data:await r.json()};
  };
  assert.equal((await request('7','GET',null,false)).status,401);
  assert.equal((await request('9','GET')).status,403);
  const payload={requestId:randomUUID(),title:'Temporada',brandId:'b1',network:'Instagram',scheduledAt:'2027-01-01T14:30:00.000Z',conversions:2,cost:100,income:240};
  assert.equal((await request('7','POST',{...payload,brandId:'other'})).status,400);
  assert.equal((await request('7','POST',payload)).status,201);
  const retries=await Promise.all(Array.from({length:20},()=>request('7','POST',payload)));
  assert.ok(retries.every(r=>r.status===200&&r.data.id===payload.requestId&&r.data.replayed));
  assert.equal((await request('7','POST',{...payload,title:'Different'})).status,409);
  assert.equal((await request('7','POST',{...payload,requestId:null})).status,400);
  const list=await request('7','GET');
  assert.equal(list.status,200);assert.equal(list.data.rows.length,1);
  assert.equal(list.data.rows[0].title,'Temporada');
  assert.equal(list.data.rows[0].brand,'Ommi');
  assert.ok(sql.every(s=>s.args.length===0 || s.args[0]==='7'),'Every database operation is tenant-scoped');
 }finally{if(server)await new Promise(r=>server.close(r))}
});

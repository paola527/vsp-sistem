'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const express=require('express');
const {mount,allowed,route}=require('./admin-providers');
const real={source:'comunity',role:'super_admin',roleAuthority:'floot'};
test('Provider page denies absent, tenant, QA and unauthoritative sessions',async t=>{
 const app=express();
 const fixtures=[null,{...real,role:'owner'},{...real,source:'qa'},{...real,roleAuthority:null},real];
 mount({app,authenticate:(req,res,next)=>{
  req.vspSession=fixtures[Number(req.get('fixture'))];
  if(!req.vspSession)return res.sendStatus(401);
  next();
 },strictAdmin:(req,res,next)=>next()});
 const server=app.listen(0,'127.0.0.1');
 await require('node:events').once(server,'listening');t.after(()=>server.close());
 for(const [fixture,session] of fixtures.entries()){
  const response=await fetch('http://127.0.0.1:'+server.address().port+route,{headers:{fixture:String(fixture)}});
  assert.equal(response.status,fixture===4?200:fixture===0?401:403);
  const body=await response.text();
  if(!allowed(session)){assert.doesNotMatch(body,/google.com/);continue}
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const links=[...body.matchAll(/href="(https:[^"]+)" target="_blank" rel="noopener noreferrer"/g)].map(m=>m[1]);
  assert.equal(new Set(links).size,18);
  for(const link of links){const u=new URL(link);assert.equal(u.search+u.username+u.password+u.hash,'')}
  assert.ok(links.includes('https://aistudio.google.com/billing'));
  assert.ok(links.includes('https://one.google.com/ai/activity'));
 }
});
test('CP16 only shows provider management to a signed-in admin',async()=>{
 const {menu,panel}=await import('./cp16/views.mjs');
 for(const s of [{signed:false,providerAdmin:true},{signed:true},{signed:true,providerAdmin:false}])
  assert.equal(menu(s).includes(route),false);
 for(const screen of ['home','net']){
  assert.ok(panel({screen,accounts:[],signed:true,providerAdmin:true}).includes(route));
  assert.ok(!panel({screen,accounts:[],signed:true}).includes(route));
 }
 assert.equal(menu({signed:true,providerAdmin:true}).includes(route),true);
});

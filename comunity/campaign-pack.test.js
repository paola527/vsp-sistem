'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const mod=()=>import('./cp16/campaign-pack.mjs');
const accounts=['facebook','instagram','youtube','telegram','tiktok','whatsapp'].map((platform,i)=>({platform,accountId:String(i+1),validity:'identity_verified',businessKey:'k'}));
const pieces=Object.fromEntries(['feed','reel','horizontal','animated','card1','card2','card3','card4','card5'].map((k,i)=>[k,{id:String(12+i),url:'image',saved:true}]));
const c={record:{id:'1'},brandId:'b',pack:{pieces},plan:{facebook:'post',instagram:'etiqueta',title:'Título',youtube:'Título',telegram:'canal'},flyer:{type:'image',url:'img',id:'12'},clip:{type:'video',url:'movie',id:'13'}};
const ready=async(action,body)=>({mediaId:body.mediaId,dispatchEnabled:true,targets:[{target:body.targets[0],status:'ready'}]});
test('CP16 pack routes only verified compatible accounts, with exact captions and audience',async()=>{
 const {routes,imagesFor}=await mod(),images=imagesFor();
 assert.equal(images.length,11);assert.equal(images.filter(i=>i[0]==='Carrusel').length,5);
 const rows=routes([...accounts,accounts[0]],c,'no');
 assert.deepEqual(rows.filter(r=>r.body).map(r=>r.body.text),['post','post','','post','etiqueta','etiqueta','','etiqueta','Título','Título','canal','canal']);
 assert.equal(rows[8].body.mediaId,'13');
 assert.equal(rows[8].body.youtubeAudience,'no');
 assert.equal(rows[1].body.cards.length,5);
 assert.equal(routes(accounts,c)[8].body,undefined);
 assert.equal(routes([{...accounts[0],validity:'disconnected'}],c)[0].body,undefined);
 assert.equal(routes(accounts,{...c,pack:null})[0].body,undefined);
});
test('one confirmation, exact targets and Telegram proof, isolate uncertain and denied sends',async()=>{
 const {routes,batch}=await mod(),rows=routes(accounts,c,'yes').filter(r=>r.slot===(r.target.startsWith('youtube:')?'reel':'feed'));
 let confirmations=0;const calls=[];
 await batch(rows,async(action,b)=>{
  const t=b.targets[0];calls.push(action+t);
  if(action==='check')return {mediaId:b.mediaId,dispatchEnabled:true,targets:[{target:t,status:t==='instagram:2'?'blocked':'ready',destinationConfirmation:t==='telegram:4'?'proof':undefined}]};
  assert.equal(b.sendConsent,true);
  if(t==='facebook:1')throw Error();
  if(t==='telegram:4')assert.equal(b.confirmedDestinations[t],'proof');
  return {mediaId:b.mediaId,targets:[{target:t,status:'published',externalId:'1',replayed:t==='youtube:3'}]};
 },()=>true,list=>{confirmations++;assert.equal(list.length,3);return true},()=>{});
 assert.equal(confirmations,1);
 assert.deepEqual(calls.slice(4),['sendfacebook:1','sendyoutube:3','sendtelegram:4']);
 assert.match(rows[0].state,/Sin confirmar/);assert.match(rows[1].state,/Bloqueado/);
 assert.match(rows[2].state,/Ya publicado/);assert.match(rows[3].state,/Publicado/);
});
test('cancel, wrong response, revoked session and tenant switch prevent send',async()=>{
 const {routes,batch}=await mod();
 for(const mode of ['cancel','wrong','lost','switched']){
  let ok=true,sends=0;
  await batch(routes(accounts,c,'yes'),async(action,b)=>{
   if(action==='send')sends++;
   if(mode==='lost')ok=false;
   const r=await ready(action,b);if(mode==='wrong')r.mediaId='99';return r;
  },()=>ok,()=>{if(mode==='switched')ok=false;return mode!=='cancel'},()=>{});
  assert.equal(sends,0);
 }
});
test('extended briefs remain optional and strip unknown instructions',async()=>{
 const {planCampaign}=require('./campaign-planner');
 const fake=async(prompt,input,{fields})=>JSON.stringify({...Object.fromEntries(fields.map(k=>[k,'ok'])),publish:true});
 for(const multi of [true,false]){
  const {plan}=await planCampaign('idea',{env:{GEMINI_API_KEY:'test'},backup:fake,multi});
  assert.equal(plan.slide5,multi?'ok':undefined);
  assert.equal(plan.whatsapp,multi?'ok':undefined);assert.equal(plan.publish,undefined);
 }
});

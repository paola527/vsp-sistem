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

test('same brand only, explicit inclusion and exact account binding',async()=>{
 const {linked}=await mod(),{destination,requestId}=require('./campaign-exports');
 const active={key:'facebook:1',managed:true,brandId:'2',accounts:[accounts[0]]};
 const other={...active,key:'youtube:3',accounts:[accounts[2]]};
 const options=[active,other,{...other,key:'youtube:8',brandId:'9'},{...other,key:'youtube:9',managed:false}];
 assert.equal(linked({active,options}).length,2);
 const cp16={business:active,context:{options}};
 const body={campaignId:'b1573a09-464b-453d-b069-7674a19661a3',brandId:'2',privacy:'PUBLIC',destinationKey:other.key,targets:['youtube:3']};
 assert.equal(destination(cp16,body),null);
 assert.equal(destination(cp16,{...body,includeLinked:true}),other);
 for(const change of [{destinationKey:'youtube:8'},{destinationKey:'youtube:9'},{targets:['youtube:4']},{brandId:'9'},{privacy:'PRIVATE_MESSAGE'}])
  assert.equal(destination(cp16,{...body,includeLinked:true,...change}),null);
 const slot=(key,videoRequest,k)=>requestId(['1','2',key],{id:body.campaignId,flyerRequest:'sample',videoRequest,plan:{}},k);
 assert.equal(slot('A','v','feed'),slot('A','w','feed'));
 assert.notEqual(slot('A','v','reel'),slot('A','w','reel'));
 assert.notEqual(slot('A','v','feed'),slot('B','v','feed'));
 assert.notEqual(slot('A','v','card1'),slot('A','v','card2'));
});
test('pack blocks a partial carousel, includes all 8 slides when saved',async()=>{
 const {routes,imagesFor}=await mod();
 const state={...c,plan:{...c.plan,slides:8},pack:{pieces:{...pieces}}};
 assert.equal(imagesFor(8).length,14);
 assert.equal(routes(accounts,state,'no')[1].body,undefined);
 for(let i=6;i<=8;i++)state.pack.pieces['card'+i]={url:'img',saved:true,id:String(20+i)};
 assert.equal(routes(accounts,state,'no')[1].body.cards.length,8);
});
test('Meta complete publication protects order, byte upload and final proof',async()=>{
 const {publish}=require('./campaign-meta');
 const args={config:{version:'v27.0'},grant:{pageId:'1',pageToken:'fixture'},text:'Oferta',sleep:async()=>{}};
 const reply=body=>({ok:true,json:async()=>body});
 const scenarios=[false,true];
 for(const ig of scenarios){
  const grant=ig?{...args.grant,igId:'2'}:args.grant;
  const images=Array.from({length:5},(_,i)=>ig?'https://example.invalid/'+i+'.jpg':Buffer.from('image'+i));
  let children=0,posts=0;
  const result=await publish({...args,kind:'carousel',images,grant,request:async(url,init)=>{
   assert.equal(init.redirect,'error');
   if(url.includes('?fields=status_code'))return reply({id:url.split('/').pop().split('?')[0],status_code:'FINISHED'});
   if(init.body.get('is_carousel_item')==='true'||init.body.get('published')==='false')return reply({id:String(++children)});
   if(ig&&init.body.get('media_type')==='CAROUSEL'){
    assert.equal(init.body.get('children'),'1,2,3,4,5');return reply({id:'6'});
   }
   if(ig)assert.equal(init.body.get('creation_id'),'6');
   else assert.equal(JSON.parse(init.body.get('attached_media[4]')).media_fbid,'5');
   posts++;return reply({id:ig?'8':'1_8'});
  }});
  assert.equal(children,5);assert.equal(posts,1);assert.equal(result.status,'published');
  for(const kind of ['story','reel']){
   let bytes=0;
   const result=await publish({...args,kind,grant,movie:Buffer.from('test'),request:async(url,init)=>{
    if(url.startsWith('https://rupload.facebook.com/')){
     assert.equal(init.headers.file_size,'4');bytes++;return reply({success:true});
    }
    if(init.method==='GET')return reply({id:'9',status_code:'FINISHED',status:{publishing_phase:{status:'completed',publish_status:'published'}}});
    if(init.body.get('upload_phase')==='start')return reply({video_id:'9'});
    if(init.body.get('upload_phase')==='finish')return reply({success:true,post_id:'7'});
    return reply({id:'9'});
   }});
   assert.equal(bytes,1);assert.equal(result.status,'published');
  }
 }
 const bad=await publish({...args,kind:'reel',movie:Buffer.from('test'),request:async()=>reply({success:true})});
 assert.notEqual(bad.status,'published');
});

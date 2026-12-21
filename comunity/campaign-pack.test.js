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

test('sample waits for validation and never sends on approval, even with available video credits',async t=>{
 const {mountCampaign}=await import('./cp16/campaign.mjs');
 for(const key of ['document','fetch','confirm']){
  const old=Object.getOwnPropertyDescriptor(globalThis,key);
  t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
 }
 const box={isConnected:true,querySelector:()=>null};
 global.document={createElement:()=>box};
 const plan={title:'Clericots',visual:'tres copas',dialogue:'¡Vamos!',flyer:'Clericots',slides:5};
 let calls=0,save=0,renders=0,approve=false,canSave=false;
 global.fetch=async(url,opts)=>{
  assert.match(url,/creative\/campaign$/);
  const body=JSON.parse(opts.body);
  assert.equal(body.multi,true);
  assert.equal(body.slides,5);
  calls++;
  return Response.json({ok:true,plan,id:'123',goal:body.goal,flyerRequest:'flyer',videoRequest:'video',planner:'gemini',missing:['slide3','shortScript']});
 };
 global.confirm=()=>approve;
 const api={
  generate:async (idea,ratio,parent,photo)=>{assert.equal(ratio,'4:5');assert.equal(photo,'photo');return {id:parent?'8':'7',url:'image',type:'image'}},
  save:async item=>{assert.equal(item.id,'8');if(!canSave)return {saved:false};save++;return {saved:true}},
  fruitWallet:async()=>({omni:true,available:3,live:true,enabled:true}),
  fruit:async b=>{
   assert.equal(b.script.metadata.campaignStyle,true);
   if(b.action==='validate')return {summary:{seconds:9}};
   renders++;return {state:'saved',mediaId:'9'};
  },
  source:async id=>({item:{type:'video',url:'video',id}})
 };
 const active={key:'k',brandId:'b',name:'Demo'};
 const state={id:JSON.stringify(['t','k','b']),goal:'Oferta',photo:'photo',slides:5,open:true,api,engines:{kimi:'empty'}};
 const s={active,tenant:{id:'t'},campaign:state};
 mountCampaign({querySelector:()=>null,prepend(){}},s,{sameSession:()=>true});
 assert.match(box.innerHTML,/Kimi reporta saldo disponible en cero/);
 const click=op=>box.onclick({target:{closest:()=>({dataset:{c:op}})}});
 await click('sample');
 assert.match(box.innerHTML,/Planificación · Gemini/);
 assert.match(box.innerHTML,/Lámina 3, Guion de YouTube Shorts/);
 assert.equal(state.sample.id,'7');assert.equal(save,0);assert.equal(renders,0);
 await click('accept');assert.equal(save,0);assert.equal(renders,0);
 approve=true;state.art='Cambia la luz';
 await click('accept');assert.match(state.note,/Regenera/);assert.equal(renders,0);
 await click('revise');assert.equal(state.sample.id,'8');
 await click('accept');assert.match(state.note,/pausó/);assert.equal(save,0);assert.equal(renders,0);
 assert.equal(state.buildPack,undefined);
 canSave=true;
 await click('accept');
 assert.equal(calls,1);assert.equal(save,1);assert.equal(renders,1);
 assert.equal(state.buildPack,true);assert.equal(state.clip.id,'9');assert.equal(state.flyer.id,'8');
});
test('recover only saved exports from exact tenant, brand and business scope',async()=>{
 const {inventory,requestId}=require('./campaign-exports');
 const args=['1','2','facebook:1'];
 const record={id:'1',flyerRequest:'f',videoRequest:'v',plan:{slides:8}};
 const db={query:async(sql,params)=>{
  assert.deepEqual(params.slice(0,3),args);
  if(sql.includes('FROM vsp_cp16_campaigns'))return {rows:[record]};
  assert.ok(sql.includes('saved_at IS NOT NULL'));
  return {rows:[{id:'100',kind:'flyer',request_id:'f'},{id:'200',kind:'import',request_id:requestId(args,record,'card8')},
   {id:'300',kind:'import',request_id:requestId(['1','3','facebook:1'],record,'card4')}]};
 }};
 const result=await inventory(db,args,'1');
 assert.deepEqual(result.saved,{original:'100',card8:'200'});
});
test('quick selectors separate full-resolution formats, ads and text',async()=>{
 const {matchesFormat,imagesFor}=await mod();
 const slots=[...imagesFor(8).map(x=>x[2]),'reel','vertical','animated','wide','horizontal',undefined];
 const selected=index=>slots.filter(k=>matchesFormat(index,k));
 assert.deepEqual(selected(0),slots);
 assert.deepEqual(selected(1),['story','end','reel','vertical','animated']);
 assert.deepEqual(selected(2),['wide','horizontal']);
 assert.deepEqual(selected(3),['feed',...Array.from({length:8},(_,i)=>'card'+(i+1))]);
 assert.deepEqual(selected(4),['square']);
 assert.deepEqual(selected(5),['landscape','display']);
 assert.deepEqual(selected(6),[undefined]);
});

test('pack route verifies role, explicit approval and source before writing once to gallery',async()=>{
 const {mount}=require('./campaign-exports');
 const args=['1','2','facebook:11'];
 const id='a0000000-0000-4000-a000-000000000001';
 const saved={original:'8000000000000001'};
 let writeCount=0,route,asset;
 const app={post(path,...handlers){assert.ok(path.endsWith('/:id/pack'));route=handlers.pop()}};
 const creative=async(req,b)=>{
  assert.deepEqual([b.tenantId,b.brandId,b.businessKey],args);
  if(b.operation==='cp16_source'){assert.equal(b.mediaId,saved.feed);return {status:200,data:{ok:true,item:asset}}}
  assert.equal(b.operation,'cp16_save');assert.equal(b.requestId,'derived');
  writeCount++;saved.feed='8000000000000002';asset={id:saved.feed,url:b.url,type:'image'};
  return {status:200,data:{ok:true,item:asset}};
 };
 const store=async()=>({saved,keys:{feed:'derived',vertical:'movie'},row:{plan:{title:'Oferta',slides:5}}});
 mount({app,cp16:{route:'/cp16',guard:[]},creative,store,stageFail:(_,status,area,code)=>({status,code})});
 const request=(over={},role='owner')=>route({vspSession:{source:'comunity'},cp16:{tenantId:'1',tenant:{role},business:{key:args[2],brandId:'2'}},params:{id},
  body:{slot:'feed',brandId:'2',flyerId:saved.original,approved:true,...over}},{set(){return this},json:r=>r});
 assert.equal((await request({},'viewer')).status,403);
 assert.equal((await request({brandId:'3'})).status,403);
 assert.equal((await request({approved:false})).status,400);
 assert.equal((await request({flyerId:'9'})).status,409);
 assert.equal((await request({slot:'vertical'})).code,'SOURCE_REQUIRED');
 assert.equal((await request({image:'https://example.invalid'})).status,400);
 assert.equal(writeCount,0);
 const data=await require('sharp')({create:{width:1080,height:1350,channels:3,background:'#173e30'}}).jpeg().toBuffer();
 const image='data:image/jpeg;base64,'+data.toString('base64');
 assert.equal((await request({image})).item.url,image);
 const replay=await request({image});
 assert.equal(replay.replayed,true);
 assert.equal(replay.item.id,saved.feed);
 assert.equal(writeCount,1);
});

test('one validated sample prepares 20 pieces, resumes without writes and groups 12 eligible deliveries',async t=>{
 const {packPanel,batch,routes,linked}=await mod();
 const before=global.fetch;
 t.after(()=>{global.fetch=before});
 const videos=new Set(['vertical','wide','animated','reel','horizontal']);
 const saved={original:'8000000000000001',omni:'8000000000000002'},gallery=new Map();
 const active={key:'facebook:1',brandId:'2',managed:true,accounts:accounts.slice(0,2)};
 const options=accounts.slice(2).map(a=>({key:a.platform+':'+a.accountId,brandId:'2',managed:true,accounts:[a]}));
 const s={tenant:{id:'1'},active,options};
 const plan={slides:5,title:'Café',facebook:'Facebook',instagram:'Instagram',telegram:'Telegram',whatsapp:'WhatsApp',
  youtube:'YouTube',tiktok:'TikTok',shortScript:'Shorts'};
 const record={id:'00000000-0000-4000-8000-000000000001'};
 let writes=0,decodes=0,reads=0;
 global.fetch=async(url,opts)=>{
  assert.equal(url,'/api/comunity/tenants/1/cp16/creative/campaign/'+record.id+'/pack');
  assert.equal(opts.headers['x-cp-business'],active.key);
  const b=JSON.parse(opts.body);
  if(b.slot==='list')return Response.json({ok:true,saved});
  assert.equal(b.approved,true);assert.equal(b.flyerId,saved.original);
  assert.ok(!saved[b.slot]);
  const video=videos.has(b.slot);
  assert.equal(video,typeof b.image==='undefined');
  const id=String(8000000000000003n+BigInt(writes++));
  const item={id,url:video?'data:video/mp4;base64,AAAA':b.image,type:video?'video':'image'};
  saved[b.slot]=id;gallery.set(id,item);
  return Response.json({ok:true,item});
 };
 const source=async id=>{reads++;return {item:gallery.get(id)}};
 const build=async restored=>{
  const c={brandId:'2',plan,record,api:{source},flyer:{id:saved.original},image:'sample',restorePack:restored,buildPack:!restored};
  const root={isConnected:true,querySelector:()=>({}),querySelectorAll:()=>[]};
  const box={querySelector:sel=>sel==='[data-pack]'?root:null};
  const finished=new Promise(resolve=>{box.onpackready=resolve});
  packPanel(box,s,c,()=>true,()=> 'data:image/jpeg;base64,AAAA',{decode:async()=>{decodes++}});
  await finished;
  assert.equal(c.packing,false);
  assert.match(root.innerHTML,/20 de 20 creaciones listas/);
  assert.equal(writes,16);
  return c;
 };
 const first=await build(false);
 assert.equal(reads,0);assert.equal(decodes,1);
 const reopened=await build(true);
 assert.equal(reads,16);assert.equal(decodes,1);
 assert.deepEqual(first.pack.pieces,reopened.pack.pieces);
 const rows=routes(linked(s),reopened,'no');
 let confirmations=0;
 const sent=new Set();
 await batch(rows,async(action,b)=>{
  const key=b.targets[0]+'|'+b.slot;
  if(action==='check')return ready(action,b);
  assert.equal(confirmations,1);
  assert.equal(b.sendConsent,true);
  assert.equal(sent.has(key),false);sent.add(key);
  return {mediaId:b.mediaId,targets:[{target:b.targets[0],status:'published',externalId:'fixture'}]};
 },()=>true,eligible=>{
  confirmations++;
  assert.equal(new Set(eligible.map(x=>x.target)).size,4);
  assert.equal(eligible.length,12);
  return true;
 },()=>{});
 assert.equal(sent.size,12);assert.equal(confirmations,1);
 assert.equal(rows.filter(x=>!x.body&&x.reason).length,2);
});
test('review saves only business gallery ids, rejects stale and incompatible changes',async()=>{
 const {saveReview}=require('./campaign-exports');
 const scope=['tenant','brand','business'],id='campaign';
 let writes=0;
 const db={query:async(sql,args)=>{
  assert.deepEqual(args.slice(0,3),scope);
  if(sql.startsWith('SELECT')){
   assert.match(sql,/saved_at IS NOT NULL AND NOT replaced/);
   return {rows:args[3].filter(x=>x!=='90').map(id=>({id,video:id==='91'}))};
  }
  assert.match(sql,/review->>'rev'/);assert.equal(args[3],id);
  if(args[5]!==writes)return {rows:[]};
  writes++;return {rows:[{id}]};
 }};
 const apply=(ids,key='facebook.card1')=>saveReview(db,scope,id,0,{[key]:{ids,text:'Oferta'}});
 const cards=['1','2','3','4','5','6'];
 for(const invalid of [cards.slice(0,4),[...cards,'1'],[...cards,'90'],[...cards,'91']])assert.equal(await apply(invalid),null);
 assert.equal(await apply(['1'],'instagram.reel'),null);
 assert.equal(await apply(['1'],'unknown.feed'),null);
 assert.equal((await apply(cards)).rev,1);
 assert.equal(await apply(cards),null);assert.equal(writes,1);
});
test('review routes six saved images in order and isolates edits by network and format',async()=>{
 const {routes}=await mod();
 const ids=['16','17','18','19','20','30'];
 const changed={...c,pack:{pieces,assets:{30:{id:'30',url:'asset',saved:true}},review:{rev:3,changes:{
  'facebook.card1':{ids,text:'Carrete'},'instagram.card1':{ids,text:'IG'},'facebook.feed':{ids:['30'],text:'Nuevo'}
 }}}};
 const rows=routes(accounts,changed,'no');
 assert.equal(rows[0].body.text,'Nuevo');assert.equal(rows[0].body.mediaId,'30');
 assert.equal(rows[4].body.text,'etiqueta');assert.equal(rows[4].body.mediaId,'12');
 assert.equal(rows[1].body.reviewRev,3);assert.deepEqual(rows[1].body.cards,ids);
 assert.deepEqual(rows[5].body.cards,ids);assert.equal(rows[5].body.text,'IG');
 delete changed.pack.assets[30];
 assert.equal(routes(accounts,changed,'no')[1].body,undefined);
});
test('Mandar a redes rehearses selected routes with no network request',async t=>{
 const {groupPanel}=await mod();
 let calls=0;t.mock.method(global,'fetch',async()=>{calls++;throw Error('network')});
 const nodes={},root={isConnected:true,querySelector:x=>nodes[x]??={},querySelectorAll:()=>[]};
 const s={active:{name:'Prueba',key:'k',accounts},tenant:{id:'1'}};
 const state={...c,audience:'no',omit:new Set(['facebook:1|feed'])};
 groupPanel({querySelector:()=>root},s,state,()=>true);
 assert.match(root.innerHTML,/data-rehearse checked/);
 root.querySelector('[data-rehearse]').checked=true;
 await nodes['[data-group-send]'].onclick();
 assert.match(state.batchNote,/11 rutas · 0 envíos/);
 state.onlyReview='instagram.card1';
 groupPanel({querySelector:()=>root},s,state,()=>true);
 await nodes['[data-group-send]'].onclick();
 assert.match(state.batchNote,/1 ruta · 0 envíos/);assert.equal(calls,0);
});
test('review window opens on six slots, routes the saved order to both networks and returns to global review',async t=>{
 const {packPanel,routes}=await mod();
 const original=global.document;
 t.after(()=>{if(original)global.document=original;else delete global.document});
 const nodes={},dialog={isConnected:true,setAttribute(){},showModal(){this.open=true},close(){this.open=false},querySelectorAll:()=>[],querySelector:()=>null};
 global.document={createElement:name=>{assert.equal(name,'dialog');return dialog}};
 const root={isConnected:true,querySelector:sel=>nodes[sel]??={},querySelectorAll:()=>[],scrollIntoView(){}};
 const box={append:n=>assert.equal(n,dialog),querySelector:()=>root};
 const state={...c,plan:{...c.plan,slides:5},pack:{pieces,notes:{}},image:'sample'};
 let saves=0;
 t.mock.method(global,'fetch',async(url,opts)=>{
  const b=JSON.parse(opts.body);
  assert.equal(b.slot,'review');assert.equal(b.rev,0);
  assert.deepEqual(b.changes['facebook.card1'].ids,['16','17','18','19','20','12']);
  assert.equal(b.changes['instagram.card1'].text,'etiqueta');
  saves++;return {ok:true,json:async()=>({ok:true,review:{rev:1,changes:b.changes}})};
 });
 packPanel(box,{tenant:{id:'t'},active:{key:'k',brandId:'b',accounts}},state,()=>true,()=>{},null);
 nodes['[data-review]'].onclick();
 assert.match(dialog.innerHTML,/Publicidad Vintage Retro/);
 const click=(op,i)=>dialog.onclick({target:{closest:()=>({dataset:{op,i}})}});
 await click('save');assert.equal(saves,1);
 assert.equal(routes(accounts,state,'no')[5].body.cards.length,6);
 await click('tab',3);assert.match(dialog.innerHTML,/Foto vertical/);
 await click('all');assert.equal(dialog.open,false);assert.match(root.innerHTML,/Mandar a redes/);
});

test('saved original resumes missing formats, including a previously interrupted pack, with zero AI requests',async t=>{
 const {packPanel}=await mod();
 const saved={original:'10',feed:'11'},writes=[];
 const state={brandId:'2',record:{id:'demo'},plan:{...c.plan,slides:5},flyer:{id:'10'},image:'sample',restorePack:true,
  api:{source:async id=>({item:{id,type:'image',url:'data:image/jpeg;base64,AAAA'}})}};
 t.mock.method(global,'fetch',async(url,opts)=>{
  assert.match(url,/\/demo\/pack$/);
  const {slot,image}=JSON.parse(opts.body);
  if(slot==='list')return Response.json({ok:true,saved});
  writes.push(slot);
  return Response.json({ok:true,item:{id:String(12+writes.length),type:image?'image':'video',url:image||'data:video/mp4;base64,AAAA'}});
 });
 const root={isConnected:true,querySelector:()=>({}),querySelectorAll:()=>[]};
 const box={querySelector:q=>q==='[data-pack]'?root:null};
 const finish=new Promise(resolve=>box.onpackready=resolve);
 packPanel(box,{tenant:{id:'1'},active:{key:'k',brandId:'2'}},state,()=>true,()=> 'data:image/jpeg;base64,AAAA',{decode:async()=>{}});
 await finish;
 assert.equal(writes.length,13);assert.equal(new Set(writes).size,13);
 assert.equal(state.pack.pieces.feed.id,'11');
 assert.ok(!writes.includes('feed')&&!writes.includes('reel'));
 assert.ok(state.pack.pieces.story.saved&&state.pack.pieces.animated.saved);
 assert.equal(state.restorePack,false);
});
test('direct campaign builds images while Omni is pending and finishes both video layouts with one consent',async t=>{
 const {mountCampaign}=await import('./cp16/campaign.mjs');
 for(const key of ['document','fetch','confirm','Image']){
  const old=Object.getOwnPropertyDescriptor(globalThis,key);
  t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
 }
 const plan={title:'Producto',visual:'Hamburguesa con papas',dialogue:'¡Hoy!',flyer:'Hamburguesa',slides:5,
  facebook:'FB',instagram:'IG',tiktok:'Guion',whatsapp:'WA',shortScript:'Short',slide2:'Dos',slide3:'Tres',slide4:'Cuatro',slide5:'Fin'};
 const root={isConnected:true,querySelector:()=>({}),querySelectorAll:()=>[]};
 const box={isConnected:true,querySelector:q=>q==='[data-pack]'?root:q==='[data-network]'?{}:null,querySelectorAll:()=>[]};
 const g=new Proxy({measureText:()=>({width:40})},{get:(obj,k)=>obj[k]||(()=>{})});
 global.document={createElement:n=>n==='canvas'?{getContext:()=>g,toDataURL:()=> 'data:image/jpeg;base64,AAAA'}:box};
 global.Image=class{naturalWidth=1080;naturalHeight=1350;async decode(){}};
 let approvals=0,videos=0,firstImage;
 const started=new Promise(resolve=>firstImage=resolve);
 global.confirm=()=>{approvals++;return true};
 const saved={original:'10'},writes=[];
 global.fetch=async(url,opts)=>{
  if(url.endsWith('/campaign'))return Response.json({ok:true,plan,id:'demo',goal:'Oferta',flyerRequest:'f',videoRequest:'v',planner:'gemini',missing:[]});
  assert.ok(url.endsWith('/demo/pack'));
  const {slot,image}=JSON.parse(opts.body);
  if(slot==='list')return Response.json({ok:true,saved});
  writes.push(slot);
  if(image)firstImage();
  const id=saved[slot]=String(writes.length+20);
  return Response.json({ok:true,item:{id,url:image||'data:video/mp4;base64,AAAA',type:image?'image':'video'}});
 };
 const api={generate:async()=>({id:'10',url:'image',type:'image'}),save:async()=>({saved:true}),
  fruitWallet:async()=>({enabled:true,live:true,available:3}),fruit:async b=>{
   if(b.action==='validate')return {summary:{seconds:9}};
   videos++;await started;saved.omni='12';return {state:'saved',mediaId:'12'};
  },source:async id=>({item:{id,type:'video',url:'movie'}})};
 const state={id:JSON.stringify(['t','k','b']),goal:'Oferta',slides:5,open:true,api,auto:true};
 const s={active:{key:'k',brandId:'b',accounts:[]},tenant:{id:'t'},campaign:state};
 mountCampaign({querySelector:()=>null,prepend(){}},s,{sameSession:()=>true});
 await box.onclick({target:{closest:()=>({dataset:{c:'plan'}})}});
 for(let i=0;i<30&&state.packing;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(approvals,1);assert.equal(videos,1);
 assert.equal(writes.length,16);assert.equal(new Set(writes).size,16);
 assert.match(root.innerHTML,/20 de 20/);
 assert.ok(state.pack.pieces.reel&&state.pack.pieces.horizontal);
});

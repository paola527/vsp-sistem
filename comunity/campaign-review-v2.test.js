'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const mod=()=>import('./cp16/campaign-pack.mjs');
const accounts=['facebook','instagram','youtube','telegram','tiktok','whatsapp','ads']
 .map((platform,i)=>({platform,accountId:String(i+1),validity:'identity_verified',businessKey:'k'}));
const s={active:{key:'k',brandId:'b',name:'Empresa',accounts},tenant:{id:'t'}};
function fixture(){
 const pieces={};
 for(const [i,key] of ['card1','card2','card3','card4','card5','card6','feed','story','story2','end','square',
  'animated','reel','vertical','wide','horizontal'].entries()){
  pieces[key]={type:i>10?'video':'image',id:String(10+i),url:'fixture'+i,saved:true};
 }
 return {v2:true,record:{id:'campaign'},brandId:'b',plan:{slides:5,facebook:'FB',instagram:'IG',youtube:'YT',telegram:'TG'},
  pack:{pieces,notes:{},review:{rev:0,changes:{}}},image:'sample',flyer:{id:'1'}};
}
test('AC05/12 V2 reorders six actual originals, saves then validates, and regenerates by original style index',async t=>{
 const {packPanel,routes}=await mod(),state=fixture(),nodes={};
 const before=global.document;
 t.after(()=>{if(before)global.document=before;else delete global.document});
 const dialog={isConnected:true,setAttribute(){},showModal(){this.open=true},close(){this.open=false},querySelectorAll:()=>[],querySelector:()=>null};
 global.document={createElement:name=>{assert.equal(name,'dialog');return dialog}};
 const root={isConnected:true,querySelector:sel=>nodes[sel]??={},querySelectorAll:()=>[],scrollIntoView(){}};
 const box={append:n=>assert.equal(n,dialog),querySelector:()=>root};
 let rev=0,style;
 state.regenerateStyle=i=>{style=i};
 t.mock.method(global,'fetch',async(url,opts)=>{
  const b=JSON.parse(opts.body);
  assert.equal(b.slot,'review');assert.equal(b.rev,rev);
  return Response.json({ok:true,review:{rev:++rev,changes:b.changes}});
 });
 packPanel(box,s,state,()=>true,()=>{},null);
 nodes['[data-review]'].onclick();
 const click=(op,i)=>dialog.onclick({target:{closest:()=>({dataset:{op,i}})}});
 assert.match(dialog.innerHTML,/Regenerar estilo/);
 await click('later',0);
 await click('save');
 const rows=()=>routes(accounts,state,'no').filter(x=>x.slot==='card1');
 assert.ok(rows().every(r=>!r.body&&r.reason.includes('validar')));
 await click('validate');
 assert.equal(rev,2);
 for(const row of rows())assert.deepEqual(row.body.cards,['11','10','12','13','14','15']);
 await click('regenerate',0);assert.equal(style,1);
});
test('AC13 V2 hard-locks simulation, previews approved material, denies unverified accounts and manual destinations',async t=>{
 const {routes,batch,groupPanel}=await mod(),state=fixture();
 state.pack.review.changes={
  'facebook.feed':{ids:['16'],text:'Oferta',validated:true},
  'instagram.story2':{ids:['18'],text:'',validated:true},
  'youtube.wide':{ids:['24'],text:'Oferta',validated:true},
  'telegram.reel':{ids:['22'],text:'Oferta',validated:false}
 };
 const rows=routes(accounts,state,'no');
 assert.deepEqual(rows.filter(r=>r.body).map(r=>r.slot),['feed','story2','wide']);
 assert.equal(routes(accounts,state).find(r=>r.slot==='wide').reason,'Selecciona el público');
 assert.match(routes([{...accounts[0],validity:'invalid'}],state)[0].reason,/verificar/);
 assert.ok(rows.slice(-3).every(r=>!r.body&&r.reason));
 let network=0,confirmations=0;
 await batch(rows,()=>network++,()=>true,()=>confirmations++,()=>{});
 assert.equal(network,0);assert.equal(confirmations,0);
 t.mock.method(global,'fetch',async()=>{network++;throw Error('network')});
 const original=global.confirm;
 t.after(()=>{if(original)global.confirm=original;else delete global.confirm});
 global.confirm=msg=>{confirmations++;assert.match(msg,/Simular/);return true};
 const nodes={},root={isConnected:true,querySelector:x=>nodes[x]??={},querySelectorAll:()=>[]};
 state.audience='no';
 groupPanel({querySelector:()=>root},s,state,()=>true);
 assert.match(root.innerHTML,/data-rehearse checked disabled/);
 root.querySelector('[data-rehearse]').checked=false;
 await nodes['[data-group-send]'].onclick();
 assert.match(state.batchNote,/3 rutas · 0 envíos/);
 assert.equal(confirmations,1);assert.equal(network,0);
});
test('AC11 exact count requires six different cards, both ad and film sizes, no inflated adaptations',async()=>{
 const {progress20}=await mod();
 const {pack:{pieces},plan}=fixture();
 Object.assign(plan,{whatsapp:'WhatsApp',tiktok:'30s',shortScript:'60s'});
 Object.assign(pieces,{display:{saved:true},landscape:{saved:true}});
 assert.equal(progress20(plan,pieces),20);
 assert.equal(progress20({...plan,slides:8},{...pieces,card7:pieces.card1,card8:pieces.card2}),20);
 for(const k of ['horizontal','reel','landscape','display','story2','animated','vertical','wide'])
  assert.equal(progress20(plan,{...pieces,[k]:undefined}),19,k);
 assert.ok(progress20(plan,{...pieces,card6:pieces.card1})<20);
 assert.equal(progress20(plan,{...pieces,card6:undefined}),18);
});
test('RC05–08 explains per-piece blockers and waits, preserving reviews on a single authorized attempt',async t=>{
 const {packPanel,pieceReason}=await mod(),state=fixture(),nodes={},calls=[];
 state.smart=true;state.draw=()=>{};
 const job=state.pack.job={state:'uncertain',rev:7,completed:{card1:'10',card2:'11'},
  issues:{card3:{code:'STYLE_DUPLICATE',match:'original',score:96},card4:{code:'APPROVAL_REQUIRED'}},
  waiting:{wide:['card3','card6']}};
 const review=state.pack.review;
 review.changes['instagram.feed']={validated:true,text:'Válido',ids:['16']};
 delete state.pack.pieces.card3;delete state.pack.pieces.card4;delete state.pack.pieces.wide;
 const action={dataset:{style:'card3'}};
 const root={isConnected:true,querySelector:k=>nodes[k]??={},querySelectorAll:k=>k==='[data-style]'?[action]:[]};
 const box={querySelector:k=>k==='[data-pack]'?root:null};
 const before=global.confirm;
 t.after(()=>{if(before)global.confirm=before;else delete global.confirm});
 let consent=false;
 global.confirm=msg=>{assert.match(msg,/Elegante y minimalista.*hasta 1 flyer/);return consent};
 t.mock.method(global,'fetch',async(url,opts)=>{
  calls.push(JSON.parse(opts.body));
  return Response.json({ok:true,job:{...job,state:'queued',rev:8}});
 });
 packPanel(box,s,state,()=>true,()=>{},null);
 assert.match(root.innerHTML,/Diseño repetido con la muestra \(96%/);
 assert.match(root.innerHTML,/Pendiente de tu autorización/);
 assert.match(root.innerHTML,/En espera de Elegante y minimalista, Publicidad Vintage Retro/);
 assert.match(pieceReason({...job,issues:{card6:{code:'IMAGE_PROVIDER_HTTP_402'}}},'card6'),/402.*facturación/);
 assert.match(pieceReason({...job,issues:{card3:{code:'STYLE_DUPLICATE',match:'card1'}}},'card3'),/Publicitario moderno/);
 await action.onclick();assert.equal(calls.length,0);
 consent=true;await Promise.all([action.onclick(),action.onclick()]);await action.onclick();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0],{slot:'produce',brandId:'b',approved:true,flyerId:'1',replace:'card3',rev:7,budgetVersion:'pack20-1',maxFlyers:1});
 assert.equal(state.pack.review,review);
 assert.equal(state.pack.pieces.card2.id,'11');
 assert.equal(state.pack.pieces.horizontal.id,'25');
 assert.doesNotMatch(root.innerHTML,/data-style="card1"/);
});

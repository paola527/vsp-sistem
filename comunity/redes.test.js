'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const account=(platform,accountId)=>({platform,accountId,name:platform,validity:'identity_verified'});
const base=()=>({tenant:{id:'1'},active:{brandId:'2',key:'k',name:'Negocio'},item:{id:'9',type:'image',url:'data:image/png;base64,AA=='},
 accounts:[account('facebook','11'),account('instagram','22'),account('whatsapp','33')]});

test('solo se ofrecen redes con cuenta verificada y nada publicado se repite',async()=>{
 const r=await import('./cp16/redes.mjs');
 const s=base(),st=r.state(s);
 assert.equal(r.unavailable(s,st,'telegram'),'Sin cuenta conectada');
 st.sel={facebook:true,instagram:true,telegram:true};
 assert.deepEqual(r.chosen(s,st),['facebook','instagram']);
 st.status.facebook={status:'published'};st.status.instagram={status:'uncertain'};
 assert.deepEqual(r.chosen(s,st),[]);
 assert.match(r.statusOf({status:'saved'}).text,/no se envía sola/);
 assert.doesNotMatch(r.redes(s),/YouTube|TikTok/);
});

test('publicar verifica, pregunta y solo envía las redes listas; WhatsApp va aparte',async()=>{
 const r=await import('./cp16/redes.mjs');
 const s=base(),st=r.state(s);st.recipient='5219990000000';st.text='Hola';
 const calls=[],asked=[];
 const api=async(kind,suffix,body)=>{
  calls.push([suffix,body.targets,body.privacy,body.text]);
  if(suffix==='/check')return {targets:body.targets.map(target=>target.startsWith('instagram')?{target,status:'blocked',code:'INSTAGRAM_POSTING_DISABLED'}:{target,status:'ready'})};
  return {targets:body.targets.map(target=>({target,status:target.startsWith('whatsapp')?'submitted':'published'}))};
 };
 await r.publish({s,st,list:['facebook','instagram','whatsapp'],api,ask:q=>(asked.push(q),true),draw(){}});
 assert.deepEqual(calls.filter(c=>c[0]==='/send').map(c=>c[1]),[['facebook:11'],['whatsapp:33']]);
 assert.equal(calls.at(-1)[2],'PRIVATE_MESSAGE');assert.equal(calls.at(-1)[3],'');
 assert.equal(asked.length,2);
 assert.equal(st.status.facebook.status,'published');assert.equal(st.status.instagram.status,'blocked');assert.equal(st.sel.instagram,true);
});

test('si se cancela la confirmación no se envía; un envío sin respuesta queda sin confirmar',async()=>{
 const r=await import('./cp16/redes.mjs');
 const s=base(),st=r.state(s);
 let sends=0;
 const check={targets:[{target:'facebook:11',status:'ready'}]};
 await r.publish({s,st,list:['facebook'],api:async(k,x)=>{if(x==='/send')sends++;return check},ask:()=>false,draw(){}});
 assert.equal(sends,0);assert.equal(st.status.facebook,undefined);assert.equal(st.sel.facebook,true);
 await r.publish({s,st,list:['facebook'],api:async(k,x)=>{if(x==='/send')throw Error('red');return check},ask:()=>true,draw(){}});
 assert.equal(st.status.facebook.status,'uncertain');assert.deepEqual(r.chosen(s,st),[]);
});

test('el calendario guarda sin WhatsApp y dice que no se envía solo',async()=>{
 const r=await import('./cp16/redes.mjs');
 const s=base(),st=r.state(s);st.date='2099-01-02';st.time='18:30';
 let saved;
 await r.schedule({s,st,list:['facebook','whatsapp'],api:async(k,x,body)=>(saved=body,{saved:true}),draw(){},uuid:()=>'u'});
 assert.deepEqual(saved.targets,['facebook:11']);assert.equal(saved.localTime,'2099-01-02T18:30');
 assert.equal(st.status.facebook.status,'saved');assert.equal(st.status.whatsapp,undefined);
});

test('el título de cada sección se dibuja sin romper la pantalla de redes', async()=>{
  const {readFileSync}=await import('node:fs');
  const {tabs}=await import('./cp16/views.mjs');
  const source=readFileSync(__dirname+'/cp16/main.mjs','utf8');
  const expression=source.match(/<div id="work" class="stack">\$\{(.+?)\}\$\{view\(s\)\}/)?.[1];
  assert.ok(expression,'no se encontró la expresión del título');
  const title=new Function('screen','tabs','return '+expression);
  assert.equal(title('redes',tabs),'<h2>Elige tus redes</h2>');
  assert.equal(title('gallery',tabs),'<h2>Galería</h2>');
  assert.equal(title('net',tabs),'<h2>Redes</h2>');
  assert.equal(title('home',tabs),'');
});

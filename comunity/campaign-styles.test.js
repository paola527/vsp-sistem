'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const sharp=require('sharp');
const {stylePrompts,visuallySimilar,generateStyle}=require('./campaign-styles');
const plan={title:'Negocio de prueba',flyer:'Promoción con papas a $150'};
const url=b=>'data:image/png;base64,'+b.toString('base64');
async function scene(n=0){
 const shapes=Array.from({length:17},(_,i)=>{
  const x=20+(i*57+(i+53)*n*23)%281,y=22+(i*31+(i+13)*n*27)%350;
  return '<circle cx="'+x+'" cy="'+y+'" r="'+(10+(i*7+n*9)%44)+'" fill="hsl('+((i*47+n*29)%360)+',80%,'+(20+i*4)+'%)"/>';
 });
 return sharp(Buffer.from('<svg width="320" height="400"><rect width="320" height="400" fill="white"/>'+shapes.join('')+'</svg>')).png().toBuffer();
}
test('six distinct directions use the approved studio preset envelope and retain the offer',async()=>{
 const {flyerPresets,splitStyledIdea}=await import('./cp16/design.mjs');
 const prompts=await stylePrompts(plan);
 assert.equal(prompts.length,6);
 assert.deepEqual(prompts.map(x=>splitStyledIdea(x.idea).visualStyle),flyerPresets);
 assert.equal(new Set(prompts.map(x=>splitStyledIdea(x.idea).idea)).size,6);
 assert.ok(prompts.every(x=>x.idea.includes('$150')&&x.idea.length<=2000));
});
test('duplicate gate catches recompression, a different header and inset reuse on a new background',async()=>{
 const art=await scene(),original=url(art);
 const inset=await sharp(art).resize(160,200).toBuffer();
 const frame=await sharp({create:{width:320,height:400,channels:3,background:'#193556'}})
  .composite([{input:inset,left:80,top:140}]).png().toBuffer();
 const header=await sharp(art).composite([{input:{create:{width:320,height:77,channels:3,background:'#111'}},top:0,left:0}]).png().toBuffer();
 const jpg=await sharp(art).resize(800,1000).jpeg({quality:76}).toBuffer();
 assert.equal(await visuallySimilar(original,'data:image/jpeg;base64,'+jpg.toString('base64')),true);
 assert.equal(await visuallySimilar(original,url(header)),true);
 assert.equal(await visuallySimilar(original,url(frame)),true);
 assert.equal(await visuallySimilar(original,url(await scene(1))),false);
});
test('consent, scoped save, duplicate rejection before debit, exact persisted JPG and replay',async()=>{
 const original=url(await scene()),art=await scene(1),saved=new Map(),calls=[];
 const scope={tenantId:'1',brandId:'2',businessKey:'demo'};
 const store=async b=>{
  for(const k of Object.keys(scope))assert.equal(b[k],scope[k]);
  calls.push(b.operation);
  let data;
  if(b.operation==='flyer_lookup')data=saved.get(b.requestId)||{found:false,quota:{remaining:1},leaseId:'demo'};
  if(b.operation==='flyer_release')data={released:true};
  if(b.operation==='flyer_commit'){
   data={id:String(saved.size+1),imageUrl:b.imageUrl,found:true};
   saved.set(b.requestId,data);
  }
  if(b.operation==='flyer_approve')data={approved:true};
  if(b.operation==='flyer_save'){
   data={saved:true};[...saved.values()].find(x=>x.id===b.creationId).saved=true;
  }
  assert.ok(data);
  return {status:200,data:{ok:true,...data}};
 };
 let generated=0;
 const sent=[];
 const geminiRouter={generateFlyerImage:async b=>{
  sent.push(b.idea);generated++;assert.ok(b.photo&&b.mode==='style_transform'&&b.aspectRatio==='4:5');
  return {mimeType:'image/png',base64:art.toString('base64')};
 }};
 const p={original,store,scope,geminiRouter,requestId:'test-a',plan,index:0,previous:[]};
 await assert.rejects(generateStyle(p),/STYLE_APPROVAL_REQUIRED/);
 assert.equal(calls.length,0);
 p.approved=true;
 const first=await generateStyle(p);
 assert.equal(first.url,saved.get(p.requestId).imageUrl);
 const m=await sharp(Buffer.from(first.url.split(',')[1],'base64')).metadata();
 assert.deepEqual([m.format,m.width,m.height],['jpeg',1080,1350]);
 assert.deepEqual(await generateStyle(p),first);assert.equal(generated,1);
 const duplicate=key=>e=>e.code==='STYLE_DUPLICATE'&&e.match===key&&Number.isInteger(e.score)&&e.score>0&&e.score<=100;
 await assert.rejects(generateStyle({...p,requestId:'test-b',index:1,previous:[first.url],previousKeys:['card5'],attemptVariant:1}),duplicate('card5'));
 await assert.rejects(generateStyle({...p,requestId:'test-c',original:first.url}),duplicate('original'));
 assert.equal(sent[1],(await stylePrompts(plan,1))[1].idea);
 assert.equal(saved.size,1);
 assert.equal(calls.filter(x=>x==='flyer_release').length,2);
 assert.equal(calls.filter(x=>x==='flyer_save').length,1);
 assert.equal(calls.filter(x=>x==='flyer_approve').length,1);
 let thumbnail;
 await assert.rejects(generateStyle({...p,requestId:'test-402',attemptVariant:2,
  geminiRouter:{generateFlyerImage:async b=>{thumbnail=b.photo;throw Error('IMAGE_PROVIDER_HTTP_402')}}}),/IMAGE_PROVIDER_HTTP_402/);
 assert.equal((await sharp(Buffer.from(thumbnail.split(',')[1],'base64')).metadata()).width,256);
 assert.equal(calls.at(-1),'flyer_release');
 assert.equal(saved.size,1);
});
test('same gradient and palette with different product outlines are distinct',async()=>{
 async function artwork(shape){
  return url(await sharp(Buffer.from('<svg width="320" height="400"><defs><linearGradient id="a"><stop stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient></defs><rect width="320" height="400" fill="url(#a)"/>'+shape+'</svg>')).png().toBuffer());
 }
 const a=await artwork('<circle cx="110" cy="175" r="40" fill="#666"/>');
 const b=await artwork('<rect x="170" y="200" width="80" height="60" fill="#999"/>');
 assert.equal(await visuallySimilar(a,b),false);
});
test('retry changes art direction within preset without changing the offer',async()=>{
 const attempts=await Promise.all([0,1,2].map(n=>stylePrompts(plan,n)));
 for(let i=0;i<6;i++){
  assert.equal(new Set(attempts.map(a=>a[i].idea)).size,3);
  assert.ok(attempts.every(a=>a[i].name===attempts[0][i].name&&a[i].idea.includes('$150')));
 }
});

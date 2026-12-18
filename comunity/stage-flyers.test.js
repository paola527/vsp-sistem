'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createStageApp}=require('../vsp-stage-entrypoint');
const imageUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
test('Flyer HTTP: authenticated scope, bounded Kimi classification before Gemini, previous image, quota, refusal and retry without automatic fallback',async t=>{
 const original=global.fetch;
 const keys=['VSP_KIMI_CLASSIFIER','MOONSHOT_API_KEY','VSP_KIMI_CREATIVE','GEMINI_API_KEY','VSP_SOCIAL_BRIDGE_SECRET'];
 const old=keys.map(k=>process.env[k]);
 keys.forEach(k=>process.env[k]='test-fixture-not-a-key-0123456789abcdef');
 process.env.VSP_KIMI_CREATIVE='true';
 process.env.VSP_KIMI_CLASSIFIER='true';
 const steps=[];let mode='',body,input;
 const sharp=require('sharp');
 const canvas=await sharp({create:{width:600,height:600,channels:3,background:'#98b2dd'}}).png().toBuffer();
 const red=await sharp({create:{width:120,height:60,channels:4,background:'#e91b23'}}).png().toBuffer();
 const logo='data:image/png;base64,'+red.toString('base64');
 const app=createStageApp();
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>{server.close();global.fetch=original;keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i])});
 await new Promise(r=>server.once('listening',r));
 const quota={plan:'V1',remaining:2,limit:2};
 global.fetch=async(url,init)=>{
  if(url==='https://api.moonshot.ai/v1/chat/completions'){
   steps.push('kimi');
   const brief=JSON.parse(init.body).messages.at(-1).content;
   const category=brief.includes('amigos')?'escena':brief.includes('pizza')?'platillo':'indeterminado';
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({category})}}]});
  }
  if(url.startsWith('https://generativelanguage.googleapis.com/')){
   steps.push('gemini');body=JSON.parse(init.body);
   if(mode==='failed')return Response.json({},{status:429});
   return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:mode==='brand'?canvas.toString('base64'):imageUrl.split(',')[1]}}]}}]});
  }
  assert.match(url,/\.sandbox\.floot\.app\/_api\/comunity\/stage-auth$/);
  const b=JSON.parse(init.body);
  if(b.operation==='overview')return Response.json({ok:true,tenants:[{id:'1',role:'owner',brands:[{id:'10'}]}]});
  throw Error('Unexpected remote creative operation');
 };
 app.locals.renderFlyer=async b=>{
  assert.equal(b.session,undefined);
  const response=await fixture(b);
  return {status:response.status,data:await response.json()};
 };
 function fixture(b){
  steps.push(b.operation);input=b;
  if(b.operation==='flyer_lookup'){
   if(mode==='brand')return Response.json({ok:true,found:false,quota,brandName:'Tienda',kit:{style:'Cálido',color:'#176563',logo}});
   if(mode==='blocked')return Response.json({ok:false,code:'SUBSCRIPTION_UNCONFIRMED'},{status:409});
   if(mode==='replay')return Response.json({ok:true,found:true,id:'8',imageUrl,quota,revisions:1});
   return Response.json({ok:true,found:false,sourceImage:imageUrl,quota,credits:0});
  }
  if(b.operation==='flyer_commit')return Response.json({ok:true,id:'8',quota,revisions:1,credits:0});
  return Response.json({ok:true,quota,drafts:[]});
 };
 const root='http://127.0.0.1:'+server.address().port+'/api/comunity/tenants/';
 const post={brandId:'10',idea:'Oferta',requestId:randomUUID(),aspectRatio:'4:5',parentId:'7',businessKey:'facebook:9',quota:{remaining:100}};
 const request=(payload,tenant='1',suffix='',auth=true)=>original(root+tenant+'/creative/flyer'+suffix,{
  method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
  headers:{'content-type':'application/json',...(auth?{cookie:'vsp_stage_session=comunity.floot_built_app_session=fixture.jwt.sig'}:{})}});
 assert.equal((await request(post,'1','',false)).status,401);
 assert.equal((await request(post,'2')).status,403);
 assert.equal((await request({...post,brandId:'99'})).status,403);
 assert.equal((await request(null,'1','/drafts?brandId=10')).status,200);
 assert.equal(input.operation,'flyer_drafts');
 steps.length=0;
 const result=await (await request(post)).json();
 assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_commit']);
 assert.equal(input.businessKey,undefined);assert.equal(input.quota,undefined);assert.equal(input.parentId,'7');
 assert.equal(result.imageUrl,imageUrl);assert.equal(result.optimizer,'kimi');assert.equal(result.revisions,1);assert.equal(result.quota.remaining,2);
 assert.doesNotMatch(body.contents[0].parts[1].text,/Usa luz de tarde/);
 assert.equal(body.contents[0].parts[0].inlineData.data,imageUrl.split(',')[1]);
 assert.equal(body.generationConfig.imageConfig.aspectRatio,'4:5');
 steps.length=0;
 assert.equal((await request({...post,requestId:randomUUID(),regenerate:true})).status,200);
 assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_commit']);
 assert.equal(input.parentId,'7');
 assert.equal(body.contents[0].parts.length,1);
 assert.match(body.contents[0].parts[0].text,/Desarrolla creativamente/);
 steps.length=0;
 assert.equal((await request({...post,photo:'https://invalid.example/picture.png'})).status,400);
 assert.deepEqual(steps,[]);
 const style={brandId:'10',color:'#123456',style:'Cálido',logo,tenantId:'22',businessKey:'facebook:88'};
 assert.equal((await request(style,'1','/style')).status,200);
 assert.equal(input.operation,'flyer_drafts');assert.equal(input.saveIdentity,true);assert.equal(input.tenantId,'1');assert.equal(input.businessKey,undefined);
 assert.match(input.logo,/^data:image\/webp;base64,/);
 assert.equal((await request({...style,logo:'data:image/png;base64,AAAA'},'1','/style')).status,400);
 assert.equal((await request({...style,brandId:'99'},'1','/style')).status,403);
 steps.length=0;mode='brand';
 const created=await (await request({...post,parentId:undefined,photo:logo})).json();
 assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_commit']);
 assert.equal(input.photo,undefined);assert.match(input.photoHash,/^[a-f0-9]{64}$/);
 assert.equal(body.contents[0].parts[0].inlineData.mimeType,'image/jpeg');
 assert.doesNotMatch(body.contents[0].parts.at(-1).text,/#176563|Cálido|Preferencias de marca/);
 assert.doesNotMatch(body.contents[0].parts.at(-1).text,/Tienda/);
 assert.match(body.contents[0].parts.at(-1).text,/Desarrolla creativamente/);
 assert.match(body.contents[0].parts.at(-1).text,/No añadas textos no solicitados/);
 assert.equal(created.imageUrl,input.imageUrl);
 const pixels=sharp(Buffer.from(created.imageUrl.split(',')[1],'base64'));
 const at=async(left,top)=>[...await pixels.clone().extract({left,top,width:1,height:1}).removeAlpha().raw().toBuffer()];
 assert.deepEqual(await at(517,542),[233,27,35]);
 assert.deepEqual(await at(40,40),[152,178,221]);
 for(const style of ['Fotografía hiperrealista','Elegante y minimalista','Publicitario moderno','Ilustración artística','Caricatura','Lifestyle cinematográfico','Lifestyle natural HD','Publicidad Vintage Retro','Publicidad minimalista premium','']){
  steps.length=0;mode='';
  const idea='Dos cafés';
  const stored=idea+(style?'\nEstilo visual solicitado: '+style:'');
  const response=await request({...post,idea:stored,requestId:randomUUID()});
  assert.equal(response.status,200);
  assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_commit']);
  const prompt=body.contents[0].parts.at(-1).text;
  if(style)assert.ok(prompt.includes('Estilo: '+style));else assert.doesNotMatch(prompt,/Estilo:/);assert.ok(prompt.includes(idea));
  assert.match(prompt,/No añadas textos no solicitados/);
  assert.match(prompt,/CONTRATO DE FIDELIDAD/);
  assert.doesNotMatch(prompt,/Usa luz de tarde/);
  assert.doesNotMatch(prompt,/Estilo visual solicitado:/);
  assert.equal(input.idea,stored);
 }
 for(const [idea,category] of [['pizza hiperrealista','platillo'],['pizza con amigos en restaurante','escena'],['retrato de mujer','persona'],['botella de perfume','producto'],['silla','objeto']]){
  mode='brand';steps.length=0;
  assert.equal((await request({...post,idea,parentId:undefined,requestId:randomUUID()})).status,200);
  assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_commit']);
  const prompt=body.contents[0].parts.at(-1).text;
  assert.ok(prompt.includes(idea));
  assert.match(prompt,/No añadas textos no solicitados/);
  assert.match(prompt,/Desarrolla creativamente/);
  assert.match(prompt,/CONTRATO DE FIDELIDAD/);assert.doesNotMatch(prompt,/Usa luz de tarde/);if(category==='platillo')assert.match(prompt,/exclusivamente ese sujeto/);
  assert.doesNotMatch(prompt,/#176563|Cálido|Preferencias de marca/);
 }
 mode='failed';steps.length=0;assert.equal((await request(post)).status,429);
 assert.deepEqual(steps,['flyer_lookup','kimi','gemini','flyer_release']);
 mode='replay';steps.length=0;assert.equal((await (await request(post)).json()).replayed,true);
 assert.deepEqual(steps,['flyer_lookup']);
 mode='blocked';steps.length=0;assert.equal((await request(post)).status,409);
 assert.deepEqual(steps,['flyer_lookup']);
 // STAGE reserves Kimi for campaign planning. Every image mode must still save.
 process.env.VSP_KIMI_CLASSIFIER='false';
 for(const [idea,aspectRatio,photo] of [['Flyer de café','4:5'],['Café de producto','1:1',logo],['Historia de café','9:16']]){
  mode='';steps.length=0;
  const r=await request({...post,idea,aspectRatio,photo,parentId:undefined,requestId:randomUUID()});
  assert.equal(r.status,200);assert.equal((await r.json()).optimizer,'original');
  assert.deepEqual(steps,['flyer_lookup','gemini','flyer_commit']);
  assert.match(body.contents[0].parts.at(-1).text,/CONTRATO DE FIDELIDAD/);
 }
});

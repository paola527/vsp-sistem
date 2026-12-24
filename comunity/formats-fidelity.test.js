'use strict';
const test=require('node:test'),assert=require('node:assert');
const fs=require('node:fs'),path=require('node:path');
const load=()=>import('./cp16/pautar.mjs');
test('plataformas según la medida real del archivo (CA04/IM06/IM10/MC09-MC11)',async()=>{
 const {platformFit}=await load();
 const ok=(p,w,h,kind,mode='post')=>platformFit(p,{width:w,height:h,kind},mode)==='';
 assert.ok(ok('facebook',1080,1350,'image')&&ok('instagram',1080,1350,'image'));
 assert.ok(!ok('youtube',1080,1350,'image')&&!ok('tiktok',1080,1350,'image'));
 assert.ok(!ok('facebook',1080,1920,'image')&&!ok('instagram',1080,1920,'image'));
 assert.ok(ok('facebook',1080,1920,'image','story')&&ok('instagram',1080,1920,'image','story'));
 assert.ok(!ok('instagram',1080,1350,'image','story'));
 assert.ok(ok('tiktok',1080,1920,'image'));
 assert.ok(!ok('tiktok',1080,1920,'image','story')&&!ok('youtube',1080,1920,'video','story'));
 for(const p of ['facebook','instagram','tiktok','youtube'])assert.ok(ok(p,1080,1920,'video','reel'),p);
 assert.ok(ok('youtube',1920,1080,'video','video'));
 assert.ok(!ok('tiktok',1920,1080,'video','video')&&!ok('instagram',1920,1080,'video','video'));
 assert.ok(ok('facebook',1024,1024,'image')&&ok('instagram',1024,1024,'image'));
 assert.ok(!ok('instagram',1080,1350,'image','reel'));
 assert.ok(ok('telegram',333,999,'image')&&ok('whatsapp',333,999,'image'));
 assert.match(platformFit('youtube',{width:1080,height:1350,kind:'image'},'post'),/video/);
});
test('medidas que entrega Gemini y lista de plataformas afines',async()=>{
 const {platformFit,platformSummary,formatInfo}=await load();
 const file=(width,height)=>({width,height,kind:'image'});
 assert.match(formatInfo(896,1152),/formato 4:5/);
 assert.match(formatInfo(768,1344),/formato 9:16/);
 assert.match(formatInfo(1344,768),/formato 16:9/);
 assert.equal(platformFit('facebook',file(896,1152)),'');
 assert.equal(platformFit('instagram',file(896,1152)),'');
 assert.match(platformFit('instagram',file(850,1152)),/850 × 1152/);
 assert.equal(platformFit('tiktok',file(768,1344)),'');
 const r=platformSummary(file(896,1152),'post',['youtube']);
 assert.match(r.fits,/Facebook \(sin conectar\).*Telegram.*WhatsApp/);
 assert.match(r.fits,/Instagram \(con copia 4:5\)/);
 assert.match(r.rejects,/TikTok.*YouTube/);
});
test('instrucciones de Gemini: fidelidad y estilos distintos (MC01/MC03/MC05/IM04)',()=>{
 const src=fs.readFileSync(path.join(__dirname,'..','vsp-gemini-agent-stage.js'),'utf8');
 assert.match(src,/conserva su forma, colores, proporciones/);
 assert.match(src,/ortografía y acentos correctos/);
 for(const style of ['Publicitario moderno','Fotografía hiperrealista','Elegante y minimalista','Ilustración artística','Caricatura','Publicidad Vintage Retro','Publicidad minimalista premium']){
  const guide=new RegExp("'"+style+"':'([^']+)'").exec(src)?.[1]||'';
  assert.match(guide,/Luz: .+ Color: .+ Composición: .+ Evita: /,style);
 }
});

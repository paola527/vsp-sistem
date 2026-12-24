'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp');
const source=async(w,h)=>'data:image/png;base64,'+(await sharp({create:{width:w,height:h,channels:3,background:'#203050'}})
 .composite([{input:{create:{width:40,height:40,channels:3,background:'#ff0000'}},left:0,top:0},
  {input:{create:{width:40,height:40,channels:3,background:'#00ff00'}},left:w-40,top:h-40}]).png().toBuffer()).toString('base64');
const decode=url=>Buffer.from(url.split(',')[1],'base64');

test('copias por medida: tamaño exacto, diseño completo, original intacto y sin duplicar al repetir',async()=>{
 const {sizeCopies}=require('./media-sizes');
 const url=await source(896,1152),before=url;
 const copies=await sizeCopies(url,'Botellas');
 assert.deepEqual(copies.map(c=>c.size),['1080x1350','1080x1920','1080x1080','1200x628']);
 for(const c of copies){
  const [w,h]=c.size.split('x').map(Number),data=decode(c.url),meta=await sharp(data).metadata();
  assert.deepEqual([meta.width,meta.height],[w,h]);
  // Both opposite corners of the design survive: nothing was cropped.
  const s=Math.min(w/896,h/1152),x=Math.floor((w-Math.round(896*s))/2),y=Math.floor((h-Math.round(1152*s))/2);
  const pixel=async(left,top)=>[...await sharp(data).extract({left,top,width:1,height:1}).raw().toBuffer()];
  const red=await pixel(x+8,y+8),green=await pixel(w-x-9,h-y-9);
  assert.ok(red[0]>200&&red[1]<80,'esquina superior '+c.size);
  assert.ok(green[1]>200&&green[0]<80,'esquina inferior '+c.size);
  assert.ok(c.name.startsWith('Botellas · '));
 }
 assert.equal(url,before);
 assert.deepEqual((await sizeCopies(url,'Botellas')).map(c=>c.requestId),copies.map(c=>c.requestId));
 await assert.rejects(sizeCopies('data:video/mp4;base64,AAAA','x'),/MEDIA_FORMAT_INVALID/);
});

test('Instagram recibe una copia 4:5 de la medida de Gemini sin cambiar el original',async()=>{
 const {instagramSource}=require('./media-sizes');
 const item={type:'image',url:await source(896,1152)},before=item.url;
 const fitted=await instagramSource(item,896,1152);
 const meta=await sharp(decode(fitted.url)).metadata();
 assert.deepEqual([meta.width,meta.height],[1080,1350]);
 assert.equal(item.url,before);
 for(const [w,h] of [[1080,1350],[1080,1080],[768,1344]])assert.equal(await instagramSource(item,w,h),item);
});

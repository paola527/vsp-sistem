'use strict';
// Render only server-selected assets. Never accept URLs, filter strings or filenames from requests.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const run=require('node:util').promisify(require('node:child_process').execFile);
const sharp=require('sharp');
const formats={
 feed:[1080,1350],square:[1080,1080],landscape:[1200,628],display:[1200,1200],
 story:[1080,1920],story2:[1080,1920],end:[1080,1920],
 ...Object.fromEntries(Array.from({length:8},(_,i)=>['card'+(i+1),[1080,1350]]))
};
const videos={
 vertical:[1080,1920,5],wide:[1920,1080,5],animated:[1080,1920,5],
 reel:[1080,1920,9],horizontal:[1920,1080,9]
};
const fail=()=>{throw Error('MEDIA_FORMAT_INVALID')};
function bytes(url,mime){
 const prefix='data:'+mime+';base64,';
 if(typeof url!=='string'||!url.startsWith(prefix)||url.length>14000000)fail();
 const data=Buffer.from(url.slice(prefix.length),'base64');
 if(!data.length||prefix+data.toString('base64')!==url)fail();
 return data;
}
async function verifyJPEG(slot,url){
 if(!Object.hasOwn(formats,slot))fail();
 const [w,h]=formats[slot];
 const img=sharp(bytes(url,'image/jpeg'),{limitInputPixels:2100000,failOn:'error'});
 const meta=await img.metadata();
 if(meta.format!=='jpeg'||meta.width!==w||meta.height!==h||(meta.orientation||1)!==1)fail();
 await img.resize(16,16).raw().toBuffer();
 return url;
}

// Use the source palette for the bleed. Only the defocused background is cropped.
async function frame(data,w,h,rect,caption){
 const input=sharp(data,{limitInputPixels:16777216,failOn:'error'}).rotate().flatten({background:'#fff'});
 const {format,pages}=await input.metadata();
 if(!['jpeg','png','webp'].includes(format)||pages>1)fail();
 const layers=[];
 async function place(img,[left,top,width,height]){
  const {data,info}=await img.resize(width,height,{fit:'inside'}).png().toBuffer({resolveWithObject:true});
  layers.push({input:data,left:left+Math.floor((width-info.width)/2),top:top+Math.floor((height-info.height)/2)});
 }
 await place(input.clone(),rect);
 if(caption){
  const {text,area}=caption;
  // Sharp text uses Pango markup. Treat every character from the campaign as plain text.
  const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const title=sharp({text:{text:'<span foreground="#fffdf3">'+safe+'</span>',rgba:true,
   width:area[2],font:'sans bold 68',align:'center',wrap:'word-char',spacing:6}});
  await place(title,area);
 }
 const small=await input.resize(Math.ceil(w/8),Math.ceil(h/8),{fit:'cover'})
  .blur(7).modulate({brightness:caption?0.32:0.55}).png().toBuffer();
 return sharp(small).resize(w,h,{fit:'fill'}).composite(layers).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer();
}
async function adapt(slot,url,copy=''){
 if(!Object.hasOwn(formats,slot)||typeof url!=='string'||typeof copy!=='string')fail();
 const mime=/^data:(image\/(?:jpeg|png|webp));base64,/.exec(url)?.[1];
 if(!mime)fail();
 const data=bytes(url,mime),[w,h]=formats[slot];
 const text=copy.replace(/[\x00-\x1f]+/g,' ').trim();
 if(text.length>140)fail();
 let rect=[0,0,w,h],caption;
 if(text){
  // Story headlines and calls to action stay outside mobile interface overlays.
  const layout={
   story:[[48,500,984,1170],[100,218,880,230]],
   story2:[[48,210,984,1160],[100,1410,880,240]],
   end:[[88,566,904,1050],[90,258,900,248]],
   landscape:[[40,32,552,564],[594,90,540,448]],
   display:[[54,42,1092,826],[88,914,1024,222]]
  }[slot];
  if(layout){rect=layout[0];caption={text,area:layout[1]}}
 }
 const output=await frame(data,w,h,rect,caption);
 return verifyJPEG(slot,'data:image/jpeg;base64,'+output.toString('base64'));
}
function binary(name){
 // Remotion's reduced FFmpeg lacks fps, pad and setsar. Keep its MP4 probe only.
 if(name==='ffmpeg')return require('ffmpeg-static');
 try{return path.join(path.dirname(require.resolve('@remotion/compositor-linux-x64-gnu')),name)}
 catch{return name}
}
const opts={timeout:65000,maxBuffer:128000,env:{PATH:process.env.PATH}};
async function probe(file){
 const {stdout}=await run(binary('ffprobe'),['-v','error','-protocol_whitelist','file','-f','mov','-show_entries',
  'stream=codec_name,codec_type,width,height,duration','-of','json',file],{...opts,timeout:8500});
 const {streams}=JSON.parse(stdout);
 return [streams.find(x=>x.codec_type==='video'),streams.find(x=>x.codec_type==='audio')];
}
const near=(s,d)=>Math.abs(Number(s?.duration)-d)<0.25;
// Decode the complete export. A metadata-only AAC track or silent samples do not qualify.
async function playback(file,voice){
 const args=['-v','error','-nostdin','-xerror','-threads','1','-filter_threads','1','-protocol_whitelist','file','-f','mov',
  '-i',file,'-map','0:v:0','-f','null','-'];
 if(voice)args.push('-map','0:a:0','-ar','8000','-ac','1','-f','s16le','pipe:1');
 const {stdout}=await run(binary('ffmpeg'),args,{...opts,timeout:20000,maxBuffer:170000,encoding:'buffer'});
 if(!voice)return;
 if(stdout.length<8.7*16000)fail();
 let active=0;
 for(let offset=0;offset+1600<=stdout.length;offset+=1600){
  let power=0;
  for(let i=offset;i<offset+1600;i+=2)power+=stdout.readInt16LE(i)**2;
  if(power/800>100**2)active++;
 }
 if(active<3)fail();
}
let rendering=false;
async function encode(slot,urls){
 if(rendering)throw Error('EXPORT_BUSY');
 rendering=true;
 let dir;
 try{
  if(!Object.hasOwn(videos,slot)||!Array.isArray(urls))fail();
  const [w,h,seconds]=videos[slot];
  const voice=seconds===9,output=['-pix_fmt','yuv420p','-r','30','-c:v','libx264','-threads','1',
   '-preset','veryfast','-tune','zerolatency','-x264-params','ref=1:rc-lookahead=0:sync-lookahead=0','-crf','21','-maxrate','5M','-bufsize','8M','-t',String(seconds),'-movflags','+faststart'];
  dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-format-'));
  const file=path.join(dir,'result.mp4');
  const args=['-v','error','-nostdin','-xerror','-threads','1','-filter_threads','1','-protocol_whitelist','file'];
  if(voice){
   const src=path.join(dir,'source.mp4');
   await fs.writeFile(src,bytes(urls[0],'video/mp4'));
   const [v,a]=await probe(src);
   if(v?.codec_name!=='h264'||!near(v,9)||!near(a,9)||v.width>1080||v.height>1920||v.width>=v.height)fail();
   args.push('-f','mov','-i',src);
   if(slot==='horizontal'){
    // Extend the actual moving scene behind the uncropped vertical composition.
    args.push('-filter_complex_threads','1','-filter_complex',
     '[0:v]split=2[bleed][subject];[bleed]scale=320:180:force_original_aspect_ratio=increase,'+
     'crop=320:180,gblur=sigma=13,eq=brightness=-0.16,scale=1920:1080,setsar=1[bg];'+
     '[subject]scale=-2:1080,setsar=1[fg];[bg][fg]overlay=(W-w)/2:0[complete]',
     '-map','[complete]');
   }else args.push('-map','0:v:0','-vf',
     'scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=0x133e32,setsar=1');
   args.push('-map','0:a:0','-c:a','aac','-b:a','128k');
  }else{
   if(!urls.length||urls.length>8)fail();
   for(let i=0;i<urls.length;i++){
    const picture=await frame(bytes(urls[i],'image/jpeg'),w,h,[w/16,h/16,w*7/8,h*7/8].map(Math.floor));
    await fs.writeFile(path.join(dir,i+'.jpg'),picture);
   }
   args.push('-f','image2','-framerate',urls.length+'/5','-i',path.join(dir,'%d.jpg'),'-an');
   // Ease in and out on each cut. The camera stays inside the 6.25% bleed on all sides.
   const beat='on*PI*'+urls.length+'/150';
   const zoom=slot==='animated'?'1.05-0.05*cos(on*2*PI/149)':'1.06-0.04*cos('+beat+')';
   const center='0.5',travel='0.5+0.1*sin('+beat+')';
   args.push('-vf',"zoompan=z='"+zoom+"':x='(iw-iw/zoom)*("+(slot==='wide'?travel:center)+
    ")':y='(ih-ih/zoom)*("+(slot==='vertical'?travel:center)+")':d="+Math.ceil(150/urls.length)+":s="+w+'x'+h+':fps=30,setsar=1');
  }
  await run(binary('ffmpeg'),[...args,...output,file],opts);
  await validateVideo(file,w,h,seconds,voice);
  return 'data:video/mp4;base64,'+(await fs.readFile(file)).toString('base64');
 }finally{
  rendering=false;
  if(dir)await fs.rm(dir,{recursive:true,force:true});
 }
}
async function validateVideo(file,w,h,seconds,voice){
  const [v,a]=await probe(file);
  if(v?.codec_name!=='h264'||v.width!==w||v.height!==h||!near(v,seconds)||(voice&&(!near(a,9)||a.codec_name!=='aac')))fail();
  if((await fs.stat(file)).size>9900000)fail();
  await playback(file,voice);
}
async function verifyOmni(slot,url){
 if(!['horizontal','reel'].includes(slot))fail();
 return verifySavedClip(slot,url);
}
async function verifySavedClip(slot,url){
 if(!Object.hasOwn(videos,slot))fail();
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-review-'));
 try{
  const file=path.join(dir,'saved.mp4');
  await fs.writeFile(file,bytes(url,'video/mp4'));
  await validateVideo(file,...videos[slot],videos[slot][2]===9);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
module.exports={verifySavedClip,verifyOmni,adapt,binary,formats,videos,verifyJPEG,encode,probe};

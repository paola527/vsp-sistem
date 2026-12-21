'use strict';
// Render only server-selected assets. Never accept URLs, filter strings or filenames from requests.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const run=require('node:util').promisify(require('node:child_process').execFile);
const sharp=require('sharp');
const formats={
 feed:[1080,1350],square:[1080,1080],landscape:[1200,628],display:[1200,1200],
 story:[1080,1920],end:[1080,1920],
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
 const [w,h]=formats[slot];
 const img=sharp(bytes(url,'image/jpeg'),{limitInputPixels:2100000,failOn:'error'});
 const meta=await img.metadata();
 if(meta.format!=='jpeg'||meta.width!==w||meta.height!==h||(meta.orientation||1)!==1)fail();
 await img.resize(16,16).raw().toBuffer();
 return url;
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
let rendering=false;
async function encode(slot,urls){
 if(rendering)throw Error('EXPORT_BUSY');
 rendering=true;
 let dir;
 try{
  const [w,h,seconds]=videos[slot];
  const voice=seconds===9,output=['-pix_fmt','yuv420p','-r','30','-c:v','libx264','-threads','2',
   '-preset','veryfast','-crf','21','-maxrate','5M','-bufsize','8M','-t',String(seconds),'-movflags','+faststart'];
  dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-format-'));
  const file=path.join(dir,'result.mp4');
  const args=['-v','error','-nostdin','-xerror','-threads','2','-filter_threads','1','-protocol_whitelist','file'];
  if(voice){
   const src=path.join(dir,'source.mp4');
   await fs.writeFile(src,bytes(urls[0],'video/mp4'));
   const [v,a]=await probe(src);
   if(v?.codec_name!=='h264'||!near(v,9)||!near(a,9)||v.width>1080||v.height>1920||v.width>=v.height)fail();
   args.push('-f','mov','-i',src,'-map','0:v:0','-map','0:a:0','-c:a','aac','-b:a','128k','-vf',
    'scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=0x133e32,setsar=1');
  }else{
   if(!urls.length||urls.length>8)fail();
   // Standardized canvases keep complete prices and logos visible in wide and tall versions.
   for(let i=0;i<urls.length;i++){
    await sharp(bytes(urls[i],'image/jpeg'),{limitInputPixels:2100000,failOn:'error'})
     .resize(w,h,{fit:'contain',background:'#163e32'}).jpeg({quality:95}).toFile(path.join(dir,i+'.jpg'));
   }
   args.push('-f','image2','-framerate',urls.length+'/5','-i',path.join(dir,'%d.jpg'),'-an');
   const effect=slot==='animated'?
    "fps=30,scale=w='trunc(iw*(0.94+0.06*sin(t*PI/5))/2)*2':h='trunc(ih*(0.94+0.06*sin(t*PI/5))/2)*2':eval=frame,pad="+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=0x163e32:eval=frame,setsar=1':
    'fps=30,setsar=1';
   args.push('-vf',effect);
  }
  await run(binary('ffmpeg'),[...args,...output,file],opts);
  const [v,a]=await probe(file);
  if(v?.codec_name!=='h264'||v.width!==w||v.height!==h||!near(v,seconds)||(voice&&(!near(a,9)||a.codec_name!=='aac')))fail();
  if((await fs.stat(file)).size>9900000)fail();
  return 'data:video/mp4;base64,'+(await fs.readFile(file)).toString('base64');
 }finally{
  rendering=false;
  if(dir)await fs.rm(dir,{recursive:true,force:true});
 }
}
module.exports={binary,formats,videos,verifyJPEG,encode,probe};

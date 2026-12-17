'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const chromium=require('@sparticuz/chromium');
const {renderMedia,selectComposition}=require('@remotion/renderer');
const probe=path.join(path.dirname(require.resolve('@remotion/compositor-linux-x64-gnu')),'ffprobe');
async function verify(file,frames,output=false){
 const {stdout}=await exec(probe,['-v','error','-protocol_whitelist','file','-f','mov','-show_entries',
  'stream=codec_type,codec_name,width,height,duration,nb_frames:format=duration','-of','json',file],{timeout:8000,maxBuffer:65536});
 const {streams,format}=JSON.parse(stdout);
 const videos=streams.filter(s=>s.codec_type==='video'),v=videos[0];
 if(videos.length!==1||v.codec_name!=='h264'||!(v.width>0&&v.height>0&&v.width*v.height<=2200000)||
  !(+format.duration<=125&&+v.duration>=frames/30-0.08)||(output&&Number(v.nb_frames)!==frames))throw Error('CLIP');
}
async function run(){
 const dir=process.cwd(),serveUrl=path.join(dir,'bundle'),out=path.join(dir,'out.mp4');
 const inputProps=JSON.parse(await fs.readFile('job.json','utf8'));
 for(const s of inputProps.shots)if(s.clip){
  try{await verify(path.join(serveUrl,'public',s.clip),s.frames)}
  catch{process.exitCode=22;return}
 }
 const browserExecutable=await chromium.executablePath();
 const opts={serveUrl,browserExecutable,inputProps,logLevel:'error',chromiumOptions:{gl:'swangle'},
  offthreadVideoThreads:1,offthreadVideoCacheSizeInBytes:16777216,mediaCacheSizeInBytes:16777216};
 const composition=await selectComposition({...opts,id:'Short'});
 await renderMedia({...opts,composition,codec:'h264',concurrency:1,disallowParallelEncoding:true,
  x264Preset:'veryfast',crf:23,outputLocation:out,timeoutInMilliseconds:50000});
 await verify(out,composition.durationInFrames,true);
}
run().catch(e=>{console.error(e.message);process.exitCode=1});

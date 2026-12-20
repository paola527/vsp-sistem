'use strict';
const {omniVideo}=require('./omni-video-provider');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function config(env=process.env){
 const cost=Number(env.VSP_VIDEO_CREDIT_COST);
 return {enabled:env.VSP_VIDEO_ENABLED==='true'&&Number.isSafeInteger(cost)&&cost>0&&!!env.GEMINI_API_KEY,cost,key:env.GEMINI_API_KEY};
}
async function validateMp4(data){
 if(typeof data!=='string'||data.length>8000000||data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))return false;
 const buf=Buffer.from(data,'base64');
 if(buf.length<16||buf.toString('ascii',4,8)!=='ftyp')return false;
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-video-'));
 try{
  const file=path.join(dir,'result.mp4');await fs.writeFile(file,buf);
  const tool=name=>{
   try{return path.join(path.dirname(require.resolve('@remotion/compositor-linux-x64-gnu')),name)}
   catch{return name}
  };
  const opts={timeout:12000,maxBuffer:65536,env:{PATH:process.env.PATH}};
  const input=['-v','error','-protocol_whitelist','file','-f','mov'];
  const {stdout}=await promisify(execFile)(tool('ffprobe'),[...input,'-show_entries','format=duration,format_name:stream=codec_type,width,height,codec_name,duration','-of','json',file],opts);
  const d=JSON.parse(stdout),stream=d.streams?.find(s=>s.codec_type==='video');
  const five=value=>Math.abs(Number(value)-5)<=0.15;
  if(!five(d.format?.duration)||!five(stream?.duration)||!String(d.format.format_name).split(',').includes('mp4')||
     stream.codec_name!=='h264'||!(stream.width>0&&stream.height>0&&stream.width*stream.height<=3840*2160))return false;
  // Decode small samples before charging. Container metadata alone also admits frozen videos.
  const {stdout:pixels}=await promisify(execFile)(tool('ffmpeg'),[...input,'-xerror','-threads','2','-i',file,'-map','0:v:0','-vf','scale=32:32','-r','4','-frames:v','22','-c:v','rawvideo','-pix_fmt','gray','-f','image2pipe','pipe:1'],{...opts,encoding:'buffer'});
  if(pixels.length<18*1024||pixels.length%1024)return false;
  let changes=0;
  for(let i=1024;i<pixels.length;i+=1024){
   let count=0;
   for(let j=i;j<i+1024;j++)if(Math.abs(pixels[j]-pixels[j-1024])>=5)count++;
   if(count>=8)changes++;
  }
  return changes>=2;
 }catch{return false;}finally{await fs.rm(dir,{recursive:true,force:true});}
}
function omniFlyerConfig(env=process.env){
 const credits=require('./fruta/credits');
 const cost=credits.charge(5,true);
 const enabled=env.VSP_VIDEO_ENABLED==='true'&&credits.omniReady(env)&&Number(env.VSP_VIDEO_CREDIT_COST)===cost;
 return {enabled,cost:enabled?cost:null};
}
async function animateOmniFlyer(url){
 const {video}=await require('./fruta/omni').flyer(url);
 const data=video.toString('base64');
 if(!await validateMp4(data))throw Error('OMNI_INVALID_MP4');
 return 'data:video/mp4;base64,'+data;
}
// The existing Seedance diagnostics retain their independent configuration.
function flyerConfig(env=process.env){
 const credits=require('./fruta/credits');
 const cost=Number(env.VSP_VIDEO_CREDIT_COST);
 const enabled=env.VSP_VIDEO_ENABLED==='true'&&env.BYTEPLUS_GENERATION_ENABLED==='true'&&
   env.BYTEPLUS_VIDEO_ENABLED==='true'&&!!env.BYTEPLUS_API_KEY?.trim()&&credits.live(env)&&cost===credits.charge(5,true);
 return {enabled,cost:enabled?cost:null};
}
async function animateFlyer(url,api=require('./byteplus'),download=fetch,wait=()=>new Promise(r=>setTimeout(r,3000))){
 if(typeof url!=='string'||url.length>12000000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))throw Error('INVALID_SOURCE_IMAGE');
 const {id}=await api.startVideo(url);
 return finishVideo(id,api,download,wait);
}
async function finishVideo(id,api=require('./byteplus'),download=fetch,wait=()=>new Promise(r=>setTimeout(r,3000))){
 if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw Error('INVALID_VIDEO_JOB');
 const deadline=Date.now()+360000;
 while(Date.now()<deadline){
  await wait();
  const task=await api.readVideo(id);
  if(task.id!==id)throw Error('INVALID_VIDEO_JOB');
  if(['queued','running','pending'].includes(task.status))continue;
  if(task.status!=='succeeded')throw Error('VIDEO_PROVIDER_FAILED');
  const file=new URL(task.content?.video_url);
  if(file.protocol!=='https:'||file.username||file.password||file.port||
     !/\.(?:bytepluses\.com|bytepluscdn\.com|volces\.com)$/.test(file.hostname))throw Error('VIDEO_SOURCE_INVALID');
  const r=await download(file,{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!r.ok||!r.body)throw Error('VIDEO_RESULT_UNAVAILABLE');
  let size=0;const chunks=[];
  for await(const chunk of r.body){
   size+=chunk.length;
   if(size>6000000)throw Error('OUTPUT_TOO_LARGE');
   chunks.push(chunk);
  }
  const data=Buffer.concat(chunks).toString('base64');
  if(!await validateMp4(data))throw Error('MP4_DURATION_OR_INTEGRITY_UNVERIFIED');
  return 'data:video/mp4;base64,'+data;
 }
 throw Error('VIDEO_TIMEOUT');
}
function attachVideoRoutes({app,base,authenticate,access,parse,call,stageFail,provider=omniVideo,verify=validateMp4,readConfig=config,cp16}){
 const send=(res,d)=>res.set('Cache-Control','no-store').json({ok:true,...d});
 function reject(res,r){return stageFail(res,[400,401,403,404,409,429].includes(r.status)?r.status:502,'video_authority',r.data?.code||'UPSTREAM_'+r.status);}
 const ctx=(req)=>({tenantId:req.params.tenantId,session:parse(req).session,...(req.cp16?{brandId:String(req.cp16.business.brandId),businessKey:req.cp16.business.key}:{})});
 const scoped=(req,r)=>!req.cp16||r.data?.scopeVerified===true;
 const allowed=(req,res)=>req.vspSession.source==='comunity'||(stageFail(res,403,'video','LIVE_SOURCE_REQUIRED'),false);
 for(const [prefix,guard] of [[base,[authenticate,access]],...(cp16?[[cp16.route,cp16.guard]]:[])]){
 app.get(prefix+'/creative/video/config',...guard,(req,res)=>{if(!allowed(req,res))return;
  if(req.cp16&&req.query?.gallery==='render')return send(res,omniFlyerConfig());
  if(req.cp16&&process.env.VSP_CP16_SEEDANCE_ONLY==='true')return send(res,{enabled:false,cost:null});
  const c=readConfig();return send(res,{enabled:c.enabled,cost:c.enabled?c.cost:null});});
 app.post(prefix+'/creative/video',...guard,async(req,res)=>{
  if(!allowed(req,res))return;
  if(req.cp16&&process.env.VSP_CP16_SEEDANCE_ONLY==='true')return stageFail(res,409,'video','VIDEO_SCOPE_FORBIDDEN');
  const c=readConfig();if(!c.enabled)return stageFail(res,503,'video','VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED');
  const {requestId,creationId,prompt,aspectRatio}=req.body||{};
  if(!uuid.test(requestId||'')||!(/^[1-9]\d{0,18}$/.test(String(creationId||'')))||typeof prompt!=='string'||!prompt.trim()||prompt.length>300||!['9:16','16:9'].includes(aspectRatio))return stageFail(res,400,'video','INVALID_VIDEO_INPUT');
  if(req.body.confirmedCost!==undefined&&req.body.confirmedCost!==c.cost)return stageFail(res,409,'video','VIDEO_PRICE_CHANGED');
  const input={...ctx(req),requestId};
  const r=await call('comunity',{operation:'video_prepare',...input,creationId,prompt,aspectRatio,cost:c.cost});
  if(r.status!==200||!r.data?.ok)return reject(res,r);
  if(!scoped(req,r))return stageFail(res,503,'video','VIDEO_SCOPE_UNVERIFIED');
  if(!r.data.start)return send(res,{requestId,state:r.data.state});
  const m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(r.data.imageUrl||'');
  if(!m){await call('comunity',{operation:'video_bind',...input,state:'failed'});return stageFail(res,400,'video','INVALID_SOURCE_IMAGE');}
  const result=await provider({operation:'start',image:{mimeType:m[1],data:m[2]},prompt,aspectRatio,key:c.key,enabled:true});
  const state=result.id&&[200,202].includes(result.status)?'processing':'uncertain';
  const bound=await call('comunity',{operation:'video_bind',...input,state,providerId:result.id});
  if(bound.status!==200||!bound.data?.ok)return reject(res,bound);
  if(!scoped(req,bound))return stageFail(res,503,'video','VIDEO_SCOPE_UNVERIFIED');
  return send(res,{requestId,state});
 });
 app.get(prefix+'/creative/video/:requestId',...guard,async(req,res)=>{
  if(!allowed(req,res))return;
  const requestId=req.params.requestId;if(!uuid.test(requestId))return stageFail(res,400,'video','INVALID_VIDEO_JOB');
  const input={...ctx(req),requestId};
  const r=await call('comunity',{operation:'video_state',...input});
  if(r.status!==200||!r.data?.ok)return reject(res,r);
  if(!scoped(req,r))return stageFail(res,503,'video','VIDEO_SCOPE_UNVERIFIED');
  const j=r.data;
  if(j.state!=='processing')return send(res,{requestId,state:j.state,id:j.id,videoUrl:j.videoUrl,credits:j.credits});
  const c=readConfig();if(!c.enabled)return stageFail(res,503,'video','VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED');
  const v=await provider({operation:'status',id:j.providerId,key:c.key,enabled:true});
  if(v.status===202)return send(res,{requestId,state:'processing'});
  if(v.status!==200){
   if(v.code==='VIDEO_PROVIDER_FAILED'){const failed=await call('comunity',{operation:'video_settle',...input,providerId:j.providerId,failed:true});if(failed.status!==200||!failed.data?.ok)return reject(res,failed);return send(res,{requestId,state:'failed'});}
   return stageFail(res,502,'video','VIDEO_RESULT_UNAVAILABLE');
  }
  if(!await verify(v.video?.data))return stageFail(res,502,'video','MP4_DURATION_OR_INTEGRITY_UNVERIFIED');
  const done=await call('comunity',{operation:'video_settle',...input,providerId:j.providerId,videoUrl:'data:video/mp4;base64,'+v.video.data});
  if(done.status!==200||!done.data?.ok)return reject(res,done);
  if(!scoped(req,done))return stageFail(res,503,'video','VIDEO_SCOPE_UNVERIFIED');
  return send(res,{requestId,state:done.data.state,id:done.data.id,videoUrl:done.data.videoUrl,credits:done.data.credits});
 });
 }
}
module.exports={omniFlyerConfig,animateOmniFlyer,config,validateMp4,attachVideoRoutes,flyerConfig,animateFlyer,finishVideo};

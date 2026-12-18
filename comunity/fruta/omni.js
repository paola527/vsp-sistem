'use strict';
const {promisify}=require('node:util'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const endpoint='https://generativelanguage.googleapis.com/v1beta/interactions';
const model='gemini-omni-1.2-flash';
// Exactly one text-to-video request. Never resubmit on timeout, missing data or provider error.
async function scene(input,key=process.env.GEMINI_API_KEY,send=fetch,seconds=3){
 if(![3,6,9].includes(seconds))throw Error("OMNI_INPUT");
 if(!key||typeof input!=='string'||!input.trim()||input.length>700)throw Error('OMNI_INPUT');
 const response=await send(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(180000),
  headers:{'Content-Type':'application/json','x-goog-api-key':key},
  body:JSON.stringify({model,input,response_format:{type:'video',duration:seconds+'s',resolution:'360p',aspect_ratio:'9:16'}})});
 if(!response.ok)throw Error('OMNI_HTTP_'+response.status);
 const d=await response.json();
 if(d.status!=='completed')throw Error('OMNI_INCOMPLETE');
 const parts=(d.steps||[]).filter(s=>s.type==='model_output').flatMap(s=>s.content||[]);
 const v=[...parts,...(d.outputs||[]),d.output_video].find(p=>p?.type==='video'&&p.mime_type==='video/mp4');
 if(!v||typeof v.data!=='string'||v.data.length>14000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(v.data))throw Error('OMNI_FORMAT');
 const video=Buffer.from(v.data,'base64');
 if(video.toString('ascii',4,8)!=='ftyp')throw Error('OMNI_FORMAT');
 const tokens=d.usage?.total_tokens;
 return {video,tokens:Number.isSafeInteger(tokens)&&tokens>0?tokens:null};
}
async function verify(video,seconds=3){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'omni-'));
 try{
  const file=path.join(dir,'scene.mp4');
  await fs.writeFile(file,video);
  const probe=path.join(path.dirname(require.resolve('@remotion/compositor-linux-x64-gnu')),'ffprobe');
  const {stdout}=await promisify(require('node:child_process').execFile)(probe,
   ['-v','error','-protocol_whitelist','file','-f','mov','-show_entries','stream=codec_type,codec_name,width,height,duration','-of','json',file],
   {timeout:8000,maxBuffer:65536,env:{PATH:process.env.PATH}});
  const streams=JSON.parse(stdout).streams;
  const v=streams.find(s=>s.codec_type==='video');

  if(!(v?.codec_name==='h264'&&v.width<v.height&&v.width<=400&&v.height<=720&&Math.abs(v.duration-seconds)<0.1))throw Error('OMNI_INVALID_MP4');
  if(seconds===9){
   const a=streams.find(s=>s.codec_type==='audio');
   if(!(Number(a?.duration)>=8.8&&Number(a.duration)<=9.3))throw Error('OMNI_INVALID_AUDIO');
   // Verify decoded audio, not just the existence of a track. A silent MP4 is not billable.
   const {stdout:pcm}=await promisify(require('node:child_process').execFile)(path.join(path.dirname(probe),'ffmpeg'),
    ['-v','error','-protocol_whitelist','file','-f','mov','-xerror','-i',file,'-map','0:a:0','-t','9','-ac','1','-ar','8000','-c:a','pcm_s16le','-f','wav','pipe:1'],
    {encoding:'buffer',timeout:10000,maxBuffer:170000,env:{PATH:process.env.PATH}});
   const offset=pcm.indexOf('data',12);
   if(offset<0||pcm.length-offset-8<8.7*16000)throw Error('OMNI_INVALID_AUDIO');
   let active=0;
   for(let i=offset+8;i+1600<=pcm.length;i+=1600){
    let power=0;
    for(let j=i;j<i+1600;j+=2)power+=pcm.readInt16LE(j)**2;
    if(power/800>100**2)active++;
   }
   if(active<3)throw Error('OMNI_INVALID_AUDIO');
  }
  return v.width+'x'+v.height+' '+v.duration+'s';
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
const id='fruta-20261217-01',ring='fruta-anillo-20261217';
async function probe(pool,env=process.env,generate=scene,check=verify,id=ring){
 const until=Date.parse(env.VSP_OMNI_PROBE_UNTIL);
 if(!pool||!env.GEMINI_API_KEY||!(until>Date.now()&&until-Date.now()<=1800000&&until<=Date.parse('2026-12-17T18:00:00Z')))return;
 await pool.query('CREATE TABLE IF NOT EXISTS vsp_omni_audit(id text PRIMARY KEY,created_at timestamptz DEFAULT now(),state text NOT NULL,tokens integer,video bytea)');
 const claim=await pool.query("INSERT INTO vsp_omni_audit(id,state) VALUES($1,'started') ON CONFLICT DO NOTHING RETURNING id",[id]);
 if(!claim.rows.length||Date.now()>=until)return;
 console.info('[FRUTA-OMNI] claimed');
 let state='unconfirmed',tokens=null,video=null;
 try{
  const r=await generate('Vertical cinematic 3D cartoon. A startled red apple searches a kitchen table and a mischievous green pear lifts a slice of cake to reveal a sparkling gold ring. Apple says in Mexican Spanish: ¿Quién se llevó mi anillo? No captions.',env.GEMINI_API_KEY);
  tokens=r.tokens;
  state=await check(r.video);
  video=r.video;
 }catch(e){if(/^OMNI_[A-Z0-9_]+$/.test(e.message))state=e.message}
 await pool.query('UPDATE vsp_omni_audit SET state=$2,tokens=$3,video=$4 WHERE id=$1',[id,state,tokens,video]);
 console.info('[FRUTA-OMNI]',state,'tokens',tokens,'bytes',video?.length||0);
}
module.exports={probe,scene,verify,id,ring};

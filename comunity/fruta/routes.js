'use strict';
const credits=require('./credits');
const {validateScript}=require('../frutanovelas-offline');
const {isLocal}=require('../render-flyers');
const {createHash}=require('node:crypto');
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const formats={'9:16':[540,960],'16:9':[960,540],'1:1':[720,720],'3:4':[540,720],'4:3':[720,540]};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function render(dir){
 return new Promise((resolve,reject)=>{
  // No application keys, database credentials or provider tokens in the renderer.
  const worker=spawn(process.execPath,[path.join(__dirname,'worker.js')],{
   detached:true,cwd:dir,stdio:'ignore',env:{PATH:process.env.PATH,HOME:dir,LANG:'C.UTF-8',NODE_ENV:'production'}
  });
  const timer=setTimeout(()=>{try{process.kill(-worker.pid,'SIGKILL')}catch{}},420000);
  worker.once('error',()=>{clearTimeout(timer);reject(Error('RENDER_FAILED'))});
  worker.once('close',code=>{clearTimeout(timer);if(code===0)resolve();else reject(Error(code===22?'INVALID_CLIP':'RENDER_FAILED'))});
 });
}
function omniScript(script){
 const scenes=script.scenes;
 if(script.metadata?.aspect_ratio!=='9:16'||!Array.isArray(scenes))return false;
 if(!((scenes.length===1&&scenes[0]?.duration==='9s')||(scenes.length===3&&scenes.every(s=>s?.duration==='3s'))))return false;
 const lines=scenes.map(s=>s.caption||s.motion_prompt);
 return lines.every(v=>typeof v==='string'&&v.trim())&&lines.join('\n').length<=500;
}
function directPrompt(script){
 const lines=script.scenes.map(s=>String(s.caption||s.motion_prompt).trim());
 const visual=String(script.metadata.visual??script.scenes[0].media_prompt).trim().slice(0,70);
 if(script.metadata?.campaignStyle===true){
  const style=String(script.metadata.style||'').slice(0,42);
  return ('Vertical commercial, 9 seconds. Visual style: '+style+'. Subject: '+visual+
   '. Keep product consistent. No invented prices, no subtitles. Audible Mexican Spanish. '+lines.join(' ')).slice(0,700);
 }
 return '3D cartoon. Show only: '+(visual||'subjects in script')+'. Mexican Spanish, audible dialogue, 9 seconds. Follow: '+lines.join('\n');
}
// A lost provider response is not proof of a rejected generation. Never rotate its ID.
// The existing hold expires without charging if no MP4 is committed.
function uncertainDelivery(error){
 return ['TimeoutError','AbortError','SyntaxError'].includes(error?.name)||
  ['VIDEO_TIMEOUT','VIDEO_RESULT_UNAVAILABLE','OMNI_INCOMPLETE','fetch failed'].includes(error?.message)||
  /^(?:OMNI|VIDEO_PROVIDER)_HTTP_(?:408|5[0-9]{2})$/.test(error?.message)||
  ['ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET'].includes(error?.cause?.code||error?.code);
}
async function produce({direct,omni,script,clips,summary,scope,requestId,media,run,metered,flyer}){
 if(flyer){
  const url=await require('../stage-video').animateOmniFlyer(flyer.url);
  const saved=await media({...scope,operation:'cp16_save',fruitDebit:true,requestId,
   name:('Animación · '+flyer.name).slice(0,120),url});
  if(saved.status!==200||!saved.data?.item?.id)throw Error('SAVE_FAILED');
  return saved.data.item.id;
 }
 if(omni){
  const provider=require('./omni');
  const input=directPrompt(script);
  const {video,tokens}=await provider.scene(input,undefined,undefined,summary.seconds);
  const info=await provider.verify(video,summary.seconds);
  console.info('[FRUTA-DIRECT]',info,'tokens',tokens);
  const saved=await media({...scope,operation:'cp16_save',fruitDebit:metered,name:String(script.metadata.title||'Frutanovela').slice(0,120),aspectRatio:'9:16',requestId,url:'data:video/mp4;base64,'+video.toString('base64')});
  if(saved.status!==200||!saved.data?.item?.id)throw Error('SAVE_FAILED');
  return saved.data.item.id;
 }
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-fruta-'));
 try{
  const dest=path.join(dir,'bundle');
  await fs.cp(path.join(__dirname,'.bundle'),dest,{recursive:true});
  await fs.mkdir(path.join(dest,'public'),{recursive:true});
  const shots=[],aspectRatio=script.metadata.aspect_ratio;
  const [width,height]=formats[aspectRatio];
  let start=0,total=0;
  for(const [i,scene] of script.scenes.entries()){
   const frames=Number(scene.duration.slice(0,-1))*30;
   const dialogue=scene.motion_prompt.match(/Spanish:\s*["“]([^"”]+)["”]/i)?.[1];
   const line=scene.caption??(clips[i]&&!script.metadata.subtitulos?'':dialogue??scene.beat??'');
   const shot={start,frames,speaker:[0,1].includes(scene.speaker)?scene.speaker:i%2,line:typeof line==='string'?line.slice(0,140):''};
   if(clips[i]){
    const r=await media({...scope,operation:'cp16_source',mediaId:clips[i]});
    const url=r.data?.item?.url;
    if(r.status!==200||!r.data.ok||typeof url!=='string'||!url.startsWith('data:video/mp4;base64,'))throw Error('CLIP_UNAVAILABLE');
    total+=url.length;
    if(total>56000000)throw Error('CLIPS_TOO_LARGE');
    shot.clip='scene-'+i+'.mp4';
    await fs.writeFile(path.join(dest,'public',shot.clip),Buffer.from(url.split(',')[1],'base64'));
   }
   shots.push(shot);start+=frames;
  }
  if(start!==summary.frames)throw Error('INVALID_SCRIPT');
  await fs.writeFile(path.join(dir,'job.json'),JSON.stringify({shots,format:{width,height,durationInFrames:start}}));
  await run(dir);
  const file=path.join(dir,'out.mp4'),size=(await fs.stat(file)).size;
  if(!size||size>10400000)throw Error('OUTPUT_TOO_LARGE');
  const url='data:video/mp4;base64,'+await fs.readFile(file,'base64');
  const saved=await media({...scope,operation:'cp16_save',fruitDebit:metered,name:String(script.metadata.title||'Frutanovela').slice(0,120),aspectRatio,requestId,url});
  if(saved.status!==200||!saved.data?.item?.id)throw Error('SAVE_FAILED');
  return saved.data.item.id;
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
function mount({app,cp16,guard,stageFail,creative,run=render}){
 const base=cp16.route+'/creative/frutanovelas';
 const jobs=new Map();
 const busy=new Set();
 let validating=0;
 const key=(scope,id)=>JSON.stringify([scope.tenantId,scope.businessKey,scope.brandId,id]);
 const fail=(res,status,code)=>stageFail(res,status,'frutanovelas',code);
 const reply=(res,data)=>res.set('Cache-Control','no-store').json({ok:true,...data});
 const wallet=creative?(req=>async command=>{
  const result=await creative(req,{...command,...req.flyer,operation:'cp16_video_wallet'});
  if(result.status===402&&result.data?.code==='FRUIT_INSUFFICIENT')throw Error('FRUIT_INSUFFICIENT');
  if(result.status!==200||!result.data?.ok)throw Error('WALLET_UNAVAILABLE_'+result.status);
  return result.data;
 }):undefined;
 credits.mount({app,cp16,guard,base,reply,fail,wallet});
 const {canGenerate}=require('./access');
 app.post(base+'/ring',...cp16.guard,guard,async(req,res)=>{
  if(!canGenerate(req))return fail(res,403,'ADMIN_REQUIRED');
  try{
   const {ring}=require('./omni');
   const r=await app.locals.vspQaPool.query('SELECT video,tokens FROM vsp_omni_audit WHERE id=$1',[ring]);
   if(!r.rows[0]?.video)return fail(res,404,'FRUIT_JOB_NOT_FOUND');
   const scope=req.flyer;
   const hex=createHash('sha256').update(JSON.stringify([ring,scope.tenantId,scope.brandId,scope.businessKey])).digest('hex');
   const requestId=[hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
   const result=await app.locals.renderFlyer({...scope,operation:'cp16_save',requestId,name:'El anillo perdido · Gemini Omni',aspectRatio:'9:16',url:'data:video/mp4;base64,'+Buffer.from(r.rows[0].video).toString('base64')});
   if(!result.data?.item?.id)throw Error();
   return reply(res,{mediaId:result.data.item.id,tokens:r.rows[0].tokens});
  }catch{return fail(res,503,'SAVE_FAILED')}
 });
 app.post(base,...cp16.guard,guard,async(req,res)=>{
  const {clips=[],requestId,action,flyerId}=req.body||{};
  let script=req.body?.script,flyer;
  if(flyerId!==undefined){
   if(action!=='render'||!isLocal(flyerId)||!Array.isArray(clips)||clips.length!==1||clips[0]!==null||req.body.omni||req.body.direct||
      !req.flyer.businessKey||req.flyer.tenantId!==req.cp16.tenantId)return fail(res,400,'INVALID_VIDEO_INPUT');
   const quote=require('../stage-video').omniFlyerConfig();
   if(!quote.enabled)return fail(res,503,'VIDEO_PROVIDER_OR_TARIFF_NOT_ENABLED');
   if(req.body.credits!==quote.cost)return fail(res,409,'VIDEO_PRICE_CHANGED');
   const source=await app.locals.renderFlyer({...req.flyer,operation:'cp16_source',mediaId:flyerId});
   flyer=source.data?.item;
   if(source.status!==200||flyer?.creationId!==flyerId||flyer.type!=='image')return fail(res,403,'VIDEO_SCOPE_FORBIDDEN');
   // Server-owned input, fixed to one five-second animation of an approved gallery flyer.
   script={metadata:{aspect_ratio:'9:16'},scenes:[{scene:1,duration:'5s',media_prompt:flyerId,motion_prompt:'Animar flyer'}]};
  }
  if(!['validate','render'].includes(action)||!Array.isArray(script?.scenes)||!Array.isArray(clips))return fail(res,400,'INVALID_SCRIPT');
  if(action==='render'&&(!req.flyer.businessKey||req.flyer.tenantId!==req.cp16.tenantId))return fail(res,403,'BUSINESS_NOT_AUTHORIZED');
  const omni=req.body.omni===true;
  const direct=req.body.direct===true;
  if(direct&&(!canGenerate(req)||!omni||action!=='render'||req.body.confirm!=='GEMINI_9S'||!process.env.GEMINI_API_KEY))return fail(res,403,'ADMIN_REQUIRED');
  if(omni&&!direct&&!credits.omniReady())return fail(res,503,'FRUIT_STORE_OFFLINE');
  if(omni&&(!omniScript(script)||clips.some(Boolean)))return fail(res,400,'INVALID_SCRIPT');
  const id=key(req.flyer,requestId);
  const engine=(flyer||omni)?'omni':'local';
  const hash=createHash('sha256').update(JSON.stringify([script,clips,omni,direct,flyerId])).digest('hex');
  if(action==='render'){
   if(typeof requestId!=='string'||!uuid.test(requestId)||clips.length!==script.scenes.length||
     clips.some(x=>x!==null&&(typeof x!=='string'||!isLocal(x))))return fail(res,400,'INVALID_CLIP');
   const old=jobs.get(id);
   if(old)return old.hash===hash?reply(res,old.result):fail(res,409,'REQUEST_CONFLICT');
   if(busy.has(engine))return fail(res,429,'FRUIT_BUSY');
   busy.add(engine);
  }
  if(validating>=2){if(action==='render')busy.delete(engine);return fail(res,429,'FRUIT_BUSY')}
  validating++;
  let summary;
  try{summary=await validateScript(script)}
  catch(e){
   if(action==='render')busy.delete(engine);
   return e.message.startsWith('INVALID_SCRIPT')?fail(res,400,'INVALID_SCRIPT'):fail(res,503,'PYTHON_UNAVAILABLE');
  }finally{validating--}
  if(action==='validate')return reply(res,{summary,fruitDirect:canGenerate(req)});
  if(!flyer&&!omni&&String(script.metadata?.visual||'').trim()&&script.metadata.visual!=='Manzana y Pera'&&!clips.every(Boolean)){
   busy.delete(engine);return fail(res,400,'CUSTOM_REQUIRES_GEMINI');
  }
  if(summary.seconds>120||summary.scenes>30){
   busy.delete(engine);return fail(res,400,'FRUIT_LIMIT');
  }
  if(direct){
   try{
    const claim=await credits.ledger(app.locals.vspQaPool,req.flyer,async db=>{
     await db.query('CREATE TABLE IF NOT EXISTS vsp_fruta_direct(id uuid PRIMARY KEY, tenant_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now())');
     const r=await db.query("INSERT INTO vsp_fruta_direct(id,tenant_id) SELECT $1,$2 WHERE NOT EXISTS(SELECT 1 FROM vsp_fruta_direct WHERE tenant_id=$2 AND created_at>now()-interval '1 minute') ON CONFLICT DO NOTHING RETURNING id",[requestId,req.flyer.tenantId]);
     return r.rows.length===1;
    });
    if(claim!==true){busy.delete(engine);return fail(res,429,'FRUIT_BUSY')}
   }catch{busy.delete(engine);return fail(res,503,'FRUIT_STORE_OFFLINE')}
  }
  const metered=!direct&&(!!flyer||omni||(!credits.live()&&credits.enabled()));
  if(metered){
   try{
    if(req.body.credits!==credits.charge(summary.seconds)){
     busy.delete(engine);return fail(res,409,'FRUIT_QUOTE_REQUIRED');
    }
    if(await credits.reserve(app.locals.vspQaPool,req.flyer,requestId,summary.seconds,wallet?.(req))!==true){
     busy.delete(engine);return fail(res,402,'FRUIT_INSUFFICIENT');
    }
   }catch(e){
    busy.delete(engine);
    if(e.message==='FRUIT_INSUFFICIENT')return fail(res,402,e.message);
    if(e.message==='HOLD_CONFLICT')return fail(res,409,'FRUIT_BUSY');
    return fail(res,503,'FRUIT_STORE_OFFLINE');
   }
  }
  const finalize=()=>credits.finalize(app.locals.vspQaPool,req.flyer,requestId,wallet?.(req)).catch(e=>{
   console.warn('[VSP-VIDEO] reconciliation pending',/^WALLET_UNAVAILABLE_\d+$/.test(e.message)?e.message:'STORE_ERROR');
  });
  const job={hash,result:{state:'processing',summary}};
  jobs.set(id,job);
  produce({direct,omni,metered,flyer,script,clips,scope:req.flyer,requestId,summary,media:app.locals.renderFlyer,run})
   .then(async mediaId=>{
    if(metered)await finalize();
    job.result={state:'saved',mediaId,summary};
   })
   .catch(async e=>{
    if(metered&&(flyer||omni)&&uncertainDelivery(e)){
     job.result={state:'uncertain',code:'DELIVERY_UNCONFIRMED'};
     console.warn('[VSP-VIDEO]',engine,'DELIVERY_UNCONFIRMED');
     return;
    }
    if(metered){
     await credits.ledger(app.locals.vspQaPool,req.flyer,db=>credits.settle(db,req.flyer,requestId,false))
       .catch(()=>console.warn('[VSP-VIDEO] release pending'));
     await finalize();
    }
    if(/^OMNI_(HTTP_\d{3}|INCOMPLETE|INVALID_AUDIO|INVALID_MP4|FORMAT)$|^VIDEO_PROVIDER_(FAILED|HTTP_\d{3})$/.test(e.message))
     console.warn('[VSP-VIDEO]',engine,e.message);
    const known=['INVALID_CLIP','CLIP_UNAVAILABLE','CLIPS_TOO_LARGE','OUTPUT_TOO_LARGE','SAVE_FAILED'];
    const provider=flyer&&/^OMNI_/.test(e.message)?'OMNI_FLYER_FAILED':null;
    job.result={state:'failed',code:provider||(known.includes(e.message)?e.message:'RENDER_FAILED')};
    console.warn('[frutanovelas]',job.result.code);
   }).finally(()=>{
    busy.delete(engine);setTimeout(()=>jobs.delete(id),1800000).unref()});
  return reply(res,job.result);
 });
 app.get(base+'/:requestId',...cp16.guard,guard,async(req,res)=>{
  const job=jobs.get(key(req.flyer,req.params.requestId));
  if(job)return reply(res,job.result);
  if(!uuid.test(req.params.requestId))return fail(res,404,'FRUIT_JOB_NOT_FOUND');
  try{
   const previous=await credits.videoState(app.locals.vspQaPool,req.flyer,req.params.requestId);
   return previous?.state?reply(res,previous):fail(res,404,'FRUIT_JOB_NOT_FOUND');
  }catch{return fail(res,503,'FRUIT_STORE_OFFLINE')}
 });
}
module.exports={mount,directPrompt,omniScript,uncertainDelivery};

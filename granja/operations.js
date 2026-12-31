'use strict';
const {invalid}=require('./providers');
const MIB=1024*1024;
const MAX_FILE=8*MIB, MAX_BATCH=12*MIB, MAX_FILES=5;
const MAX_BOT_FILES=10, MAX_TENANT_BYTES=50*MIB, MAX_GLOBAL_BYTES=200*MIB;
const ZONE='America/Merida';
const MAX_TARGETS=20;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIONS=['publicar','responder','seguimiento','verificar','promocion','revision','otra'];
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function localParts(value){
  const p=Object.fromEntries(dateFormat.formatToParts(new Date(value)).map(x=>[x.type,x.value]));
  return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
}
function localInstant(date,time){
  if(typeof date!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(date)||typeof time!=='string'||!/^\d{2}:\d{2}$/.test(time))throw invalid('FECHA_HORA_INVALIDA');
  const naive=Date.parse(date+'T'+time+':00Z');
  if(!Number.isFinite(naive))throw invalid('FECHA_HORA_INVALIDA');
  const observed=localParts(naive);
  const offset=Date.parse(observed.date+'T'+observed.time+':00Z')-naive;
  const actual=naive-offset, round=localParts(actual);
  if(round.date!==date||round.time!==time)throw invalid('FECHA_HORA_INVALIDA');
  return new Date(actual).toISOString();
}
function monthBounds(month){
  if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw invalid('FECHA_HORA_INVALIDA');
  const [y,m]=month.split('-').map(Number);
  const next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);
  return [localInstant(month+'-01','00:00'),localInstant(next+'-01','00:00')];
}
function actionFields(body,now=Date.now()){
  if(!body||typeof body.botId!=='string'||!ACTIONS.includes(body.action)||typeof body.instructions!=='string')throw invalid('ACCION_INVALIDA');
  const instructions=body.instructions.trim();
  if(!instructions||instructions.length>1000)throw invalid('ACCION_INVALIDA');
  const scheduledAt=localInstant(body.date,body.time);
  if(Date.parse(scheduledAt)<now&&body.requestId===undefined)throw invalid('FECHA_PASADA');
  const botIds=body.botIds??[body.botId];
  if(!Array.isArray(botIds)||!botIds.length||botIds.length>MAX_TARGETS||botIds[0]!==body.botId||botIds.some(id=>typeof id!=='string'||!UUID.test(id)))throw invalid('PAGINAS_INVALIDAS');
  if(new Set(botIds.map(id=>id.toLowerCase())).size!==botIds.length)throw invalid('PAGINA_DUPLICADA');
  const requestId=body.requestId??null;
  if(requestId!==null&&(typeof requestId!=='string'||!UUID.test(requestId)))throw invalid('DATOS_INVALIDOS');
  const fileIds=body.fileIds??[];
  if(!Array.isArray(fileIds)||fileIds.length>MAX_BOT_FILES||new Set(fileIds.filter(id=>typeof id==='string').map(id=>id.toLowerCase())).size!==fileIds.length||fileIds.some(id=>typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))throw invalid('ARCHIVO_INVALIDO');
  return {botId:body.botId.toLowerCase(),botIds:botIds.map(id=>id.toLowerCase()),action:body.action,instructions,scheduledAt,fileIds:fileIds.map(id=>id.toLowerCase()),keepFiles:body.fileIds===undefined,requestId:requestId?.toLowerCase()??null};
}
const ext=s=>s.toLowerCase().split('.').pop();
const eq=(b,o,s)=>b.subarray(o,o+s.length).equals(Buffer.from(s,'ascii'));
const ftyp=b=>b.length>=12&&eq(b,4,'ftyp');
function fileType(b,name){
  const extension=ext(name);
  if(['jpg','jpeg'].includes(extension)&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return ['foto','image/jpeg'];
  if(extension==='png'&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return ['foto','image/png'];
  if(extension==='webp'&&eq(b,0,'RIFF')&&eq(b,8,'WEBP'))return ['foto','image/webp'];
  if(['heic','heif'].includes(extension)&&ftyp(b)&&['heic','heix','mif1','hevc','hevx','msf1'].includes(b.subarray(8,12).toString()))return ['foto','image/heic'];
  if(extension==='pdf'&&eq(b,0,'%PDF-'))return ['documento','application/pdf'];
  if(extension==='txt'){try{const t=new TextDecoder('utf-8',{fatal:true}).decode(b);if(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t))return ['documento','text/plain'];}catch{}}
  if(extension==='wav'&&eq(b,0,'RIFF')&&eq(b,8,'WAVE'))return ['voz','audio/wav'];
  if(extension==='mp3'&&(eq(b,0,'ID3')||(b[0]===0xff&&(b[1]&0xe0)===0xe0)))return ['voz','audio/mpeg'];
  if(['ogg','opus'].includes(extension)&&eq(b,0,'OggS'))return ['voz','audio/ogg'];
  if(extension==='m4a'&&ftyp(b))return ['voz','audio/mp4'];
  if(['mp4','mov'].includes(extension)&&ftyp(b))return ['video',extension==='mov'?'video/quicktime':'video/mp4'];
  if(extension==='webm'&&b.subarray(0,4).equals(Buffer.from([26,69,223,163])))return ['video','video/webm'];
  throw invalid('ARCHIVO_TIPO_INVALIDO');
}
function filesOf(input){
  if(input===undefined)return [];
  if(!Array.isArray(input)||input.length>MAX_FILES)throw invalid('ARCHIVO_LIMITE');
  let total=0;
  return input.map(f=>{
    if(!f||typeof f.name!=='string'||typeof f.base64!=='string')throw invalid('ARCHIVO_INVALIDO');
    const name=f.name.trim();
    if(!name||name.length>160||/[\\/\u0000-\u001f\u007f]/.test(name)||name==='.'||name==='..')throw invalid('ARCHIVO_INVALIDO');
    if(f.base64.length>4*Math.ceil(MAX_FILE/3)||f.base64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64))throw invalid('ARCHIVO_LIMITE');
    const bytes=Buffer.from(f.base64,'base64');
    if(!bytes.length||bytes.length>MAX_FILE||bytes.toString('base64')!==f.base64)throw invalid('ARCHIVO_INVALIDO');
    if((total+=bytes.length)>MAX_BATCH)throw invalid('ARCHIVO_LIMITE');
    const [kind,mime]=fileType(bytes,name);
    return {name,kind,mime,size:bytes.length,bytes};
  });
}
module.exports={ZONE,ACTIONS,MAX_TARGETS,localInstant,localParts,monthBounds,actionFields,filesOf,MAX_FILE,MAX_BATCH,MAX_FILES,MAX_BOT_FILES,MAX_TENANT_BYTES,MAX_GLOBAL_BYTES};

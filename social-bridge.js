'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
function createVault({file,key}) {
 if(!file||!key||!/^([a-f0-9]{64})$/i.test(key)) throw Error('Vault configuration missing');
 const secret=Buffer.from(key,'hex');
 function read(){if(!fs.existsSync(file))return {};const raw=JSON.parse(fs.readFileSync(file,'utf8'));if(raw.v!==1)throw Error('Unknown vault version');const d=crypto.createDecipheriv('aes-256-gcm',secret,Buffer.from(raw.iv,'base64'));d.setAuthTag(Buffer.from(raw.tag,'base64'));return JSON.parse(Buffer.concat([d.update(Buffer.from(raw.data,'base64')),d.final()]).toString('utf8'));}
 function write(data){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',secret,iv);const bytes=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});try{fs.writeFileSync(tmp,JSON.stringify({v:1,iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),data:bytes.toString('base64')}),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}}
 function subject(id){if(typeof id!=='string'||!/^\d{1,100}$/.test(id))throw Error('Invalid subject');return id;}
 return {get(id){return read()[subject(id)]||null;},set(id,value){const data=read();data[subject(id)]=value;write(data);},remove(id){const data=read();delete data[subject(id)];write(data);}};
}
function equalSecret(a,b){if(typeof a!=='string'||typeof b!=='string'||b.length<32)return false;const digest=v=>crypto.createHash('sha256').update(v).digest();return crypto.timingSafeEqual(digest(a),digest(b));}
function mountBridge(app,{vault,verifyIdentity,serviceSecret,graph}){
 const handler=resolveSubject=>async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!equalSecret(req.get('Authorization'), 'Bearer '+serviceSecret)||!serviceSecret||serviceSecret.length<32)return res.sendStatus(401);
 try{const subject=await resolveSubject(req);if(!subject)return res.sendStatus(401);const record=await vault.get(subject);if(!record)return res.status(409).json({connected:false,reason:'REAUTH_REQUIRED'});if(record.expiresAt&&Date.now()>=record.expiresAt)return res.status(409).json({connected:false,reason:'REAUTH_REQUIRED'});let pages;try{pages=await graph('me/accounts',record.token,{fields:req.body?.includeTasks===true?'id,name,tasks':'id,name',limit:'100'});}catch(err){if(err?.metaCode===190)return res.status(409).json({connected:false,reason:'REAUTH_REQUIRED'});if(err?.metaCode===10||err?.metaCode===200)return res.status(403).json({connected:false,reason:'PERMISSIONS_REQUIRED'});throw err;}return res.json({connected:true,data:(pages.data||[]).map(p=>({id:String(p.id),name:String(p.name||''),...(req.body?.includeTasks===true?{tasks:Array.isArray(p.tasks)?p.tasks.filter(task=>typeof task==='string'):null}:{})}))});}catch{return res.status(502).json({error:'Connection could not be verified'});}
 };
 app.post('/api/social-bridge/pages',handler(req=>verifyIdentity(req.body?.identityToken)));
 app.post('/api/social-bridge/linked-pages',handler(req=>{const subject=req.body?.subject;return typeof subject==='string'&&subject!=='0'&&/^\d{1,100}$/.test(subject)?subject:null;}));
 app.post('/api/social-bridge/linked-read',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!serviceSecret||serviceSecret.length<32||!equalSecret(req.get('Authorization'),'Bearer '+serviceSecret))return res.sendStatus(401);
  const {subject,op,page}=req.body||{};
  if(typeof subject!=='string'||subject==='0'||!/^\d{1,100}$/.test(subject))return res.sendStatus(401);
  const fields={posts:['feed','id,message,created_time,permalink_url'],media:['photos','id,name,created_time,images'],videos:['videos','id,description,created_time,permalink_url'],scheduled:['scheduled_posts','id,message,scheduled_publish_time'],messages:['conversations','id,updated_time']};
  if(!Object.hasOwn(fields,op)||typeof page!=='string'||!/^\d{1,100}$/.test(page))return res.status(400).json({error:'Invalid operation'});
  try{
   const record=await vault.get(subject);
   if(!record||!record.token||(record.expiresAt&&Date.now()>=record.expiresAt))return res.status(409).json({connected:false,reason:'REAUTH_REQUIRED'});
   const list=await graph('me/accounts',record.token,{fields:'id,access_token',limit:'100'});
   const selected=Array.isArray(list.data)?list.data.find(p=>p.id===page):null;
   if(!selected?.access_token)return res.status(403).json({error:'Page not authorized'});
   const [edge,field]=fields[op];
   const result=await graph(page+'/'+edge,selected.access_token,{fields:field,limit:'50'});
   return res.json({connected:true,data:Array.isArray(result.data)?result.data:[]});
  }catch(err){
   if(err?.metaCode===190)return res.status(409).json({connected:false,reason:'REAUTH_REQUIRED'});
   if(err?.metaCode===10||err?.metaCode===200)return res.status(403).json({connected:false,reason:'PERMISSIONS_REQUIRED'});
   return res.status(502).json({error:'Connection could not be verified'});
  }
 });

}
function createRemoteVault({url,key,serviceSecret,fetcher=fetch}){
 const target=new URL(url);
 if(target.protocol!=='https:'||target.username||target.password||!key||!/^[a-f0-9]{64}$/i.test(key)||!serviceSecret||serviceSecret.length<32)throw Error('Remote vault configuration missing');
 const secret=Buffer.from(key,'hex');
 function validate(subject){if(typeof subject!=='string'||!/^\d{1,100}$/.test(subject))throw Error('Invalid subject');}
 async function request(body){const r=await fetcher(target,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+serviceSecret,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Vault unavailable');return r.json();}
 return {async get(subject){validate(subject);const {ciphertext}=await request({op:'get',subject});if(ciphertext===null)return null;const [v,iv,tag,data]=ciphertext.split('.');if(v!=='v1')throw Error('Invalid vault format');const d=crypto.createDecipheriv('aes-256-gcm',secret,Buffer.from(iv,'base64url'));d.setAAD(Buffer.from(subject));d.setAuthTag(Buffer.from(tag,'base64url'));return JSON.parse(Buffer.concat([d.update(Buffer.from(data,'base64url')),d.final()]).toString('utf8'));},async set(subject,value){validate(subject);const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',secret,iv);c.setAAD(Buffer.from(subject));const data=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);const ciphertext=['v1',iv.toString('base64url'),c.getAuthTag().toString('base64url'),data.toString('base64url')].join('.');const result=await request({op:'set',subject,ciphertext});if(result.ok!==true)throw Error('Vault write failed');}};
}
module.exports={createVault,createRemoteVault,equalSecret,mountBridge};

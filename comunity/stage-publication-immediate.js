'use strict';
// PI: readiness only. Existing gallery and CP16 authorization are authoritative.
// Identity verification is not authorization to send; no provider is called here.
const {mediaCompatible}=require('./stage-publication-schedules');
const id=/^[1-9]\d{0,18}$/;
function validate(body,business){
 if(!body||typeof body.mediaId!=='string'||!id.test(body.mediaId)||typeof body.text!=='string'||body.text.length>2200||!['post','story','reel','video'].includes(body.type)||body.consent!==true||!Array.isArray(body.targets)||!body.targets.length||body.targets.length>12||new Set(body.targets).size!==body.targets.length)return 'INVALID_PUBLICATION';
 const authorized=(business.accounts||[]).filter(a=>a.validity==='identity_verified').map(a=>a.platform+':'+a.accountId);
 if(body.targets.some(t=>typeof t!=='string'||!authorized.includes(t)))return 'CHANNEL_REQUIRED';
 if(body.targets.some(t=>t.startsWith('tiktok:'))&&body.privacy!=='SELF_ONLY')return 'TIKTOK_SANDBOX_PRIVACY_REQUIRED';
 return null;
}
function mount({app,cp16,parse,call,stageFail}){
 app.post(cp16.route+'/publication-immediate/check',...cp16.guard,async(req,res)=>{
  const fail=(status,code)=>stageFail(res,status,'publication_immediate',code);
  const b=req.body,business=req.cp16.business;
  const invalid=validate(b,business);
  if(invalid)return fail(invalid==='CHANNEL_REQUIRED'?403:400,invalid);
  try{
   const source=await call('comunity',{operation:'cp16_source',session:parse(req).session,tenantId:req.cp16.tenantId,brandId:business.brandId,businessKey:business.key,mediaId:b.mediaId});
   if(source.status!==200||source.data?.ok!==true)return fail([403,404].includes(source.status)?source.status:503,'MEDIA_UNAVAILABLE');
   if(!mediaCompatible(source.data.item,b))return fail(400,'MEDIA_FORMAT_INVALID');
   return res.set('Cache-Control','no-store').json({ok:true,mediaId:b.mediaId,dispatchEnabled:false,published:false,targets:b.targets.map(target=>({target,code:'Permiso de publicación y motor pendientes de validación'}))});
  }catch{return fail(503,'PUBLICATION_CHECK_UNAVAILABLE')}
 });
}
module.exports={validate,mount};

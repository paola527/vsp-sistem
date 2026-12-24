'use strict';
const {prepare,stamp}=require('./flyer-media');
const numeric=/^[1-9]\d{0,18}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function mountFlyers({app,base,authenticate,access,cp16,creative,stageFail,hasBrand,geminiRouter}){
 const send=(res,data)=>res.set('Cache-Control','no-store').json(data);
 const reject=(res,r)=>stageFail(res,[400,401,403,404,409,429,503].includes(r.status)?r.status:502,
   'creative',r.data?.code||'UPSTREAM_'+r.status);
 const forward=async(req,res,operation,extra={})=>{
  const result=await creative(req,{operation,...req.flyer,...extra});
  return result.status===200&&result.data?.ok?send(res,result.data):reject(res,result);
 };
 const guard=(req,res,next)=>{
  if(req.vspSession.source!=='comunity')return stageFail(res,403,'creative','LIVE_SOURCE_REQUIRED');
  const tenant=req.vspSession.tenants.find(t=>String(t.id)===req.params.tenantId);
  if(!['owner','admin'].includes(tenant?.role))return stageFail(res,403,'creative','TENANT_FORBIDDEN');
  const active=req.cp16?.business;
  const brandId=active?.brandId||req.body?.brandId||req.query.brandId;
  if((brandId!==undefined&&(typeof brandId!=='string'||!numeric.test(brandId)||!hasBrand(req,brandId)))||
    (active&&req.body?.brandId&&String(req.body.brandId)!==String(active.brandId)))
   return stageFail(res,403,'creative','BRAND_FORBIDDEN');
  req.flyer={tenantId:req.params.tenantId,brandId:brandId?String(brandId):undefined,businessKey:active?.key};
  next();
 };
 async function setStyle(req,res){
  const {logo,color,style}=req.body||{};
  if(!req.flyer.brandId||typeof color!=='string'||(color&&!/^#[0-9a-f]{6}$/i.test(color))||
    typeof style!=='string'||style.length>160||typeof logo!=='string')return stageFail(res,400,'creative','INVALID_BRAND_STYLE');
  let clean='';
  try{if(logo)clean=(await prepare(logo,true)).url}
  catch{return stageFail(res,400,'creative','INVALID_BRAND_STYLE')}
  return forward(req,res,'flyer_drafts',{saveIdentity:true,logo:clean,color,style});
 }
 async function generate(req,res){
  const b=req.body||{},idea=typeof b.idea==='string'?b.idea.trim():'';
  const {requestId,aspectRatio,parentId}=b;
  if(!req.flyer.brandId||!idea||idea.length>2000||!['1:1','4:5','9:16','16:9'].includes(aspectRatio)||
    typeof requestId!=='string'||!uuid.test(requestId)||(parentId!=null&&(typeof parentId!=='string'||!numeric.test(parentId))))
   return stageFail(res,400,'creative','INVALID_FLYER_INPUT');
  const input={...req.flyer,requestId,idea,aspectRatio,parentId,regenerate:b.regenerate===true,
   mode:['style_transform','fresh_regeneration'].includes(b.mode)?b.mode:undefined};
  let photo;
  try{
   if(b.photo!==undefined){const prepared=await prepare(b.photo);photo=prepared.url;input.photoHash=prepared.hash}
  }catch{return stageFail(res,400,'creative','INVALID_PHOTO')}
  const result=await generateWithPlan(payload=>creative(req,payload),geminiRouter,input,photo);
  if(result.data?.code==='IMAGE_GENERATION_FAILED')return stageFail(res,result.status,'creative_provider',result.data.code);
  return result.status===200&&result.data?.ok?send(res,result.data):reject(res,result);
 }
 for(const [prefix,middleware] of [[base,[authenticate,access]],[cp16.route,cp16.guard]]){
  const path=prefix+'/creative/flyer';
  app.post(path,...middleware,guard,generate);
  app.post(path+'/style',...middleware,guard,setStyle);
  app.get(path+'/drafts',...middleware,guard,(req,res)=>forward(req,res,'flyer_drafts'));
  app.get(path+'/:creationId',...middleware,guard,(req,res)=>forward(req,res,'flyer_recover',{creationId:req.params.creationId}));
  for(const op of ['approve','save']){
   app.post(path+'/:creationId/'+op,...middleware,guard,(req,res)=>{
    if(!numeric.test(req.params.creationId))return stageFail(res,400,'creative','INVALID_CREATION');
    return forward(req,res,'flyer_'+op,{creationId:req.params.creationId,name:req.body?.name,motion:req.body?.motion});
   });
  }
 }
 require('./fruta/routes').mount({app,cp16,guard,stageFail,creative});
 app.get(cp16.route+'/creative/engines',...cp16.guard,guard,async(req,res)=>{
  const {availability}=require('./campaign-planner');
  const engines=availability(app.locals.creativeModelStatus);
  engines.seedance=await require('./byteplus').generationStatus(app.locals.vspQaPool,engines.seedance);
  return send(res,{ok:true,engines});
 });
 const gallery=cp16.route+'/creative/gallery';
 app.get(gallery,...cp16.guard,guard,(req,res)=>forward(req,res,'cp16_gallery'));
 app.get(gallery+'/:mediaId',...cp16.guard,guard,(req,res)=>forward(req,res,'cp16_source',{mediaId:req.params.mediaId}));
 app.post(cp16.route+'/creative/sizes',...cp16.guard,guard,async(req,res)=>{
  const {name,url}=req.body||{};
  if(typeof name!=='string'||!name.trim()||name.length>140||typeof url!=='string'||url.length>14000000||
     !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url))return stageFail(res,400,'creative','INVALID_MEDIA');
  try{return send(res,{ok:true,copies:await require('./media-sizes').sizeCopies(url,name)})}
  catch{return stageFail(res,400,'creative','MEDIA_FORMAT_INVALID')}
 });
 app.post(gallery,...cp16.guard,guard,(req,res)=>{
  const {name,url,requestId}=req.body||{};
  if(!uuid.test(requestId)||typeof name!=='string'||!name.trim()||name.length>140||
     typeof url!=='string'||url.length>14000000||!/^data:(image\/(png|jpeg|webp)|video\/(mp4|quicktime|webm));base64,[A-Za-z0-9+/]+={0,2}$/.test(url))
   return stageFail(res,400,'creative','INVALID_MEDIA');
  return forward(req,res,'cp16_save',{mode:'import',name,url,requestId});
 });
}
// The same provider path runs in the authenticated HTTP route and the isolated deployment check.
async function generateWithPlan(store,geminiRouter,input,photo){
  const {requestId,idea,aspectRatio}=input;
  const lookup=await store({operation:'flyer_lookup',...input});
  if(lookup.status!==200||!lookup.data?.ok)return lookup;
  if(lookup.data.found)return {status:200,data:{...lookup.data,requestId,replayed:true}};
  if(lookup.data.found!==false||!Number.isInteger(lookup.data.quota?.remaining)||lookup.data.quota.remaining<1)
   return {status:409,data:{ok:false,code:'SUBSCRIPTION_UNCONFIRMED'}};
  input={...input,leaseId:lookup.data.leaseId};
  let image;
  try{
   const {sourceImage,kit}=lookup.data;
   image=await geminiRouter.generateFlyerImage({idea,aspectRatio,sourceImage:input.regenerate||input.mode==='style_transform'?undefined:sourceImage,photo,mode:input.mode,hasLogo:!!kit?.logo});
   image=await stamp(image,kit?.logo);
   await require('./flyer-media').verifyImage(image);
  }catch(e){
   await store({operation:'flyer_release',...input});
   const providerError=/^IMAGE_PROVIDER_HTTP_\d{3}$/.test(e?.message)?e.message:'IMAGE_GENERATION_FAILED';
   console.warn('[render-flyer]',providerError);
   return {status:[400,429,503].includes(e?.status)?e.status:502,data:{ok:false,code:'IMAGE_GENERATION_FAILED'}};
  }
  const imageUrl='data:'+image.mimeType+';base64,'+image.base64;
  const result=await store({operation:'flyer_commit',...input,imageUrl});
  if(result.status!==200||!result.data?.ok){
   await store({operation:'flyer_release',...input});
   return result;
  }
  return {status:200,data:{...result.data,imageUrl,requestId,optimizer:image.optimizer}};
}
module.exports={mountFlyers,generateWithPlan};

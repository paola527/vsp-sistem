'use strict';
const {prepare,stamp}=require('./flyer-media');
const numeric=/^[1-9]\d{0,18}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function mountFlyers({app,base,authenticate,access,cp16,parse,call,stageFail,hasBrand,geminiRouter}){
 const send=(res,data)=>res.set('Cache-Control','no-store').json(data);
 const reject=(res,r)=>stageFail(res,[400,401,403,404,409,429,503].includes(r.status)?r.status:502,
   'creative',r.data?.code||'UPSTREAM_'+r.status);
 const forward=async(req,res,operation,extra={})=>{
  const result=await call('comunity',{operation,...req.flyer,...extra});
  return result.status===200&&result.data?.ok?send(res,result.data):reject(res,result);
 };
 const guard=(req,res,next)=>{
  if(req.vspSession.source!=='comunity')return stageFail(res,403,'creative','LIVE_SOURCE_REQUIRED');
  const active=req.cp16?.business;
  const brandId=active?.brandId||req.body?.brandId||req.query.brandId;
  if((brandId!==undefined&&(typeof brandId!=='string'||!numeric.test(brandId)||!hasBrand(req,brandId)))||
    (active&&req.body?.brandId&&String(req.body.brandId)!==String(active.brandId)))
   return stageFail(res,403,'creative','BRAND_FORBIDDEN');
  req.flyer={session:parse(req).session,tenantId:req.params.tenantId,brandId:brandId?String(brandId):undefined,businessKey:active?.key};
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
  const input={...req.flyer,requestId,idea,aspectRatio,parentId};
  let photo;
  try{
   if(b.photo!==undefined){const prepared=await prepare(b.photo);photo=prepared.url;input.photoHash=prepared.hash}
  }catch{return stageFail(res,400,'creative','INVALID_PHOTO')}
  const lookup=await call('comunity',{operation:'flyer_lookup',...input});
  if(lookup.status!==200||!lookup.data?.ok)return reject(res,lookup);
  if(lookup.data.found)return send(res,{...lookup.data,requestId,replayed:true});
  if(lookup.data.found!==false||!Number.isInteger(lookup.data.quota?.remaining)||lookup.data.quota.remaining<1)
   return stageFail(res,409,'creative','SUBSCRIPTION_UNCONFIRMED');
  let image;
  try{
   const {sourceImage,kit}=lookup.data;
   image=await geminiRouter.generateFlyerImage({idea,aspectRatio,sourceImage:b.regenerate===true||b.mode==='style_transform'?undefined:sourceImage,photo,mode:b.mode,optimize:!!req.cp16});
   image=await stamp(image,kit?.logo);
  }catch(e){
   await call('comunity',{operation:'flyer_release',...input});
   return stageFail(res,[400,429,503].includes(e?.status)?e.status:502,'creative_provider','IMAGE_GENERATION_FAILED');
  }
  const imageUrl='data:'+image.mimeType+';base64,'+image.base64;
  const result=await call('comunity',{operation:'flyer_commit',...input,imageUrl});
  if(result.status!==200||!result.data?.ok)return reject(res,result);
  return send(res,{...result.data,imageUrl,requestId,optimizer:image.optimizer});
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
 const gallery=cp16.route+'/creative/gallery';
 app.get(gallery,...cp16.guard,guard,(req,res)=>forward(req,res,'cp16_gallery'));
 app.get(gallery+'/:mediaId',...cp16.guard,guard,(req,res)=>forward(req,res,'cp16_source',{mediaId:req.params.mediaId}));
 app.post(gallery,...cp16.guard,guard,(req,res)=>{
  const {name,url,requestId}=req.body||{};
  if(!uuid.test(requestId)||typeof name!=='string'||!name.trim()||name.length>140||
     typeof url!=='string'||url.length>14000000||!/^data:(image\/(png|jpeg|webp)|video\/(mp4|quicktime|webm));base64,[A-Za-z0-9+/]+={0,2}$/.test(url))
   return stageFail(res,400,'creative','INVALID_MEDIA');
  return forward(req,res,'cp16_save',{mode:'import',name,url,requestId});
 });
}
module.exports={mountFlyers};

'use strict';
// Called exclusively inside the existing immediate-publication reservation.
const valid=id=>typeof id==='string'&&/^[1-9]\d{0,31}$/.test(id);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const uncertain=()=>({status:'uncertain',code:'PROVIDER_RESPONSE_UNCERTAIN'});
const rejected=()=>({status:'rejected',code:'META_PROVIDER_REJECTED'});
const published=externalId=>({status:'published',externalId});
async function publish({config,grant,text,kind,images=[],movie,request=fetch,sleep=wait}){
 const {pageToken,pageId,igId}=grant;
 if(!valid(pageId)||!pageToken||!/^v\d+\.\d+$/.test(config?.version||'')||
    !['carousel','reel','story'].includes(kind)||igId!==undefined&&!valid(igId))return rejected();
 const root='https://graph.facebook.com/'+config.version+'/';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),95000);
 let final=false;
 async function call(url,body,headers){
  const r=await request(url,{method:body?'POST':'GET',redirect:'error',signal:controller.signal,
   headers:headers||{Authorization:'Bearer '+pageToken},body});
  const data=await r.json();
  if(!r.ok||data?.error)throw Object.assign(Error('GRAPH_ERROR'),{refused:r.status>=400&&r.status<500&&![408,429].includes(r.status)});
  return data;
 }
 function post(path,fields){
  return call(root+path,new URLSearchParams(fields));
 }
 async function ready(id){
  for(let i=0;i<10;i++){
   const result=await call(root+id+'?fields=status_code');
   if(result.id!==id)throw Error();
   if(result.status_code==='FINISHED')return;
   if(result.status_code!=='IN_PROGRESS')throw Error();
   await sleep(3000);
  }
  throw Error();
 }
 async function upload(id){
  const path=igId?'ig-api-upload':'video-upload';
  // Never forward credentials to a URL taken from a provider response.
  const r=await call('https://rupload.facebook.com/'+path+'/'+config.version+'/'+id,movie,{
   Authorization:'OAuth '+pageToken,'Content-Type':'application/octet-stream',offset:'0',file_size:String(movie.length)});
  if(r.success!==true)throw Error();
 }
 try{
  if(kind==='carousel'&&(images.length<5||images.length>8))return rejected();
  if(kind!=='carousel'&&(!Buffer.isBuffer(movie)||!movie.length))return rejected();
  if(igId){
   let parent;
   if(kind==='carousel'){
    const ids=[];
    for(const url of images){
     const child=await post(igId+'/media',{image_url:url,is_carousel_item:'true'});
     if(!valid(child.id)||ids.includes(child.id))return uncertain();
     ids.push(child.id);
    }
    for(const id of ids)await ready(id);
    parent=await post(igId+'/media',{media_type:'CAROUSEL',children:ids.join(','),caption:text});
   }else{
    parent=await post(igId+'/media',{media_type:kind==='reel'?'REELS':'STORIES',upload_type:'resumable',
     ...(kind==='reel'?{caption:text}:{})});
    if(!valid(parent.id))return uncertain();
    await upload(parent.id);
   }
   if(!valid(parent.id))return uncertain();
   await ready(parent.id);
   final=true;
   const result=await post(igId+'/media_publish',{creation_id:parent.id});
   return valid(result.id)?published(result.id):uncertain();
  }
  if(kind==='carousel'){
   const form=new URLSearchParams({message:text}),ids=new Set();
   for(const [i,img] of images.entries()){
    const data=new FormData();
    data.set('published','false');
    data.set('source',new Blob([img],{type:'image/jpeg'}),'card.jpg');
    const r=await call(root+pageId+'/photos',data);
    if(!valid(r.id)||ids.has(r.id))return uncertain();
    ids.add(r.id);
    form.set('attached_media['+i+']',JSON.stringify({media_fbid:r.id}));
   }
   final=true;
   const result=await call(root+pageId+'/feed',form);
   return typeof result.id==='string'&&result.id.startsWith(pageId+'_')&&valid(result.id.split('_')[1])&&result.id.split('_').length===2?published(result.id):uncertain();
  }
  const edge=pageId+(kind==='reel'?'/video_reels':'/video_stories');
  const session=await post(edge,{upload_phase:'start'});
  const id=session.video_id;
  if(!valid(id))return uncertain();
  await upload(id);
  final=true;
  const result=await post(edge,{upload_phase:'finish',video_id:id,...(kind==='reel'?{video_state:'PUBLISHED',description:text,is_ai_generated:'true'}:{})});
  if(result.success!==true)return uncertain();
  if(kind==='story')return valid(result.post_id)?published(result.post_id):uncertain();
  for(let i=0;i<10;i++){
   const r=await call(root+id+'?fields=status');
   if(r.id!==id)return uncertain();
   const p=r.status?.publishing_phase;
   if(p?.status==='completed'&&p.publish_status==='published')return published(id);
   await sleep(3000);
  }
  return uncertain();
 }catch(error){
  return error.refused&&!final?rejected():uncertain();
 }finally{clearTimeout(timer)}
}
module.exports={publish};

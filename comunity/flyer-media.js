'use strict';
const sharp=require('sharp');
const {createHash}=require('node:crypto');

function decode(data,max){
 if(typeof data!=='string'||data.length>max)throw Error('INVALID_UPLOAD');
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
 if(!match)throw Error('INVALID_UPLOAD');
 return sharp(Buffer.from(match[2],'base64'),{limitInputPixels:18000000,failOn:'error'});
}
async function prepare(data,logo=false){
 const image=decode(data,logo?1100000:3000000);
 if(!['png','jpeg','webp'].includes((await image.metadata()).format))throw Error('INVALID_UPLOAD');
 const side=logo?512:1600;
 const resized=image.rotate().resize(side,side,{fit:'inside',withoutEnlargement:true});
 const bytes=await (logo?resized.webp({quality:94}):resized.flatten({background:'#fff'}).jpeg({quality:90})).toBuffer();
 const url='data:image/'+(logo?'webp':'jpeg')+';base64,'+bytes.toString('base64');
 if(url.length>(logo?700000:3000000))throw Error('INVALID_UPLOAD');
 return {url,hash:createHash('sha256').update(bytes).digest('hex')};
}
// Use the original artwork for the logo. Never ask an image model to draw it.
async function stamp(image,logo){
 if(!logo)return image;
 const base=sharp(Buffer.from(image.base64,'base64'),{limitInputPixels:18000000});
 const {width,height}=await base.metadata();
 const unit=Math.min(width,height);
 if(!unit||unit<64)throw Error('INVALID_IMAGE');
 const w=Math.round(unit*.19),h=Math.round(unit*.105),pad=Math.round(unit*.012),space=Math.round(unit*.03);
 const mark=decode(logo,700000);
 const {channels}=await mark.clone().removeAlpha().stats();
 const bg=channels.slice(0,3).every(c=>c.mean>205)?'#152338':'#ffffff';
 const badge=await mark.resize(w,h,{fit:'contain',background:bg}).flatten({background:bg})
  .extend({top:pad,bottom:pad,left:pad,right:pad,background:bg}).png().toBuffer();
 const composed=base.composite([{input:badge,left:width-space-w-pad*2,top:height-space-h-pad*2}]);
 let bytes=await composed.png().toBuffer(),mimeType='image/png';
 if(bytes.length>9000000){bytes=await sharp(bytes).jpeg({quality:94}).toBuffer();mimeType='image/jpeg'}
 if(bytes.length>9000000)throw Error('IMAGE_TOO_LARGE');
 return {...image,base64:bytes.toString('base64'),mimeType};
}
// Fully decode provider bytes before issuing a receipt, including images without a logo.
async function verifyImage({mimeType,base64}){
 if(typeof base64!=='string'||base64.length>12000000||base64.length%4)throw Error('INVALID_IMAGE');
 const bytes=Buffer.from(base64,'base64');
 const img=sharp(bytes,{limitInputPixels:18000000,failOn:'error'});
 const {format,width,height,pages}=await img.metadata();
 if('image/'+format!==mimeType||!width||!height||(pages||1)!==1)throw Error('INVALID_IMAGE');
 await img.resize(8,8,{fit:'fill'}).raw().toBuffer();
 return {width,height,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
module.exports={prepare,stamp,verifyImage};

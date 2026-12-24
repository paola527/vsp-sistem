'use strict';
// Size copies of an approved image. Reuses the campaign frame renderer: whole design, blurred bleed,
// no provider call and no credits. The original is never modified.
const {createHash}=require('node:crypto');
const {adapt}=require('./campaign-media');
const sizes=[['feed','4:5','1080x1350'],['story','9:16','1080x1920'],['square','cuadrada','1080x1080'],['landscape','horizontal','1200x628']];

async function sizeCopies(url,name){
 const copies=[];
 for(const [slot,label,size] of sizes){
  const copy=await adapt(slot,url);
  const title=String(name).trim().slice(0,120)+' · '+label;
  // Same image and name give the same id, so a retry does not duplicate the Gallery item.
  const h=createHash('sha256').update(JSON.stringify([title,copy])).digest('hex');
  copies.push({size,name:title,url:copy,requestId:[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20,32)].join('-')});
 }
 return copies;
}

// Instagram's API stops at 4:5. Gemini's 4:5 arrives slightly taller, so only that case gets a 4:5 copy.
async function instagramSource(item,width,height){
 const ratio=width/height;
 if(ratio>=.8||ratio<.8*.97)return item;
 return {...item,url:await adapt('feed',item.url)};
}
module.exports={sizeCopies,instagramSource};

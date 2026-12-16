'use strict';
// A pasted URL is an identifier, not an authorization or a URL to fetch.
const hosts={facebook:['facebook.com','www.facebook.com','m.facebook.com'],instagram:['instagram.com','www.instagram.com'],tiktok:['tiktok.com','www.tiktok.com','m.tiktok.com'],youtube:['youtube.com','www.youtube.com','m.youtube.com'],telegram:['t.me','www.t.me','telegram.me','www.telegram.me']};
function parseTarget(platform,raw){
 if(!Object.hasOwn(hosts,platform)||typeof raw!=='string'||raw.length>1000)throw Error('ACCOUNT_LINK_INVALID');
 let u;try{u=new URL(raw.trim())}catch{throw Error('ACCOUNT_LINK_INVALID')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||!hosts[platform].includes(u.hostname)||u.hash)throw Error('ACCOUNT_LINK_INVALID');
 const path=u.pathname.replace(/\/$/,'');let m;
 const out=(kind,value)=>({platform,kind,value:kind==='id'?value:value.toLowerCase()});
 if(platform==='facebook'){
  if(path==='/profile.php'&&/^\d{1,32}$/.test(u.searchParams.get('id')||'')&&u.searchParams.getAll('id').length===1)return out('id',u.searchParams.get('id'));
  if((m=path.match(/^\/(\d{1,32})$/)))return out('id',m[1]);
  if((m=path.match(/^\/([A-Za-z0-9.]{3,100})$/))&&!['profile.php','login','watch','reel','reels','share','groups','pages','events','marketplace','help','settings','home.php'].includes(m[1].toLowerCase()))return out('handle',m[1]);
 }
 if(platform==='instagram'&&(m=path.match(/^\/([A-Za-z0-9._]{1,30})$/))&&!['p','reel','reels','stories','explore','accounts','direct','tv'].includes(m[1].toLowerCase()))return out('handle',m[1]);
 if(platform==='tiktok'&&(m=path.match(/^\/@([A-Za-z0-9._]{1,50})$/)))return out('handle',m[1]);
 if(platform==='youtube'){
  if((m=path.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})$/)))return out('id',m[1]);
  if((m=path.match(/^\/@([\p{L}\p{N}_.-]{3,100})$/u)))return out('handle',m[1]);
  if((m=path.match(/^\/user\/([A-Za-z0-9_-]{1,100})$/)))return out('legacy',m[1]);
 }
 if(platform==='telegram'&&(m=path.match(/^\/([A-Za-z0-9_]{5,32})$/))&&!['joinchat','share','addstickers','proxy','login'].includes(m[1].toLowerCase()))return out('handle',m[1]);
 throw Error('ACCOUNT_LINK_INVALID');
}
const sameHandle=(value,handle)=>typeof handle==='string'&&handle.replace(/^@/,'').toLowerCase()===value;
function one(accounts){if(accounts.length!==1)throw Error('ACCOUNT_LINK_MISMATCH');return accounts;}
function matchTarget(target,accounts){
 if(!target)return accounts;
 return one(accounts.filter(a=>target.kind==='id'?a.accountId===target.value:target.kind==='handle'&&sameHandle(target.value,a.handle)));
}
function selectMeta(target,pages,instagram){
 const matches=target.platform==='facebook'?pages.filter(p=>{
  if(target.kind==='id')return p.id===target.value;
  try{const verified=parseTarget('facebook',p.link);return verified.kind==='handle'&&verified.value===target.value}catch{return false}
 }):instagram.filter(i=>sameHandle(target.value,i.username));
 const chosen=one(matches)[0];
 const pageId=target.platform==='facebook'?chosen.id:chosen.fbPageId;
 const selectedPages=one(pages.filter(p=>p.id===pageId)).map(({id,name})=>({id,name}));
 return {pages:selectedPages,instagram:target.platform==='instagram'?[chosen]:[]};
}
module.exports={parseTarget,matchTarget,selectMeta};

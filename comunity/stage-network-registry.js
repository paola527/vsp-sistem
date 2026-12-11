'use strict';
// Read model only: persisted authorization records, not a live provider check.
const platforms=['facebook','instagram','tiktok','whatsapp','youtube','google','linkedin','x','pinterest','threads','telegram','snapchat'];
function authorizedInstagram(inventory,managed){
  if(!Array.isArray(inventory?.pages)||!Array.isArray(managed))throw Error('INVALID_NETWORK_INVENTORY');
  const accounts=new Map();
  const add=a=>{
    if(!/^\d{1,32}$/.test(String(a.ig_user_id||''))||!/^\d{1,32}$/.test(String(a.fb_page_id||''))||typeof a.ig_username!=='string'||!a.ig_username.trim())return;
    const id=String(a.ig_user_id),parent=String(a.fb_page_id);
    if(accounts.has(id)&&accounts.get(id).fb_page_id!==parent)throw Error('INSTAGRAM_LINK_CONFLICT');
    accounts.set(id,{ig_user_id:id,ig_username:a.ig_username,fb_page_id:parent});
  };
  if(inventory.metaAccount)for(const p of inventory.pages)add(p);
  for(const a of managed)add(a);
  return [...accounts.values()];
}
function networkRegistry(tenantId,inventory,instagram){
  if(!Array.isArray(inventory?.pages)||!Array.isArray(instagram))throw Error('INVALID_NETWORK_INVENTORY');
  const entries=new Map(platforms.map(platform=>[platform,{platform,status:['facebook','instagram'].includes(platform)?'not_registered':'unsupported',accounts:[]}]));
  function add(platform,id,name){
    if(typeof id!=='string'||!/^\d{1,32}$/.test(id))return;
    const entry=entries.get(platform);
    if(!entry.accounts.some(a=>a.accountId===id))entry.accounts.push({accountId:id,name:String(name||id),permissions:null,validity:'not_checked'});
    entry.status='registered';
  }
  if(inventory.metaAccount)for(const p of inventory.pages)add('facebook',p.fb_page_id,p.page_name);
  for(const a of authorizedInstagram(inventory,instagram))add('instagram',a.ig_user_id,a.ig_username);
  return {tenantId:String(tenantId),networks:[...entries.values()]};
}
module.exports={networkRegistry,authorizedInstagram};

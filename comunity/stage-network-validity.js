'use strict';
// A successful identity check proves only current access, not all granted scopes.
async function checkMetaPage({tenantId,pageId,encrypted,unseal,request,version,signal}){
 if(!encrypted)return {validity:'credential_missing'};
 try{
  const ctx=unseal(encrypted);
  if(ctx.tenantId!==tenantId||ctx.pageId!==pageId||typeof ctx.pageToken!=='string'||!ctx.pageToken)
   return {validity:'credential_mismatch'};
  const url='https://graph.facebook.com/'+version+'/me?fields=id,instagram_business_account%7Bid%7D';
  const response=await request(url,{headers:{Authorization:'Bearer '+ctx.pageToken},redirect:'error',signal});
  const body=await response.json();
  if(body?.error?.code===190)return {validity:'expired_or_revoked'};
  if([10,200].includes(body?.error?.code))return {validity:'permission_denied'};
  if(!response.ok||String(body?.id)!==pageId)return {validity:'unconfirmed'};
  return {validity:'identity_verified',instagramId:typeof body.instagram_business_account?.id==='string'?body.instagram_business_account.id:null};
 }catch{return {validity:'unconfirmed'}}
}
async function verifyRegistry({registry,instagram,credentials,unseal,request,version}){
 const facebook=registry.networks.find(n=>n.platform==='facebook'),ig=registry.networks.find(n=>n.platform==='instagram');
 const ids=[...new Set([...facebook.accounts.map(a=>a.accountId),...instagram.map(a=>a.fb_page_id).filter(id=>typeof id==='string'&&/^\d{1,32}$/.test(id))])];
 const results=new Map(),signal=AbortSignal.timeout(8500);
 let cursor=0;
 await Promise.all(Array.from({length:Math.min(4,ids.length)},async()=>{
  while(cursor<ids.length){
   const pageId=ids[cursor++];
   if(signal.aborted){results.set(pageId,{validity:'unconfirmed'});continue;}
   results.set(pageId,await checkMetaPage({tenantId:registry.tenantId,pageId,encrypted:credentials.get(pageId),unseal,request,version,signal}));
  }
 }));
 for(const a of facebook.accounts)a.validity=results.get(a.accountId)?.validity||'unconfirmed';
 for(const a of ig.accounts){
  const parent=instagram.find(i=>i.ig_user_id===a.accountId)?.fb_page_id;
  const result=results.get(parent);
  a.validity=result?.validity==='identity_verified'?(result.instagramId===a.accountId?'identity_verified':'association_unconfirmed'):result?.validity||'unconfirmed';
 }
 return registry;
}
module.exports={checkMetaPage,verifyRegistry};

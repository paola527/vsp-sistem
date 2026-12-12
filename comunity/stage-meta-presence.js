'use strict';
const crypto=require('node:crypto');
const REQUIRED=Object.freeze(['pages_show_list','pages_manage_metadata']);
const sessionKey=session=>crypto.createHash('sha256').update(String(session)).digest('hex');
const blocked=code=>({eligible:false,code,missingPermissions:[...REQUIRED]});
async function inspectGrant({token,appId,appSecret,version,ownerId,request=globalThis.fetch,now=Math.floor(Date.now()/1000)}){
 if(!token||!appId||!appSecret||!/^v\d+\.\d+$/.test(version)||!/^\d{1,32}$/.test(String(ownerId)))return blocked('GRANT_NOT_CONFIGURED');
 const base='https://graph.facebook.com/'+version;
 const read=async(url,auth)=>{const r=await request(url,{headers:{Authorization:'Bearer '+auth},redirect:'error',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('GRAPH_READ_FAILED');return r.json();};
 try{
 const debug=new URL(base+'/debug_token');debug.searchParams.set('input_token',token);
 const {data:d}=await read(debug,appId+'|'+appSecret);
 if(!d||d.is_valid!==true||String(d.app_id)!==String(appId)||String(d.user_id)!==String(ownerId)||d.type!=='USER')return blocked('GRANT_INVALID');
 if(!Number.isSafeInteger(d.expires_at)||d.expires_at<=now||!Number.isSafeInteger(d.data_access_expires_at)||d.data_access_expires_at<=now)return blocked('GRANT_EXPIRED_OR_UNKNOWN');
 const permissions=await read(base+'/me/permissions',token);
 if(!Array.isArray(permissions.data)||permissions.paging?.next||!Array.isArray(d.scopes))return blocked('PERMISSIONS_UNCONFIRMED');
 const granted=new Set(permissions.data.filter(p=>p?.status==='granted').map(p=>p.permission));
 const missingPermissions=REQUIRED.filter(p=>!granted.has(p)||!d.scopes.includes(p));
 return {granted:REQUIRED.filter(p=>!missingPermissions.includes(p)),eligible:missingPermissions.length===0,code:missingPermissions.length?'PERMISSIONS_MISSING':'PERMISSIONS_VERIFIED',missingPermissions,expiresAt:Math.min(d.expires_at,d.data_access_expires_at)};
 }catch{return blocked('GRAPH_VERIFICATION_UNAVAILABLE');}
}
// Permission verification alone never establishes authority to create a real Page.
function creationStatus(grant){return {canCreate:false,code:grant.eligible?'META_CREATION_AUTHORITY_UNVERIFIED':grant.code,permissionsVerified:grant.eligible,missingPermissions:grant.missingPermissions,expiresAt:grant.expiresAt??null};}
module.exports={inspectGrant,sessionKey,creationStatus,REQUIRED};

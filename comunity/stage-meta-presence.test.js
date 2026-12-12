'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {inspectGrant,sessionKey,creationStatus}=require('./stage-meta-presence');
const good={is_valid:true,app_id:'123',user_id:'456',type:'USER',expires_at:200,data_access_expires_at:300,scopes:['pages_show_list','pages_manage_metadata']};
function input(debug=good,permissions=[{permission:'pages_show_list',status:'granted'},{permission:'pages_manage_metadata',status:'granted'}]){
 return {token:'fake-user-token',appId:'123',appSecret:'fake-app-secret',version:'v22.0',ownerId:'456',now:100,request:async(url,init)=>{
 const u=new URL(url);assert.equal(u.origin,'https://graph.facebook.com');assert.equal(init.redirect,'error');
 if(u.pathname.endsWith('/debug_token')){assert.equal(u.searchParams.get('input_token'),'fake-user-token');assert.equal(init.headers.Authorization,'Bearer 123|fake-app-secret');return {ok:true,json:async()=>({data:debug})};}
 assert.equal(u.pathname,'/v22.0/me/permissions');assert.equal(init.headers.Authorization,'Bearer fake-user-token');return {ok:true,json:async()=>({data:permissions})};
 }};
}
test('valid user grant does not prove Page creation authorization',async()=>{const r=await inspectGrant(input());assert.equal(r.eligible,true);assert.equal(r.expiresAt,200);assert.equal(creationStatus(r).canCreate,false);assert.equal(creationStatus(r).code,'META_CREATION_AUTHORITY_UNVERIFIED');assert.doesNotMatch(JSON.stringify(r),/fake-/);});
for(const [name,change] of Object.entries({wrongApp:{app_id:'999'},wrongUser:{user_id:'999'},pageToken:{type:'PAGE'},revoked:{is_valid:false},expired:{expires_at:99},expiredData:{data_access_expires_at:99},unknownExpiry:{expires_at:0}})){
 test('rejects '+name,async()=>assert.equal((await inspectGrant(input({...good,...change}))).eligible,false));
}
test('declined or absent permissions fail closed',async()=>{const r=await inspectGrant(input(good,[{permission:'pages_show_list',status:'granted'},{permission:'pages_manage_metadata',status:'declined'}]));assert.deepEqual(r.missingPermissions,['pages_manage_metadata']);assert.equal(r.eligible,false);});
test('debug scopes must corroborate granted permissions',async()=>assert.equal((await inspectGrant(input({...good,scopes:[]}))).eligible,false));
test('provider failure fails closed',async()=>assert.equal((await inspectGrant({...input(),request:async()=>{throw Error('secret')}})).code,'GRAPH_VERIFICATION_UNAVAILABLE'));
test('session fingerprint separates grants',()=>{assert.notEqual(sessionKey('a'),sessionKey('b'));assert.match(sessionKey('a'),/^[a-f0-9]{64}$/);});

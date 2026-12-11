'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {networkRegistry}=require('./stage-network-registry');
test('network registry has 12 platforms, deduplicates, and exposes no tokens or invented permissions',()=>{
 const r=networkRegistry('21',{metaAccount:'owner',pages:[{fb_page_id:'1',page_name:'A',token:'secret'},{fb_page_id:'1',page_name:'A'}]},[{ig_user_id:'2',ig_username:'B',fb_page_id:'1',token:'secret'}]);
 assert.equal(r.tenantId,'21');assert.equal(r.networks.length,12);
 assert.deepEqual(r.networks[0].accounts,[{accountId:'1',name:'A',permissions:null,validity:'not_checked'}]);
 assert.equal(r.networks[1].status,'registered');assert.equal(r.networks[2].status,'unsupported');assert.ok(!JSON.stringify(r).includes('secret'));
});
test('network registry does not carry records from another tenant and fails on malformed data',()=>{
 const r=networkRegistry('22',{pages:[]},[]);
 assert.equal(r.networks[0].status,'not_registered');assert.equal(r.networks[1].status,'not_registered');
 assert.throws(()=>networkRegistry('22',{},[]));
});

const {checkMetaPage,verifyRegistry}=require('./stage-network-validity');
test('Meta validity distinguishes revocation, permissions and transient failure without exposing credentials',async()=>{
 const args={tenantId:'21',pageId:'1',encrypted:'cipher',unseal:()=>({tenantId:'21',pageId:'1',pageToken:'private'}),version:'v22.0'};
 for(const [body,expected] of [[{error:{code:190}},'expired_or_revoked'],[{error:{code:200}},'permission_denied'],[{error:{code:4}},'unconfirmed'],[{id:'9'},'unconfirmed'],[{id:'1'},'identity_verified']]){
  const r=await checkMetaPage({...args,request:async(url,init)=>{assert.ok(!url.includes('private'));assert.equal(init.headers.Authorization,'Bearer private');return {ok:!body.error,json:async()=>body}}});
  assert.equal(r.validity,expected);assert.ok(!JSON.stringify(r).includes('private'));
 }
 assert.equal((await checkMetaPage({...args,encrypted:null})).validity,'credential_missing');
 assert.equal((await checkMetaPage({...args,unseal:()=>({tenantId:'22',pageId:'1',pageToken:'private'}),request:()=>{throw Error('must not call')}})).validity,'credential_mismatch');
 assert.equal((await checkMetaPage({...args,request:async()=>{throw Error('timeout')}})).validity,'unconfirmed');
});
test('Instagram identity requires the exact linked account and uses only tenant-bound credentials',async()=>{
 const instagram=[{ig_user_id:'2',ig_username:'B',fb_page_id:'1'}];
 const registry=networkRegistry('21',{metaAccount:'owner',pages:[{fb_page_id:'1',page_name:'A'}]},instagram);
 const r=await verifyRegistry({registry,instagram,credentials:new Map([['1','cipher']]),unseal:()=>({tenantId:'21',pageId:'1',pageToken:'private'}),request:async()=>({ok:true,json:async()=>({id:'1',instagram_business_account:{id:'3'}})}),version:'v22.0'});
 assert.equal(r.networks[0].accounts[0].validity,'identity_verified');
 assert.equal(r.networks[1].accounts[0].validity,'association_unconfirmed');
 assert.equal(r.networks[1].accounts[0].permissions,null);
});

test('discovered Instagram is registered before page selection; duplicates merge and conflicting parents fail closed',()=>{
 const inventory={metaAccount:'owner',pages:[{fb_page_id:'1',page_name:'A',ig_user_id:'2',ig_username:'B',selected:false}]};
 const {authorizedInstagram}=require('./stage-network-registry');
 assert.equal(networkRegistry('21',inventory,[]).networks[1].status,'registered');
 assert.deepEqual(authorizedInstagram(inventory,[{ig_user_id:'2',ig_username:'B',fb_page_id:'1'}]),[{ig_user_id:'2',ig_username:'B',fb_page_id:'1'}]);
 assert.throws(()=>authorizedInstagram(inventory,[{ig_user_id:'2',ig_username:'B',fb_page_id:'3'}]),/INSTAGRAM_LINK_CONFLICT/);
 assert.equal(networkRegistry('22',{pages:inventory.pages},[]).networks[1].status,'not_registered');
});

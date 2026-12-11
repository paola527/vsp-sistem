'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {networkRegistry}=require('./stage-network-registry');
test('network registry has 12 platforms, deduplicates, and exposes no tokens or invented permissions',()=>{
 const r=networkRegistry('21',{metaAccount:'owner',pages:[{fb_page_id:'1',page_name:'A',token:'secret'},{fb_page_id:'1',page_name:'A'}]},[{ig_user_id:'2',ig_username:'B',token:'secret'}]);
 assert.equal(r.tenantId,'21');assert.equal(r.networks.length,12);
 assert.deepEqual(r.networks[0].accounts,[{accountId:'1',name:'A',permissions:null,validity:'not_checked'}]);
 assert.equal(r.networks[1].status,'registered');assert.equal(r.networks[2].status,'unsupported');assert.ok(!JSON.stringify(r).includes('secret'));
});
test('network registry does not carry records from another tenant and fails on malformed data',()=>{
 const r=networkRegistry('22',{pages:[]},[]);
 assert.equal(r.networks[0].status,'not_registered');assert.equal(r.networks[1].status,'not_registered');
 assert.throws(()=>networkRegistry('22',{},[]));
});

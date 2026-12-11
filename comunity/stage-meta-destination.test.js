'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {resolveMetaDestination:r}=require('./stage-meta-destination');
const t=(id,role,brands,pages=[])=>({id,role,brands:brands.map(id=>({id})),pages});
test('Meta destination uses authorized owner or admin, never viewer or ordering',()=>{
 assert.deepEqual(r([t('1','viewer',['4']),t('2','owner',['5'])],[{id:'9'}]),{tenantId:'2',brandId:'5'});
 assert.equal(r([t('1','viewer',['4'])],[{id:'9'}]),null);
 assert.equal(r([t('1','owner',['4','5'])],[{id:'9'}]),null);
});
test('Meta destination reuses existing page ownership; rejects ambiguous or mixed unknown pages',()=>{
 const a=t('1','owner',['4','5'],[{fbPageId:'9',brandId:'4'}]);
 const b=t('2','admin',['6'],[{fbPageId:'8',brandId:'6'}]);
 assert.deepEqual(r([b,a],[{id:'9'}]),{tenantId:'1',brandId:'4'});
 assert.equal(r([a,b],[{id:'9'},{id:'8'}]),null);
 assert.equal(r([a,b],[{id:'9'},{id:'7'}]),null);
 assert.equal(r([t('1','viewer',['4'],[{fbPageId:'9',brandId:'4'}]),b],[{id:'9'}]),null);
});

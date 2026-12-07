'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { getStoreCatalog } = require('./store-catalog');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.slice(html.indexOf('    function createStoreView('), html.indexOf('    const storeView = createStoreView('));
const createStoreView = vm.runInNewContext(source + '\ncreateStoreView');
function fixture(request, authenticated = () => true) {
  const node = () => ({children: [], textContent:'', disabled:false, append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},addEventListener(name, fn){this[name]=fn;}});
  const els = Object.fromEntries(['vsp-store-plans','vsp-store-status','vsp-store-load'].map(id=>[id,node()]));
  const view = createStoreView({request, el:id=>els[id], doc:{createElement:node}, authenticated});
  return {view, plans:els['vsp-store-plans'], status:els['vsp-store-status'], button:els['vsp-store-load']};
}
test('M34 displays server prices and quotas, without enabling purchases', async () => {
  let calls=0;
  const f=fixture(async route=>{calls++;assert.equal(route,'store/catalog');return getStoreCatalog();});
  await f.button.click();
  assert.equal(calls,1);
  assert.equal(f.plans.children.length,2);
  assert.match(f.plans.children[0].children[0].textContent,/199/);
  assert.match(f.plans.children[1].children[1].textContent,/60 flyers · 30 animaciones/);
  assert.ok(f.plans.children.every(c=>c.children[2].disabled===true));
  assert.equal(f.button.disabled,false);
});
test('M34 no session or malformed catalog does not display offers', async () => {
  const unauth=fixture(async()=>{throw Error('must not request');},()=>false);
  await unauth.view.load();
  assert.match(unauth.status.textContent,/Inicia sesión/);
  const invalid=fixture(async()=>({...getStoreCatalog(),checkoutAvailable:true}));
  await invalid.view.load();
  assert.equal(invalid.plans.children.length,0);
  assert.match(invalid.status.textContent,/bloqueada/);
});
test('M34 logout invalidates pending catalog requests', async () => {
  let resolve;
  const f=fixture(()=>new Promise(r=>{resolve=r;}));
  const pending=f.view.load();
  f.view.reset();
  resolve(getStoreCatalog());
  await pending;
  assert.equal(f.plans.children.length,0);
  assert.match(f.status.textContent,/Inicia sesión/);
  assert.equal(f.button.disabled,false);
});
test('M34 HTTP failures do not present stale plans', async () => {
  const f=fixture(async()=>{throw Error('HTTP 401');});
  await f.view.load();
  assert.equal(f.plans.children.length,0);
  assert.equal(f.status.textContent,'HTTP 401');
});

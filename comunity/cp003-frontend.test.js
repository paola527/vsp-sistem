'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
test('ESPN inline frontend parses and element identifiers are unique',()=>{
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert.ok(scripts.length);
 for(const s of scripts)new vm.Script(s[1]);
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
});
test('calendar selector uses authoritative IDs and preserves selection',()=>{
 const code=html.slice(html.indexOf('    function render() {'),html.indexOf('    byId(\'filter\').onchange'));
 const nodes={};
 function byId(id){return nodes[id]??=( {value:'',elements:{brand:{value:'22',replaceChildren(...options){this.options=options;this.value=options[0]?.value||'';}}},replaceChildren(...options){this.options=options;this.value=options[0]?.value||'';}});}
 const state={brands:[{id:11,name:'A'},{id:22,name:'B'}],rows:[]};
 const doc={createElement:()=>({append(){}})};
 const sandbox={state,byId,Option:function(text,value){this.text=text;this.value=value;},drawMonth:()=>{},document:doc};
 vm.runInNewContext(code+'\nrender();',sandbox);
 assert.deepEqual(Array.from(byId('form').elements.brand.options,x=>x.value),['11','22']);
 assert.equal(byId('form').elements.brand.value,'22');
});

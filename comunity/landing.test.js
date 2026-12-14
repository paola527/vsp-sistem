'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,'landing',n),'utf8');
test('independent landing: exact five capacities, existing access and fail-closed purchase',()=>{
 const html=read('index.html'),js=read('landing.mjs'),css=read('landing.css');
 assert.deepEqual([...html.matchAll(/name="capacity" value="(\d+)"/g)].map(m=>Number(m[1])),[1,3,5,8,10]);
 assert.match(html,/href="\/cp-ui-16#acceso"/);
 assert.match(html,/disabled>Comenzar<\/button>/);
 assert.match(js,/data\.grantsCapacity!==false/);
 assert.match(js,/cp16\/plan-request/);
 assert.match(js,/request\('register','POST'/);
 assert.match(css,/@media\(max-width:480px\)/);
 assert.match(js,/\/cp-ui-16\/globe.mjs/);
});

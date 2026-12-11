'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {stageHealth}=require('./stage-health');
test('stage health reports actual database query success without exposing details',async()=>{
 const result=await stageHealth({query:async q=>{assert.equal(q.text,'SELECT 1');return {rows:[{secret:'hidden'}]}}});
 assert.deepEqual(result,{ok:true,stage:true,databaseConfigured:true,databaseConnected:true});
});
test('stage health fails closed for missing or unreachable database',async()=>{
 assert.deepEqual(await stageHealth(null),{ok:false,stage:true,databaseConfigured:false,databaseConnected:false});
 assert.deepEqual(await stageHealth({query:async()=>{throw Error('secret')}}),{ok:false,stage:true,databaseConfigured:true,databaseConnected:false});
});

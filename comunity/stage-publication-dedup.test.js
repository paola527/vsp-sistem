'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {withScheduleLock,findDuplicate}=require('./stage-publication-schedules');
test('PP-07 holds a transaction-scoped business lock until the result is committed',async()=>{
 const calls=[]; const client={query:async(q,args)=>{calls.push([q,args]);return {rows:[]}},release:()=>calls.push(['release'])};
 const pool={connect:async()=>client};
 assert.equal(await withScheduleLock(pool,['tenant','brand','business'],async c=>{assert.equal(c,client);return 42}),42);
 assert.deepEqual(calls.map(c=>c[0]),['BEGIN','SELECT pg_advisory_xact_lock(hashtextextended($1,0))','COMMIT','release']);
 assert.deepEqual(JSON.parse(calls[1][1][0]),['publication-schedule','tenant','brand','business']);
 calls.length=0;await assert.rejects(withScheduleLock(pool,['tenant','brand','business'],async()=>{throw Error('failure')}),/failure/);
 assert.deepEqual(calls.map(c=>c[0]),['BEGIN','SELECT pg_advisory_xact_lock(hashtextextended($1,0))','ROLLBACK','release']);
});
test('PP-07 exact duplicates are scoped to tenant, brand, business and active status',async()=>{
 const row={id:'fixture',publication:{status:'blocked_provider'}};
 const client={query:async(q,args)=>{assert.match(q,/tenant_id=\$1 AND brand_id=\$2 AND publication->>'businessKey'=\$3/);assert.match(q,/request_hash=\$4/);assert.match(q,/status'='blocked_provider'/);assert.match(q,/id<>\$5::uuid/);assert.deepEqual(args,['tenant','brand','business','hash','excluded']);return {rows:[row]}}};
 assert.equal(await findDuplicate(client,['tenant','brand','business'],'hash','excluded'),row);
});

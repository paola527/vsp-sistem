'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {publicationResults}=require('./stage-publication-immediate');
const names=['facebook','instagram','tiktok','youtube','telegram','whatsapp'];
const accounts=names.map(platform=>({platform,accountId:'123',name:platform,validity:'identity_verified'}));
test('VP preview: six authorized platforms and no unverified or foreign destinations',async()=>{
 const {previewSlides,publishedPreviewSlides}=await import('./cp16/pautar.mjs');
 const s={accounts:[...accounts,{platform:'facebook',accountId:'456',name:'Unverified'}]};
 const targets=[...accounts.map(a=>a.platform+':'+a.accountId),'facebook:456','facebook:789'];
 assert.deepEqual(previewSlides(s,{targets,text:'Test',type:'post'}).map(x=>x.platform),names);
 const rows=targets.map(target=>({target,mediaId:'1',externalId:'id',status:'published'}));
 assert.equal(publishedPreviewSlides(s,rows,'1').length,6);
 assert.equal(publishedPreviewSlides(s,rows,'2').length,0);
 assert.equal(publishedPreviewSlides(s,[{...rows[0],status:'uncertain'}],'1')[0].published,false);
});
test('VP results: only provider verified nonnegative integer values; zero is not missing',async()=>{
 const {verifiedPreviewMetrics}=await import('./cp16/pautar.mjs');
 assert.deepEqual(verifiedPreviewMetrics({status:'unavailable',metrics:{likes:20}}),{});
 assert.deepEqual(verifiedPreviewMetrics({status:'verified',metrics:{likes:0,views:'123456789012345678',negative:-1,missing:null,bad:'fake',fraction:1.5}}),{likes:0,views:'123456789012345678'});
});
test('VP results: missing identity and unconfirmed send never contact a provider',async()=>{
 let calls=0;const request=async()=>{calls++;throw Error('unexpected')};
 for(const row of [{target:'facebook:456',externalId:'456_1',status:'published'},{target:'facebook:123',externalId:'123_1',status:'uncertain'},{target:'telegram:123',externalId:'-100:1',status:'published'},{target:'whatsapp:123',externalId:'wamid.test',status:'published'}]){
  assert.deepEqual(await publicationResults({row,business:{accounts},request}),{status:'unavailable',metrics:{}});
 }
 assert.equal(calls,0);
});
test('VP results: YouTube owner and video ID must match; preserves real zero count',async()=>{
 const row={target:'youtube:123',externalId:'abcdefghijk',status:'published'};
 const args={row,business:{accounts},networkGrant:async()=>({accessToken:'test'})};
 const request=channelId=>async()=>({ok:true,json:async()=>({items:[{id:row.externalId,snippet:{channelId,description:'Actual'},statistics:{viewCount:'0',likeCount:'2'}}]})});
 assert.equal((await publicationResults({...args,request:request('456')})).status,'unavailable');
 const result=await publicationResults({...args,request:request('123')});
 assert.equal(result.status,'verified');assert.equal(result.metrics.views,'0');assert.equal(result.metrics.comments,null);
});

test('VP frozen preview uses CSP-compatible stylesheet and retains all six colors and touch scrolling',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const read=x=>fs.readFileSync(path.join(__dirname,'cp16',x),'utf8');
 const js=read('pautar.mjs'),css=read('pautar.css'),html=read('index.html');
 const dialog=js.slice(js.indexOf('function openPreview'),js.indexOf('function composer'));
 assert.doesNotMatch(dialog,/style="|\.style\./);
 assert.match(html,/href="\/cp-ui-16\/pautar.css"/);
 assert.match(css,/\.vp-track\s*\{[^}]*overflow-x:auto;[^}]*scroll-snap-type:x mandatory/);
 assert.match(css,/\.vp-header\s*\{[^}]*background:#1f4f3b/);
 for(const network of names)assert.ok(css.includes('.vp-'+network+' {background:'));
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const a=require('./stage-publication-additional'),yt=require('./stage-youtube-adapter');
const env={RENDER_SERVICE_ID:'srv-dc9a6qk9v7es739nugag',VSP_YOUTUBE_POSTING_MODE:'stage',VSP_TELEGRAM_POSTING_MODE:'stage'};
const id='UC'+'a'.repeat(22),video={name:'Oferta',type:'video',url:'data:video/mp4;base64,AAAA'},image={name:'Oferta',type:'image',url:'data:image/jpeg;base64,AAAA'};
test('PI-C05 adapters stay disabled outside explicitly enabled STAGE and enforce format',()=>{
 assert.equal(a.supports({privacy:'PUBLIC',type:'video'},video,'youtube:'+id,{}),false);
 assert.equal(a.supports({privacy:'PUBLIC',type:'post'},video,'youtube:'+id,env),true);
 assert.equal(a.supports({privacy:'PUBLIC',type:'post'},image,'youtube:'+id,env),false);
 assert.equal(a.supports({privacy:'PUBLIC',type:'post'},image,'telegram:123',env),true);
 assert.throws(()=>a.bytes({url:'data:image/jpeg;base64,A==='},'image'),/MEDIA_FORMAT_INVALID/);
});
test('PI-C05 YouTube scope upgrade is opt-in and preserves read scope',()=>{
 const config=yt.configuration({...env,VSP_YOUTUBE_CLIENT_ID:'fixture',VSP_YOUTUBE_CLIENT_SECRET:'fixture'});
 const scopes=new URL(yt.begin(config).url).searchParams.get('scope').split(' ');
 assert.deepEqual(scopes,[yt.scope,'https://www.googleapis.com/auth/youtube.upload']);
});
test('PI-C05 YouTube upload requires confirmed processed public video on exact channel',async()=>{
 const grant={platform:'youtube',accountId:id,title:'Oferta',madeForKids:false,accessToken:'fixture'};
 const v={id:'a1234567890',snippet:{channelId:id},status:{privacyStatus:'public',uploadStatus:'processed'}};
 let calls=0;
 const request=async(url,opts)=>{calls++;if(calls===1){assert.match(url,/uploadType=multipart/);assert.match(opts.body.toString(),/"selfDeclaredMadeForKids":false/);return {ok:true,json:async()=>v}}return {ok:true,json:async()=>({items:[v]})}};
 assert.deepEqual(await a.sendYoutube({grant,item:video,text:'Oferta',request}),{status:'published',externalId:v.id});
 calls=0;v.status.uploadStatus='uploaded';
 assert.equal((await a.sendYoutube({grant,item:video,text:'Oferta',request})).status,'uncertain');
});
test('PI-C05 Telegram rejects bot-only or cross-tenant destination and requires exact channel result',async()=>{
 const b={brandId:'2',key:'telegram:123'},rows=[{tenantId:'1',brandId:'2',businessKey:b.key,botId:'123',chatId:'-100123'}];
 const config={...env,VSP_TELEGRAM_CHANNEL_BINDINGS:JSON.stringify(rows)};
 assert.equal(a.telegramDestination({env:config,tenantId:'1',business:b,accountId:'123'}),'-100123');
 assert.throws(()=>a.telegramDestination({env:config,tenantId:'9',business:b,accountId:'123'}),/TELEGRAM_CHANNEL_REQUIRED/);
 const grant={platform:'telegram',accessToken:'fixture',chatId:'-100123'};
 const result=await a.sendTelegram({grant,item:image,text:'Oferta',request:async(url,opts)=>{assert.match(url,/sendPhoto$/);assert.equal(opts.body.get('chat_id'),'-100123');return {ok:true,json:async()=>({ok:true,result:{chat:{id:-100123,type:'channel'},message_id:7,photo:[{}]}})}}});
 assert.deepEqual(result,{status:'published',externalId:'-100123:7'});
 assert.equal((await a.sendTelegram({grant,item:image,text:'Oferta',request:async()=>({ok:true,json:async()=>({ok:true,result:{chat:{id:-100124,type:'channel'},message_id:7,photo:[{}]}})})})).status,'uncertain');
});

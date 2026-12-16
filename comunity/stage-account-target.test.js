'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseTarget,matchTarget,selectMeta}=require('./stage-account-target');
test('ER-01 parses official profile links and rejects foreign domains and media links',()=>{
 for(const [p,url,value] of [['facebook','https://www.facebook.com/profile.php?id=123','123'],['instagram','https://www.instagram.com/Ommi.mx/','ommi.mx'],['tiktok','https://www.tiktok.com/@Papo_123','papo_123'],['youtube','https://www.youtube.com/@Channel','channel'],['telegram','https://t.me/TestBot','testbot']])assert.equal(parseTarget(p,url).value,value);
 for(const url of ['https://tiktok.com.evil.test/@foo','https://evil.test@tiktok.com/@foo','http://tiktok.com/@foo','https://tiktok.com:444/@foo','https://tiktok.com/@foo/video/123','https://vm.tiktok.com/123'])assert.throws(()=>parseTarget('tiktok',url),/ACCOUNT_LINK_INVALID/);
 assert.throws(()=>parseTarget('instagram','https://instagram.com/reels/'),/ACCOUNT_LINK_INVALID/);
});
test('ER-01 matches verified handles only, not display names, and selects a single authorized account',()=>{
 const t=parseTarget('tiktok','https://www.tiktok.com/@papo');
 assert.throws(()=>matchTarget(t,[{accountId:'wrong',name:'papo'}]),/ACCOUNT_LINK_MISMATCH/);
 assert.deepEqual(matchTarget(t,[{accountId:'right',handle:'PAPO'},{accountId:'wrong',handle:'otro'}]).map(x=>x.accountId),['right']);
 assert.throws(()=>matchTarget(t,[{handle:'papo'},{handle:'papo'}]),/ACCOUNT_LINK_MISMATCH/);
});
test('ER-01 Meta only imports requested Page or Instagram and its required parent',()=>{
 const pages=[{id:'1',name:'A',link:'https://facebook.com/one'},{id:'2',name:'B',link:'https://facebook.com/two'}],ig=[{id:'3',username:'ommi',fbPageId:'2'}];
 assert.deepEqual(selectMeta(parseTarget('facebook','https://facebook.com/one'),pages,ig),{pages:[{id:'1',name:'A'}],instagram:[]});
 assert.deepEqual(selectMeta(parseTarget('instagram','https://instagram.com/ommi'),pages,ig),{pages:[{id:'2',name:'B'}],instagram:ig});
 assert.throws(()=>selectMeta(parseTarget('facebook','https://facebook.com/999'),pages,ig),/ACCOUNT_LINK_MISMATCH/);
});
test('ER-01 TikTok requests extra scope only when a link must be verified',async()=>{
 const a=require('./stage-profile-adapters').tiktok,c={clientId:'id',clientSecret:'secret'};
 assert.equal(new URL(a.begin(c).url).searchParams.get('scope'),'user.info.basic');
 assert.equal(new URL(a.begin(c,{kind:'handle'}).url).searchParams.get('scope'),'user.info.basic,user.info.profile');
 const accounts=await a.discoverTarget('private',async(url)=>{assert.equal(new URL(url).searchParams.get('fields'),'open_id,display_name,username');return {ok:true,json:async()=>({error:{code:'ok'},data:{user:{open_id:'id',display_name:'Papo',username:'papo'}}})}});
 assert.equal(accounts[0].handle,'papo');
 await assert.rejects(a.discoverTarget('private',async()=>({ok:true,json:async()=>({error:{code:'ok'},data:{user:{open_id:'id',display_name:'Papo'}}})})),/ACCOUNT_LINK_SCOPE_REQUIRED/);
});
test('ER-01 YouTube handle must resolve to a channel owned by the authorized token',async()=>{
 const a=require('./stage-youtube-adapter'),id='UC'+'A'.repeat(22),other='UC'+'B'.repeat(22);
 const mock=resolved=>async url=>{const p=new URL(url).searchParams;return {ok:true,json:async()=>p.has('mine')?{items:[{id,snippet:{title:'Owned'}}]}:{items:[{id:resolved}]}}};
 assert.deepEqual(await a.discoverTarget('token',parseTarget('youtube','https://youtube.com/@channel'),mock(other)),[]);
 assert.deepEqual(await a.discoverTarget('token',parseTarget('youtube','https://youtube.com/@channel'),mock(id)),[{accountId:id,name:'Owned'}]);
});
test('ER-01 Telegram cannot confuse a display name for a verified username',async()=>{
 const a=require('./stage-telegram-adapter'),t=parseTarget('telegram','https://t.me/TestBot'),token='123456:abcdefghijklmnopqrstuvwxyz12345';
 const mock=body=>async()=>({ok:true,json:async()=>({ok:true,result:{id:123456,is_bot:true,...body}})});
 const wrong=await a.authorize(token,mock({first_name:'@TestBot'}),true);
 assert.throws(()=>matchTarget(t,wrong.accounts),/ACCOUNT_LINK_MISMATCH/);
 const right=await a.authorize(token,mock({username:'TestBot'}),true);
 assert.equal(matchTarget(t,right.accounts)[0].accountId,'123456');
});
test('ER-01 non-Meta link form remains available; ER-09 Meta uses official authorization directly',async()=>{
 const {accountLinkForm}=await import('./cp16/connections.mjs');
 for(const p of ['tiktok','youtube','telegram'])assert.match(accountLinkForm(p),/type="url" name="accountLink"[\s\S]*Continuar/);
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'cp16/connections.mjs'),'utf8');
 assert.match(source,/accountUrl=meta\?undefined:await accountLink\(platform\)/);
});

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {binary,formats,videos,verifyJPEG,encode}=require('./campaign-media');
const sharp=require('sharp');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const run=require('node:util').promisify(require('node:child_process').execFile);
async function make(slot,color='#ef6502'){
 const [width,height]=formats[slot];
 const img=await sharp({create:{width,height,channels:3,background:color}}).jpeg().toBuffer();
 return 'data:image/jpeg;base64,'+img.toString('base64');
}
test('pack validates actual JPEG dimensions and rejects renamed/remote files',async()=>{
 for(const slot of Object.keys(formats))await verifyJPEG(slot,await make(slot));
 await assert.rejects(verifyJPEG('feed',await make('square')));
 await assert.rejects(verifyJPEG('square','https://example.invalid/'));
});
test('five local MP4 exports verify resolution, H.264, duration and both nine-second audio tracks',
 {timeout:240000},async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vsp-test-'));
 try{
  const file=path.join(dir,'demo.mp4');
  await run(binary('ffmpeg'),['-loglevel','error','-f','lavfi','-i','testsrc2=duration=9:size=360x640:rate=24','-f','lavfi','-i','sine=frequency=400:duration=9','-c:v','libx264','-threads','2','-c:a','aac',file]);
  const clip='data:video/mp4;base64,'+(await fs.readFile(file)).toString('base64');
  for(const [slot,[w,h,seconds]] of Object.entries(videos)){
   const input=seconds===9?[clip]:slot==='animated'?[await make('story')]:await Promise.all(['red','green','blue','black','orange'].slice(0,slot==='wide'?3:5).map(x=>make('card1',x)));
   const url=await encode(slot,input);
   assert.ok(url.startsWith('data:video/mp4;base64,'));
   const out=path.join(dir,slot+'.mp4');
   await fs.writeFile(out,Buffer.from(url.split(',')[1],'base64'));
   const {stdout}=await run(binary('ffprobe'),['-v','error','-show_entries','stream=width,height,duration,codec_name','-of','json',out]);
   const {streams}=JSON.parse(stdout);
   assert.deepEqual([streams[0].width,streams[0].height,streams[0].codec_name],[w,h,'h264']);
   assert.ok(Math.abs(Number(streams[0].duration)-seconds)<.2);
   if(seconds===9){
    assert.equal(streams[1].codec_name,'aac');
    const pcm=await run(binary('ffmpeg'),['-loglevel','error','-i',out,'-map','0:a','-ar','8000','-ac','1','-f','s16le','pipe:1'],{encoding:'buffer'});
    assert.ok(pcm.stdout.length>138000&&pcm.stdout.some(x=>x>15));
   }
  }
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});

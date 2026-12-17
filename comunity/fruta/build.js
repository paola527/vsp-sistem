'use strict';
// Compile once, without customer assets. Never overwrite the original standalone project.
const fs=require('node:fs'),path=require('node:path');
const {bundle}=require('@remotion/bundler');
async function build(){
 const vendor=path.resolve(__dirname,'../../vendor/dramas-reales');
 const read=file=>fs.readFileSync(path.join(vendor,file),'utf8');
 const work=fs.mkdtempSync(path.join(__dirname,'.src-'));
 try{
  const template=read('motor/templates/dramas-reales.tsx.j2');
  const start=template.indexOf('const SceneTransitionWrapper:');
  const end=template.indexOf('export const MainVideo');
  if(start<0||end<=start)throw Error('Missing original transition');
  fs.writeFileSync(path.join(work,'Effects.tsx'),template.split('\n')[0]+'\nexport '+template.slice(start,end));
  fs.copyFileSync(path.join(__dirname,'Main.tsx'),path.join(work,'Main.tsx'));
  for(const file of ['index.ts','meta.json','Root.tsx']){
   const data=read('remotion/src/'+file);
   fs.writeFileSync(path.join(work,file),file==='Root.tsx'?data.replace('component={MainVideo}',
    'component={MainVideo} calculateMetadata={({props})=>({...props.format,props})}'):data);
  }
  await bundle({entryPoint:path.join(work,'index.ts'),outDir:path.join(__dirname,'.bundle'),publicDir:null,enableCaching:false});
 }finally{fs.rmSync(work,{recursive:true,force:true})}
}
build().catch(e=>{console.error(e);process.exitCode=1});

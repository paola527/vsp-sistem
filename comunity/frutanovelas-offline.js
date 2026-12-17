'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const validator=path.resolve(__dirname,'../vendor/dramas-reales/validate_offline.py');
function validateScript(script){
 return new Promise((resolve,reject)=>{
  let input;
  try{input=JSON.stringify(script);if(!input||Buffer.byteLength(input)>262144)throw Error('INVALID_SCRIPT_SIZE');}catch(e){reject(e);return;}
  const child=spawn('python3',['-I',validator],{stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH||'/usr/bin:/bin'}});
  let output='',failed=false;
  const fail=e=>{if(!failed){failed=true;clearTimeout(timer);child.kill();reject(e);}};
  const timer=setTimeout(()=>fail(Error('VALIDATOR_TIMEOUT')),5000);
  child.on('error',fail);
  child.stdin.on('error',fail);
  child.stdout.on('data',b=>{output+=b;if(output.length>8192)fail(Error('VALIDATOR_OUTPUT_LIMIT'));});
  child.stderr.resume();
  child.on('close',code=>{clearTimeout(timer);if(failed)return;if(code!==0)return reject(Error('INVALID_SCRIPT'));try{const result=JSON.parse(output);if(result.providerCalls!==0)throw Error('OFFLINE_CONTRACT');resolve(result);}catch(e){reject(e);}});
  child.stdin.end(input);
 });
}
module.exports={validateScript};

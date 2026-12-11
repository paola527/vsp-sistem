'use strict';
async function stageHealth(pool){
 const result={ok:false,stage:true,databaseConfigured:!!pool,databaseConnected:false};
 if(!pool)return result;
 let timer;
 try{
  await Promise.race([pool.query({text:'SELECT 1',query_timeout:3000}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),3500);})]);
  result.ok=true;result.databaseConnected=true;
 }catch{}finally{clearTimeout(timer);}
 return result;
}
module.exports={stageHealth};

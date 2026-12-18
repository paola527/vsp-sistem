'use strict';
// STAGE only. Check a synthetic plan once per opted-in revision. No public endpoint.
// Inspect existing provider receipts in place, never log or return tenant media.
const {planCampaign,missing}=require('./campaign-planner');
const {verify}=require('./fruta/omni');
const {validateMp4,flyerConfig}=require('./stage-video');
async function checkStored(pool,engine){
 const seed=engine==='seedance';
 const receipt=seed?"JOIN vsp_fruta_live_credits r ON r.id=m.request_id AND r.tenant_id=m.tenant_id AND r.brand_id=m.brand_id AND r.business_key=m.business_key AND r.state='spent' AND r.delta=-2":
  'JOIN vsp_fruta_direct r ON r.id=m.request_id AND r.tenant_id=m.tenant_id';
 if(!seed&&!(await pool.query("SELECT to_regclass('vsp_fruta_direct') AS receipt")).rows[0].receipt)return 'no_receipt';
 const sql=`SELECT m.media_url FROM vsp_cp16_media m ${receipt}
  WHERE m.saved_at IS NOT NULL AND m.kind='import' AND m.media_url LIKE 'data:video/mp4;base64,%'
  ORDER BY m.saved_at DESC LIMIT 1`;
 const data=(await pool.query(sql)).rows[0]?.media_url?.split(',')[1];
 if(!data)return 'no_receipt';
 if(seed)return await validateMp4(data)?'5s_motion_verified':'not_verified';
 const info=await verify(Buffer.from(data,'base64'),9);
 return info+' audio_signal_verified';
}
async function checkCampaign(pool,env=process.env,plan=planCampaign,inspect=checkStored){
 const revision=env.RENDER_GIT_COMMIT;
 if(!pool||env.RENDER_SERVICE_ID!=='srv-dc9a6qk9v7es739nugag'||!(/^[0-9a-f]{40}$/.test(revision))||
    env.VSP_SV_VERIFY_REVISION!==revision)return;
 await pool.query('CREATE TABLE IF NOT EXISTS vsp_campaign_checks(revision text PRIMARY KEY, started_at timestamptz DEFAULT now(),result jsonb)');
 const claim=await pool.query('INSERT INTO vsp_campaign_checks(revision) VALUES($1) ON CONFLICT DO NOTHING RETURNING revision',[revision]);
 if(!claim.rowCount)return;
 const result={seedanceCost:flyerConfig(env).cost};
 for(const engine of ['omni','seedance']){
  try{result[engine]=await inspect(pool,engine)}
  catch(e){result[engine]=/^OMNI_INVALID_(AUDIO|MP4)$/.test(e.message)?e.message:'not_verified'}
 }
 console.info('[SV-MEDIA]',JSON.stringify(result));
 try{
  const checked=await plan(JSON.stringify({business:'Café de prueba',goal:'Presentar un café espresso sin precios ni promociones.'}),
   {env,report:(provider,status,fields)=>{result[provider]=status;if(fields?.length)result[provider+'Missing']=fields}});
  result.planner=checked.planner;
  result.missing=missing(checked.plan);
  result.pending=result.missing.length;
  result.deliveries=[['flyer'],['visual','dialogue'],['facebook','instagram'],['tiktok'],['calendar'],['tracking']]
   .filter(group=>group.every(k=>checked.plan[k])).length;
 }catch{result.planner='not_verified'}
 await pool.query('UPDATE vsp_campaign_checks SET result=$2 WHERE revision=$1',[revision,result]);
 console.info('[SV-PLAN]',revision,JSON.stringify(result));
}
module.exports={checkCampaign,checkStored};

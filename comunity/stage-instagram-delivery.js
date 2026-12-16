'use strict';
// Only an explicitly confirmed send may create a temporary public delivery copy.
// Gallery originals are never modified. The opaque capability is stored hashed.
const {randomBytes,createHash}=require('node:crypto');
const path='/api/comunity/publication-media/';
const prefix='https://vsp-sistem-bridge-stage.onrender.com'+path;
const hash=s=>createHash('sha256').update(s).digest('hex');
const enabled=env=>env.RENDER_SERVICE_ID==='srv-dc9a6qk9v7es739nugag'&&env.VSP_INSTAGRAM_POSTING_MODE==='stage'&&env.VSP_INSTAGRAM_PUBLIC_MEDIA_PREFIX===prefix;
const invalid=()=>Object.assign(Error('INSTAGRAM_MEDIA_NOT_VERIFIED'),{code:'INSTAGRAM_MEDIA_NOT_VERIFIED'});
const ready=new WeakMap();
function ensure(pool){
 if(!ready.has(pool))ready.set(pool,pool.query(`CREATE TABLE IF NOT EXISTS vsp_cp16_instagram_delivery(
 capability_hash text PRIMARY KEY, tenant_id text NOT NULL, brand_id text NOT NULL,
 business_key text NOT NULL, target text NOT NULL, jpeg bytea NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes'
 )`).catch(e=>{ready.delete(pool);throw e}));
 return ready.get(pool);
}
async function jpeg(item){
 const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(item?.url||'');
 if(!m||m[2].length>12000000)throw invalid();
 try{
  const img=require('sharp')(Buffer.from(m[2],'base64'),{limitInputPixels:16000000,failOn:'error'});
  const meta=await img.metadata();
  if(!['png','jpeg','webp'].includes(meta.format)||(meta.pages||1)!==1||!meta.width||!meta.height)throw invalid();
  const {data,info}=await img.rotate().flatten({background:'#ffffff'}).resize({width:1440,height:1800,fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer({resolveWithObject:true});
  if(data.length>8000000||info.width<320||info.width/info.height<0.8||info.width/info.height>1.91)throw invalid();
  return data;
 }catch{throw invalid()}
}
async function store({pool,scope,target,bytes,env}){
 if(!enabled(env)||!Array.isArray(scope)||scope.length!==3||!/^instagram:[1-9]\d{0,31}$/.test(target)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>8000000)throw invalid();
 await ensure(pool);
 const token=randomBytes(32).toString('hex');
 await pool.query('DELETE FROM vsp_cp16_instagram_delivery WHERE expires_at<=now()');
 await pool.query('INSERT INTO vsp_cp16_instagram_delivery(capability_hash,tenant_id,brand_id,business_key,target,jpeg) VALUES($1,$2,$3,$4,$5,$6)',[hash(token),...scope,target,bytes]);
 return prefix+token+'.jpg';
}
function mount(app,env){
 app.get(path+':token.jpg',async(req,res)=>{
  res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff').set('Referrer-Policy','no-referrer');
  const token=req.params.token;
  if(!enabled(env)||!/^[a-f0-9]{64}$/.test(token||''))return res.status(404).end();
  try{
   const pool=app.locals.vspQaPool;
   await ensure(pool);
   const r=await pool.query('SELECT jpeg FROM vsp_cp16_instagram_delivery WHERE capability_hash=$1 AND expires_at>now()',[hash(token)]);
   if(r.rows.length!==1)return res.status(404).end();
   return res.type('image/jpeg').send(r.rows[0].jpeg);
  }catch{return res.status(503).end()}
 });
}
module.exports={enabled,prefix,jpeg,store,mount};

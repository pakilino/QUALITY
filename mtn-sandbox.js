import crypto from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';

const BASE='https://sandbox.momodeveloper.mtn.com';
const clean=x=>String(x??'').trim();
const safeText=x=>String(x??'').replace(/[\r\n\t]/g,' ').slice(0,1200);

function encryptionKey(){
 const path=new URL('./.mtn-sandbox-key',import.meta.url);
 try{const key=readFileSync(path);if(key.length!==32)throw new Error('Invalid MTN sandbox encryption key.');return key;}
 catch(error){if(error.code!=='ENOENT')throw error;const key=crypto.randomBytes(32);try{writeFileSync(path,key,{mode:0o600,flag:'wx'});return key;}catch(writeError){if(writeError.code!=='EEXIST')throw writeError;const existing=readFileSync(path);if(existing.length!==32)throw new Error('Invalid MTN sandbox encryption key.');return existing;}}
}
function encrypt(value){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv),data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return [iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.');}
function decrypt(value){const [iv,tag,data]=String(value||'').split('.');if(!iv||!tag||!data)throw new Error('Stored MTN sandbox credentials are invalid.');const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'base64url'));decipher.setAuthTag(Buffer.from(tag,'base64url'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]).toString('utf8'));}
async function config(pool){
 const env={apiUser:clean(process.env.MTN_API_USER),apiKey:clean(process.env.MTN_API_KEY),subscriptionKey:clean(process.env.MTN_COLLECTIONS_SUBSCRIPTION_KEY)};
 if(env.apiUser&&env.apiKey&&env.subscriptionKey)return {...env,ready:true};
 const row=(await pool.query('SELECT secret_blob FROM ct_mtn_sandbox_config WHERE id=1')).rows[0];
 if(row?.secret_blob){const saved=decrypt(row.secret_blob);return {...saved,ready:!!(saved.apiUser&&saved.apiKey&&saved.subscriptionKey)};}
 return {...env,ready:false};
}

async function request(url,options){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),15000);
 try{return await fetch(url,{...options,signal:controller.signal,redirect:'manual'});}
 finally{clearTimeout(timer);}
}

export async function registerMtnSandboxRoutes(app,pool,{requireFinanceAccess,requireDirector}){
 await pool.query(`ALTER TABLE ct_mtn_sandbox_transactions ADD COLUMN IF NOT EXISTS student_id INT REFERENCES ct_students(id) ON DELETE RESTRICT`);
 await pool.query(`ALTER TABLE ct_mtn_sandbox_transactions ADD COLUMN IF NOT EXISTS payment_code CHAR(8)`);
 await pool.query(`CREATE TABLE IF NOT EXISTS ct_mtn_sandbox_ledger_entries(
  id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
  reference_id UUID NOT NULL REFERENCES ct_mtn_sandbox_transactions(reference_id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK(entry_type IN ('payment','reversal')),
  amount NUMERIC(12,2) NOT NULL CHECK(amount>0),currency TEXT NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(reference_id,entry_type)
 )`);
 await pool.query(`CREATE INDEX IF NOT EXISTS ct_mtn_sandbox_ledger_student_idx ON ct_mtn_sandbox_ledger_entries(student_id,created_at DESC)`);
 await pool.query(`CREATE TABLE IF NOT EXISTS ct_mtn_sandbox_allocations(id BIGSERIAL PRIMARY KEY,reference_id UUID NOT NULL REFERENCES ct_mtn_sandbox_transactions(reference_id) ON DELETE RESTRICT,charge_id BIGINT NOT NULL REFERENCES ct_finance_student_charges(id) ON DELETE RESTRICT,allocation_type TEXT NOT NULL CHECK(allocation_type IN ('payment','reversal')),amount NUMERIC(12,2) NOT NULL CHECK(amount>0),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(reference_id,charge_id,allocation_type))`);
 await pool.query(`CREATE INDEX IF NOT EXISTS ct_mtn_sandbox_alloc_charge_idx ON ct_mtn_sandbox_allocations(charge_id,created_at)`);
 const allocateSandboxPayment=async(db,referenceId,studentId,amount)=>{
  if((await db.query(`SELECT 1 FROM ct_mtn_sandbox_allocations WHERE reference_id=$1 AND allocation_type='payment' LIMIT 1`,[referenceId])).rowCount)return;
  let remaining=Number(amount);
  const charges=(await db.query(`SELECT c.id,c.final_payable,COALESCE((SELECT SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END) FROM ct_finance_payment_allocations a WHERE a.charge_id=c.id),0) live_paid,COALESCE((SELECT SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END) FROM ct_mtn_sandbox_allocations a WHERE a.charge_id=c.id),0) test_paid FROM ct_finance_student_charges c WHERE c.student_id=$1 ORDER BY c.academic_year,CASE c.term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END,c.id FOR UPDATE`,[studentId])).rows;
  for(const charge of charges){if(remaining<=0)break;const due=Math.max(0,Number(charge.final_payable)-Number(charge.live_paid)-Number(charge.test_paid));if(due<=0)continue;const applied=Math.min(due,remaining);await db.query(`INSERT INTO ct_mtn_sandbox_allocations(reference_id,charge_id,allocation_type,amount) VALUES($1,$2,'payment',$3) ON CONFLICT(reference_id,charge_id,allocation_type) DO NOTHING`,[referenceId,charge.id,applied]);remaining-=applied;}
 };
 const reverseSandboxAllocations=async(db,referenceId)=>{const rows=(await db.query(`SELECT charge_id,amount FROM ct_mtn_sandbox_allocations WHERE reference_id=$1 AND allocation_type='payment'`,[referenceId])).rows;for(const row of rows)await db.query(`INSERT INTO ct_mtn_sandbox_allocations(reference_id,charge_id,allocation_type,amount) VALUES($1,$2,'reversal',$3) ON CONFLICT(reference_id,charge_id,allocation_type) DO NOTHING`,[referenceId,row.charge_id,row.amount]);};
 // Backfill prior provider-confirmed sandbox payments into the isolated test fee allocations.
 const priorSuccesses=(await pool.query(`SELECT t.reference_id,t.student_id,t.amount FROM ct_mtn_sandbox_transactions t JOIN ct_mtn_sandbox_ledger_entries e ON e.reference_id=t.reference_id AND e.entry_type='payment' WHERE NOT EXISTS(SELECT 1 FROM ct_mtn_sandbox_ledger_entries r WHERE r.reference_id=t.reference_id AND r.entry_type='reversal') AND NOT EXISTS(SELECT 1 FROM ct_mtn_sandbox_allocations a WHERE a.reference_id=t.reference_id AND a.allocation_type='payment') ORDER BY t.created_at,t.reference_id`)).rows;
 for(const tx of priorSuccesses){const db=await pool.connect();try{await db.query('BEGIN');await allocateSandboxPayment(db,tx.reference_id,tx.student_id,tx.amount);await db.query('COMMIT');}catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}}

 // Server-side polling means the ledger is updated even when nobody has the sandbox page open.
 let polling=false;
 const pollMtnPending=async()=>{
  if(polling)return;polling=true;
  try{
   const c=await config(pool);if(!c.ready)return;
   const pending=(await pool.query(`SELECT reference_id,external_id,amount,currency,student_id FROM ct_mtn_sandbox_transactions WHERE status='PENDING' AND student_id IS NOT NULL ORDER BY created_at ASC LIMIT 20`)).rows;
   if(!pending.length)return;
   const tokenResponse=await request(BASE+'/collection/token/',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.apiUser+':'+c.apiKey).toString('base64'),'Ocp-Apim-Subscription-Key':c.subscriptionKey,'Cache-Control':'no-cache'}});
   const tokenBody=await tokenResponse.text();let tokenData={};try{tokenData=JSON.parse(tokenBody)}catch{}
   if(!tokenResponse.ok||!tokenData.access_token)throw new Error('MTN sandbox token unavailable');
   for(const tx of pending){
    try{
     const response=await request(BASE+'/collection/v1_0/requesttopay/'+encodeURIComponent(tx.reference_id),{method:'GET',headers:{Authorization:'Bearer '+tokenData.access_token,'X-Target-Environment':'sandbox','Ocp-Apim-Subscription-Key':c.subscriptionKey,'Cache-Control':'no-cache'}});
     if(!response.ok)continue;
     const body=await response.text();let data={};try{data=JSON.parse(body)}catch{}
     const status=String(data.status||'').toUpperCase();
     if(!['SUCCESSFUL','FAILED','REVERSED'].includes(status))continue;
     if(status==='SUCCESSFUL'&&(Number(data.amount)!==Number(tx.amount)||String(data.currency||'').toUpperCase()!=='EUR'||String(data.externalId||'')!==String(tx.external_id))){
      console.warn('MTN sandbox poll: provider details mismatch for',tx.reference_id);continue;
     }
     const db=await pool.connect();
     try{
      await db.query('BEGIN');
      const locked=(await db.query(`SELECT status,student_id FROM ct_mtn_sandbox_transactions WHERE reference_id=$1 FOR UPDATE`,[tx.reference_id])).rows[0];
      if(locked?.status==='PENDING'){
       await db.query(`UPDATE ct_mtn_sandbox_transactions SET status=$1,provider_http_status=$2,provider_response=$3,updated_at=NOW() WHERE reference_id=$4`,[status,response.status,safeText(body),tx.reference_id]);
       if(status==='SUCCESSFUL'&&locked.student_id){
        await db.query(`INSERT INTO ct_mtn_sandbox_ledger_entries(student_id,reference_id,entry_type,amount,currency) VALUES($1,$2,'payment',$3,'EUR') ON CONFLICT(reference_id,entry_type) DO NOTHING`,[locked.student_id,tx.reference_id,tx.amount]);
       }
       if(status==='SUCCESSFUL'&&locked.student_id)await allocateSandboxPayment(db,tx.reference_id,locked.student_id,tx.amount);
       if(status==='REVERSED'&&locked.student_id){const has=(await db.query(`SELECT 1 FROM ct_mtn_sandbox_ledger_entries WHERE reference_id=$1 AND entry_type='payment'`,[tx.reference_id])).rowCount>0;if(has){await db.query(`INSERT INTO ct_mtn_sandbox_ledger_entries(student_id,reference_id,entry_type,amount,currency) VALUES($1,$2,'reversal',$3,'EUR') ON CONFLICT(reference_id,entry_type) DO NOTHING`,[locked.student_id,tx.reference_id,tx.amount]);await reverseSandboxAllocations(db,tx.reference_id);}}
      }
      await db.query('COMMIT');
     }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
    }catch(error){console.warn('MTN sandbox background status check failed for',tx.reference_id,error.name||'Error');}
   }
  }catch(error){console.warn('MTN sandbox background polling unavailable:',error.name||'Error');}
  finally{polling=false;}
 };
 const pollTimer=setInterval(pollMtnPending,30000);pollTimer.unref();
 pollMtnPending().catch(()=>{});
 app.get('/api/finance/mtn-sandbox/config',requireFinanceAccess,async(req,res)=>{
  try{const c=await config(pool),role=(await pool.query('SELECT role FROM ct_users WHERE id=$1',[req.session.user.id])).rows[0]?.role;
   res.set('Cache-Control','no-store');
   res.json({environment:'sandbox',configured:c.ready,canConfigure:role==='Director',provider:'MTN MoMo Collections',livePaymentsEnabled:false});
  }catch{res.status(500).json({error:'MTN sandbox configuration could not be checked.'});}
 });

 app.post('/api/finance/mtn-sandbox/credentials',requireDirector,async(req,res)=>{
  const apiUser=clean(req.body?.apiUser),apiKey=clean(req.body?.apiKey),subscriptionKey=clean(req.body?.subscriptionKey);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(apiUser)||apiKey.length<8||apiKey.length>512||subscriptionKey.length<8||subscriptionKey.length>512)
   return res.status(400).json({error:'Enter the MTN API User UUID, API Key and Collections subscription key.'});
  try{
   const blob=encrypt({apiUser,apiKey,subscriptionKey});
   await pool.query(`INSERT INTO ct_mtn_sandbox_config(id,secret_blob,updated_by,updated_at) VALUES(1,$1,$2,NOW()) ON CONFLICT(id) DO UPDATE SET secret_blob=EXCLUDED.secret_blob,updated_by=EXCLUDED.updated_by,updated_at=NOW()`,[blob,req.session.user.id]);
   await pool.query(`INSERT INTO ct_finance_audit_log(actor_user_id,actor_name,actor_role,action,entity_type,entity_id,details) SELECT id,COALESCE(full_name,username,'Director'),role,'Configured MTN sandbox credentials','integration','MTN',$2::jsonb FROM ct_users WHERE id=$1`,[req.session.user.id,JSON.stringify({environment:'sandbox',secretsReturned:false})]);
   res.set('Cache-Control','no-store');res.json({ok:true,configured:true,message:'MTN sandbox credentials saved securely. Secret values will not be displayed again.'});
  }catch(error){console.error('MTN sandbox credential storage failed:',error.name||'Error');res.status(500).json({error:'MTN sandbox credentials could not be saved.'});}
 });

 app.post('/api/finance/mtn-sandbox/request-to-pay',requireFinanceAccess,async(req,res)=>{
  const c=await config(pool);
  if(!c.ready)return res.status(503).json({error:'MTN sandbox credentials are not configured in the server environment.',configured:false});
  const amount=Number(req.body?.amount??1);
  const phone=clean(req.body?.payerPhone),paymentCode=clean(req.body?.paymentCode);
  if(!Number.isFinite(amount)||amount<0.01||amount>100||!/^[0-9]{10,15}$/.test(phone)||!/^[0-9]{8}$/.test(paymentCode))
   return res.status(400).json({error:'Enter an active 8-digit pupil payment code, an amount from EUR 0.01 to EUR 100, and a valid sandbox MSISDN.'});
  const pupil=(await pool.query(`SELECT s.id,s.full_name,s.class_name,c.payment_code FROM ct_student_payment_codes c JOIN ct_students s ON s.id=c.student_id WHERE c.payment_code=$1 AND c.status='active'`,[paymentCode])).rows[0];
  if(!pupil)return res.status(404).json({error:'That pupil payment code could not be verified. Check the code in GSS and try again.'});

  const referenceId=crypto.randomUUID();
  const externalId='GSS-SBX-'+crypto.randomUUID();
  const payload={amount:amount.toFixed(2).replace(/\.00$/,''),currency:'EUR',externalId,payer:{partyIdType:'MSISDN',partyId:phone},payerMessage:'GSS sandbox payment test',payeeNote:'GSS sandbox integration test'};
  try{
   const tokenResponse=await request(BASE+'/collection/token/',{
    method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.apiUser+':'+c.apiKey).toString('base64'),'Ocp-Apim-Subscription-Key':c.subscriptionKey,'Cache-Control':'no-cache'}
   });
   const tokenBody=await tokenResponse.text();
   let tokenData={};try{tokenData=JSON.parse(tokenBody)}catch{}
   if(!tokenResponse.ok||!tokenData.access_token){
    console.error('MTN sandbox token request failed:',tokenResponse.status,safeText(tokenBody));
    return res.status(502).json({error:'MTN sandbox could not issue an access token.',providerStatus:tokenResponse.status});
   }

   const apiResponse=await request(BASE+'/collection/v1_0/requesttopay',{
    method:'POST',headers:{Authorization:'Bearer '+tokenData.access_token,'X-Reference-Id':referenceId,'X-Target-Environment':'sandbox','Ocp-Apim-Subscription-Key':c.subscriptionKey,'Content-Type':'application/json','Cache-Control':'no-cache'},body:JSON.stringify(payload)
   });
   const responseText=await apiResponse.text();
   const accepted=apiResponse.status===202;
   const storedStatus=accepted?'PENDING':'REJECTED';
   await pool.query(`INSERT INTO ct_mtn_sandbox_transactions(reference_id,external_id,amount,currency,payer_msisdn,status,provider_http_status,provider_response,created_by,student_id,payment_code)
    VALUES($1,$2,$3,'EUR',$4,$5,$6,$7,$8,$9,$10)`,[referenceId,externalId,amount,phone,storedStatus,apiResponse.status,safeText(responseText),req.session.user.id,pupil.id,paymentCode]);
   res.set('Cache-Control','no-store');
   if(!accepted){
    console.warn('MTN sandbox RequestToPay rejected:',apiResponse.status,safeText(responseText));
    return res.status(502).json({error:'MTN did not accept the sandbox payment request.',providerStatus:apiResponse.status,referenceId,providerMessage:safeText(responseText)});
   }
   res.status(202).json({ok:true,environment:'sandbox',status:'PENDING',referenceId,externalId,amount,currency:'EUR',pupil:{fullName:pupil.full_name,className:pupil.class_name},message:'MTN accepted the sandbox request. GSS checks MTN automatically in the background and posts successful payments to the EUR test ledger.'});
  }catch(error){
   console.error('MTN sandbox request failed:',error.name||'Error');
   res.status(502).json({error:error.name==='AbortError'?'MTN sandbox request timed out.':'Could not reach MTN sandbox. Please try again later.'});
  }
 });

 app.get('/api/finance/mtn-sandbox/transactions',requireFinanceAccess,async(req,res)=>{
  try{
   const cls=clean(req.query.className)||'ALL';
   const rows=(await pool.query(`SELECT t.reference_id,t.external_id,t.amount,t.currency,t.payer_msisdn,t.status,t.provider_http_status,t.created_at,t.updated_at,t.payment_code,t.student_id,s.full_name AS pupil_name,s.class_name,
    COALESCE((SELECT SUM(CASE WHEN e.entry_type='payment' THEN e.amount ELSE -e.amount END) FROM ct_mtn_sandbox_ledger_entries e WHERE e.student_id=t.student_id),0)::numeric(12,2) AS test_ledger_balance,
    EXISTS(SELECT 1 FROM ct_mtn_sandbox_ledger_entries e WHERE e.reference_id=t.reference_id AND e.entry_type='payment') AS ledger_posted
    FROM ct_mtn_sandbox_transactions t LEFT JOIN ct_students s ON s.id=t.student_id WHERE ($1='ALL' OR s.class_name=$1) ORDER BY t.created_at DESC LIMIT 100`,[cls])).rows;
   const totals=(await pool.query(`SELECT COALESCE(SUM(CASE WHEN e.entry_type='payment' THEN e.amount ELSE -e.amount END),0)::numeric(12,2) confirmed FROM ct_mtn_sandbox_ledger_entries e JOIN ct_students s ON s.id=e.student_id WHERE ($1='ALL' OR s.class_name=$1)`,[cls])).rows[0];
   res.set('Cache-Control','no-store');
   res.json({environment:'sandbox',transactions:rows,totals:{confirmed:Number(totals.confirmed||0)},schoolLedgerUpdated:false});
  }catch(error){res.status(500).json({error:'MTN sandbox transaction register could not be loaded.'});}
 });

 app.get('/api/finance/mtn-sandbox/transactions/:referenceId',requireFinanceAccess,async(req,res)=>{
  const ref=clean(req.params.referenceId);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ref))return res.status(400).json({error:'Invalid sandbox transaction reference.'});
  const c=await config(pool);if(!c.ready)return res.status(503).json({error:'MTN sandbox credentials are not configured.'});
  try{
   const prior=(await pool.query('SELECT t.reference_id,t.external_id,t.amount,t.currency,t.payer_msisdn,t.status,t.provider_http_status,t.created_at,t.student_id,t.payment_code,s.full_name AS pupil_name,s.class_name FROM ct_mtn_sandbox_transactions t LEFT JOIN ct_students s ON s.id=t.student_id WHERE t.reference_id=$1',[ref])).rows[0];
   if(!prior)return res.status(404).json({error:'Sandbox transaction not found.'});
   const tokenResponse=await request(BASE+'/collection/token/',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.apiUser+':'+c.apiKey).toString('base64'),'Ocp-Apim-Subscription-Key':c.subscriptionKey,'Cache-Control':'no-cache'}});
   const tokenBody=await tokenResponse.text();let tokenData={};try{tokenData=JSON.parse(tokenBody)}catch{}
   if(!tokenResponse.ok||!tokenData.access_token)return res.status(502).json({error:'MTN sandbox could not issue an access token.',providerStatus:tokenResponse.status});
   const statusResponse=await request(BASE+'/collection/v1_0/requesttopay/'+encodeURIComponent(ref),{method:'GET',headers:{Authorization:'Bearer '+tokenData.access_token,'X-Target-Environment':'sandbox','Ocp-Apim-Subscription-Key':c.subscriptionKey,'Cache-Control':'no-cache'}});
   const statusText=await statusResponse.text();let data={};try{data=JSON.parse(statusText)}catch{}
   if(!statusResponse.ok)return res.status(502).json({error:'MTN could not return the sandbox transaction status.',providerStatus:statusResponse.status,providerMessage:safeText(statusText)});
   const providerStatus=String(data.status||'').toUpperCase();
   const finalStatus=['SUCCESSFUL','FAILED','PENDING','REVERSED'].includes(providerStatus)?providerStatus:'UNKNOWN';
   if(finalStatus==='SUCCESSFUL'&&(Number(data.amount)!==Number(prior.amount)||String(data.currency||'').toUpperCase()!=='EUR'||String(data.externalId||'')!==String(prior.external_id)))
    return res.status(409).json({error:'MTN returned SUCCESSFUL, but the amount, currency or external reference did not match this GSS request. No test-ledger entry was created.'});
   const db=await pool.connect();let ledgerBalance=0,ledgerUpdated=false;
   try{
    await db.query('BEGIN');
    const locked=(await db.query('SELECT status,student_id FROM ct_mtn_sandbox_transactions WHERE reference_id=$1 FOR UPDATE',[ref])).rows[0];
    if(!locked)throw new Error('Sandbox transaction disappeared.');
    await db.query('UPDATE ct_mtn_sandbox_transactions SET status=$1,provider_http_status=$2,provider_response=$3,updated_at=NOW() WHERE reference_id=$4',[finalStatus,statusResponse.status,safeText(statusText),ref]);
    if(finalStatus==='SUCCESSFUL'&&locked.student_id){
     await db.query(`INSERT INTO ct_mtn_sandbox_ledger_entries(student_id,reference_id,entry_type,amount,currency) VALUES($1,$2,'payment',$3,'EUR') ON CONFLICT(reference_id,entry_type) DO NOTHING`,[locked.student_id,ref,prior.amount]);
     await allocateSandboxPayment(db,ref,locked.student_id,prior.amount);
     ledgerUpdated=(await db.query(`SELECT 1 FROM ct_mtn_sandbox_ledger_entries WHERE reference_id=$1 AND entry_type='payment'`,[ref])).rowCount>0;
    }else if(finalStatus==='REVERSED'&&locked.student_id){
     const hasPayment=(await db.query(`SELECT 1 FROM ct_mtn_sandbox_ledger_entries WHERE reference_id=$1 AND entry_type='payment'`,[ref])).rowCount>0;
     if(hasPayment){const inserted=await db.query(`INSERT INTO ct_mtn_sandbox_ledger_entries(student_id,reference_id,entry_type,amount,currency) VALUES($1,$2,'reversal',$3,'EUR') ON CONFLICT(reference_id,entry_type) DO NOTHING`,[locked.student_id,ref,prior.amount]);await reverseSandboxAllocations(db,ref);ledgerUpdated=inserted.rowCount>0;}
    }
    if(locked.student_id)ledgerBalance=Number((await db.query(`SELECT COALESCE(SUM(CASE WHEN entry_type='payment' THEN amount ELSE -amount END),0)::numeric(12,2) balance FROM ct_mtn_sandbox_ledger_entries WHERE student_id=$1`,[locked.student_id])).rows[0].balance);
    await db.query('COMMIT');
   }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
   res.set('Cache-Control','no-store');
   res.json({ok:true,environment:'sandbox',referenceId:ref,status:finalStatus,amount:data.amount||prior.amount,currency:data.currency||prior.currency,externalId:data.externalId||prior.external_id,createdAt:prior.created_at,pupil:prior.student_id?{fullName:prior.pupil_name,className:prior.class_name,paymentCode:prior.payment_code}:null,ledgerUpdated,ledgerPosted:finalStatus==='SUCCESSFUL'&&!!prior.student_id,testLedgerBalance:ledgerBalance,ledgerCurrency:'EUR',schoolLedgerUpdated:false});
  }catch(error){
   console.error('MTN sandbox status check failed:',error.name||'Error');
   res.status(502).json({error:'Could not check the MTN sandbox transaction status.'});
  }
 });
}

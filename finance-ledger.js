import crypto from 'node:crypto';
import {isIP} from 'node:net';
const TERMS=['Term I','Term II','Term III'];
const CLASSES=['Baby Class','Middle Class','Top Class','P1','P2','P3','P4','P5','P6','P7'];
const clean=x=>String(x??'').trim();
const num=x=>Number(x||0);
const termIndex=t=>TERMS.indexOf(t)+1;
const periodLess=(y1,t1,y2,t2)=>Number(y1)*3+termIndex(t1)<Number(y2)*3+termIndex(t2);
export function shouldCarryForwardCredit(className){return clean(className).toUpperCase()!=='P7';}
function pdfSafe(value){return String(value??'').replace(/[^\x20-\x7E]/g,'?').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');}
export function buildReceiptPdf(data){
 const lines=[
  'KABALE QUALITY PRIMARY SCHOOL','OFFICIAL SCHOOL FEES RECEIPT',
  'Receipt number: '+data.receiptNumber,'Pupil: '+data.pupil,'Class: '+data.className,
  'Payment code: '+data.paymentCode,'Academic period: '+data.term+' '+data.year,
  'Payment mode: '+data.paymentMode,'Amount received: UGX '+Number(data.amount).toLocaleString('en-US'),
  'Date and time: '+data.date,'Recorded by: '+data.recordedBy,
  'Outstanding balance: UGX '+Number(data.balance).toLocaleString('en-US'),
  'Thank you for paying KABALE QUALITY PRIMARY SCHOOL.'
 ];
 let content='BT /F1 16 Tf 50 790 Td ('+pdfSafe(lines[0])+') Tj /F1 12 Tf';
 for(let i=1;i<lines.length;i++)content+=' 0 -30 Td ('+pdfSafe(lines[i])+') Tj';
 content+=' ET';
 const objs=[
  '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
  '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
  '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
  '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  '5 0 obj << /Length '+Buffer.byteLength(content,'ascii')+' >> stream\n'+content+'\nendstream endobj'
 ];
 let pdf='%PDF-1.4\n',offsets=[0];
 for(const obj of objs){offsets.push(Buffer.byteLength(pdf,'ascii'));pdf+=obj+'\n';}
 const xref=Buffer.byteLength(pdf,'ascii');
 pdf+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n';
 for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
 pdf+='trailer << /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
 return Buffer.from(pdf,'ascii');
}
async function financeAudit(pool,actor,action,entityType,entityId,details={}){
 await pool.query("INSERT INTO ct_finance_audit_log(actor_user_id,actor_name,actor_role,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)",
 [actor.id,actor.full_name||actor.username||'Finance user',actor.role,action,entityType,String(entityId??''),JSON.stringify(details)]);
}
async function chargeBalance(db,chargeId){
 const r=await db.query("SELECT c.final_payable,COALESCE(SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END),0) net_paid FROM ct_finance_student_charges c LEFT JOIN ct_finance_payment_allocations a ON a.charge_id=c.id WHERE c.id=$1 GROUP BY c.id",[chargeId]);
 return Math.max(0,num(r.rows[0]?.final_payable)-num(r.rows[0]?.net_paid));
}
async function allocatePayment(db,{studentId,sourceType,sourceId,amount,year,term}){
 const pupil=(await db.query('SELECT class_name FROM ct_students WHERE id=$1 FOR UPDATE',[studentId])).rows[0];
 if(String(pupil?.class_name||'').trim().toUpperCase()==='P7'){
  const outstanding=(await db.query("SELECT COALESCE(SUM(GREATEST(0,c.final_payable-COALESCE(a.net_paid,0))),0)::numeric(14,2) balance FROM ct_finance_student_charges c LEFT JOIN (SELECT charge_id,SUM(CASE WHEN allocation_type='payment' THEN amount WHEN allocation_type='reversal' THEN -amount END) net_paid FROM ct_finance_payment_allocations GROUP BY charge_id) a ON a.charge_id=c.id WHERE c.student_id=$1",[studentId])).rows[0];
  if(num(amount)>num(outstanding?.balance)+0.001){const error=new Error('P7 payments cannot exceed the outstanding balance.');error.code='P7_OVERPAYMENT';throw error;}
 }
 let remaining=num(amount);
 const rows=(await db.query("SELECT c.id,c.academic_year,c.term,c.final_payable,COALESCE(SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END),0) net_paid FROM ct_finance_student_charges c LEFT JOIN ct_finance_payment_allocations a ON a.charge_id=c.id WHERE c.student_id=$1 GROUP BY c.id ORDER BY c.academic_year,CASE c.term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END,c.id",[studentId])).rows;
 for(const charge of rows){
  if(remaining<=0)break;
  const balance=Math.max(0,num(charge.final_payable)-num(charge.net_paid));
  if(!balance)continue;
  const applied=Math.min(balance,remaining);
  await db.query("INSERT INTO ct_finance_payment_allocations(source_type,source_id,allocation_type,charge_id,amount) VALUES($1,$2,'payment',$3,$4)",[sourceType,sourceId,charge.id,applied]);
  remaining-=applied;
 }
 if(remaining>0){
  await db.query("INSERT INTO ct_finance_student_credits(student_id,source_type,source_id,origin_year,origin_term,original_amount,remaining_amount) VALUES($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(source_type,source_id) DO NOTHING",[studentId,sourceType,sourceId,year,term,remaining]);
 }
 return {allocated:num(amount)-remaining,credit:remaining};
}
async function latestPreviousBalance(db,studentId,year,term){
 const r=await db.query("SELECT c.id,c.final_payable,COALESCE(SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END),0) net_paid FROM ct_finance_student_charges c LEFT JOIN ct_finance_payment_allocations a ON a.charge_id=c.id WHERE c.student_id=$1 AND (c.academic_year*3+CASE c.term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END)<($2*3+CASE $3 WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END) GROUP BY c.id ORDER BY c.academic_year DESC,CASE c.term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END DESC,c.id DESC LIMIT 1",[studentId,year,term]);
 return r.rows[0]?Math.max(0,num(r.rows[0].final_payable)-num(r.rows[0].net_paid)):0;
}
async function inheritedStandardFee(db,className,year,term){
 let y=Number(year),t=term;
 const candidates=[];
 for(let i=0;i<9;i++){
  const ix=termIndex(t)-1;
  if(ix>0)t=TERMS[ix-1];else{y--;t='Term III';}
  const r=await db.query("SELECT standard_fee FROM ct_finance_fee_schedules WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='active' ORDER BY approved_at DESC LIMIT 1",[className,y,t]);
  if(r.rows[0])return num(r.rows[0].standard_fee);
 }
 return null;
}
async function assignClassFees(db,{className,year,term,actorId}){
 const schedule=(await db.query("SELECT standard_fee FROM ct_finance_fee_schedules WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='active' ORDER BY approved_at DESC LIMIT 1",[className,year,term])).rows[0];
 const standardFee=schedule?num(schedule.standard_fee):await inheritedStandardFee(db,className,year,term);
 if(standardFee===null)return {error:'No approved standard fee exists for this class. Ask the Bursar to propose one and a Director to approve it.'};
 const pupils=(await db.query("SELECT id FROM ct_students WHERE class_name=$1 ORDER BY id FOR UPDATE",[className])).rows;
 if(!pupils.length)return {error:'No pupils are registered in the selected class.'};
 let created=0,existing=0;
 for(const pupil of pupils){
  const found=(await db.query("SELECT id FROM ct_finance_student_charges WHERE student_id=$1 AND academic_year=$2 AND term=$3",[pupil.id,year,term])).rows[0];
  if(found){existing++;continue;}
  const previousBalance=await latestPreviousBalance(db,pupil.id,year,term);
  const bursaries=(await db.query("SELECT COALESCE(SUM(amount) FILTER(WHERE category='automatic_performance'),0) automatic,COALESCE(SUM(amount) FILTER(WHERE category='manual'),0) manual FROM ct_finance_bursary_awards WHERE student_id=$1 AND applies_year=$2 AND applies_term=$3 AND status='approved'",[pupil.id,year,term])).rows[0];
  let due=Math.max(0,standardFee-num(bursaries.automatic)-num(bursaries.manual)+previousBalance);
  let creditApplied=0;
  const creditApplications=[];
  // Nursery through P6 credits carry forward. Historical P7 credits remain recorded but are not applied to later fees.
  const credits=!shouldCarryForwardCredit(className)?[]:(await db.query("SELECT id,remaining_amount FROM ct_finance_student_credits WHERE student_id=$1 AND remaining_amount>0 ORDER BY created_at,id FOR UPDATE",[pupil.id])).rows;
  for(const credit of credits){
   if(due<=0)break;
   const use=Math.min(due,num(credit.remaining_amount));
   if(use<=0)continue;
   await db.query("UPDATE ct_finance_student_credits SET remaining_amount=remaining_amount-$1 WHERE id=$2",[use,credit.id]);
   creditApplications.push({creditId:credit.id,amount:use});
   due-=use;creditApplied+=use;
  }
  const charge=(await db.query("INSERT INTO ct_finance_student_charges(student_id,class_name,academic_year,term,standard_fee,automatic_bursary,manual_bursary,previous_balance,credit_applied,final_payable,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",[pupil.id,className,year,term,standardFee,num(bursaries.automatic),num(bursaries.manual),previousBalance,creditApplied,due,actorId])).rows[0];
  for(const item of creditApplications)await db.query("INSERT INTO ct_finance_credit_applications(credit_id,charge_id,amount) VALUES($1,$2,$3)",[item.creditId,charge.id,item.amount]);
  created++;
 }
 return {created,existing,standardFee,pupils:pupils.length};
}
async function recordPublicLookupAttempt(pool,keyHash,maxAttempts=30){
 const row=(await pool.query("INSERT INTO ct_finance_public_lookup_attempts(key_hash,attempts,window_started_at,updated_at) VALUES($1,1,NOW(),NOW()) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN ct_finance_public_lookup_attempts.window_started_at<=NOW()-INTERVAL '10 minutes' THEN 1 ELSE ct_finance_public_lookup_attempts.attempts+1 END,window_started_at=CASE WHEN ct_finance_public_lookup_attempts.window_started_at<=NOW()-INTERVAL '10 minutes' THEN NOW() ELSE ct_finance_public_lookup_attempts.window_started_at END,blocked_until=CASE WHEN (CASE WHEN ct_finance_public_lookup_attempts.window_started_at<=NOW()-INTERVAL '10 minutes' THEN 1 ELSE ct_finance_public_lookup_attempts.attempts+1 END)>$2 THEN NOW()+INTERVAL '10 minutes' ELSE NULL END,updated_at=NOW() RETURNING attempts,blocked_until",[keyHash,maxAttempts])).rows[0];
 return !!(row.blocked_until&&new Date(row.blocked_until)>new Date());
}
export function publicLookupNetworkKey(ip){
 let value=String(ip||'unknown').toLowerCase().split('%')[0];
 const mapped=value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
 if(mapped)value=mapped[1];
 if(isIP(value)===4)return `ipv4:${value.split('.').slice(0,3).join('.')}.0/24`;
 if(isIP(value)===6){
  const parts=value.split('::'),left=parts[0]?parts[0].split(':'):[],right=parts[1]?parts[1].split(':'):[];
  const groups=value.includes('::')?[...left,...Array(8-left.length-right.length).fill('0'),...right]:left;
  return `ipv6:${groups.slice(0,4).map(part=>part.padStart(4,'0')).join('')}/64`;
 }
 return `ip:${value.slice(0,128)}`;
}
export function registerFinanceLedgerRoutes(app,pool,guards){
 const {requireFinanceAccess,requireDirector,requireBursar,requireBursarOrDirector,lookupKeySecret}=guards;
 const lookupHash=value=>crypto.createHmac('sha256',lookupKeySecret).update(String(value)).digest('hex');
 const publicLookupBlocked=async(req,code)=>{
  const ip=String(req.ip||'unknown');
  const checks=await Promise.all([
   recordPublicLookupAttempt(pool,lookupHash('ip\0'+ip),30),
   recordPublicLookupAttempt(pool,lookupHash('network\0'+publicLookupNetworkKey(ip)),60),
   recordPublicLookupAttempt(pool,lookupHash('code\0'+String(code)),10),
   recordPublicLookupAttempt(pool,lookupHash('global\0public-finance-lookup'),1200)
  ]);
  return checks.some(Boolean);
 };
 app.post('/api/public/finance/test-payment',async(req,res)=>{
  const code=clean(req.body?.paymentCode),provider=clean(req.body?.provider),phone=clean(req.body?.payerPhone),amount=num(req.body?.amount),scenario=clean(req.body?.scenario),key=clean(req.body?.idempotencyKey);
  if(!/^\d{8}$/.test(code)||!['MTN','AIRTEL'].includes(provider)||!/^\+?[0-9]{9,15}$/.test(phone)||!Number.isFinite(amount)||amount<=0||amount>1000000000||!['pending','successful','failed'].includes(scenario)||!/^test-[A-Za-z0-9-]{16,64}$/.test(key))return res.status(400).json({error:'Enter valid test payment details.'});
  if(await publicLookupBlocked(req,code))return res.status(429).json({error:'Too many test payment requests. Please try again later.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const existing=(await db.query('SELECT transaction_reference,status,provider,amount FROM ct_finance_mobile_test_transactions WHERE idempotency_key=$1 FOR UPDATE',[key])).rows[0];
   if(existing){await db.query('COMMIT');return res.json({testMode:true,simulationOnly:true,...existing,alreadySubmitted:true});}
   const pupil=(await db.query("SELECT s.id,s.full_name,s.class_name,c.payment_code FROM ct_student_payment_codes c JOIN ct_students s ON s.id=c.student_id WHERE c.payment_code=$1 AND c.status='active' FOR SHARE OF s,c",[code])).rows[0];
   if(!pupil){await db.query('ROLLBACK');return res.status(404).json({error:'Payment code could not be verified.'});}
   const bal=(await db.query("SELECT COALESCE(SUM(GREATEST(0,c.final_payable-COALESCE(a.net_paid,0))),0)::numeric(14,2) balance FROM ct_finance_student_charges c LEFT JOIN (SELECT charge_id,SUM(CASE WHEN allocation_type='payment' THEN amount WHEN allocation_type='reversal' THEN -amount END) net_paid FROM ct_finance_payment_allocations GROUP BY charge_id) a ON a.charge_id=c.id WHERE c.student_id=$1",[pupil.id])).rows[0];
   const outstanding=num(bal.balance);if(outstanding<=0||amount>outstanding+0.001){await db.query('ROLLBACK');return res.status(400).json({error:outstanding<=0?'There is no outstanding balance to simulate.':(String(pupil.class_name).trim().toUpperCase()==='P7'?'P7 payments cannot exceed the displayed outstanding balance.':'Test amount cannot exceed the displayed outstanding balance.'),outstandingBalance:outstanding});}
   const ref='GSS-TEST-'+provider+'-'+crypto.randomBytes(9).toString('hex').toUpperCase();const providerId='SIM-'+crypto.randomBytes(10).toString('hex').toUpperCase();
   const row=(await db.query("INSERT INTO ct_finance_mobile_test_transactions(student_id,payment_code,provider,amount,payer_phone,transaction_reference,idempotency_key,status,simulator_scenario,provider_transaction_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING transaction_reference,status,provider,amount,created_at",[pupil.id,code,provider,amount,phone,ref,key,scenario,scenario,providerId])).rows[0];
   await db.query('COMMIT');res.json({testMode:true,simulationOnly:true,...row,providerTransactionId:providerId,message:'SIMULATION ONLY. No provider was contacted, no money moved, and no live fee balance or receipt was changed.'});
  }catch(e){await db.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'This test request has already been submitted.'});res.status(500).json({error:'Test payment could not be created.'});}finally{db.release();}
 });
 app.get('/api/public/finance/test-payment/:reference',async(req,res)=>{
  const ref=clean(req.params.reference);if(!/^GSS-TEST-(MTN|AIRTEL)-[A-F0-9]{18}$/.test(ref))return res.status(404).json({error:'Test transaction not found.'});
  try{const row=(await pool.query('SELECT transaction_reference,status,provider,amount,created_at,updated_at FROM ct_finance_mobile_test_transactions WHERE transaction_reference=$1',[ref])).rows[0];if(!row)return res.status(404).json({error:'Test transaction not found.'});res.set('Cache-Control','no-store').json({testMode:true,simulationOnly:true,...row,message:'Simulation status only. The live Finance ledger is unchanged.'});}catch(e){res.status(500).json({error:'Test transaction status could not be checked.'});}
 });
 app.post('/api/public/finance/lookup',async(req,res)=>{
  const code=clean(req.body?.paymentCode);
  if(!/^\d{8}$/.test(code))return res.status(400).json({error:'Enter the pupil’s eight-digit payment code.'});
  try{
   if(await publicLookupBlocked(req,code))return res.status(429).json({error:'Too many payment-code lookups. Please try again later.'});
   const pupil=(await pool.query("SELECT s.id,s.full_name,s.class_name,c.payment_code FROM ct_student_payment_codes c JOIN ct_students s ON s.id=c.student_id WHERE c.payment_code=$1 AND c.status='active'",[code])).rows[0];
   if(!pupil)return res.status(404).json({error:'Payment code could not be verified. Check the code and try again.'});
   const balances=(await pool.query("SELECT COALESCE(SUM(GREATEST(0,c.final_payable-COALESCE(a.net_paid,0))),0)::numeric(14,2) balance,COUNT(c.id)::int charge_count FROM ct_finance_student_charges c LEFT JOIN (SELECT charge_id,SUM(CASE WHEN allocation_type='payment' THEN amount WHEN allocation_type='reversal' THEN -amount ELSE 0 END) net_paid FROM ct_finance_payment_allocations GROUP BY charge_id) a ON a.charge_id=c.id WHERE c.student_id=$1",[pupil.id])).rows[0];
   const deadline=(await pool.query("SELECT deadline FROM ct_finance_fee_deadlines WHERE class_name IN ($1,'ALL') ORDER BY CASE WHEN class_name=$1 THEN 0 ELSE 1 END,academic_year DESC,CASE term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END DESC LIMIT 1",[pupil.class_name])).rows[0]?.deadline||null;
   res.set('Cache-Control','no-store').json({school:'KABALE QUALITY PRIMARY SCHOOL',pupil:{className:pupil.class_name,outstandingBalance:num(balances.balance),feeAssigned:num(balances.charge_count)>0,deadline}});
  }catch(e){res.status(500).json({error:'Payment details could not be checked.'});}
 });
 app.get('/receipt/:token',async(req,res)=>{
  try{
   const token=String(req.params.token||'');
   if(!/^[A-Za-z0-9_-]{40,64}$/.test(token))return res.status(404).send('Receipt not found.');
   const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
   const receipt=(await pool.query("SELECT r.receipt_number,r.pdf,r.revoked_at FROM ct_finance_receipts r LEFT JOIN ct_finance_receipt_links l ON l.receipt_id=r.id AND l.token_hash=$1 AND l.revoked_at IS NULL WHERE (r.token_hash=$1 OR l.id IS NOT NULL) AND r.revoked_at IS NULL LIMIT 1",[tokenHash])).rows[0];
   if(!receipt||!receipt.pdf)return res.status(404).send('Receipt not found.');
   res.set('Cache-Control','private, no-store').set('Content-Disposition','inline; filename="'+receipt.receipt_number+'.pdf"').type('application/pdf').send(receipt.pdf);
  }catch(e){res.status(500).send('Receipt could not be opened.');}
 });
 app.get('/api/finance/receipts/:id/pdf',requireFinanceAccess,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isInteger(id)||id<1)return res.status(404).send('Receipt not found.');
  try{const r=(await pool.query("SELECT receipt_number,pdf,revoked_at FROM ct_finance_receipts WHERE id=$1",[id])).rows[0];if(!r||!r.pdf)return res.status(404).send('Receipt not found.');
   res.set('Cache-Control','private, no-store').set('Content-Disposition','inline; filename="'+r.receipt_number+'.pdf"').type('application/pdf').send(r.pdf);
  }catch(e){res.status(500).send('Receipt could not be opened.');}
 });
 app.get('/api/finance/receipts',requireFinanceAccess,async(req,res)=>{
  try{
   const cls=clean(req.query.className);
   const rows=(await pool.query("SELECT r.id,r.receipt_number,r.source_type,r.source_id,r.created_at,r.revoked_at,s.full_name,s.class_name,COALESCE(cp.amount,mt.amount) amount,COALESCE(cp.payer_phone,mt.payer_phone,'') payer_phone FROM ct_finance_receipts r JOIN ct_students s ON s.id=r.student_id LEFT JOIN ct_finance_cash_payments cp ON r.source_type='cash' AND cp.id=r.source_id LEFT JOIN ct_finance_mobile_transactions mt ON r.source_type='mobile_money' AND mt.id=r.source_id WHERE ($1='' OR $1='ALL' OR s.class_name=$1) ORDER BY r.created_at DESC LIMIT 500",[cls])).rows;
   res.json({receipts:rows});
  }catch(e){res.status(500).json({error:'Receipt register could not be loaded.'});}
 });
 app.post('/api/finance/receipts/:id/resend',requireBursar,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Select a valid receipt.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const receipt=(await db.query("SELECT r.*,s.full_name,s.parent_phone,s.parent_phone_2,cp.payer_phone cash_payer,mt.payer_phone mobile_payer FROM ct_finance_receipts r JOIN ct_students s ON s.id=r.student_id LEFT JOIN ct_finance_cash_payments cp ON r.source_type='cash' AND cp.id=r.source_id LEFT JOIN ct_finance_mobile_transactions mt ON r.source_type='mobile_money' AND mt.id=r.source_id WHERE r.id=$1 AND r.revoked_at IS NULL FOR UPDATE OF r",[id])).rows[0];
   if(!receipt){await db.query('ROLLBACK');return res.status(404).json({error:'Active receipt not found.'});}
   const token=crypto.randomBytes(32).toString('base64url'),tokenHash=crypto.createHash('sha256').update(token).digest('hex');
   await db.query("INSERT INTO ct_finance_receipt_links(receipt_id,token_hash) VALUES($1,$2)",[id,tokenHash]);
   const url=(process.env.PUBLIC_APP_URL||'https://4ebwo9yw.basicdeploy.com').replace(/\/$/,'')+'/receipt/'+token;
   const phones=[...new Set([receipt.cash_payer,receipt.mobile_payer,receipt.parent_phone,receipt.parent_phone_2].map(clean).filter(Boolean))];
   const message='KABALE QUALITY PRIMARY SCHOOL: Your payment receipt for '+receipt.full_name+' is available: '+url;
   for(const phone of phones)await db.query("INSERT INTO ct_finance_sms_outbox(student_id,phone,message,notification_type) VALUES($1,$2,$3,'receipt_resend')",[receipt.student_id,phone,message]);
   await db.query("INSERT INTO ct_finance_audit_log(actor_user_id,actor_name,actor_role,action,entity_type,entity_id,details) VALUES($1,$2,$3,'Resent receipt link','receipt',$4,$5::jsonb)",[req.session.user.id,req.session.user.full_name||req.session.user.username||'Bursar',req.session.user.role,String(id),JSON.stringify({receiptNumber:receipt.receipt_number,smsQueued:phones.length})]);
   await db.query('COMMIT');res.json({ok:true,receiptUrl:url,smsQueued:phones.length});
  }catch(e){await db.query('ROLLBACK');res.status(500).json({error:'Receipt link could not be resent.'});}finally{db.release();}
 });
 app.post('/api/finance/receipts/:id/revoke',requireDirector,async(req,res)=>{
  const id=Number(req.params.id),reason=clean(req.body?.reason);
  if(!Number.isInteger(id)||id<1||reason.length<5||reason.length>300)return res.status(400).json({error:'A revocation reason of 5–300 characters is required.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const r=await db.query("UPDATE ct_finance_receipts SET revoked_at=NOW() WHERE id=$1 AND revoked_at IS NULL RETURNING receipt_number,student_id",[id]);
   if(!r.rowCount){await db.query('ROLLBACK');return res.status(404).json({error:'Active receipt not found.'});}
   await db.query("UPDATE ct_finance_receipt_links SET revoked_at=NOW() WHERE receipt_id=$1 AND revoked_at IS NULL",[id]);
   await db.query("INSERT INTO ct_finance_audit_log(actor_user_id,actor_name,actor_role,action,entity_type,entity_id,details) VALUES($1,$2,$3,'Revoked receipt link','receipt',$4,$5::jsonb)",[req.session.user.id,req.session.user.full_name||req.session.user.username||'Director',req.session.user.role,String(id),JSON.stringify({receiptNumber:r.rows[0].receipt_number,reason})]);
   await db.query('COMMIT');res.json({ok:true});
  }catch(e){await db.query('ROLLBACK');res.status(500).json({error:'Receipt link could not be revoked.'});}finally{db.release();}
 });
 app.get('/api/finance/pupils',requireFinanceAccess,async(req,res)=>{
  try{const cls=clean(req.query.className);const rows=(await pool.query("SELECT id,admission_no,full_name,class_name,stream,parent_phone,parent_phone_2 FROM ct_students WHERE ($1='' OR $1='ALL' OR class_name=$1) ORDER BY class_name,stream,full_name",[cls])).rows;res.json({pupils:rows});}
  catch(e){res.status(500).json({error:'Finance pupil list could not be loaded.'});}
 });
 app.get('/api/finance/fees/schedules',requireFinanceAccess,async(req,res)=>{
  try{const cls=clean(req.query.className),year=clean(req.query.year)==='ALL'?0:(Number(req.query.year)||new Date().getFullYear()),term=clean(req.query.term)||'Term I';
   const rows=(await pool.query("SELECT f.*,p.full_name proposed_by_name,a.full_name approved_by_name FROM ct_finance_fee_schedules f LEFT JOIN ct_users p ON p.id=f.proposed_by LEFT JOIN ct_users a ON a.id=f.approved_by WHERE ($1='' OR $1='ALL' OR f.class_name=$1) AND ($2=0 OR f.academic_year=$2) ORDER BY f.academic_year DESC,f.class_name,CASE f.term WHEN 'Term I' THEN 1 WHEN 'Term II' THEN 2 ELSE 3 END",[cls,year])).rows;
   const active=(await pool.query("SELECT standard_fee FROM ct_finance_fee_schedules WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='active' LIMIT 1",[cls,year,term])).rows[0];
   const inherited=(!active&&cls&&cls!=='ALL')?await inheritedStandardFee(pool,cls,year,term):null;
   res.json({schedules:rows,currentStandardFee:active?num(active.standard_fee):inherited,inherited:!active&&inherited!==null});
  }catch(e){res.status(500).json({error:'Fee schedules could not be loaded.'});}
 });
 app.post('/api/finance/fees/schedules',requireBursarOrDirector,async(req,res)=>{
  const cls=clean(req.body?.className),year=Number(req.body?.year),term=clean(req.body?.term),amount=Number(req.body?.standardFee);
  if(!CLASSES.includes(cls)||!Number.isInteger(year)||year<2000||year>2200||!TERMS.includes(term)||!Number.isFinite(amount)||amount<=0||amount>1000000000)return res.status(400).json({error:'Enter a valid class, year, term and positive fee amount.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const isDirector=req.session.user.role==='Director';
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`school-fee:${cls}:${year}:${term}`]);
   if(!isDirector){
    const active=(await db.query("SELECT id FROM ct_finance_fee_schedules WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='active' LIMIT 1 FOR UPDATE",[cls,year,term])).rows[0];
    if(active){await db.query('ROLLBACK');return res.status(409).json({error:'The Director has already set and approved fees for this class, academic year and term. You cannot submit a duplicate proposal.'});}
   }
   let cancelledRequests=[];
   if(isDirector){
    cancelledRequests=(await db.query("DELETE FROM ct_finance_fee_schedules WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='proposed' RETURNING id,standard_fee,proposed_by",[cls,year,term])).rows;
    await db.query("UPDATE ct_finance_fee_schedules SET status='superseded' WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND status='active'",[cls,year,term]);
   }
   const r=await db.query("INSERT INTO ct_finance_fee_schedules(class_name,academic_year,term,standard_fee,status,proposed_by,approved_by,approved_at,reason) VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $8 THEN NOW() ELSE NULL END,$9) RETURNING id",[cls,year,term,amount,isDirector?'active':'proposed',req.session.user.id,isDirector?req.session.user.id:null,isDirector,'']);
   let assignment=null;
   if(isDirector){assignment=await assignClassFees(db,{className:cls,year,term,actorId:req.session.user.id});if(assignment.error&&assignment.error!=='No pupils are registered in the selected class.')throw new Error(assignment.error);}
   await db.query('COMMIT');
   await financeAudit(pool,req.session.user,isDirector?'Set and approved class standard fee':'Proposed class standard fee','fee_schedule',r.rows[0].id,{className:cls,year,term,amount,assignment,cancelledPendingRequestIds:cancelledRequests.map(x=>x.id)});
   if(isDirector&&cancelledRequests.length)await financeAudit(pool,req.session.user,'Deleted pending Bursar fee requests because Director set fees','fee_schedule',r.rows[0].id,{className:cls,year,term,cancelledRequests});
   if(isDirector&&assignment)await financeAudit(pool,req.session.user,'Automatically assigned approved class fees','fee_assignment',cls,{year,term,...assignment});
   res.json({ok:true,id:r.rows[0].id,status:isDirector?'active':'proposed',assignment,cancelledRequests:cancelledRequests.length});
  }catch(e){await db.query('ROLLBACK');res.status(500).json({error:'Fee proposal could not be saved.'});}finally{db.release();}
 });
 app.post('/api/finance/fees/schedules/:id/approve',requireDirector,async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isInteger(id)||id<1)return res.status(400).json({error:'Select a valid fee proposal.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const row=(await db.query("SELECT * FROM ct_finance_fee_schedules WHERE id=$1 AND status='proposed' FOR UPDATE",[id])).rows[0];
   if(!row){await db.query('ROLLBACK');return res.status(404).json({error:'Pending fee proposal not found.'});}
   await db.query("UPDATE ct_finance_fee_schedules SET status='superseded' WHERE class_name=$1 AND academic_year=$2 AND term=$3 AND id<>$4 AND status IN ('active','proposed')",[row.class_name,row.academic_year,row.term,id]);
   await db.query("UPDATE ct_finance_fee_schedules SET status='active',approved_by=$1,approved_at=NOW() WHERE id=$2",[req.session.user.id,id]);
   const assignment=await assignClassFees(db,{className:row.class_name,year:row.academic_year,term:row.term,actorId:req.session.user.id});
   if(assignment.error&&assignment.error!=='No pupils are registered in the selected class.')throw new Error(assignment.error);
   await db.query('COMMIT');
   await financeAudit(pool,req.session.user,'Approved and activated class standard fee','fee_schedule',id,{className:row.class_name,year:row.academic_year,term:row.term,amount:num(row.standard_fee),assignment});
   if(assignment)await financeAudit(pool,req.session.user,'Automatically assigned approved class fees','fee_assignment',row.class_name,{year:row.academic_year,term:row.term,...assignment});
   res.json({ok:true,status:'active',assignment});
  }catch(e){await db.query('ROLLBACK');res.status(500).json({error:'Fee proposal approval failed.'});}finally{db.release();}
 });
 app.get('/api/finance/fees/overview',requireFinanceAccess,async(req,res)=>{
  try{const cls=clean(req.query.className)||'ALL',year=Number(req.query.year)||new Date().getFullYear(),term=clean(req.query.term)||'Term I';
   if(!Number.isInteger(year)||!TERMS.includes(term)||!(cls==='ALL'||CLASSES.includes(cls)))return res.status(400).json({error:'Choose a valid class, year and term.'});
   const db=await pool.connect();try{await db.query('BEGIN');const targets=cls==='ALL'?CLASSES:[cls];for(const className of targets){const assignment=await assignClassFees(db,{className,year,term,actorId:req.session.user.id});if(assignment.error&&!assignment.error.startsWith('No approved standard fee')&&!assignment.error.startsWith('No pupils are registered'))throw new Error(assignment.error);}await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
   const rows=(await pool.query("SELECT c.id,c.student_id,s.full_name,s.admission_no,s.class_name,s.stream,pc.payment_code,c.academic_year,c.term,c.standard_fee,c.automatic_bursary,c.manual_bursary,c.previous_balance,c.credit_applied,c.final_payable,COALESCE((SELECT SUM(sc.remaining_amount) FROM ct_finance_student_credits sc WHERE sc.student_id=s.id),0)::numeric(14,2) credit_balance,COALESCE(SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END),0) paid,COALESCE((SELECT SUM(CASE WHEN sa.allocation_type='payment' THEN sa.amount WHEN sa.allocation_type='reversal' THEN -sa.amount ELSE 0 END) FROM ct_mtn_sandbox_allocations sa WHERE sa.charge_id=c.id),0) sandbox_paid FROM ct_finance_student_charges c JOIN ct_students s ON s.id=c.student_id LEFT JOIN ct_student_payment_codes pc ON pc.student_id=s.id AND pc.status='active' LEFT JOIN ct_finance_payment_allocations a ON a.charge_id=c.id WHERE c.academic_year=$1 AND c.term=$2 AND ($3='ALL' OR c.class_name=$3) GROUP BY c.id,s.id,pc.payment_code ORDER BY s.class_name,s.stream,s.full_name",[year,term,cls])).rows;
   const totals=rows.reduce((t,x)=>{t.charged+=num(x.final_payable);t.paid+=num(x.paid);t.sandboxPaid+=num(x.sandbox_paid);t.balance+=Math.max(0,num(x.final_payable)-num(x.paid));return t;},{charged:0,paid:0,sandboxPaid:0,balance:0});totals.sandboxBalance=Math.max(0,totals.charged-totals.paid-totals.sandboxPaid);
   res.json({year,term,className:cls,charges:rows,totals});
  }catch(e){res.status(500).json({error:'Fee balances could not be loaded.'});}
 });
 app.post('/api/finance/cash-payments',requireBursarOrDirector,async(req,res)=>{
  const studentId=Number(req.body?.studentId),year=Number(req.body?.year),term=clean(req.body?.term),amount=Number(req.body?.amount),payerPhone=clean(req.body?.payerPhone);
  if(!Number.isInteger(studentId)||studentId<1||!Number.isInteger(year)||year<2000||year>2200||!TERMS.includes(term)||!Number.isFinite(amount)||amount<=0||amount>1000000000||payerPhone.length>24|| (payerPhone&&!/^[+0-9() -]{7,24}$/.test(payerPhone)))return res.status(400).json({error:'Enter a valid pupil, academic period and cash amount.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const pupil=(await db.query('SELECT id,full_name,class_name,parent_phone,parent_phone_2 FROM ct_students WHERE id=$1 FOR UPDATE',[studentId])).rows[0];
   if(!pupil){await db.query('ROLLBACK');return res.status(404).json({error:'Pupil not found.'});}
   const hasCharge=(await db.query('SELECT 1 FROM ct_finance_student_charges WHERE student_id=$1 AND academic_year=$2 AND term=$3',[studentId,year,term])).rowCount>0;
   if(!hasCharge){await db.query('ROLLBACK');return res.status(400).json({error:'School fees must be assigned to this pupil before recording a cash payment.'});}
   const now=(await db.query("SELECT (NOW() AT TIME ZONE 'Africa/Kampala')::date AS local_date")).rows[0].local_date;
   let businessDate=String(now).slice(0,10);
   let register=(await db.query('SELECT * FROM ct_finance_cash_registers WHERE business_date=$1 FOR UPDATE',[businessDate])).rows[0];
   if(register?.status==='closed'){
    let next=new Date(businessDate+'T00:00:00Z');do{next.setUTCDate(next.getUTCDate()+1);}while(next.getUTCDay()===0||next.getUTCDay()===6);
    businessDate=next.toISOString().slice(0,10);register=(await db.query('SELECT * FROM ct_finance_cash_registers WHERE business_date=$1 FOR UPDATE',[businessDate])).rows[0];
   }
   if(!register){
    const previous=(await db.query("SELECT actual_closing FROM ct_finance_cash_registers WHERE status='closed' AND business_date<$1 ORDER BY business_date DESC LIMIT 1",[businessDate])).rows[0];
    register=(await db.query("INSERT INTO ct_finance_cash_registers(business_date,opening_balance,opened_by) VALUES($1,$2,$3) RETURNING *",[businessDate,num(previous?.actual_closing),req.session.user.id])).rows[0];
   }
   const cash=(await db.query("INSERT INTO ct_finance_cash_payments(student_id,academic_year,term,amount,recorded_by,payer_phone) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,recorded_at",[studentId,year,term,amount,req.session.user.id,payerPhone])).rows[0];
   const allocation=await allocatePayment(db,{studentId,sourceType:'cash',sourceId:cash.id,amount,year,term});
   await db.query("UPDATE ct_finance_cash_registers SET cash_received=cash_received+$1,expected_closing=opening_balance+cash_received+$1-authorised_refunds WHERE id=$2",[amount,register.id]);
   const balanceRows=(await db.query("SELECT c.final_payable,COALESCE(SUM(CASE WHEN a.allocation_type='payment' THEN a.amount WHEN a.allocation_type='reversal' THEN -a.amount ELSE 0 END),0) net_paid FROM ct_finance_student_charges c LEFT JOIN ct_finance_payment_allocations a ON a.charge_id=c.id WHERE c.student_id=$1 GROUP BY c.id",[studentId])).rows;
   const outstanding=balanceRows.reduce((sum,x)=>sum+Math.max(0,num(x.final_payable)-num(x.net_paid)),0);
   const receiptNumber='GSS-'+year+'-CASH-'+cash.id,token=crypto.randomBytes(32).toString('base64url'),tokenHash=crypto.createHash('sha256').update(token).digest('hex');
   const receiptPayload={receiptNumber,pupil:pupil.full_name,className:pupil.class_name,paymentCode:(await db.query("SELECT payment_code FROM ct_student_payment_codes WHERE student_id=$1 AND status='active'",[studentId])).rows[0]?.payment_code||'',term,year,paymentMode:'CASH',amount,date:new Date(cash.recorded_at).toLocaleString('en-GB',{timeZone:'Africa/Kampala'}),recordedBy:req.session.user.full_name||req.session.user.username||'Bursar',balance:outstanding};
   const receiptPdf=buildReceiptPdf(receiptPayload);
   const receipt=(await db.query("INSERT INTO ct_finance_receipts(receipt_number,source_type,source_id,student_id,token_hash,payload,pdf,created_by) VALUES($1,'cash',$2,$3,$4,$5::jsonb,$6,$7) RETURNING id",[receiptNumber,cash.id,studentId,tokenHash,JSON.stringify(receiptPayload),receiptPdf,req.session.user.id])).rows[0];
   await db.query("INSERT INTO ct_finance_receipt_links(receipt_id,token_hash) VALUES($1,$2)",[receipt.id,tokenHash]);
   const receiptUrl=(process.env.PUBLIC_APP_URL||'https://4ebwo9yw.basicdeploy.com').replace(/\/$/,'')+'/receipt/'+token;
   const message='KABALE QUALITY PRIMARY SCHOOL: Cash payment of UGX '+amount.toLocaleString('en-US')+' received for '+pupil.full_name+'. Outstanding balance: UGX '+outstanding.toLocaleString('en-US')+'. Receipt: '+receiptUrl;
   const phones=[...new Set([payerPhone,pupil.parent_phone,pupil.parent_phone_2].map(clean).filter(Boolean))];
   for(const phone of phones)await db.query("INSERT INTO ct_finance_sms_outbox(student_id,phone,message,notification_type) VALUES($1,$2,$3,'cash_receipt')",[studentId,phone,message]);
   await db.query("INSERT INTO ct_finance_audit_log(actor_user_id,actor_name,actor_role,action,entity_type,entity_id,details) VALUES($1,$2,$3,'Recorded cash fee payment and generated receipt','cash_payment',$4,$5::jsonb)",[req.session.user.id,req.session.user.full_name||req.session.user.username||'Finance user',req.session.user.role,String(cash.id),JSON.stringify({student:pupil.full_name,className:pupil.class_name,year,term,amount,mode:'CASH',payerPhone,allocation,receiptNumber,smsQueued:phones.length})]);
   await db.query('COMMIT');
   res.json({ok:true,paymentId:cash.id,paymentMode:'CASH',recordedAt:cash.recorded_at,allocation,businessDate,receiptNumber,receiptUrl,outstanding});
  }catch(e){await db.query('ROLLBACK');res.status(e.code==='P7_OVERPAYMENT'?400:500).json({error:e.code==='P7_OVERPAYMENT'?e.message:'Cash payment could not be recorded.'});}finally{db.release();}
 });
 app.get('/api/finance/cash-register',requireFinanceAccess,async(req,res)=>{
  try{const rows=(await pool.query("SELECT r.*,o.full_name opened_by_name,c.full_name closed_by_name FROM ct_finance_cash_registers r LEFT JOIN ct_users o ON o.id=r.opened_by LEFT JOIN ct_users c ON c.id=r.closed_by ORDER BY business_date DESC LIMIT 90")).rows;res.json({registers:rows});}
  catch(e){res.status(500).json({error:'Cash register reports could not be loaded.'});}
 });
 app.post('/api/finance/cash-register/:id/close',requireBursar,async(req,res)=>{
  const id=Number(req.params.id),actual=Number(req.body?.actualClosing);
  if(!Number.isInteger(id)||id<1||!Number.isFinite(actual)||actual<0||actual>1000000000)return res.status(400).json({error:'Enter a valid actual closing cash amount.'});
  try{const r=await pool.query("UPDATE ct_finance_cash_registers SET actual_closing=$1,difference=$1-expected_closing,status='closed',closed_by=$2,closed_at=NOW() WHERE id=$3 AND status='open' RETURNING *",[actual,req.session.user.id,id]);
   if(!r.rowCount)return res.status(409).json({error:'Cash register is already closed or was not found.'});
   await financeAudit(pool,req.session.user,'Closed daily cash register','cash_register',id,{businessDate:r.rows[0].business_date,actualClosing:actual,expectedClosing:num(r.rows[0].expected_closing),difference:num(r.rows[0].difference)});
   res.json({ok:true,register:r.rows[0]});
  }catch(e){res.status(500).json({error:'Cash register could not be closed.'});}
 });
 app.post('/api/finance/cash-payments/:id/reverse',requireDirector,async(req,res)=>{
  const id=Number(req.params.id),reason=clean(req.body?.reason);
  if(!Number.isInteger(id)||id<1||reason.length<5||reason.length>300)return res.status(400).json({error:'A reversal reason of 5–300 characters is required.'});
  const db=await pool.connect();try{await db.query('BEGIN');
   const payment=(await db.query("SELECT * FROM ct_finance_cash_payments WHERE id=$1 FOR UPDATE",[id])).rows[0];
   if(!payment||payment.reversal_status!=='none'){await db.query('ROLLBACK');return res.status(409).json({error:'Cash payment not found or already reversed.'});}
   const allocations=(await db.query("SELECT charge_id,amount FROM ct_finance_payment_allocations WHERE source_type='cash' AND source_id=$1 AND allocation_type='payment'",[id])).rows;
   for(const a of allocations)await db.query("INSERT INTO ct_finance_payment_allocations(source_type,source_id,allocation_type,charge_id,amount) VALUES('cash',$1,'reversal',$2,$3)",[id,a.charge_id,a.amount]);
   const creditApps=(await db.query("SELECT a.charge_id,a.amount FROM ct_finance_credit_applications a JOIN ct_finance_student_credits c ON c.id=a.credit_id WHERE c.source_type='cash' AND c.source_id=$1",[id])).rows;
   for(const a of creditApps)await db.query("INSERT INTO ct_finance_payment_allocations(source_type,source_id,allocation_type,charge_id,amount) VALUES('cash',$1,'reversal',$2,$3)",[id,a.charge_id,a.amount]);
   await db.query("UPDATE ct_finance_student_credits SET remaining_amount=0 WHERE source_type='cash' AND source_id=$1",[id]);
   await db.query("UPDATE ct_finance_cash_payments SET reversal_status='reversed',reversed_by=$1,reversed_at=NOW(),reversal_reason=$2 WHERE id=$3",[req.session.user.id,reason,id]);
   await db.query('COMMIT');await financeAudit(pool,req.session.user,'Reversed cash payment','cash_payment',id,{reason,amount:num(payment.amount)});
   res.json({ok:true});
  }catch(e){await db.query('ROLLBACK');res.status(500).json({error:'Cash payment reversal failed.'});}finally{db.release();}
 });
 app.post('/api/finance/bursaries/manual',requireDirector,async(req,res)=>{
  const studentId=Number(req.body?.studentId),year=Number(req.body?.appliesYear),term=clean(req.body?.appliesTerm),amount=Number(req.body?.amount),reason=clean(req.body?.reason);
  if(!Number.isInteger(studentId)||studentId<1||!Number.isInteger(year)||year<2000||year>2200||!TERMS.includes(term)||!Number.isFinite(amount)||amount<=0||amount>1000000000||reason.length<5||reason.length>500)return res.status(400).json({error:'Enter a pupil, applicable term, valid amount and reason.'});
  try{const pupil=(await pool.query('SELECT id,class_name FROM ct_students WHERE id=$1',[studentId])).rows[0];if(!pupil)return res.status(404).json({error:'Pupil not found.'});
   const r=await pool.query("INSERT INTO ct_finance_bursary_awards(student_id,class_name,academic_year,earned_term,applies_year,applies_term,category,amount,reason,status,awarded_by,approved_by,approved_at) VALUES($1,$2,$3,$4,$3,$5,'manual',$6,$7,'approved',$8,$8,NOW()) RETURNING id",[studentId,pupil.class_name,year,'Manual award',term,amount,reason,req.session.user.id]);
   await financeAudit(pool,req.session.user,'Awarded manual bursary','bursary',r.rows[0].id,{studentId,amount,appliesYear:year,appliesTerm:term,reason});
   res.json({ok:true,id:r.rows[0].id});
  }catch(e){res.status(500).json({error:'Manual bursary could not be recorded.'});}
 });
 app.get('/api/finance/bursaries',requireFinanceAccess,async(req,res)=>{
  try{const cls=clean(req.query.className),rows=(await pool.query("SELECT b.*,s.full_name,s.admission_no,s.class_name,u.full_name authoriser FROM ct_finance_bursary_awards b JOIN ct_students s ON s.id=b.student_id LEFT JOIN ct_users u ON u.id=b.approved_by WHERE ($1='' OR $1='ALL' OR s.class_name=$1) ORDER BY b.created_at DESC,b.id DESC LIMIT 1000",[cls])).rows;res.json({awards:rows});}
  catch(e){res.status(500).json({error:'Bursary records could not be loaded.'});}
 });
 app.get('/api/finance/deadlines',requireFinanceAccess,async(req,res)=>{
  try{const cls=clean(req.query.className),rows=(await pool.query("SELECT d.*,u.full_name updated_by_name FROM ct_finance_fee_deadlines d LEFT JOIN ct_users u ON u.id=d.updated_by WHERE ($1='' OR $1='ALL' OR d.class_name=$1) ORDER BY academic_year DESC,term,class_name",[cls])).rows;res.json({deadlines:rows});}
  catch(e){res.status(500).json({error:'Fee deadlines could not be loaded.'});}
 });
 app.post('/api/finance/deadlines',requireBursarOrDirector,async(req,res)=>{
  const cls=clean(req.body?.className),year=Number(req.body?.year),term=clean(req.body?.term),deadline=clean(req.body?.deadline);
  if(!(cls==='ALL'||CLASSES.includes(cls))||!Number.isInteger(year)||year<2000||year>2200||!TERMS.includes(term)||!/^\d{4}-\d{2}-\d{2}$/.test(deadline))return res.status(400).json({error:'Enter a valid class, academic year, term and deadline.'});
  try{await pool.query("INSERT INTO ct_finance_fee_deadlines(academic_year,term,class_name,deadline,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(academic_year,term,class_name) DO UPDATE SET deadline=EXCLUDED.deadline,updated_by=EXCLUDED.updated_by,updated_at=NOW()",[year,term,cls,deadline,req.session.user.id]);
   await financeAudit(pool,req.session.user,'Set or changed fee deadline','fee_deadline',cls,{year,term,deadline});
   res.json({ok:true});
  }catch(e){res.status(500).json({error:'Fee deadline could not be saved.'});}
 });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReceiptPdf} from '../finance-ledger.js';

test('cash receipt generator produces a valid PDF structure and includes the receipt details',()=>{
  const pdf=buildReceiptPdf({
    receiptNumber:'GSS-2026-CASH-17',pupil:'Test Pupil',className:'P4',
    paymentCode:'02508811',term:'Term I',year:2026,paymentMode:'CASH',
    amount:400000,date:'05/12/2026 10:00',recordedBy:'Bursar',balance:50000
  });
  const text=pdf.toString('ascii');
  const xref=Number(text.match(/startxref\n(\d+)/)?.[1]);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.equal(text.slice(xref,xref+4),'xref');
  assert.match(text,/GSS-2026-CASH-17/);
  assert.match(text,/02508811/);
  assert.match(text,/Payment mode: CASH/);
});

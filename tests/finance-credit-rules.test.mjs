import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldCarryForwardCredit} from '../finance-ledger.js';

test('Nursery and P1–P6 excess credits are eligible to carry forward',()=>{
  for (const cls of ['Baby Class','Middle Class','Top Class','P1','P2','P3','P4','P5','P6']) {
    assert.equal(shouldCarryForwardCredit(cls),true,`${cls} should carry forward credits`);
  }
});

test('P7 excess credits are retained and excluded from automatic carry-forward',()=>{
  assert.equal(shouldCarryForwardCredit('P7'),false);
  assert.equal(shouldCarryForwardCredit(' p7 '),false);
});

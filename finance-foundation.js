export async function initFinanceFoundation(pool){
  await pool.query(`ALTER TABLE ct_students ADD COLUMN IF NOT EXISTS parent_phone_2 TEXT`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ct_student_payment_codes(
      id BIGSERIAL PRIMARY KEY,
      student_id INT REFERENCES ct_students(id) ON DELETE SET NULL,
      payment_code CHAR(8) NOT NULL UNIQUE CHECK(payment_code ~ '^[0-9]{8}$'),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','replaced','deactivated')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by INT REFERENCES ct_users(id) ON DELETE SET NULL,
      deactivated_at TIMESTAMPTZ,
      replaced_by_code_id BIGINT REFERENCES ct_student_payment_codes(id) ON DELETE SET NULL
    )`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ct_student_payment_codes_one_active_idx ON ct_student_payment_codes(student_id) WHERE status='active' AND student_id IS NOT NULL`);
  await pool.query(`
    CREATE OR REPLACE FUNCTION gss_new_student_payment_code(p_student_id INT,p_created_by INT DEFAULT NULL)
    RETURNS TEXT LANGUAGE plpgsql AS $$
    DECLARE candidate TEXT;
    BEGIN
      LOOP
        -- PostgreSQL gen_random_uuid() uses a cryptographically secure random source.
        candidate := lpad(((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,13))::bit(52)::bigint % 100000000)::text),8,'0');
        BEGIN
          INSERT INTO ct_student_payment_codes(student_id,payment_code,created_by)
          VALUES(p_student_id,candidate,p_created_by);
          RETURN candidate;
        EXCEPTION WHEN unique_violation THEN
          -- Retry if either the code or active-pupil uniqueness collides.
          IF EXISTS(SELECT 1 FROM ct_student_payment_codes WHERE student_id=p_student_id AND status='active') THEN
            RETURN (SELECT payment_code FROM ct_student_payment_codes WHERE student_id=p_student_id AND status='active' LIMIT 1);
          END IF;
        END;
      END LOOP;
    END $$`);
  await pool.query(`
    CREATE OR REPLACE FUNCTION gss_assign_student_payment_code()
    RETURNS TRIGGER LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM gss_new_student_payment_code(NEW.id,NULL);
      RETURN NEW;
    END $$`);
  await pool.query(`DROP TRIGGER IF EXISTS ct_students_assign_payment_code ON ct_students`);
  await pool.query(`CREATE TRIGGER ct_students_assign_payment_code AFTER INSERT ON ct_students FOR EACH ROW EXECUTE FUNCTION gss_assign_student_payment_code()`);
  await pool.query(`
    DO $$
    DECLARE pupil RECORD;
    BEGIN
      FOR pupil IN SELECT s.id FROM ct_students s
        WHERE NOT EXISTS(SELECT 1 FROM ct_student_payment_codes c WHERE c.student_id=s.id AND c.status='active')
      LOOP
        PERFORM gss_new_student_payment_code(pupil.id,NULL);
      END LOOP;
    END $$`);

  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_fee_schedules(
    id BIGSERIAL PRIMARY KEY,class_name TEXT NOT NULL,academic_year INT NOT NULL,term TEXT NOT NULL CHECK(term IN ('Term I','Term II','Term III')),
    standard_fee NUMERIC(14,2) NOT NULL CHECK(standard_fee>=0),status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','active','superseded')),
    proposed_by INT REFERENCES ct_users(id) ON DELETE SET NULL,approved_by INT REFERENCES ct_users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),approved_at TIMESTAMPTZ,
    UNIQUE(class_name,academic_year,term,status)
  )`);
  await pool.query("ALTER TABLE ct_finance_fee_schedules DROP CONSTRAINT IF EXISTS ct_finance_fee_schedules_class_name_academic_year_term_status_key");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS ct_finance_fee_schedule_one_active_idx ON ct_finance_fee_schedules(class_name,academic_year,term) WHERE status='active'");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS ct_finance_fee_schedule_one_proposed_idx ON ct_finance_fee_schedules(class_name,academic_year,term) WHERE status='proposed'");
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_student_charges(
    id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,class_name TEXT NOT NULL,
    academic_year INT NOT NULL,term TEXT NOT NULL CHECK(term IN ('Term I','Term II','Term III')),
    standard_fee NUMERIC(14,2) NOT NULL DEFAULT 0,automatic_bursary NUMERIC(14,2) NOT NULL DEFAULT 0,
    manual_bursary NUMERIC(14,2) NOT NULL DEFAULT 0,previous_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
    credit_applied NUMERIC(14,2) NOT NULL DEFAULT 0,final_payable NUMERIC(14,2) NOT NULL DEFAULT 0,
    created_by INT REFERENCES ct_users(id) ON DELETE SET NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(student_id,academic_year,term)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_bursary_awards(
    id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
    class_name TEXT NOT NULL,academic_year INT NOT NULL,earned_term TEXT NOT NULL,
    applies_year INT NOT NULL,applies_term TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('automatic_performance','manual')),
    position INT,amount NUMERIC(14,2) NOT NULL CHECK(amount>0),reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','cancelled')),
    awarded_by INT REFERENCES ct_users(id) ON DELETE SET NULL,approved_by INT REFERENCES ct_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),approved_at TIMESTAMPTZ
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ct_finance_bursary_lookup_idx ON ct_finance_bursary_awards(student_id,applies_year,applies_term,status)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_mobile_transactions(
    id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
    payment_code CHAR(8) NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('MTN','AIRTEL')),
    amount NUMERIC(14,2) NOT NULL CHECK(amount>0),payer_phone TEXT NOT NULL,
    transaction_reference TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','successful','failed','reversed')),
    reversed_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(reversed_amount>=0),
    provider_transaction_id TEXT,provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),confirmed_at TIMESTAMPTZ,reversed_at TIMESTAMPTZ,
    UNIQUE(provider,transaction_reference)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ct_finance_mobile_status_idx ON ct_finance_mobile_transactions(status,received_at DESC)`);
  // Isolated provider simulator records; these never feed the live finance ledger.
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_mobile_test_transactions(
    id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
    payment_code CHAR(8) NOT NULL,provider TEXT NOT NULL CHECK(provider IN ('MTN','AIRTEL')),
    amount NUMERIC(14,2) NOT NULL CHECK(amount>0),payer_phone TEXT NOT NULL,
    transaction_reference TEXT NOT NULL UNIQUE,idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('pending','successful','failed')),
    simulator_scenario TEXT NOT NULL CHECK(simulator_scenario IN ('pending','successful','failed')),
    provider_transaction_id TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query("CREATE INDEX IF NOT EXISTS ct_finance_mobile_test_student_idx ON ct_finance_mobile_test_transactions(student_id,created_at DESC)");
  await pool.query("CREATE TABLE IF NOT EXISTS ct_finance_payment_allocations(id BIGSERIAL PRIMARY KEY,source_type TEXT NOT NULL CHECK(source_type IN ('mobile_money','cash')),source_id BIGINT NOT NULL,allocation_type TEXT NOT NULL CHECK(allocation_type IN ('payment','reversal')),charge_id BIGINT NOT NULL REFERENCES ct_finance_student_charges(id) ON DELETE RESTRICT,amount NUMERIC(14,2) NOT NULL CHECK(amount>0),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE INDEX IF NOT EXISTS ct_finance_allocations_charge_idx ON ct_finance_payment_allocations(charge_id,created_at)");
  await pool.query("CREATE TABLE IF NOT EXISTS ct_finance_student_credits(id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,source_type TEXT NOT NULL CHECK(source_type IN ('mobile_money','cash')),source_id BIGINT NOT NULL,origin_year INT NOT NULL,origin_term TEXT NOT NULL,original_amount NUMERIC(14,2) NOT NULL CHECK(original_amount>0),remaining_amount NUMERIC(14,2) NOT NULL CHECK(remaining_amount>=0),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(source_type,source_id))");
  await pool.query("CREATE TABLE IF NOT EXISTS ct_finance_credit_applications(id BIGSERIAL PRIMARY KEY,credit_id BIGINT NOT NULL REFERENCES ct_finance_student_credits(id) ON DELETE RESTRICT,charge_id BIGINT NOT NULL REFERENCES ct_finance_student_charges(id) ON DELETE RESTRICT,amount NUMERIC(14,2) NOT NULL CHECK(amount>0),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE INDEX IF NOT EXISTS ct_finance_credit_app_charge_idx ON ct_finance_credit_applications(charge_id)");
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_cash_payments(
    id BIGSERIAL PRIMARY KEY,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
    academic_year INT NOT NULL,term TEXT NOT NULL,amount NUMERIC(14,2) NOT NULL CHECK(amount>0),
    recorded_by INT REFERENCES ct_users(id) ON DELETE SET NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reversal_status TEXT NOT NULL DEFAULT 'none' CHECK(reversal_status IN ('none','pending','reversed')),
    reversed_by INT REFERENCES ct_users(id) ON DELETE SET NULL,reversed_at TIMESTAMPTZ,reversal_reason TEXT NOT NULL DEFAULT ''
  )`);
  await pool.query("ALTER TABLE ct_finance_cash_payments ADD COLUMN IF NOT EXISTS payer_phone TEXT NOT NULL DEFAULT ''");
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_receipts(
    id BIGSERIAL PRIMARY KEY,receipt_number TEXT NOT NULL UNIQUE,source_type TEXT NOT NULL CHECK(source_type IN ('mobile_money','cash')),
    source_id BIGINT NOT NULL,student_id INT NOT NULL REFERENCES ct_students(id) ON DELETE RESTRICT,
    token_hash TEXT NOT NULL UNIQUE,payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    revoked_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),created_by INT REFERENCES ct_users(id) ON DELETE SET NULL
  )`);
  await pool.query("ALTER TABLE ct_finance_receipts ADD COLUMN IF NOT EXISTS pdf BYTEA");
  await pool.query("CREATE TABLE IF NOT EXISTS ct_finance_receipt_links(id BIGSERIAL PRIMARY KEY,receipt_id BIGINT NOT NULL REFERENCES ct_finance_receipts(id) ON DELETE RESTRICT,token_hash TEXT NOT NULL UNIQUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),revoked_at TIMESTAMPTZ)");
  await pool.query("CREATE INDEX IF NOT EXISTS ct_finance_receipt_links_receipt_idx ON ct_finance_receipt_links(receipt_id,created_at DESC)");
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_cash_registers(
    id BIGSERIAL PRIMARY KEY,business_date DATE NOT NULL UNIQUE,opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
    cash_received NUMERIC(14,2) NOT NULL DEFAULT 0,authorised_refunds NUMERIC(14,2) NOT NULL DEFAULT 0,
    expected_closing NUMERIC(14,2) NOT NULL DEFAULT 0,actual_closing NUMERIC(14,2),
    difference NUMERIC(14,2),status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
    opened_by INT REFERENCES ct_users(id) ON DELETE SET NULL,closed_by INT REFERENCES ct_users(id) ON DELETE SET NULL,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),closed_at TIMESTAMPTZ
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_fee_deadlines(
    id BIGSERIAL PRIMARY KEY,academic_year INT NOT NULL,term TEXT NOT NULL,class_name TEXT NOT NULL,
    deadline DATE NOT NULL,updated_by INT REFERENCES ct_users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(academic_year,term,class_name)
  )`);
  await pool.query("CREATE TABLE IF NOT EXISTS ct_finance_public_lookup_attempts(key_hash TEXT PRIMARY KEY,attempts INT NOT NULL DEFAULT 0,window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),blocked_until TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_sms_outbox(
    id BIGSERIAL PRIMARY KEY,student_id INT REFERENCES ct_students(id) ON DELETE SET NULL,
    phone TEXT NOT NULL,message TEXT NOT NULL,notification_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','delivered','failed')),
    provider_message_id TEXT,attempts INT NOT NULL DEFAULT 0,last_error TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_at TIMESTAMPTZ,delivered_at TIMESTAMPTZ
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_audit_log(
    id BIGSERIAL PRIMARY KEY,actor_user_id INT REFERENCES ct_users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,actor_role TEXT NOT NULL,action TEXT NOT NULL,entity_type TEXT NOT NULL,
    entity_id TEXT,details JSONB NOT NULL DEFAULT '{}'::jsonb,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  // Centenary Bank settlement framework. These records are deliberately separate from
  // the student fee ledger; they do not initiate transfers or mark funds as settled.
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_settlement_settings(
    id INT PRIMARY KEY CHECK(id=1),receiving_bank TEXT NOT NULL DEFAULT 'Centenary Bank',
    settlement_mode TEXT NOT NULL DEFAULT 'immediate_per_payment' CHECK(settlement_mode IN ('immediate_per_payment')),
    integration_status TEXT NOT NULL DEFAULT 'coming_soon' CHECK(integration_status IN ('coming_soon','testing','live')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`INSERT INTO ct_finance_settlement_settings(id,receiving_bank,settlement_mode,integration_status)
    VALUES(1,'Centenary Bank','immediate_per_payment','coming_soon') ON CONFLICT(id) DO NOTHING`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_bank_settlements(
    id BIGSERIAL PRIMARY KEY,provider TEXT NOT NULL CHECK(provider IN ('MTN','AIRTEL')),
    provider_transaction_id TEXT NOT NULL,provider_reference TEXT NOT NULL,
    student_payment_id BIGINT REFERENCES ct_finance_mobile_transactions(id) ON DELETE RESTRICT,
    school_fees_amount NUMERIC(14,2) NOT NULL CHECK(school_fees_amount>0),
    provider_charge NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(provider_charge>=0),
    settlement_amount NUMERIC(14,2) NOT NULL CHECK(settlement_amount>0),
    receiving_bank TEXT NOT NULL DEFAULT 'Centenary Bank',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','settled','failed','investigation')) ,
    bank_transaction_reference TEXT NOT NULL DEFAULT '',provider_settlement_reference TEXT NOT NULL DEFAULT '',
    initiated_at TIMESTAMPTZ,settled_at TIMESTAMPTZ,checked_at TIMESTAMPTZ,
    failure_reason TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(provider,provider_transaction_id),UNIQUE(provider,provider_reference)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ct_finance_bank_settlement_status_idx ON ct_finance_bank_settlements(status,created_at DESC)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ct_finance_bank_reconciliation(
    id BIGSERIAL PRIMARY KEY,bank_name TEXT NOT NULL DEFAULT 'Centenary Bank',
    bank_transaction_reference TEXT NOT NULL UNIQUE,deposit_date DATE NOT NULL,
    deposit_amount NUMERIC(14,2) NOT NULL CHECK(deposit_amount>0),
    status TEXT NOT NULL DEFAULT 'unmatched' CHECK(status IN ('unmatched','matched','discrepancy','investigation')) ,
    matched_settlement_id BIGINT REFERENCES ct_finance_bank_settlements(id) ON DELETE RESTRICT,
    notes TEXT NOT NULL DEFAULT '',recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS ct_finance_audit_created_idx ON ct_finance_audit_log(created_at DESC,id DESC)`);
  await pool.query(`
    CREATE OR REPLACE FUNCTION gss_finance_audit_immutable()
    RETURNS TRIGGER LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'Finance audit history is immutable';
    END $$`);
  await pool.query(`DROP TRIGGER IF EXISTS ct_finance_audit_no_change ON ct_finance_audit_log`);
  await pool.query(`CREATE TRIGGER ct_finance_audit_no_change BEFORE UPDATE OR DELETE ON ct_finance_audit_log FOR EACH ROW EXECUTE FUNCTION gss_finance_audit_immutable()`);
}

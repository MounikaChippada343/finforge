import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createDemoIdentity, hashPassword } from './identityEngine.ts';
import { computeBlockHash, LedgerEventType, signBlockHash } from './blockchainEngine.ts';
import { creditRiskModel } from './mlEngine.ts';
import { smartContractEngine } from './smartContractEngine.ts';
import { generateLoanAgreementPdf, generatePaymentReceiptPdf, storeToIpfs } from './ipfsEngine.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const USER_DOCS_DIR = path.resolve(DATA_DIR, 'user_docs');
if (!fs.existsSync(USER_DOCS_DIR)) {
  fs.mkdirSync(USER_DOCS_DIR, { recursive: true });
}

export const USER_SIGNATURES_DIR = path.resolve(DATA_DIR, 'user_signatures');
if (!fs.existsSync(USER_SIGNATURES_DIR)) {
  fs.mkdirSync(USER_SIGNATURES_DIR, { recursive: true });
}

export const PAYMENT_RECEIPTS_DIR = path.resolve(DATA_DIR, 'payment_receipts');
if (!fs.existsSync(PAYMENT_RECEIPTS_DIR)) {
  fs.mkdirSync(PAYMENT_RECEIPTS_DIR, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'fintrust.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('borrower', 'lender', 'admin', 'auditor')),
    did TEXT UNIQUE NOT NULL,
    wallet_address TEXT NOT NULL,
    credential_json TEXT NOT NULL,
    avatar_url TEXT NOT NULL,
    profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE',
    identity_status TEXT NOT NULL DEFAULT 'Not Started',
    document_status TEXT NOT NULL DEFAULT 'Documents Pending',
    biometric_status TEXT NOT NULL DEFAULT 'Not Enabled',
    signature_status TEXT NOT NULL DEFAULT 'Not Uploaded',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS user_profiles (
    user_id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    date_of_birth TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL,
    mobile_number TEXT NOT NULL,
    avatar_data_url TEXT NOT NULL DEFAULT '',
    nationality TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    occupation TEXT NOT NULL,
    employment_status TEXT NOT NULL,
    company_name TEXT NOT NULL,
    income_source TEXT NOT NULL,
    work_experience_years REAL NOT NULL DEFAULT 0,
    education_qualification TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    monthly_income REAL NOT NULL,
    monthly_expenses REAL NOT NULL DEFAULT 0,
    existing_loans_count INTEGER NOT NULL DEFAULT 0,
    existing_monthly_emi REAL NOT NULL DEFAULT 0,
    repayment_history_score REAL NOT NULL DEFAULT 75,
    preferred_loan_amount REAL NOT NULL DEFAULT 0,
    loan_purpose TEXT NOT NULL DEFAULT '',
    notification_prefs_json TEXT NOT NULL DEFAULT '{"emailAlerts":true,"loanUpdates":true,"securityAlerts":true}',
    account_prefs_json TEXT NOT NULL DEFAULT '{"currency":"INR","twoFactorPrompt":false,"theme":"navy-blue"}',
    completion_percent INTEGER NOT NULL DEFAULT 100,
    confirmed INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS identity_verifications (
    user_id TEXT PRIMARY KEY,
    demo_aadhaar_ref TEXT NOT NULL DEFAULT '',
    demo_pan_ref TEXT NOT NULL DEFAULT '',
    date_of_birth TEXT NOT NULL DEFAULT '',
    name_match_status TEXT NOT NULL DEFAULT 'Pending',
    identity_status TEXT NOT NULL DEFAULT 'Not Started',
    challenge_nonce TEXT NOT NULL DEFAULT '',
    digital_signature_verified INTEGER NOT NULL DEFAULT 0,
    signature_hex TEXT NOT NULL DEFAULT '',
    credential_timestamp TEXT NOT NULL DEFAULT '',
    biometric_enabled INTEGER NOT NULL DEFAULT 0,
    biometric_credential_id TEXT NOT NULL DEFAULT '',
    biometric_device_status TEXT NOT NULL DEFAULT 'Not Checked',
    alternative_pin_verified INTEGER NOT NULL DEFAULT 0,
    alternative_pin_hash TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS user_signatures (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    render_image_path TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Uploaded',
    consent_confirmed INTEGER NOT NULL DEFAULT 0,
    consent_timestamp TEXT NOT NULL DEFAULT '',
    signature_digest_hex TEXT NOT NULL DEFAULT '',
    uploaded_at TEXT NOT NULL,
    verified_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS signature_audit_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    signature_id TEXT NOT NULL DEFAULT '',
    loan_id TEXT DEFAULT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS webauthn_credentials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    public_key_b64 TEXT NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    transports_json TEXT NOT NULL DEFAULT '[]',
    device_label TEXT NOT NULL DEFAULT 'Device Passkey',
    rp_id TEXT NOT NULL,
    aaguid TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL DEFAULT '',
    revoked INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS webauthn_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    challenge TEXT NOT NULL,
    purpose TEXT NOT NULL,
    rp_id TEXT NOT NULL,
    origin TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS biometric_audit_events (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    credential_id TEXT NOT NULL DEFAULT '',
    event_type TEXT NOT NULL,
    details TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS loan_documents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    loan_id TEXT DEFAULT NULL,
    category TEXT NOT NULL DEFAULT 'loan',
    doc_key TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'Uploaded',
    review_status TEXT NOT NULL DEFAULT 'Pending Review',
    required_category TEXT NOT NULL DEFAULT '',
    detected_category TEXT NOT NULL DEFAULT '',
    ocr_status TEXT NOT NULL DEFAULT 'Pending',
    ocr_text_preview TEXT NOT NULL DEFAULT '',
    ai_confidence REAL NOT NULL DEFAULT 0,
    classification_result TEXT NOT NULL DEFAULT 'PENDING',
    rejection_reason TEXT NOT NULL DEFAULT '',
    sha256_hex TEXT NOT NULL,
    ipfs_cid TEXT DEFAULT NULL,
    storage_path TEXT NOT NULL,
    uploaded_at TEXT NOT NULL,
    verified_at TEXT NOT NULL DEFAULT '',
    reupload_count INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS document_audit_events (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    loan_id TEXT DEFAULT NULL,
    doc_key TEXT NOT NULL,
    required_category TEXT NOT NULL,
    detected_category TEXT NOT NULL,
    classification_result TEXT NOT NULL,
    ai_confidence REAL NOT NULL,
    status TEXT NOT NULL,
    reason TEXT NOT NULL,
    file_name TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    loan_id TEXT DEFAULT NULL,
    schedule_id TEXT DEFAULT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    repayment_amount REAL DEFAULT NULL,
    due_date TEXT DEFAULT NULL,
    notification_date TEXT NOT NULL DEFAULT '',
    channel_summary TEXT NOT NULL DEFAULT 'In-App',
    dedupe_key TEXT DEFAULT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS login_activity (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    method TEXT NOT NULL,
    device_label TEXT NOT NULL,
    status TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS loans (
    id TEXT PRIMARY KEY,
    borrower_id TEXT NOT NULL,
    borrower_name TEXT NOT NULL,
    borrower_did TEXT NOT NULL,
    borrower_wallet TEXT NOT NULL,
    purpose TEXT NOT NULL,
    monthly_income REAL NOT NULL,
    requested_amount REAL NOT NULL,
    existing_monthly_debt REAL NOT NULL,
    repayment_history_score REAL NOT NULL,
    loan_tenure_months INTEGER NOT NULL,
    employment_stability INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Pending', 'Approved', 'Rejected', 'Disbursed', 'Repaid')),
    outstanding_balance REAL NOT NULL,
    total_repaid REAL NOT NULL DEFAULT 0,
    risk_category TEXT NOT NULL,
    risk_prediction_json TEXT NOT NULL,
    decision_reason TEXT NOT NULL DEFAULT '',
    lender_id TEXT DEFAULT NULL,
    lender_name TEXT DEFAULT NULL,
    lender_did TEXT DEFAULT NULL,
    ipfs_cid TEXT DEFAULT NULL,
    contract_address TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (borrower_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS repayment_schedules (
    id TEXT PRIMARY KEY,
    loan_id TEXT NOT NULL,
    borrower_id TEXT NOT NULL,
    installment_number INTEGER NOT NULL DEFAULT 1,
    amount REAL NOT NULL,
    due_date TEXT NOT NULL,
    reminder_date TEXT NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'Monthly',
    status TEXT NOT NULL CHECK(status IN ('Upcoming', 'Pending', 'Overdue', 'Paid', 'Cancelled')) DEFAULT 'Upcoming',
    paid_amount REAL NOT NULL DEFAULT 0,
    paid_at TEXT NOT NULL DEFAULT '',
    repayment_id TEXT DEFAULT NULL,
    reminder_sent_for_due_date TEXT NOT NULL DEFAULT '',
    overdue_sent_for_due_date TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (loan_id) REFERENCES loans(id),
    FOREIGN KEY (borrower_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS repayments (
    id TEXT PRIMARY KEY,
    loan_id TEXT NOT NULL,
    borrower_id TEXT NOT NULL,
    schedule_id TEXT DEFAULT NULL,
    amount REAL NOT NULL,
    previous_balance REAL NOT NULL DEFAULT 0,
    remaining_balance REAL NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'Simulated UPI / FinTrust Wallet',
    status TEXT NOT NULL DEFAULT 'SUCCESS',
    receipt_id TEXT DEFAULT NULL,
    receipt_number TEXT DEFAULT NULL,
    idempotency_key TEXT UNIQUE DEFAULT NULL,
    verified_by TEXT DEFAULT NULL,
    verified_at TEXT DEFAULT NULL,
    contract_tx_hash TEXT NOT NULL,
    ledger_tx_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (loan_id) REFERENCES loans(id)
  );

  CREATE TABLE IF NOT EXISTS payment_receipts (
    id TEXT PRIMARY KEY,
    receipt_number TEXT UNIQUE NOT NULL,
    repayment_id TEXT UNIQUE NOT NULL,
    loan_id TEXT NOT NULL,
    borrower_id TEXT NOT NULL,
    borrower_name TEXT NOT NULL,
    amount_paid REAL NOT NULL,
    previous_balance REAL NOT NULL,
    remaining_balance REAL NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'SUCCESS',
    payment_method TEXT NOT NULL,
    contract_tx_hash TEXT NOT NULL,
    ledger_tx_id TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    ipfs_cid TEXT DEFAULT NULL,
    pdf_path TEXT NOT NULL,
    generated_at TEXT NOT NULL,
    FOREIGN KEY (repayment_id) REFERENCES repayments(id),
    FOREIGN KEY (loan_id) REFERENCES loans(id),
    FOREIGN KEY (borrower_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS notification_delivery_logs (
    id TEXT PRIMARY KEY,
    notification_id TEXT DEFAULT NULL,
    user_id TEXT NOT NULL,
    loan_id TEXT DEFAULT NULL,
    schedule_id TEXT DEFAULT NULL,
    receipt_id TEXT DEFAULT NULL,
    trigger_type TEXT NOT NULL,
    channel TEXT NOT NULL CHECK(channel IN ('IN_APP', 'EMAIL', 'SMS')),
    recipient TEXT NOT NULL DEFAULT '',
    provider TEXT NOT NULL DEFAULT 'none',
    status TEXT NOT NULL CHECK(status IN ('DELIVERED_IN_APP', 'SENT', 'FAILED', 'NOT_CONFIGURED', 'SKIPPED')),
    provider_message_id TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    payload_summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ledger_blocks (
    block_index INTEGER PRIMARY KEY,
    tx_id TEXT UNIQUE NOT NULL,
    loan_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    actor_did TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    original_payload_json TEXT NOT NULL,
    previous_hash TEXT NOT NULL,
    current_hash TEXT NOT NULL,
    signature TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contract_executions (
    id TEXT PRIMARY KEY,
    tx_hash TEXT NOT NULL,
    method_name TEXT NOT NULL,
    loan_id TEXT NOT NULL,
    caller_address TEXT NOT NULL,
    calldata_hex TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('SUCCESS', 'REVERTED')),
    revert_reason TEXT,
    gas_used INTEGER NOT NULL,
    block_number INTEGER NOT NULL,
    timestamp TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ipfs_documents (
    id TEXT PRIMARY KEY,
    cid TEXT NOT NULL,
    loan_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256_hex TEXT NOT NULL,
    storage_mode TEXT NOT NULL,
    gateway_url TEXT NOT NULL,
    uploaded_by_did TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auditor_audit_events (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    actor_did TEXT NOT NULL,
    event_type TEXT NOT NULL,
    loan_id TEXT DEFAULT NULL,
    target_id TEXT DEFAULT NULL,
    status TEXT NOT NULL,
    details_json TEXT NOT NULL,
    timestamp TEXT NOT NULL
  );
`);

// Safe migrations for existing databases
const alterStatements = [
  `ALTER TABLE users ADD COLUMN profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE'`,
  `ALTER TABLE users ADD COLUMN identity_status TEXT NOT NULL DEFAULT 'Not Started'`,
  `ALTER TABLE users ADD COLUMN document_status TEXT NOT NULL DEFAULT 'Documents Pending'`,
  `ALTER TABLE users ADD COLUMN biometric_status TEXT NOT NULL DEFAULT 'Not Enabled'`,
  `ALTER TABLE users ADD COLUMN signature_status TEXT NOT NULL DEFAULT 'Not Uploaded'`,
  `ALTER TABLE users ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE identity_verifications ADD COLUMN alternative_pin_hash TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN required_category TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN detected_category TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN ocr_status TEXT NOT NULL DEFAULT 'Pending'`,
  `ALTER TABLE loan_documents ADD COLUMN ocr_text_preview TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN ai_confidence REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE loan_documents ADD COLUMN classification_result TEXT NOT NULL DEFAULT 'PENDING'`,
  `ALTER TABLE loan_documents ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN verified_at TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE loan_documents ADD COLUMN reupload_count INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE user_signatures ADD COLUMN consent_statement TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE user_signatures ADD COLUMN integrity_seal_hex TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE webauthn_credentials ADD COLUMN user_verified INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE webauthn_credentials ADD COLUMN device_type TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE ipfs_documents ADD COLUMN mime_type TEXT NOT NULL DEFAULT 'application/pdf'`,
  `ALTER TABLE ipfs_documents ADD COLUMN external_verified INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE ipfs_documents ADD COLUMN pinata_error TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE notifications ADD COLUMN loan_id TEXT DEFAULT NULL`,
  `ALTER TABLE notifications ADD COLUMN schedule_id TEXT DEFAULT NULL`,
  `ALTER TABLE notifications ADD COLUMN repayment_amount REAL DEFAULT NULL`,
  `ALTER TABLE notifications ADD COLUMN due_date TEXT DEFAULT NULL`,
  `ALTER TABLE notifications ADD COLUMN notification_date TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE notifications ADD COLUMN channel_summary TEXT NOT NULL DEFAULT 'In-App'`,
  `ALTER TABLE notifications ADD COLUMN dedupe_key TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN schedule_id TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN previous_balance REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE repayments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'Simulated UPI / FinTrust Wallet'`,
  `ALTER TABLE repayments ADD COLUMN status TEXT NOT NULL DEFAULT 'SUCCESS'`,
  `ALTER TABLE repayments ADD COLUMN receipt_id TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN receipt_number TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN idempotency_key TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN verified_by TEXT DEFAULT NULL`,
  `ALTER TABLE repayments ADD COLUMN verified_at TEXT DEFAULT NULL`,
];
for (const sql of alterStatements) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

// Upgrade existing users table CHECK constraint to allow 'auditor' if created with older schema
try {
  const tableDef = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`)
    .get() as { sql?: string } | undefined;
  if (tableDef?.sql && !tableDef.sql.includes(`'auditor'`)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE users_new (
        id TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('borrower', 'lender', 'admin', 'auditor')),
        did TEXT UNIQUE NOT NULL,
        wallet_address TEXT NOT NULL,
        credential_json TEXT NOT NULL,
        avatar_url TEXT NOT NULL,
        profile_status TEXT NOT NULL DEFAULT 'INCOMPLETE',
        identity_status TEXT NOT NULL DEFAULT 'Not Started',
        document_status TEXT NOT NULL DEFAULT 'Documents Pending',
        biometric_status TEXT NOT NULL DEFAULT 'Not Enabled',
        signature_status TEXT NOT NULL DEFAULT 'Not Uploaded',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO users_new (
        id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
        profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
      )
      SELECT
        id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
        profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
      FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
} catch (err) {
  try {
    db.exec('ROLLBACK; PRAGMA foreign_keys = ON;');
  } catch {
    // ignore
  }
  console.error('Users table migration check warning:', err);
}

export interface RequiredDocSpec {
  docKey: string;
  docType: string;
  classifierCategory: string;
  description: string;
  required: boolean;
}

export function getRequiredDocumentsForBorrower(employmentType: string, loanPurpose: string): RequiredDocSpec[] {
  const baseDocs: RequiredDocSpec[] = [
    {
      docKey: 'identity_proof',
      docType: 'Aadhaar Demo Identity Document',
      classifierCategory: 'Aadhaar Demo Document',
      description: 'Simulated / fictional Aadhaar demo document (PDF, JPG, PNG)',
      required: true,
    },
    {
      docKey: 'pan_proof',
      docType: 'PAN Demo Document',
      classifierCategory: 'PAN Demo Document',
      description: 'Simulated / fictional PAN demo document (PDF, JPG, PNG)',
      required: true,
    },
    {
      docKey: 'address_proof',
      docType: 'Address Proof',
      classifierCategory: 'Address Proof',
      description: 'Sample utility bill or fictional address certificate',
      required: true,
    },
  ];

  const isStudent =
    employmentType === 'Student' ||
    loanPurpose.toLowerCase().includes('education') ||
    loanPurpose.toLowerCase().includes('student');

  if (isStudent) {
    return [
      ...baseDocs,
      {
        docKey: 'student_id',
        docType: 'Student ID',
        classifierCategory: 'Student ID',
        description: 'Sample institutional student identification card',
        required: true,
      },
      {
        docKey: 'admission_certificate',
        docType: 'Admission or Fee Document',
        classifierCategory: 'Admission or Fee Document',
        description: 'Sample university enrollment / admission letter',
        required: true,
      },
      {
        docKey: 'fee_structure',
        docType: 'Fee Structure Document',
        classifierCategory: 'Admission or Fee Document',
        description: 'Sample academic fee schedule document',
        required: true,
      },
      {
        docKey: 'guardian_income_proof',
        docType: 'Income Proof (Guardian)',
        classifierCategory: 'Income Proof',
        description: 'Sample co-applicant / guardian income proof',
        required: true,
      },
    ];
  }

  if (employmentType === 'Self-Employed' || employmentType === 'Business Owner' || employmentType === 'Freelancer') {
    return [
      ...baseDocs,
      {
        docKey: 'income_statement',
        docType: 'Income Proof',
        classifierCategory: 'Income Proof',
        description: 'Synthetic self-employed income / ITR summary',
        required: true,
      },
      {
        docKey: 'business_registration',
        docType: 'Employment / Business Proof',
        classifierCategory: 'Employment Proof',
        description: 'Sample sole proprietorship or freelance registration certificate',
        required: true,
      },
      {
        docKey: 'bank_statement',
        docType: 'Bank Statement (Synthetic Demo)',
        classifierCategory: 'Bank Statement',
        description: 'Synthetic 3-month sample cash-flow statement',
        required: true,
      },
    ];
  }

  // Salaried default
  return [
    ...baseDocs,
    {
      docKey: 'salary_slips',
      docType: 'Income Proof (Salary Slips)',
      classifierCategory: 'Income Proof',
      description: 'Synthetic recent monthly salary statement',
      required: true,
    },
    {
      docKey: 'employment_certificate',
      docType: 'Employment Proof',
      classifierCategory: 'Employment Proof',
      description: 'Sample HR / employer confirmation certificate',
      required: true,
    },
    {
      docKey: 'bank_statement',
      docType: 'Bank Statement (Synthetic Demo)',
      classifierCategory: 'Bank Statement',
      description: 'Synthetic 3-month sample bank statement',
      required: true,
    },
  ];
}

export function createNotification(
  userId: string,
  title: string,
  message: string,
  type = 'info',
  meta?: {
    loanId?: string | null;
    scheduleId?: string | null;
    repaymentAmount?: number | null;
    dueDate?: string | null;
    notificationDate?: string | null;
    channelSummary?: string;
    dedupeKey?: string | null;
  }
) {
  if (meta?.dedupeKey) {
    const existing = db
      .prepare('SELECT id FROM notifications WHERE dedupe_key = ? LIMIT 1')
      .get(meta.dedupeKey) as { id: string } | undefined;
    if (existing) return existing.id;
  }
  const id = `NTF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const notifDate = meta?.notificationDate || now.slice(0, 10);
  db.prepare(
    `INSERT INTO notifications (
      id, user_id, loan_id, schedule_id, title, message, type,
      repayment_amount, due_date, notification_date, channel_summary, dedupe_key, read, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    userId,
    meta?.loanId ?? null,
    meta?.scheduleId ?? null,
    title,
    message,
    type,
    meta?.repaymentAmount ?? null,
    meta?.dueDate ?? null,
    notifDate,
    meta?.channelSummary || 'In-App',
    meta?.dedupeKey ?? null,
    now
  );
  return id;
}

export function computeReminderDate(dueDateIso: string): string {
  const clean = dueDateIso.trim().slice(0, 10);
  const dt = new Date(`${clean}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) {
    throw new Error('Invalid due date format (expected YYYY-MM-DD).');
  }
  dt.setUTCDate(dt.getUTCDate() - 3);
  return dt.toISOString().slice(0, 10);
}

export function recordLoginActivity(userId: string, method: string, deviceLabel: string, status = 'Success') {
  const id = `LOG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO login_activity (id, user_id, method, device_label, status, timestamp)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, userId, method, deviceLabel.slice(0, 160), status, now);
}

export function recordSignatureAudit(params: {
  userId: string;
  signatureId?: string;
  loanId?: string | null;
  action: string;
  details: string;
  actorId: string;
}) {
  const id = `SAU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO signature_audit_events (id, user_id, signature_id, loan_id, action, details, actor_id, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.userId,
    params.signatureId || '',
    params.loanId ?? null,
    params.action,
    params.details,
    params.actorId,
    now
  );
}

export function recordBiometricAudit(params: {
  userId: string;
  credentialId?: string;
  eventType: string;
  details: string;
}) {
  const id = `BAU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO biometric_audit_events (id, user_id, credential_id, event_type, details, timestamp)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, params.userId, params.credentialId || '', params.eventType, params.details, now);
}

export function recordAuditorEvent(params: {
  actorId: string;
  actorDid: string;
  eventType: string;
  loanId?: string | null;
  targetId?: string | null;
  status: string;
  details: Record<string, unknown>;
}) {
  const id = `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO auditor_audit_events (
      id, actor_id, actor_did, event_type, loan_id, target_id, status, details_json, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.actorId,
    params.actorDid,
    params.eventType,
    params.loanId ?? null,
    params.targetId ?? null,
    params.status,
    JSON.stringify(params.details),
    now
  );
  return { id, timestamp: now };
}

export async function appendLedgerBlock(params: {
  loanId: string;
  eventType: LedgerEventType;
  actorDid: string;
  payload: Record<string, unknown>;
}) {
  const lastRow = db
    .prepare('SELECT block_index, current_hash FROM ledger_blocks ORDER BY block_index DESC LIMIT 1')
    .get() as { block_index: number; current_hash: string } | undefined;

  const blockIndex = lastRow ? lastRow.block_index + 1 : 0;
  const previousHash = lastRow ? lastRow.current_hash : '0x' + '0'.repeat(64);
  const txId = `FTX-${String(blockIndex).padStart(4, '0')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const timestamp = new Date().toISOString();
  const payloadJson = JSON.stringify(params.payload);

  const currentHash = computeBlockHash({
    blockIndex,
    txId,
    loanId: params.loanId,
    eventType: params.eventType,
    actorDid: params.actorDid,
    timestamp,
    payloadJson,
    previousHash,
  });

  const signature = await signBlockHash(currentHash);

  db.prepare(
    `INSERT INTO ledger_blocks (
      block_index, tx_id, loan_id, event_type, actor_did, timestamp,
      payload_json, original_payload_json, previous_hash, current_hash, signature
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    blockIndex,
    txId,
    params.loanId,
    params.eventType,
    params.actorDid,
    timestamp,
    payloadJson,
    payloadJson,
    previousHash,
    currentHash,
    signature
  );

  return { blockIndex, txId, currentHash, previousHash, timestamp };
}

export function saveContractReceipt(receipt: {
  txHash: string;
  methodName: string;
  loanId: string;
  callerAddress: string;
  calldataHex: string;
  status: 'SUCCESS' | 'REVERTED';
  revertReason: string | null;
  gasUsed: number;
  blockNumber: number;
  timestamp: string;
}) {
  const id = `CTX-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  db.prepare(
    `INSERT INTO contract_executions (
      id, tx_hash, method_name, loan_id, caller_address, calldata_hex,
      status, revert_reason, gas_used, block_number, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    receipt.txHash,
    receipt.methodName,
    receipt.loanId,
    receipt.callerAddress,
    receipt.calldataHex,
    receipt.status,
    receipt.revertReason,
    receipt.gasUsed,
    receipt.blockNumber,
    receipt.timestamp
  );
}

export async function initializeDatabaseSeed() {
  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt > 0) {
    db.prepare(
      `UPDATE users SET profile_status = 'COMPLETED', identity_status = 'Verified', document_status = 'All Required Documents Submitted'
       WHERE id IN ('USR-LENDER-01', 'USR-LENDER-02', 'USR-ADMIN-01', 'USR-AUDITOR-01', 'USR-BORROWER-01') AND profile_status = 'INCOMPLETE'`
    ).run();
    // Migrate existing seeded compliance auditor to 'auditor' role
    db.prepare(
      `UPDATE users SET role = 'auditor', updated_at = ? WHERE email = 'arvind.auditor@fintrust.demo' AND role != 'auditor'`
    ).run(new Date().toISOString());

    // Ensure Arjun Mehta (Institutional Lender/Admin) is seeded in existing databases
    const arjunExists = db.prepare('SELECT id FROM users WHERE email = ?').get('arjun.lender@fintrust.demo');
    if (!arjunExists) {
      const now = new Date().toISOString();
      const arjunIdentity = await createDemoIdentity({
        fullName: 'Arjun Mehta',
        email: 'arjun.lender@fintrust.demo',
        role: 'lender',
      });
      db.prepare(
        `INSERT INTO users (
          id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
          profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'Verified', 'All Required Documents Submitted', 'Not Enabled', 'Not Uploaded', ?, ?)`
      ).run(
        'USR-LENDER-02',
        'Arjun Mehta',
        'arjun.lender@fintrust.demo',
        hashPassword('Lender@2026'),
        'lender',
        arjunIdentity.did,
        arjunIdentity.walletAddress,
        JSON.stringify(arjunIdentity.credential),
        '/src/assets/images/avatar_lender_exec_1797571710132.jpg',
        now,
        now
      );
      await appendLedgerBlock({
        loanId: 'IDENTITY-REGISTRY',
        eventType: 'LENDER_REGISTERED',
        actorDid: arjunIdentity.did,
        payload: { fullName: 'Arjun Mehta', role: 'lender', walletAddress: arjunIdentity.walletAddress },
      });
    }
    await ensureSeededScheduleAndReceipt();
    return;
  }

  const now = new Date().toISOString();

  await appendLedgerBlock({
    loanId: 'SYSTEM-GENESIS',
    eventType: 'GENESIS',
    actorDid: 'did:fintrust:authority:genesis',
    payload: {
      network: 'FinTrust Permissioned Verification Chain',
      contractAddress: smartContractEngine.getArtifact().contractAddress,
      note: 'Genesis block initialized',
    },
  });

  // Seed Institutional Lender / Admin (Meera Nair)
  const lenderId = 'USR-LENDER-01';
  const lenderIdentity = await createDemoIdentity({
    fullName: 'Meera Nair',
    email: 'meera.lender@fintrust.demo',
    role: 'lender',
  });
  db.prepare(
    `INSERT INTO users (
      id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
      profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'Verified', 'All Required Documents Submitted', 'Not Enabled', 'Not Uploaded', ?, ?)`
  ).run(
    lenderId,
    'Meera Nair',
    'meera.lender@fintrust.demo',
    hashPassword('Lender@2026'),
    'lender',
    lenderIdentity.did,
    lenderIdentity.walletAddress,
    JSON.stringify(lenderIdentity.credential),
    '/src/assets/images/avatar_lender_exec_1797571710132.jpg',
    now,
    now
  );

  await appendLedgerBlock({
    loanId: 'IDENTITY-REGISTRY',
    eventType: 'LENDER_REGISTERED',
    actorDid: lenderIdentity.did,
    payload: { fullName: 'Meera Nair', role: 'lender', walletAddress: lenderIdentity.walletAddress },
  });

  // Seed Institutional Lender / Admin (Arjun Mehta)
  const arjunId = 'USR-LENDER-02';
  const arjunIdentity = await createDemoIdentity({
    fullName: 'Arjun Mehta',
    email: 'arjun.lender@fintrust.demo',
    role: 'lender',
  });
  db.prepare(
    `INSERT INTO users (
      id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
      profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'Verified', 'All Required Documents Submitted', 'Not Enabled', 'Not Uploaded', ?, ?)`
  ).run(
    arjunId,
    'Arjun Mehta',
    'arjun.lender@fintrust.demo',
    hashPassword('Lender@2026'),
    'lender',
    arjunIdentity.did,
    arjunIdentity.walletAddress,
    JSON.stringify(arjunIdentity.credential),
    '/src/assets/images/avatar_lender_exec_1797571710132.jpg',
    now,
    now
  );

  await appendLedgerBlock({
    loanId: 'IDENTITY-REGISTRY',
    eventType: 'LENDER_REGISTERED',
    actorDid: arjunIdentity.did,
    payload: { fullName: 'Arjun Mehta', role: 'lender', walletAddress: arjunIdentity.walletAddress },
  });

  // Seed Independent Compliance Auditor (Arvind Kulkarni)
  const auditorId = 'USR-AUDITOR-01';
  const auditorIdentity = await createDemoIdentity({
    fullName: 'Arvind Kulkarni',
    email: 'arvind.auditor@fintrust.demo',
    role: 'auditor',
  });
  db.prepare(
    `INSERT INTO users (
      id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
      profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'Verified', 'All Required Documents Submitted', 'Not Enabled', 'Not Uploaded', ?, ?)`
  ).run(
    auditorId,
    'Arvind Kulkarni',
    'arvind.auditor@fintrust.demo',
    hashPassword('Auditor@2026'),
    'auditor',
    auditorIdentity.did,
    auditorIdentity.walletAddress,
    JSON.stringify(auditorIdentity.credential),
    '/src/assets/images/avatar_auditor_admin_1797571711851.jpg',
    now,
    now
  );

  await appendLedgerBlock({
    loanId: 'IDENTITY-REGISTRY',
    eventType: 'AUDITOR_REGISTERED',
    actorDid: auditorIdentity.did,
    payload: { fullName: 'Arvind Kulkarni', role: 'auditor', walletAddress: auditorIdentity.walletAddress },
  });

  // Seed Sample Borrower (Ananya Verma)
  const sampleBorrowerId = 'USR-BORROWER-01';
  const ananyaIdentity = await createDemoIdentity({
    fullName: 'Ananya Verma',
    email: 'ananya.demo@fintrust.demo',
    role: 'borrower',
  });
  db.prepare(
    `INSERT INTO users (
      id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
      profile_status, identity_status, document_status, biometric_status, signature_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', 'Verified', 'All Required Documents Submitted', 'Not Enabled', 'Not Uploaded', ?, ?)`
  ).run(
    sampleBorrowerId,
    'Ananya Verma',
    'ananya.demo@fintrust.demo',
    hashPassword('Borrower@2026'),
    'borrower',
    ananyaIdentity.did,
    ananyaIdentity.walletAddress,
    JSON.stringify(ananyaIdentity.credential),
    '/src/assets/images/avatar_borrower_rahul_1797571710359.jpg',
    now,
    now
  );

  db.prepare(
    `INSERT INTO user_profiles (
      user_id, full_name, date_of_birth, gender, email, mobile_number, nationality, address, city, state, postal_code,
      occupation, employment_status, company_name, income_source, work_experience_years, education_qualification,
      employment_type, monthly_income, monthly_expenses, existing_loans_count, existing_monthly_emi,
      repayment_history_score, preferred_loan_amount, loan_purpose, completion_percent, confirmed, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, 1, ?)`
  ).run(
    sampleBorrowerId,
    'Ananya Verma',
    '1995-08-14',
    'Female',
    'ananya.demo@fintrust.demo',
    '+91 9800001001',
    'Indian',
    '42 MG Road, Indiranagar',
    'Bengaluru',
    'Karnataka',
    '560038',
    'Operations Manager',
    'Employed Full-Time',
    'Verma Logistics Pvt Ltd',
    'Monthly Salary',
    5,
    'MBA Operations',
    'Salaried',
    72000,
    24000,
    1,
    6500,
    91,
    48000,
    'Small Business Working Capital',
    now
  );

  db.prepare(
    `INSERT INTO identity_verifications (
      user_id, demo_aadhaar_ref, demo_pan_ref, date_of_birth, name_match_status, identity_status,
      digital_signature_verified, credential_timestamp, biometric_enabled, biometric_device_status, updated_at
    ) VALUES (?, ?, ?, ?, 'Matched', 'Verified', 1, ?, 0, 'Not Checked', ?)`
  ).run(sampleBorrowerId, 'DEMO-AAD-0000-1001', 'DEMOP1001A', '1995-08-14', now, now);

  await appendLedgerBlock({
    loanId: 'IDENTITY-REGISTRY',
    eventType: 'BORROWER_REGISTERED',
    actorDid: ananyaIdentity.did,
    payload: { fullName: 'Ananya Verma', role: 'borrower', walletAddress: ananyaIdentity.walletAddress },
  });

  // Historical sample loan for Ananya
  const sampleLoanId = 'LN-2026-1001';
  const sampleFeatures = {
    monthlyIncome: 72000,
    requestedAmount: 48000,
    existingMonthlyDebt: 6500,
    repaymentHistoryScore: 91,
    loanTenureMonths: 12,
    employmentStability: 3,
  };
  const prediction = creditRiskModel.predict(sampleFeatures);
  const contractAddr = smartContractEngine.getArtifact().contractAddress;

  const regReceipt = smartContractEngine.executeRegisterApplication({
    loanId: sampleLoanId,
    borrowerAddress: ananyaIdentity.walletAddress,
    principalAmount: 48000,
    existingState: null,
  });
  saveContractReceipt(regReceipt);

  const appReceipt = smartContractEngine.executeApproveLoan({
    loanId: sampleLoanId,
    lenderAddress: lenderIdentity.walletAddress,
    reason: 'Strong repayment history (91/100) and conservative 14.6% DTI.',
    state: regReceipt.resultingState,
  });
  saveContractReceipt(appReceipt);

  const disbReceipt = smartContractEngine.executeDisburseLoan({
    loanId: sampleLoanId,
    lenderAddress: lenderIdentity.walletAddress,
    state: appReceipt.resultingState,
  });
  saveContractReceipt(disbReceipt);

  const repReceipt = smartContractEngine.executeRecordRepayment({
    loanId: sampleLoanId,
    borrowerAddress: ananyaIdentity.walletAddress,
    amount: 8000,
    state: disbReceipt.resultingState,
  });
  saveContractReceipt(repReceipt);

  const pdfBuffer = await generateLoanAgreementPdf({
    loanId: sampleLoanId,
    borrowerName: 'Ananya Verma',
    borrowerDid: ananyaIdentity.did,
    lenderName: 'Meera Nair',
    lenderDid: lenderIdentity.did,
    principalAmount: 48000,
    tenureMonths: 12,
    estimatedEmi: prediction.proposedEmi,
    riskCategory: prediction.riskCategory,
    contractAddress: contractAddr,
    decisionReason: 'Strong repayment history (91/100) and conservative 14.6% DTI.',
    createdAt: now,
  });
  const ipfsRes = await storeToIpfs(pdfBuffer, `${sampleLoanId}-agreement.pdf`);

  db.prepare(
    `INSERT INTO ipfs_documents (
      id, cid, loan_id, file_name, doc_type, size_bytes, sha256_hex, storage_mode, gateway_url, uploaded_by_did, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    ipfsRes.cid,
    sampleLoanId,
    `${sampleLoanId}-agreement.pdf`,
    'Loan Agreement PDF',
    ipfsRes.sizeBytes,
    ipfsRes.sha256Hex,
    ipfsRes.storageMode,
    ipfsRes.gatewayUrl,
    lenderIdentity.did,
    now
  );

  db.prepare(
    `INSERT INTO loans (
      id, borrower_id, borrower_name, borrower_did, borrower_wallet, purpose,
      monthly_income, requested_amount, existing_monthly_debt, repayment_history_score,
      loan_tenure_months, employment_stability, status, outstanding_balance, total_repaid,
      risk_category, risk_prediction_json, decision_reason, lender_id, lender_name,
      lender_did, ipfs_cid, contract_address, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sampleLoanId,
    sampleBorrowerId,
    'Ananya Verma',
    ananyaIdentity.did,
    ananyaIdentity.walletAddress,
    'Small Business Working Capital',
    sampleFeatures.monthlyIncome,
    sampleFeatures.requestedAmount,
    sampleFeatures.existingMonthlyDebt,
    sampleFeatures.repaymentHistoryScore,
    sampleFeatures.loanTenureMonths,
    sampleFeatures.employmentStability,
    'Disbursed',
    40000,
    8000,
    prediction.riskCategory,
    JSON.stringify(prediction),
    'Strong repayment history (91/100) and conservative 14.6% DTI.',
    lenderId,
    'Meera Nair',
    lenderIdentity.did,
    ipfsRes.cid,
    contractAddr,
    now,
    now
  );

  await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'LOAN_APPLIED',
    actorDid: ananyaIdentity.did,
    payload: { requestedAmount: 48000, tenureMonths: 12, purpose: 'Small Business Working Capital' },
  });
  await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'AI_RISK_ASSESSED',
    actorDid: 'did:fintrust:ml-engine:rf-v1',
    payload: { riskCategory: prediction.riskCategory, probabilities: prediction.probabilities },
  });
  await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'LOAN_APPROVED',
    actorDid: lenderIdentity.did,
    payload: { decision: 'Approved', reason: 'Strong repayment history (91/100) and conservative 14.6% DTI.' },
  });
  await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'LOAN_DISBURSED',
    actorDid: lenderIdentity.did,
    payload: { disbursedAmount: 48000, contractTxHash: disbReceipt.txHash },
  });
  await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'IPFS_AGREEMENT_ANCHORED',
    actorDid: lenderIdentity.did,
    payload: { cid: ipfsRes.cid, sha256: ipfsRes.sha256Hex },
  });
  const repBlock = await appendLedgerBlock({
    loanId: sampleLoanId,
    eventType: 'REPAYMENT_COMPLETED',
    actorDid: ananyaIdentity.did,
    payload: { amountPaid: 8000, remainingBalance: 40000, contractTxHash: repReceipt.txHash },
  });

  db.prepare(
    `INSERT INTO repayments (
      id, loan_id, borrower_id, amount, previous_balance, remaining_balance,
      payment_method, status, contract_tx_hash, ledger_tx_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?, ?)`
  ).run(
    'REP-1001',
    sampleLoanId,
    sampleBorrowerId,
    8000,
    48000,
    40000,
    'Simulated NetBanking',
    repReceipt.txHash,
    repBlock.txId,
    now
  );

  await ensureSeededScheduleAndReceipt();
}

async function ensureSeededScheduleAndReceipt() {
  const sampleLoan = db.prepare(`SELECT * FROM loans WHERE id = 'LN-2026-1001'`).get() as any;
  if (!sampleLoan) return;

  // Backfill previous_balance on REP-1001 if needed and generate PDF receipt if missing
  const repRow = db.prepare(`SELECT * FROM repayments WHERE id = 'REP-1001'`).get() as any;
  if (repRow) {
    if (!repRow.previous_balance) {
      db.prepare(`UPDATE repayments SET previous_balance = 48000, status = 'SUCCESS' WHERE id = 'REP-1001'`).run();
    }
    const existingRcpt = db.prepare(`SELECT id FROM payment_receipts WHERE repayment_id = 'REP-1001'`).get();
    if (!existingRcpt) {
      const rcptId = 'RCPT-ID-1001';
      const rcptNumber = 'RCPT-2026-1001';
      const pdfBuffer = await generatePaymentReceiptPdf({
        receiptNumber: rcptNumber,
        repaymentId: repRow.id,
        loanId: sampleLoan.id,
        borrowerId: sampleLoan.borrower_id,
        borrowerName: sampleLoan.borrower_name,
        borrowerDid: sampleLoan.borrower_did,
        amountPaid: Number(repRow.amount),
        previousBalance: 48000,
        remainingBalance: Number(repRow.remaining_balance),
        paymentStatus: 'SUCCESS',
        paymentMethod: repRow.payment_method || 'Simulated NetBanking',
        paidAt: repRow.created_at,
        contractTxHash: repRow.contract_tx_hash,
        ledgerTxId: repRow.ledger_tx_id,
        contractAddress: sampleLoan.contract_address,
      });
      const pdfPath = path.resolve(PAYMENT_RECEIPTS_DIR, `${rcptNumber}.pdf`);
      if (pdfPath.startsWith(PAYMENT_RECEIPTS_DIR + path.sep)) {
        fs.writeFileSync(pdfPath, pdfBuffer);
      }
      const ipfsRes = await storeToIpfs(pdfBuffer, `${rcptNumber}.pdf`, 'application/pdf');
      db.prepare(
        `INSERT INTO payment_receipts (
          id, receipt_number, repayment_id, loan_id, borrower_id, borrower_name,
          amount_paid, previous_balance, remaining_balance, payment_status, payment_method,
          contract_tx_hash, ledger_tx_id, sha256_hex, ipfs_cid, pdf_path, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        rcptId,
        rcptNumber,
        repRow.id,
        sampleLoan.id,
        sampleLoan.borrower_id,
        sampleLoan.borrower_name,
        Number(repRow.amount),
        48000,
        Number(repRow.remaining_balance),
        repRow.payment_method || 'Simulated NetBanking',
        repRow.contract_tx_hash,
        repRow.ledger_tx_id,
        ipfsRes.sha256Hex,
        ipfsRes.cid,
        pdfPath,
        repRow.created_at
      );
      db.prepare(`UPDATE repayments SET receipt_id = ?, receipt_number = ? WHERE id = 'REP-1001'`).run(
        rcptId,
        rcptNumber
      );
      db.prepare(
        `INSERT INTO ipfs_documents (
          id, cid, loan_id, file_name, doc_type, mime_type, size_bytes, sha256_hex, storage_mode, external_verified, pinata_error, gateway_url, uploaded_by_did, created_at
        ) VALUES (?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        ipfsRes.cid,
        sampleLoan.id,
        `${rcptNumber}.pdf`,
        'Payment Receipt PDF',
        ipfsRes.sizeBytes,
        ipfsRes.sha256Hex,
        ipfsRes.storageMode,
        ipfsRes.externalVerified ? 1 : 0,
        ipfsRes.pinataError || '',
        ipfsRes.gatewayUrl,
        sampleLoan.borrower_did,
        repRow.created_at
      );
    }
  }

  const existingSchedule = db
    .prepare(`SELECT id FROM repayment_schedules WHERE loan_id = 'LN-2026-1001' LIMIT 1`)
    .get();
  if (!existingSchedule && sampleLoan.status === 'Disbursed' && Number(sampleLoan.outstanding_balance) > 0) {
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + 14);
    const dueDate = due.toISOString().slice(0, 10);
    const reminderDate = computeReminderDate(dueDate);
    const now = new Date().toISOString();
    let emi = 4256;
    try {
      const parsed = JSON.parse(sampleLoan.risk_prediction_json || '{}');
      if (Number(parsed.proposedEmi) > 0) emi = Math.min(Math.round(parsed.proposedEmi), Number(sampleLoan.outstanding_balance));
    } catch {
      // keep default
    }
    db.prepare(
      `INSERT INTO repayment_schedules (
        id, loan_id, borrower_id, installment_number, amount, due_date, reminder_date,
        frequency, status, paid_amount, paid_at, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 2, ?, ?, ?, 'Monthly', 'Upcoming', 0, '', 'USR-LENDER-01', ?, ?)`
    ).run(
      'SCH-1002',
      sampleLoan.id,
      sampleLoan.borrower_id,
      emi,
      dueDate,
      reminderDate,
      now,
      now
    );
  }
}

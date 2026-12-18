import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import PDFDocument from 'pdfkit';
import {
  appendLedgerBlock,
  createNotification,
  db,
  getRequiredDocumentsForBorrower,
  initializeDatabaseSeed,
  recordBiometricAudit,
  recordLoginActivity,
  recordSignatureAudit,
  saveContractReceipt,
  USER_DOCS_DIR,
  USER_SIGNATURES_DIR,
} from './server/db.ts';
import {
  createDemoIdentity,
  hashPassword,
  JwtPayload,
  signJwt,
  UserRole,
  verifyIdentityCredential,
  verifyJwt,
  verifyPassword,
} from './server/identityEngine.ts';
import { creditRiskModel } from './server/mlEngine.ts';
import { LedgerBlock, verifyLedgerChain } from './server/blockchainEngine.ts';
import { ContractStateRecord, smartContractEngine } from './server/smartContractEngine.ts';
import {
  generateLoanAgreementPdf,
  isPinataConfigured,
  retrieveFromLocalIpfs,
  storeToIpfs,
} from './server/ipfsEngine.ts';
import {
  completeAuthenticationVerification,
  completeRegistrationVerification,
  createAuthenticationChallenge,
  createRegistrationChallenge,
  listUserPasskeys,
  revokeUserPasskey,
} from './server/webauthnEngine.ts';
import { classifyUploadedDocument } from './server/documentClassifier.ts';

interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

const FIREBASE_CONFIG = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // ignore
  }
  return null;
})();

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }
  const payload = verifyJwt(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
    return;
  }
  req.user = payload;
  next();
}

function requireRole(roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}. Current role: ${req.user.role}.`,
      });
      return;
    }
    next();
  };
}

function sanitizeUserRow(row: any) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    did: row.did,
    walletAddress: row.wallet_address,
    credential: JSON.parse(row.credential_json),
    avatarUrl: row.avatar_url,
    profileStatus: row.profile_status || 'INCOMPLETE',
    identityStatus: row.identity_status || 'Not Started',
    documentStatus: row.document_status || 'Documents Pending',
    biometricStatus: row.biometric_status || 'Not Enabled',
    signatureStatus: row.signature_status || 'Not Uploaded',
    createdAt: row.created_at,
  };
}

function formatSignatureRow(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sha256Hex: row.sha256_hex,
    status: row.status as 'Not Uploaded' | 'Uploaded' | 'Verified',
    consentConfirmed: Boolean(row.consent_confirmed),
    consentTimestamp: row.consent_timestamp || '',
    signatureDigestHex: row.signature_digest_hex || '',
    uploadedAt: row.uploaded_at,
    verifiedAt: row.verified_at || '',
    previewUrl: `/api/signatures/file/${row.user_id}?v=${encodeURIComponent(row.uploaded_at)}`,
  };
}

function formatProfileRow(row: any) {
  if (!row) return null;
  return {
    userId: row.user_id,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    gender: row.gender,
    email: row.email,
    mobileNumber: row.mobile_number,
    avatarDataUrl: row.avatar_data_url,
    nationality: row.nationality,
    address: row.address,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    occupation: row.occupation,
    employmentStatus: row.employment_status,
    companyName: row.company_name,
    incomeSource: row.income_source,
    workExperienceYears: row.work_experience_years,
    educationQualification: row.education_qualification,
    employmentType: row.employment_type,
    monthlyIncome: row.monthly_income,
    monthlyExpenses: row.monthly_expenses,
    existingLoansCount: row.existing_loans_count,
    existingMonthlyEmi: row.existing_monthly_emi,
    repaymentHistoryScore: row.repayment_history_score,
    preferredLoanAmount: row.preferred_loan_amount,
    loanPurpose: row.loan_purpose,
    notificationPrefs: JSON.parse(row.notification_prefs_json || '{}'),
    accountPrefs: JSON.parse(row.account_prefs_json || '{}'),
    completionPercent: row.completion_percent,
    confirmed: Boolean(row.confirmed),
    updatedAt: row.updated_at,
  };
}

function formatIdentityRow(row: any) {
  if (!row) return null;
  return {
    userId: row.user_id,
    demoAadhaarRef: row.demo_aadhaar_ref,
    demoPanRef: row.demo_pan_ref,
    dateOfBirth: row.date_of_birth,
    nameMatchStatus: row.name_match_status,
    identityStatus: row.identity_status,
    digitalSignatureVerified: Boolean(row.digital_signature_verified),
    signatureHex: row.signature_hex,
    credentialTimestamp: row.credential_timestamp,
    biometricEnabled: Boolean(row.biometric_enabled),
    biometricCredentialId: row.biometric_credential_id,
    biometricDeviceStatus: row.biometric_device_status,
    alternativePinVerified: Boolean(row.alternative_pin_verified),
    updatedAt: row.updated_at,
  };
}

function formatLoanRow(row: any) {
  return {
    id: row.id,
    borrowerId: row.borrower_id,
    borrowerName: row.borrower_name,
    borrowerDid: row.borrower_did,
    borrowerWallet: row.borrower_wallet,
    purpose: row.purpose,
    monthlyIncome: row.monthly_income,
    requestedAmount: row.requested_amount,
    existingMonthlyDebt: row.existing_monthly_debt,
    repaymentHistoryScore: row.repayment_history_score,
    loanTenureMonths: row.loan_tenure_months,
    employmentStability: row.employment_stability,
    status: row.status,
    outstandingBalance: row.outstanding_balance,
    totalRepaid: row.total_repaid,
    riskCategory: row.risk_category,
    riskPrediction: JSON.parse(row.risk_prediction_json),
    decisionReason: row.decision_reason,
    lenderId: row.lender_id,
    lenderName: row.lender_name,
    lenderDid: row.lender_did,
    ipfsCid: row.ipfs_cid,
    contractAddress: row.contract_address,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toContractState(row: any): ContractStateRecord {
  return {
    loanId: row.id,
    borrowerAddress: row.borrower_wallet,
    principalAmount: Math.round(row.requested_amount),
    outstandingBalance: Math.round(row.outstanding_balance),
    status: row.status,
    decisionReason: row.decision_reason || '',
    ipfsCid: row.ipfs_cid || '',
    approvedAt: row.status !== 'Pending' && row.status !== 'Rejected' ? row.updated_at : null,
    disbursedAt: row.status === 'Disbursed' || row.status === 'Repaid' ? row.updated_at : null,
  };
}

function detectFileMagic(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  return false;
}

function validateExtensionMatchesMime(fileName: string, mimeType: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  if (!ext) return true;
  if (mimeType === 'application/pdf') return ext === '.pdf';
  if (mimeType === 'image/png') return ext === '.png';
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') return ext === '.jpg' || ext === '.jpeg';
  return false;
}

function recomputeUserDocumentStatus(userId: string, loanPurposeOverride?: string) {
  const profileRow = db.prepare('SELECT employment_type, loan_purpose FROM user_profiles WHERE user_id = ?').get(userId) as any;
  const employmentType = profileRow?.employment_type || 'Salaried';
  const purpose = loanPurposeOverride || profileRow?.loan_purpose || '';
  const requiredSpecs = getRequiredDocumentsForBorrower(employmentType, purpose);
  const uploadedRows = db
    .prepare(`SELECT doc_key, status FROM loan_documents WHERE user_id = ? AND category = 'loan'`)
    .all(userId) as any[];

  const acceptedKeys = new Set(uploadedRows.filter((r) => r.status !== 'Rejected').map((r) => r.doc_key));
  const verifiedKeys = new Set(uploadedRows.filter((r) => r.status === 'Verified').map((r) => r.doc_key));
  const allVerified = requiredSpecs.every((spec) => verifiedKeys.has(spec.docKey));
  const allSubmitted = requiredSpecs.every((spec) => acceptedKeys.has(spec.docKey));
  const anyUploaded = uploadedRows.length > 0;

  const docStatus = allVerified || allSubmitted
    ? 'All Required Documents Submitted'
    : anyUploaded
      ? 'Under Review'
      : 'Documents Pending';

  db.prepare('UPDATE users SET document_status = ?, updated_at = ? WHERE id = ?').run(
    docStatus,
    new Date().toISOString(),
    userId
  );

  return { docStatus, requiredSpecs, uploadedRows };
}

async function startServer() {
  await initializeDatabaseSeed();

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Health & Platform Capabilities
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      pinataConfigured: isPinataConfigured(),
      ipfsMode: isPinataConfigured() ? 'pinata' : 'local-ipfs-blockstore',
      contractAddress: smartContractEngine.getArtifact().contractAddress,
      mlModel: creditRiskModel.getEvaluationReport().modelType,
      firebaseConfigured: Boolean(FIREBASE_CONFIG?.projectId),
    });
  });

  // ---------------- AUTH & DIGITAL IDENTITY ----------------
  app.post('/api/auth/register', async (req, res) => {
    try {
      const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
      const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const confirmPassword = typeof req.body.confirmPassword === 'string' ? req.body.confirmPassword : '';
      const requestedRole = req.body.role === 'lender' ? 'lender' : 'borrower';
      const firebaseUid = typeof req.body.firebaseUid === 'string' ? req.body.firebaseUid.trim() : '';

      if (fullName.length < 2 || fullName.length > 80) {
        res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Password and Confirm Password do not match.' });
        return;
      }

      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const id = firebaseUid
        ? firebaseUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : `USR-${requestedRole.toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const identity = await createDemoIdentity({ fullName, email, role: requestedRole });
      const createdAt = new Date().toISOString();

      // IMPORTANT: Registration creates ONLY a basic authenticated account with INCOMPLETE profile and unverified KYC.
      // Never auto-populate personal/professional/financial fields or fictional sample person data!
      db.prepare(
        `INSERT INTO users (
          id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
          profile_status, identity_status, document_status, biometric_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 'INCOMPLETE', 'Not Started', 'Documents Pending', 'Not Enabled', ?, ?)`
      ).run(
        id,
        fullName,
        email,
        hashPassword(password),
        requestedRole,
        identity.did,
        identity.walletAddress,
        JSON.stringify(identity.credential),
        createdAt,
        createdAt
      );

      createNotification(
        id,
        'Welcome to FinTrust',
        'Your basic account is created. Please complete your 4-step profile and digital KYC verification to apply for loans.',
        'info'
      );
      recordLoginActivity(
        id,
        'Email & Password Registration',
        String(req.headers['user-agent'] || 'Web Browser'),
        'Success'
      );

      await appendLedgerBlock({
        loanId: 'IDENTITY-REGISTRY',
        eventType: requestedRole === 'lender' ? 'LENDER_REGISTERED' : 'BORROWER_REGISTERED',
        actorDid: identity.did,
        payload: {
          fullName,
          role: requestedRole,
          walletAddress: identity.walletAddress,
          profileStatus: 'INCOMPLETE',
        },
      });

      const token = signJwt({
        sub: id,
        email,
        fullName,
        role: requestedRole,
        did: identity.did,
        walletAddress: identity.walletAddress,
      });

      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      res.status(201).json({
        token,
        user: sanitizeUserRow(row),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Registration failed.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
    if (!row || !verifyPassword(password, row.password_hash)) {
      if (row) {
        recordLoginActivity(row.id, 'Password Sign In', String(req.headers['user-agent'] || 'Web Browser'), 'Failed');
      }
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    recordLoginActivity(row.id, 'Password Sign In', String(req.headers['user-agent'] || 'Web Browser'), 'Success');

    const token = signJwt({
      sub: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role as UserRole,
      did: row.did,
      walletAddress: row.wallet_address,
    });

    res.json({
      token,
      user: sanitizeUserRow(row),
    });
  });

  // Exchange verified Firebase ID Token (from Google Sign-In or Firebase Email Auth) for backend session
  app.post('/api/auth/firebase-exchange', async (req, res) => {
    try {
      const idToken = typeof req.body.idToken === 'string' ? req.body.idToken.trim() : '';
      const requestedRole = req.body.role === 'lender' ? 'lender' : 'borrower';
      if (!idToken || !FIREBASE_CONFIG?.apiKey) {
        res.status(400).json({ error: 'Firebase ID token is required.' });
        return;
      }

      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!lookupRes.ok) {
        res.status(401).json({ error: 'Invalid Firebase authentication token.' });
        return;
      }

      const lookupJson = (await lookupRes.json()) as {
        users?: Array<{ localId: string; email?: string; displayName?: string }>;
      };
      const fbUser = lookupJson.users?.[0];
      if (!fbUser || !fbUser.email) {
        res.status(401).json({ error: 'Unable to verify Firebase account details.' });
        return;
      }

      const email = fbUser.email.toLowerCase();
      let row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;

      if (!row) {
        const uid = fbUser.localId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        const fullName = (fbUser.displayName || email.split('@')[0]).slice(0, 80);
        const identity = await createDemoIdentity({ fullName, email, role: requestedRole });
        const now = new Date().toISOString();

        db.prepare(
          `INSERT INTO users (
            id, full_name, email, password_hash, role, did, wallet_address, credential_json, avatar_url,
            profile_status, identity_status, document_status, biometric_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 'INCOMPLETE', 'Not Started', 'Documents Pending', 'Not Enabled', ?, ?)`
        ).run(
          uid,
          fullName,
          email,
          hashPassword(crypto.randomBytes(24).toString('hex')),
          requestedRole,
          identity.did,
          identity.walletAddress,
          JSON.stringify(identity.credential),
          now,
          now
        );

        createNotification(
          uid,
          'Welcome to FinTrust',
          'Signed in with Google. Please complete your 4-step profile and digital KYC verification.',
          'info'
        );
        await appendLedgerBlock({
          loanId: 'IDENTITY-REGISTRY',
          eventType: requestedRole === 'lender' ? 'LENDER_REGISTERED' : 'BORROWER_REGISTERED',
          actorDid: identity.did,
          payload: { fullName, role: requestedRole, authProvider: 'Firebase Google Auth', profileStatus: 'INCOMPLETE' },
        });
        row = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
      }

      recordLoginActivity(row.id, 'Firebase Google Auth', String(req.headers['user-agent'] || 'Web Browser'), 'Success');

      const token = signJwt({
        sub: row.id,
        email: row.email,
        fullName: row.full_name,
        role: row.role as UserRole,
        did: row.did,
        walletAddress: row.wallet_address,
      });

      res.json({ token, user: sanitizeUserRow(row) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Firebase session exchange failed.' });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub) as any;
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const user = sanitizeUserRow(row);
    const verification = verifyIdentityCredential(user.credential);
    res.json({ user, credentialVerification: verification });
  });

  app.post('/api/identity/verify', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db.prepare('SELECT credential_json FROM users WHERE id = ?').get(req.user!.sub) as any;
    if (!row) {
      res.status(404).json({ error: 'Identity not found.' });
      return;
    }
    const credential = JSON.parse(row.credential_json);
    const verification = verifyIdentityCredential(credential);
    res.json({ credential, verification });
  });

  // ---------------- MULTI-STEP PROFILE MANAGEMENT ----------------
  app.get('/api/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub) as any;
    if (!userRow) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const profileRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.sub);
    const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    const documents = db
      .prepare('SELECT * FROM loan_documents WHERE user_id = ? ORDER BY uploaded_at DESC')
      .all(req.user!.sub);
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(req.user!.sub);
    const loginActivity = db
      .prepare('SELECT * FROM login_activity WHERE user_id = ? ORDER BY timestamp DESC LIMIT 20')
      .all(req.user!.sub);
    const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub);
    const signatureAuditEvents = db
      .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(req.user!.sub);
    const biometricAuditEvents = db
      .prepare('SELECT * FROM biometric_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(req.user!.sub);
    const documentAuditEvents = db
      .prepare('SELECT * FROM document_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(req.user!.sub);
    const passkeys = listUserPasskeys(req.user!.sub);

    res.json({
      user: sanitizeUserRow(userRow),
      profile: formatProfileRow(profileRow),
      identity: formatIdentityRow(kycRow),
      documents,
      notifications,
      loginActivity,
      signature: formatSignatureRow(sigRow),
      signatureAuditEvents,
      passkeys,
      biometricAuditEvents,
      documentAuditEvents,
    });
  });

  app.put('/api/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const b = req.body || {};
      const fullName = String(b.fullName || '').trim();
      const dateOfBirth = String(b.dateOfBirth || '').trim();
      const gender = String(b.gender || '').trim();
      const email = String(b.email || req.user!.email).trim().toLowerCase();
      const mobileNumber = String(b.mobileNumber || '').trim();
      const avatarDataUrl = typeof b.avatarDataUrl === 'string' ? b.avatarDataUrl.slice(0, 400000) : '';
      const nationality = String(b.nationality || '').trim();
      const address = String(b.address || '').trim();
      const city = String(b.city || '').trim();
      const state = String(b.state || '').trim();
      const postalCode = String(b.postalCode || '').trim();

      const occupation = String(b.occupation || '').trim();
      const employmentStatus = String(b.employmentStatus || '').trim();
      const companyName = String(b.companyName || '').trim();
      const incomeSource = String(b.incomeSource || '').trim();
      const workExperienceYears = Number(b.workExperienceYears ?? 0);
      const educationQualification = String(b.educationQualification || '').trim();
      const employmentType = String(b.employmentType || '').trim();

      const monthlyIncome = Number(b.monthlyIncome);
      const monthlyExpenses = Number(b.monthlyExpenses ?? 0);
      const existingLoansCount = Math.round(Number(b.existingLoansCount ?? 0));
      const existingMonthlyEmi = Number(b.existingMonthlyEmi ?? 0);
      const repaymentHistoryScore = Number(b.repaymentHistoryScore ?? 75);
      const preferredLoanAmount = Number(b.preferredLoanAmount ?? 0);
      const loanPurpose = String(b.loanPurpose || '').trim();
      const confirmed = Boolean(b.confirmed);

      if (!confirmed) {
        res.status(400).json({ error: 'Please confirm that all profile details are accurate before saving.' });
        return;
      }

      if (
        fullName.length < 2 ||
        !dateOfBirth ||
        mobileNumber.length < 6 ||
        !nationality ||
        !address ||
        !city ||
        !state ||
        !postalCode ||
        !occupation ||
        !employmentStatus ||
        !companyName ||
        !incomeSource ||
        !educationQualification ||
        !['Salaried', 'Self-Employed', 'Student', 'Business Owner', 'Freelancer'].includes(employmentType) ||
        !Number.isFinite(monthlyIncome) ||
        monthlyIncome <= 0 ||
        !Number.isFinite(monthlyExpenses) ||
        monthlyExpenses < 0 ||
        !Number.isFinite(existingMonthlyEmi) ||
        existingMonthlyEmi < 0 ||
        !Number.isFinite(repaymentHistoryScore) ||
        repaymentHistoryScore < 0 ||
        repaymentHistoryScore > 100 ||
        !Number.isFinite(preferredLoanAmount) ||
        preferredLoanAmount <= 0 ||
        !loanPurpose
      ) {
        res.status(400).json({ error: 'Please complete all required personal, professional, and financial fields.' });
        return;
      }

      const now = new Date().toISOString();
      const existing = db.prepare('SELECT user_id FROM user_profiles WHERE user_id = ?').get(req.user!.sub);

      if (existing) {
        db.prepare(
          `UPDATE user_profiles SET
            full_name = ?, date_of_birth = ?, gender = ?, email = ?, mobile_number = ?, avatar_data_url = ?,
            nationality = ?, address = ?, city = ?, state = ?, postal_code = ?,
            occupation = ?, employment_status = ?, company_name = ?, income_source = ?,
            work_experience_years = ?, education_qualification = ?, employment_type = ?,
            monthly_income = ?, monthly_expenses = ?, existing_loans_count = ?, existing_monthly_emi = ?,
            repayment_history_score = ?, preferred_loan_amount = ?, loan_purpose = ?,
            completion_percent = 100, confirmed = 1, updated_at = ?
          WHERE user_id = ?`
        ).run(
          fullName,
          dateOfBirth,
          gender,
          email,
          mobileNumber,
          avatarDataUrl,
          nationality,
          address,
          city,
          state,
          postalCode,
          occupation,
          employmentStatus,
          companyName,
          incomeSource,
          Math.max(0, workExperienceYears),
          educationQualification,
          employmentType,
          monthlyIncome,
          monthlyExpenses,
          Math.max(0, existingLoansCount),
          existingMonthlyEmi,
          repaymentHistoryScore,
          preferredLoanAmount,
          loanPurpose,
          now,
          req.user!.sub
        );
      } else {
        db.prepare(
          `INSERT INTO user_profiles (
            user_id, full_name, date_of_birth, gender, email, mobile_number, avatar_data_url,
            nationality, address, city, state, postal_code,
            occupation, employment_status, company_name, income_source,
            work_experience_years, education_qualification, employment_type,
            monthly_income, monthly_expenses, existing_loans_count, existing_monthly_emi,
            repayment_history_score, preferred_loan_amount, loan_purpose,
            completion_percent, confirmed, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, 1, ?)`
        ).run(
          req.user!.sub,
          fullName,
          dateOfBirth,
          gender,
          email,
          mobileNumber,
          avatarDataUrl,
          nationality,
          address,
          city,
          state,
          postalCode,
          occupation,
          employmentStatus,
          companyName,
          incomeSource,
          Math.max(0, workExperienceYears),
          educationQualification,
          employmentType,
          monthlyIncome,
          monthlyExpenses,
          Math.max(0, existingLoansCount),
          existingMonthlyEmi,
          repaymentHistoryScore,
          preferredLoanAmount,
          loanPurpose,
          now
        );
      }

      db.prepare(
        `UPDATE users SET full_name = ?, profile_status = 'COMPLETED', avatar_url = CASE WHEN ? != '' THEN ? ELSE avatar_url END, updated_at = ? WHERE id = ?`
      ).run(fullName, avatarDataUrl, avatarDataUrl, now, req.user!.sub);

      recomputeUserDocumentStatus(req.user!.sub, loanPurpose);
      createNotification(
        req.user!.sub,
        'Profile Completed',
        'Your 4-step profile is saved (100% completed). Next step: Complete Digital Identity & Demo KYC Verification.',
        'success'
      );

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub);
      const profileRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.sub);

      res.json({
        user: sanitizeUserRow(userRow),
        profile: formatProfileRow(profileRow),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save profile.' });
    }
  });

  app.patch('/api/profile/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const profileRow = db.prepare('SELECT user_id FROM user_profiles WHERE user_id = ?').get(req.user!.sub);
    if (!profileRow) {
      res.status(400).json({ error: 'Complete your profile before updating preferences.' });
      return;
    }
    const notificationPrefs = JSON.stringify(req.body.notificationPrefs || {});
    const accountPrefs = JSON.stringify(req.body.accountPrefs || {});
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE user_profiles SET notification_prefs_json = ?, account_prefs_json = ?, updated_at = ? WHERE user_id = ?`
    ).run(notificationPrefs, accountPrefs, now, req.user!.sub);
    const updated = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.sub);
    res.json({ profile: formatProfileRow(updated) });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.sub);
    res.json({ ok: true });
  });

  // ---------------- DIGITAL IDENTITY & DEMO KYC ----------------
  app.get('/api/kyc', requireAuth, (req: AuthenticatedRequest, res) => {
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub) as any;
    const profileRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.sub) as any;
    const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    const kycDocs = db
      .prepare(`SELECT * FROM loan_documents WHERE user_id = ? AND category = 'kyc' ORDER BY uploaded_at DESC`)
      .all(req.user!.sub);
    const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub);
    const signatureAuditEvents = db
      .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 20')
      .all(req.user!.sub);
    const passkeys = listUserPasskeys(req.user!.sub);
    const biometricAuditEvents = db
      .prepare('SELECT * FROM biometric_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 20')
      .all(req.user!.sub);

    res.json({
      user: sanitizeUserRow(userRow),
      profile: formatProfileRow(profileRow),
      identity: formatIdentityRow(kycRow),
      kycDocuments: kycDocs,
      signature: formatSignatureRow(sigRow),
      signatureAuditEvents,
      passkeys,
      biometricAuditEvents,
    });
  });

  app.post('/api/kyc/details', requireAuth, (req: AuthenticatedRequest, res) => {
    const demoAadhaarRef = String(req.body.demoAadhaarRef || '').trim().toUpperCase();
    const demoPanRef = String(req.body.demoPanRef || '').trim().toUpperCase();
    const dateOfBirth = String(req.body.dateOfBirth || '').trim();
    const enteredName = String(req.body.enteredName || '').trim();

    if (!demoAadhaarRef.startsWith('DEMO') || demoAadhaarRef.length < 8) {
      res.status(400).json({
        error: 'Use a clearly marked mock reference starting with DEMO (e.g., DEMO-AAD-4821-9012). Never enter real Aadhaar numbers.',
      });
      return;
    }
    if (!demoPanRef.startsWith('DEMO') || demoPanRef.length < 8) {
      res.status(400).json({
        error: 'Use a fictional PAN reference starting with DEMO (e.g., DEMOP1234F). Never enter real PAN numbers.',
      });
      return;
    }
    if (!dateOfBirth) {
      res.status(400).json({ error: 'Date of birth is required.' });
      return;
    }

    const userRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.user!.sub) as any;
    const profileRow = db.prepare('SELECT full_name, date_of_birth FROM user_profiles WHERE user_id = ?').get(req.user!.sub) as any;
    const referenceName = (profileRow?.full_name || userRow?.full_name || '').trim().toLowerCase();
    const nameMatched = referenceName.length > 0 && enteredName.trim().toLowerCase() === referenceName;
    const dobMatched = !profileRow?.date_of_birth || profileRow.date_of_birth === dateOfBirth;

    const nameMatchStatus = nameMatched && dobMatched ? 'Matched' : 'Mismatch';
    const existingKyc = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub) as any;
    const hasSignature = Boolean(existingKyc?.digital_signature_verified);
    const hasKycDoc =
      (
        db
          .prepare(`SELECT COUNT(*) as cnt FROM loan_documents WHERE user_id = ? AND category = 'kyc'`)
          .get(req.user!.sub) as { cnt: number }
      ).cnt > 0;

    const identityStatus =
      nameMatchStatus === 'Matched' && hasSignature && hasKycDoc ? 'Verified' : 'Pending';

    const now = new Date().toISOString();
    if (existingKyc) {
      db.prepare(
        `UPDATE identity_verifications SET
          demo_aadhaar_ref = ?, demo_pan_ref = ?, date_of_birth = ?, name_match_status = ?, identity_status = ?, updated_at = ?
         WHERE user_id = ?`
      ).run(demoAadhaarRef, demoPanRef, dateOfBirth, nameMatchStatus, identityStatus, now, req.user!.sub);
    } else {
      db.prepare(
        `INSERT INTO identity_verifications (
          user_id, demo_aadhaar_ref, demo_pan_ref, date_of_birth, name_match_status, identity_status, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(req.user!.sub, demoAadhaarRef, demoPanRef, dateOfBirth, nameMatchStatus, identityStatus, now);
    }

    db.prepare('UPDATE users SET identity_status = ?, updated_at = ? WHERE id = ?').run(
      identityStatus,
      now,
      req.user!.sub
    );

    const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    res.json({
      identity: formatIdentityRow(kycRow),
      identityStatus,
      dobMatched,
      nameMatchStatus,
    });
  });

  app.post('/api/kyc/challenge', requireAuth, (req: AuthenticatedRequest, res) => {
    const nonce = `FINTRUST-KYC-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT user_id FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    if (existing) {
      db.prepare('UPDATE identity_verifications SET challenge_nonce = ?, updated_at = ? WHERE user_id = ?').run(
        nonce,
        now,
        req.user!.sub
      );
    } else {
      db.prepare(
        `INSERT INTO identity_verifications (user_id, challenge_nonce, identity_status, updated_at)
         VALUES (?, ?, 'Pending', ?)`
      ).run(req.user!.sub, nonce, now);
    }
    res.json({
      challenge: nonce,
      did: req.user!.did,
      issuedAt: now,
    });
  });

  app.post('/api/kyc/sign-confirm', requireAuth, async (req: AuthenticatedRequest, res) => {
    const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub) as any;
    const challenge = kycRow?.challenge_nonce || `FINTRUST-KYC-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    const sigDigest = crypto
      .createHmac('sha256', req.user!.did)
      .update(`${challenge}|${req.user!.sub}|${now}`)
      .digest('hex');
    const signatureHex = `0x${sigDigest}`;

    const hasKycDoc =
      (
        db
          .prepare(`SELECT COUNT(*) as cnt FROM loan_documents WHERE user_id = ? AND category = 'kyc'`)
          .get(req.user!.sub) as { cnt: number }
      ).cnt > 0;
    const hasDemoRefs = Boolean(kycRow?.demo_aadhaar_ref && kycRow?.demo_pan_ref && kycRow?.name_match_status === 'Matched');
    const nextIdentityStatus = hasDemoRefs && hasKycDoc ? 'Verified' : 'Pending';

    if (kycRow) {
      db.prepare(
        `UPDATE identity_verifications SET
          digital_signature_verified = 1, signature_hex = ?, credential_timestamp = ?, identity_status = ?, updated_at = ?
         WHERE user_id = ?`
      ).run(signatureHex, now, nextIdentityStatus, now, req.user!.sub);
    } else {
      db.prepare(
        `INSERT INTO identity_verifications (
          user_id, challenge_nonce, digital_signature_verified, signature_hex, credential_timestamp, identity_status, updated_at
        ) VALUES (?, ?, 1, ?, ?, ?, ?)`
      ).run(req.user!.sub, challenge, signatureHex, now, nextIdentityStatus, now);
    }

    db.prepare('UPDATE users SET identity_status = ?, updated_at = ? WHERE id = ?').run(
      nextIdentityStatus,
      now,
      req.user!.sub
    );

    if (nextIdentityStatus === 'Verified') {
      createNotification(
        req.user!.sub,
        'Digital Identity Verified',
        'Your simulated Demo KYC and signed identity confirmation are complete.',
        'success'
      );
    }

    const updated = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    res.json({ identity: formatIdentityRow(updated), identityStatus: nextIdentityStatus });
  });

  // ---------------- DIGITAL SIGNATURE UPLOAD & CRYPTOGRAPHIC E-SIGN ----------------
  app.get('/api/signatures/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub);
    const auditEvents = db
      .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(req.user!.sub);
    res.json({
      signature: formatSignatureRow(sigRow),
      auditEvents,
    });
  });

  app.post('/api/signatures/upload', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const rawName = String(req.body.fileName || 'signature.png').trim();
      const mimeType = String(req.body.mimeType || '').trim().toLowerCase();
      const base64Data = String(req.body.base64Data || '').trim();
      const renderedPngBase64 = typeof req.body.renderedPngBase64 === 'string' ? req.body.renderedPngBase64.trim() : '';

      if (!['image/png', 'image/jpeg', 'image/jpg', 'application/pdf'].includes(mimeType)) {
        res.status(400).json({ error: 'Signature must be a PNG, JPG, JPEG, or PDF file.' });
        return;
      }
      if (!base64Data) {
        res.status(400).json({ error: 'Signature file content is required.' });
        return;
      }

      const rawBuffer = Buffer.from(base64Data.replace(/^data:[^;]+;base64,/, ''), 'base64');
      if (rawBuffer.length === 0 || rawBuffer.length > 4 * 1024 * 1024) {
        res.status(400).json({ error: 'Signature file size must be between 1 byte and 4 MB.' });
        return;
      }
      if (!detectFileMagic(rawBuffer, mimeType)) {
        res.status(400).json({ error: 'Signature file bytes do not match the declared PNG, JPG, or PDF format.' });
        return;
      }

      let renderBuffer: Buffer;
      if (mimeType === 'application/pdf') {
        if (!renderedPngBase64) {
          res.status(400).json({
            error: 'Please select or crop the signature region from the PDF preview before saving.',
            requiresPdfCrop: true,
          });
          return;
        }
        renderBuffer = Buffer.from(renderedPngBase64.replace(/^data:image\/png;base64,/, ''), 'base64');
        if (!detectFileMagic(renderBuffer, 'image/png') || renderBuffer.length < 100) {
          res.status(400).json({ error: 'Extracted PDF signature crop must be a valid PNG image.' });
          return;
        }
      } else {
        renderBuffer = rawBuffer;
      }

      const existing = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub) as any;
      const sigId = existing?.id || `SIG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const safeFileName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'signature.png';
      const rawExt = mimeType === 'application/pdf' ? '.pdf' : mimeType === 'image/png' ? '.png' : '.jpg';
      const renderExt = mimeType === 'image/jpeg' || mimeType === 'image/jpg' ? '.jpg' : '.png';

      const storagePath = path.resolve(USER_SIGNATURES_DIR, `${sigId}${rawExt}`);
      const renderImagePath = path.resolve(USER_SIGNATURES_DIR, `${sigId}-render${renderExt}`);
      if (
        !storagePath.startsWith(USER_SIGNATURES_DIR + path.sep) ||
        !renderImagePath.startsWith(USER_SIGNATURES_DIR + path.sep)
      ) {
        res.status(400).json({ error: 'Invalid signature storage path.' });
        return;
      }

      fs.writeFileSync(storagePath, rawBuffer);
      fs.writeFileSync(renderImagePath, renderBuffer);

      const sha256Hex = crypto.createHash('sha256').update(renderBuffer).digest('hex');
      const now = new Date().toISOString();

      if (existing) {
        db.prepare(
          `UPDATE user_signatures SET
            file_name = ?, mime_type = ?, storage_path = ?, render_image_path = ?, sha256_hex = ?,
            status = 'Uploaded', consent_confirmed = 0, consent_timestamp = '', signature_digest_hex = '',
            uploaded_at = ?, verified_at = ''
           WHERE user_id = ?`
        ).run(safeFileName, mimeType, storagePath, renderImagePath, sha256Hex, now, req.user!.sub);
      } else {
        db.prepare(
          `INSERT INTO user_signatures (
            id, user_id, file_name, mime_type, storage_path, render_image_path, sha256_hex,
            status, consent_confirmed, uploaded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Uploaded', 0, ?)`
        ).run(sigId, req.user!.sub, safeFileName, mimeType, storagePath, renderImagePath, sha256Hex, now);
      }

      db.prepare(`UPDATE users SET signature_status = 'Uploaded', updated_at = ? WHERE id = ?`).run(now, req.user!.sub);

      recordSignatureAudit({
        userId: req.user!.sub,
        signatureId: sigId,
        action: existing ? 'SIGNATURE_REPLACED' : 'SIGNATURE_UPLOADED',
        details: `Uploaded ${safeFileName} (${mimeType}, sha256=${sha256Hex.slice(0, 16)}...). Awaiting explicit e-signature consent & integrity verification.`,
        actorId: req.user!.sub,
      });

      const saved = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub);
      const auditEvents = db
        .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
        .all(req.user!.sub);

      res.status(201).json({
        signature: formatSignatureRow(saved),
        signatureStatus: 'Uploaded',
        auditEvents,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Signature upload failed.' });
    }
  });

  app.post('/api/signatures/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const consentConfirmed = Boolean(req.body.consentConfirmed);
      const statement = String(
        req.body.statement || 'I confirm this uploaded signature is my authorized signature for FinTrust loan agreements.'
      )
        .trim()
        .slice(0, 300);

      if (!consentConfirmed) {
        res.status(400).json({
          error: 'Explicit signer consent is required. Uploading an image alone does not verify an e-signature.',
        });
        return;
      }

      const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub) as any;
      if (!sigRow) {
        res.status(404).json({ error: 'No uploaded signature found. Please upload your PNG, JPG, or PDF signature first.' });
        return;
      }

      const resolvedRender = path.resolve(sigRow.render_image_path);
      if (!resolvedRender.startsWith(USER_SIGNATURES_DIR + path.sep) || !fs.existsSync(resolvedRender)) {
        res.status(404).json({ error: 'Signature image file is missing on disk. Please re-upload your signature.' });
        return;
      }

      const diskBytes = fs.readFileSync(resolvedRender);
      const computedSha = crypto.createHash('sha256').update(diskBytes).digest('hex');
      if (computedSha !== sigRow.sha256_hex) {
        recordSignatureAudit({
          userId: req.user!.sub,
          signatureId: sigRow.id,
          action: 'SIGNATURE_INTEGRITY_FAILED',
          details: 'Stored signature file SHA-256 mismatch detected.',
          actorId: req.user!.sub,
        });
        res.status(409).json({ error: 'Signature integrity check failed. Please re-upload your signature.' });
        return;
      }

      const now = new Date().toISOString();
      const signatureDigestHex = `0x${crypto
        .createHmac('sha256', req.user!.did)
        .update(`${sigRow.id}|${req.user!.sub}|${computedSha}|${now}|${statement}`)
        .digest('hex')}`;

      db.prepare(
        `UPDATE user_signatures SET
          status = 'Verified', consent_confirmed = 1, consent_timestamp = ?, signature_digest_hex = ?, verified_at = ?
         WHERE user_id = ?`
      ).run(now, signatureDigestHex, now, req.user!.sub);

      db.prepare(`UPDATE users SET signature_status = 'Verified', updated_at = ? WHERE id = ?`).run(now, req.user!.sub);

      recordSignatureAudit({
        userId: req.user!.sub,
        signatureId: sigRow.id,
        action: 'SIGNATURE_VERIFIED',
        details: `Cryptographic e-signature verified with explicit consent (digest=${signatureDigestHex.slice(0, 18)}..., sha256=${computedSha.slice(0, 16)}...).`,
        actorId: req.user!.sub,
      });

      await appendLedgerBlock({
        loanId: 'IDENTITY-REGISTRY',
        eventType: 'E_SIGNATURE_VERIFIED' as any,
        actorDid: req.user!.did,
        payload: {
          signatureId: sigRow.id,
          fileSha256: computedSha,
          signatureDigestHex,
          consentConfirmed: true,
        },
      });

      const updated = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(req.user!.sub);
      const auditEvents = db
        .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
        .all(req.user!.sub);

      res.json({
        signature: formatSignatureRow(updated),
        signatureStatus: 'Verified',
        auditEvents,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Signature verification failed.' });
    }
  });

  app.get('/api/signatures/file/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
    const targetUserId = String(req.params.userId || '').trim();
    if (req.user!.role === 'borrower' && req.user!.sub !== targetUserId) {
      res.status(403).json({ error: 'Forbidden: borrowers can only view their own signature.' });
      return;
    }

    const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(targetUserId) as any;
    if (!sigRow) {
      res.status(404).json({ error: 'Signature not uploaded for this user.' });
      return;
    }

    const useRaw = req.query.raw === '1';
    const filePath = path.resolve(useRaw ? sigRow.storage_path : sigRow.render_image_path);
    if (!filePath.startsWith(USER_SIGNATURES_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Signature file missing on disk.' });
      return;
    }

    const contentType = useRaw
      ? sigRow.mime_type
      : sigRow.render_image_path.endsWith('.jpg')
        ? 'image/jpeg'
        : 'image/png';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(fs.readFileSync(filePath));
  });

  // ---------------- REAL WEBAUTHN / FIDO2 BIOMETRIC PASSKEY AUTH ----------------
  app.post('/api/webauthn/register/options', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userRow = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(req.user!.sub) as any;
      if (!userRow) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const result = await createRegistrationChallenge(req, {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to generate WebAuthn registration challenge.' });
    }
  });

  app.post('/api/webauthn/register/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userRow = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(req.user!.sub) as any;
      if (!userRow) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const result = await completeRegistrationVerification({
        user: { id: userRow.id, email: userRow.email, fullName: userRow.full_name },
        response: req.body.response,
        challengeId: typeof req.body.challengeId === 'string' ? req.body.challengeId : undefined,
        consentAccepted: Boolean(req.body.consentAccepted),
        deviceLabel: typeof req.body.deviceLabel === 'string' ? req.body.deviceLabel : undefined,
      });

      createNotification(
        userRow.id,
        'Biometric Passkey Registered',
        'FIDO2 WebAuthn public-key credential enrolled. Only your public key is stored—no raw biometric data is collected.',
        'success'
      );

      res.status(201).json({
        ...result,
        biometricStatus: 'Enabled',
        passkeys: listUserPasskeys(userRow.id),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Passkey registration verification failed.' });
    }
  });

  app.post('/api/webauthn/auth/options', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await createAuthenticationChallenge({
        req,
        userId: req.user!.sub,
        purpose: 'auth',
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to generate biometric verification challenge.' });
    }
  });

  app.post('/api/webauthn/auth/verify', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await completeAuthenticationVerification({
        response: req.body.response,
        challengeId: typeof req.body.challengeId === 'string' ? req.body.challengeId : undefined,
        expectedUserId: req.user!.sub,
        purpose: 'auth',
      });
      res.json(result);
    } catch (err: any) {
      res.status(401).json({ verified: false, error: err?.message || 'Biometric verification failed.' });
    }
  });

  app.post('/api/webauthn/login/options', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : undefined;
      const result = await createAuthenticationChallenge({
        req,
        email: email || undefined,
        purpose: 'login',
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to prepare passkey sign-in challenge.' });
    }
  });

  app.post('/api/webauthn/login/verify', async (req, res) => {
    try {
      const result = await completeAuthenticationVerification({
        response: req.body.response,
        challengeId: typeof req.body.challengeId === 'string' ? req.body.challengeId : undefined,
        purpose: 'login',
      });

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(result.userId) as any;
      if (!userRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const token = signJwt({
        sub: userRow.id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: userRow.role as UserRole,
        did: userRow.did,
        walletAddress: userRow.wallet_address,
      });

      res.json({
        verified: true,
        token,
        user: sanitizeUserRow(userRow),
        credentialId: result.credentialId,
      });
    } catch (err: any) {
      res.status(401).json({ verified: false, error: err?.message || 'Passkey sign-in verification failed.' });
    }
  });

  app.post('/api/webauthn/audit-client-event', requireAuth, (req: AuthenticatedRequest, res) => {
    const eventType = String(req.body.eventType || 'CLIENT_EVENT').trim().slice(0, 60);
    const details = String(req.body.details || 'Client biometric prompt cancelled or failed.').trim().slice(0, 260);
    recordBiometricAudit({
      userId: req.user!.sub,
      eventType,
      details,
    });
    res.json({ ok: true });
  });

  app.get('/api/webauthn/credentials', requireAuth, (req: AuthenticatedRequest, res) => {
    const passkeys = listUserPasskeys(req.user!.sub);
    const auditEvents = db
      .prepare('SELECT * FROM biometric_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(req.user!.sub);
    res.json({ passkeys, auditEvents });
  });

  app.delete('/api/webauthn/credentials/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const credentialId = String(req.params.id || '').trim();
    const ok = revokeUserPasskey(req.user!.sub, credentialId);
    if (!ok) {
      res.status(404).json({ error: 'Passkey credential not found for this account.' });
      return;
    }
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub);
    res.json({
      ok: true,
      passkeys: listUserPasskeys(req.user!.sub),
      user: sanitizeUserRow(userRow),
    });
  });

  // Explicit Alternative Device Passcode MFA fallback (only for fallback when hardware WebAuthn unavailable)
  app.post('/api/kyc/biometric', requireAuth, (req: AuthenticatedRequest, res) => {
    const method = req.body.method === 'alternative-pin' ? 'alternative-pin' : 'webauthn';
    if (method !== 'alternative-pin') {
      res.status(400).json({
        error: 'WebAuthn passkeys must be registered via cryptographic challenge verification (/api/webauthn/register/verify).',
      });
      return;
    }

    const passcode = String(req.body.passcode || '').trim();
    if (!/^\d{6}$/.test(passcode)) {
      res.status(400).json({ error: 'Backup MFA passcode must be exactly 6 numeric digits.' });
      return;
    }

    const now = new Date().toISOString();
    const pinHash = hashPassword(passcode);
    const credLabel = `ALT-MFA-${crypto.randomUUID().slice(0, 8)}`;
    const deviceStatus = 'Backup 6-Digit Passcode MFA Active';
    const existing = db.prepare('SELECT user_id FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);

    if (existing) {
      db.prepare(
        `UPDATE identity_verifications SET
          biometric_enabled = 1,
          biometric_credential_id = COALESCE(NULLIF(biometric_credential_id, ''), ?),
          biometric_device_status = ?,
          alternative_pin_verified = 1,
          alternative_pin_hash = ?,
          updated_at = ?
         WHERE user_id = ?`
      ).run(credLabel, deviceStatus, pinHash, now, req.user!.sub);
    } else {
      db.prepare(
        `INSERT INTO identity_verifications (
          user_id, identity_status, biometric_enabled, biometric_credential_id, biometric_device_status,
          alternative_pin_verified, alternative_pin_hash, updated_at
        ) VALUES (?, 'Not Started', 1, ?, ?, 1, ?, ?)`
      ).run(req.user!.sub, credLabel, deviceStatus, pinHash, now);
    }

    db.prepare(`UPDATE users SET biometric_status = 'Enabled', updated_at = ? WHERE id = ?`).run(now, req.user!.sub);
    recordBiometricAudit({
      userId: req.user!.sub,
      credentialId: credLabel,
      eventType: 'BACKUP_PIN_ENABLED',
      details: 'Salted 6-digit backup passcode MFA configured as fallback when hardware WebAuthn is unavailable.',
    });
    recordLoginActivity(req.user!.sub, 'Backup Passcode MFA Setup', deviceStatus, 'Success');

    const updated = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub);
    res.json({ identity: formatIdentityRow(updated), biometricStatus: 'Enabled' });
  });

  app.post('/api/kyc/biometric/verify-pin', requireAuth, (req: AuthenticatedRequest, res) => {
    const passcode = String(req.body.passcode || '').trim();
    const kycRow = db.prepare('SELECT alternative_pin_hash FROM identity_verifications WHERE user_id = ?').get(req.user!.sub) as any;
    if (!kycRow?.alternative_pin_hash) {
      res.status(400).json({ verified: false, error: 'No backup passcode has been configured for this account.' });
      return;
    }
    const ok = verifyPassword(passcode, kycRow.alternative_pin_hash);
    recordBiometricAudit({
      userId: req.user!.sub,
      eventType: ok ? 'BACKUP_PIN_VERIFIED' : 'BACKUP_PIN_FAILED',
      details: ok ? 'Backup 6-digit MFA passcode verified.' : 'Invalid backup 6-digit MFA passcode entered.',
    });
    if (!ok) {
      res.status(401).json({ verified: false, error: 'Incorrect backup MFA passcode.' });
      return;
    }
    res.json({ verified: true, verifiedAt: new Date().toISOString() });
  });

  // ---------------- MANDATORY DOCUMENT VERIFICATION & AI CLASSIFICATION ----------------
  app.get('/api/documents/requirements', requireAuth, (req: AuthenticatedRequest, res) => {
    const profileRow = db.prepare('SELECT employment_type, loan_purpose FROM user_profiles WHERE user_id = ?').get(req.user!.sub) as any;
    const employmentType = String(req.query.employmentType || profileRow?.employment_type || 'Salaried');
    const purpose = String(req.query.purpose || profileRow?.loan_purpose || '');
    const specs = getRequiredDocumentsForBorrower(employmentType, purpose);
    const docs = db
      .prepare(`SELECT * FROM loan_documents WHERE user_id = ? ORDER BY uploaded_at DESC`)
      .all(req.user!.sub) as any[];

    const loanDocs = docs.filter((d) => d.category === 'loan');
    const acceptedKeys = new Set(loanDocs.filter((d) => d.status !== 'Rejected').map((d) => d.doc_key));
    const completedCount = specs.filter((s) => acceptedKeys.has(s.docKey)).length;
    const completionPercent = specs.length > 0 ? Math.round((completedCount / specs.length) * 100) : 0;

    res.json({
      employmentType,
      purpose,
      requirements: specs.map((spec) => {
        const match = loanDocs.find((d) => d.doc_key === spec.docKey);
        return {
          ...spec,
          status: match ? match.status : 'Not Uploaded',
          document: match || null,
        };
      }),
      allUploaded: completedCount === specs.length,
      completionPercent,
      allDocuments: docs,
    });
  });

  app.post('/api/documents/upload', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const category = req.body.category === 'kyc' ? 'kyc' : 'loan';
      const docKey = String(req.body.docKey || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const docType = String(req.body.docType || '').trim();
      const rawName = String(req.body.fileName || 'sample-document.pdf').trim();
      const mimeType = String(req.body.mimeType || 'application/pdf').trim().toLowerCase();
      const base64Data = String(req.body.base64Data || '').trim();
      const explicitLoanId = typeof req.body.loanId === 'string' && req.body.loanId.trim() ? req.body.loanId.trim() : null;

      if (!docKey || !docType || !base64Data) {
        res.status(400).json({ error: 'Document key, type, and file contents are required.' });
        return;
      }

      if (!['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(mimeType)) {
        res.status(400).json({ error: 'Only PDF, JPG, JPEG, or PNG files are supported.' });
        return;
      }

      const safeFileName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_') || `${docKey}.pdf`;
      if (!validateExtensionMatchesMime(safeFileName, mimeType)) {
        res.status(400).json({
          error: `File extension of "${safeFileName}" does not match declared MIME type "${mimeType}".`,
        });
        return;
      }

      const cleanedBase64 = base64Data.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanedBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'File size must be between 1 byte and 5 MB.' });
        return;
      }

      if (!detectFileMagic(buffer, mimeType)) {
        res.status(400).json({ error: 'File header bytes do not match the declared PDF/JPG/PNG format.' });
        return;
      }

      // Resolve authoritative required document category (never trust filename)
      const profileRow = db
        .prepare('SELECT employment_type, loan_purpose FROM user_profiles WHERE user_id = ?')
        .get(req.user!.sub) as any;
      const specs = getRequiredDocumentsForBorrower(
        profileRow?.employment_type || 'Salaried',
        profileRow?.loan_purpose || ''
      );
      const matchedSpec = specs.find((s) => s.docKey === docKey);
      const requiredCategory =
        typeof req.body.requiredCategory === 'string' && req.body.requiredCategory.trim()
          ? req.body.requiredCategory.trim()
          : matchedSpec?.classifierCategory ||
            (category === 'kyc' ? 'KYC Identity Demo Document' : docType);

      // Run real PDF.js text extraction + Gemini Multimodal AI classification & OCR
      const classification = await classifyUploadedDocument({
        buffer,
        mimeType,
        fileName: safeFileName,
        requiredCategory,
        docKey,
      });

      const docId = `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const storagePath = path.resolve(USER_DOCS_DIR, `${docId}.bin`);
      if (!storagePath.startsWith(USER_DOCS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid file storage path.' });
        return;
      }
      fs.writeFileSync(storagePath, buffer);

      const sha256Hex = crypto.createHash('sha256').update(buffer).digest('hex');
      let ipfsCid: string | null = null;
      if (mimeType === 'application/pdf' && classification.status !== 'Rejected') {
        const ipfsRes = await storeToIpfs(buffer, safeFileName);
        ipfsCid = ipfsRes.cid;
      }

      const now = new Date().toISOString();
      const existing = db
        .prepare('SELECT * FROM loan_documents WHERE user_id = ? AND category = ? AND doc_key = ?')
        .get(req.user!.sub, category, docKey) as any;

      const resolvedLoanId =
        explicitLoanId ||
        existing?.loan_id ||
        (category === 'loan'
          ? ((
              db
                .prepare(`SELECT id FROM loans WHERE borrower_id = ? ORDER BY created_at DESC LIMIT 1`)
                .get(req.user!.sub) as any
            )?.id ?? null)
          : null);

      const verifiedAt = classification.status === 'Verified' ? now : '';
      const reviewStatus =
        classification.status === 'Verified'
          ? 'Verified'
          : classification.status === 'Rejected'
            ? 'Rejected'
            : 'Under Review';

      if (existing) {
        db.prepare(
          `UPDATE loan_documents SET
            loan_id = ?, file_name = ?, mime_type = ?, size_bytes = ?, status = ?, review_status = ?,
            required_category = ?, detected_category = ?, ocr_status = ?, ocr_text_preview = ?,
            ai_confidence = ?, classification_result = ?, rejection_reason = ?, verified_at = ?,
            reupload_count = reupload_count + 1, sha256_hex = ?, ipfs_cid = ?, storage_path = ?, uploaded_at = ?
           WHERE id = ?`
        ).run(
          resolvedLoanId,
          safeFileName,
          mimeType,
          buffer.length,
          classification.status,
          reviewStatus,
          classification.requiredCategory,
          classification.detectedCategory,
          classification.ocrStatus,
          classification.ocrTextPreview,
          classification.aiConfidence,
          classification.classificationResult,
          classification.rejectionReason,
          verifiedAt,
          sha256Hex,
          ipfsCid,
          storagePath,
          now,
          existing.id
        );
      } else {
        db.prepare(
          `INSERT INTO loan_documents (
            id, user_id, loan_id, category, doc_key, doc_type, file_name, mime_type, size_bytes,
            status, review_status, required_category, detected_category, ocr_status, ocr_text_preview,
            ai_confidence, classification_result, rejection_reason, sha256_hex, ipfs_cid, storage_path,
            uploaded_at, verified_at, reupload_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        ).run(
          docId,
          req.user!.sub,
          resolvedLoanId,
          category,
          docKey,
          docType,
          safeFileName,
          mimeType,
          buffer.length,
          classification.status,
          reviewStatus,
          classification.requiredCategory,
          classification.detectedCategory,
          classification.ocrStatus,
          classification.ocrTextPreview,
          classification.aiConfidence,
          classification.classificationResult,
          classification.rejectionReason,
          sha256Hex,
          ipfsCid,
          storagePath,
          now,
          verifiedAt
        );
      }

      const savedRow = db
        .prepare('SELECT * FROM loan_documents WHERE user_id = ? AND category = ? AND doc_key = ?')
        .get(req.user!.sub, category, docKey) as any;

      db.prepare(
        `INSERT INTO document_audit_events (
          id, doc_id, user_id, loan_id, doc_key, required_category, detected_category,
          classification_result, ai_confidence, status, reason, file_name, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `DAU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        savedRow.id,
        req.user!.sub,
        resolvedLoanId,
        docKey,
        classification.requiredCategory,
        classification.detectedCategory,
        classification.classificationResult,
        classification.aiConfidence,
        classification.status,
        classification.rejectionReason || classification.analysisSummary || 'Verified by AI inspector',
        safeFileName,
        now
      );

      if (category === 'kyc') {
        const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub) as any;
        if (
          classification.status === 'Verified' &&
          kycRow?.demo_aadhaar_ref &&
          kycRow?.demo_pan_ref &&
          kycRow?.name_match_status === 'Matched' &&
          kycRow?.digital_signature_verified
        ) {
          db.prepare(`UPDATE identity_verifications SET identity_status = 'Verified', updated_at = ? WHERE user_id = ?`).run(
            now,
            req.user!.sub
          );
          db.prepare(`UPDATE users SET identity_status = 'Verified', updated_at = ? WHERE id = ?`).run(now, req.user!.sub);
        }
      } else {
        recomputeUserDocumentStatus(req.user!.sub);
      }

      if (classification.status === 'Rejected') {
        res.status(422).json({
          accepted: false,
          error: classification.rejectionReason,
          document: savedRow,
          classification,
        });
        return;
      }

      res.status(201).json({
        accepted: true,
        document: savedRow,
        classification,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Document upload failed.' });
    }
  });

  app.get('/api/documents/file/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const docRow = db.prepare('SELECT * FROM loan_documents WHERE id = ?').get(req.params.id) as any;
    if (!docRow) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (req.user!.role === 'borrower' && docRow.user_id !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const resolved = path.resolve(docRow.storage_path);
    if (!resolved.startsWith(USER_DOCS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Document file missing on disk.' });
      return;
    }
    res.setHeader('Content-Type', docRow.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${docRow.file_name}"`);
    res.send(fs.readFileSync(resolved));
  });

  app.post('/api/documents/:id/review', requireAuth, requireRole(['lender', 'admin']), (req: AuthenticatedRequest, res) => {
    const status = req.body.status;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!['Under Review', 'Verified', 'Rejected'].includes(status)) {
      res.status(400).json({ error: 'Status must be Under Review, Verified, or Rejected.' });
      return;
    }
    const docRow = db.prepare('SELECT * FROM loan_documents WHERE id = ?').get(req.params.id) as any;
    if (!docRow) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const now = new Date().toISOString();
    const rejectionReason = status === 'Rejected' ? reason || 'Rejected during manual lender review.' : '';
    const verifiedAt = status === 'Verified' ? now : '';
    db.prepare(
      'UPDATE loan_documents SET status = ?, review_status = ?, rejection_reason = ?, verified_at = ? WHERE id = ?'
    ).run(status, status, rejectionReason, verifiedAt, docRow.id);

    db.prepare(
      `INSERT INTO document_audit_events (
        id, doc_id, user_id, loan_id, doc_key, required_category, detected_category,
        classification_result, ai_confidence, status, reason, file_name, timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `DAU-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      docRow.id,
      docRow.user_id,
      docRow.loan_id ?? null,
      docRow.doc_key,
      docRow.required_category || docRow.doc_type,
      docRow.detected_category || docRow.doc_type,
      `MANUAL_${status.toUpperCase().replace(/\s+/g, '_')}`,
      docRow.ai_confidence || 1,
      status,
      reason || `Manual review marked document as ${status} by ${req.user!.fullName}.`,
      docRow.file_name,
      now
    );

    if (docRow.category === 'loan') {
      recomputeUserDocumentStatus(docRow.user_id);
    }
    res.json({ document: db.prepare('SELECT * FROM loan_documents WHERE id = ?').get(docRow.id) });
  });

  // Synthetic sample PDF generator for hackathon upload testing (distinct structured demo templates)
  app.get('/api/documents/sample-pdf/:docKey', requireAuth, (req: AuthenticatedRequest, res) => {
    const docKey = String(req.params.docKey || 'sample').replace(/[^a-zA-Z0-9_-]/g, '');
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="synthetic-${docKey}.pdf"`);
    doc.pipe(res);

    const nowIso = new Date().toISOString();
    doc.rect(0, 0, doc.page.width, 72).fill('#0A1628');
    doc.fillColor('#FFFFFF').fontSize(15).font('Helvetica-Bold');

    if (docKey === 'identity_proof' || docKey === 'kyc_identity_sample') {
      doc.text('AADHAAR DEMO IDENTITY DOCUMENT (SYNTHETIC)', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('UIDAI-STYLE SYNTHETIC DEMO AADHAAR RECORD', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Holder Name: ${req.user!.fullName}`, 50, 126);
      doc.text(`Demo Aadhaar Number: DEMO-AAD-4821-9012`, 50, 146);
      doc.text(`Date of Birth: 1998-05-14  |  Gender: Verified Demo`, 50, 166);
      doc.text(`Address: 24 FinTrust Demo Enclave, Bengaluru, Karnataka 560001`, 50, 186);
      doc.text(`DID Anchor: ${req.user!.did}`, 50, 206);
    } else if (docKey === 'pan_proof') {
      doc.text('INCOME TAX DEPARTMENT - PAN DEMO CARD (SYNTHETIC)', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('PERMANENT ACCOUNT NUMBER (DEMO PAN CARD)', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Taxpayer Name: ${req.user!.fullName}`, 50, 126);
      doc.text(`Demo PAN Number: DEMOP1234F`, 50, 146);
      doc.text(`PAN Category: Individual Demo Taxpayer`, 50, 166);
      doc.text(`DID Anchor: ${req.user!.did}`, 50, 186);
    } else if (docKey === 'address_proof') {
      doc.text('SYNTHETIC UTILITY BILL - ADDRESS PROOF', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('RESIDENTIAL ELECTRICITY & ADDRESS STATEMENT (DEMO)', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Account Holder: ${req.user!.fullName}`, 50, 126);
      doc.text(`Service Address: 24 FinTrust Demo Enclave, Indiranagar, Bengaluru 560038`, 50, 146);
      doc.text(`Billing Period: Current Cycle  |  Consumer ID: DEMO-UTIL-9921`, 50, 166);
    } else if (docKey === 'bank_statement') {
      doc.text('SYNTHETIC 3-MONTH BANK STATEMENT (DEMO)', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('FINTRUST DEMO BANK - ACCOUNT TRANSACTION STATEMENT', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Account Name: ${req.user!.fullName}  |  Account No: DEMO-XXXX-8841`, 50, 126);
      doc.text(`Closing Balance: INR 1,85,400.00  |  Monthly Credits: INR 75,000.00`, 50, 146);
      doc.text(`Entries: Salary Credit +75,000 | Rent Debit -18,000 | Utilities -3,400`, 50, 166);
    } else if (docKey === 'student_id') {
      doc.text('SYNTHETIC UNIVERSITY STUDENT ID CARD', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('NATIONAL DEMO INSTITUTE OF TECHNOLOGY - STUDENT ID', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Student Name: ${req.user!.fullName}  |  Roll No: DEMO-STU-2026-041`, 50, 126);
      doc.text(`Program: B.Tech Computer Science  |  Valid Thru: 2028`, 50, 146);
    } else if (docKey === 'admission_certificate' || docKey === 'fee_structure') {
      doc.text('SYNTHETIC ADMISSION & ACADEMIC FEE DOCUMENT', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('UNIVERSITY ADMISSION & TUITION FEE SCHEDULE (DEMO)', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Student Name: ${req.user!.fullName}  |  Admission Ref: DEMO-ADM-7712`, 50, 126);
      doc.text(`Annual Tuition & Lab Fee: INR 1,20,000.00  |  Academic Year: 2026-27`, 50, 146);
    } else if (docKey === 'employment_certificate' || docKey === 'business_registration') {
      doc.text('SYNTHETIC EMPLOYMENT / BUSINESS PROOF CERTIFICATE', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('HR EMPLOYMENT & DESIGNATION VERIFICATION LETTER (DEMO)', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Employee / Proprietor Name: ${req.user!.fullName}`, 50, 126);
      doc.text(`Status: Active Full-Time / Registered Demo Entity  |  Tenure: 4 Years`, 50, 146);
    } else {
      doc.text('SYNTHETIC INCOME PROOF / SALARY SLIP (DEMO)', 50, 26);
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('MONTHLY EARNINGS & SALARY PAYSLIP (SYNTHETIC DEMO)', 50, 96);
      doc.fontSize(11).font('Helvetica').fillColor('#334155');
      doc.text(`Employee Name: ${req.user!.fullName}  |  Pay Period: Current Month`, 50, 126);
      doc.text(`Gross Monthly Salary: INR 75,000.00  |  Net Take-Home: INR 68,500.00`, 50, 146);
    }

    doc.moveDown(2);
    doc.fontSize(9.5).fillColor('#64748B').text(`Generated Timestamp: ${nowIso}`, 50, 250);
    doc.text(
      'NOTICE: Synthetic placeholder document generated for FinTrust hackathon verification testing. Contains no real credentials.',
      50,
      270,
      { width: 490 }
    );
    doc.end();
  });

  // ---------------- AI / ML CREDIT RISK ----------------
  app.get('/api/ml/report', (_req, res) => {
    res.json(creditRiskModel.getEvaluationReport());
  });

  app.post('/api/ml/predict', requireAuth, (req, res) => {
    const monthlyIncome = Number(req.body.monthlyIncome);
    const requestedAmount = Number(req.body.requestedAmount);
    const existingMonthlyDebt = Number(req.body.existingMonthlyDebt ?? 0);
    const repaymentHistoryScore = Number(req.body.repaymentHistoryScore);
    const loanTenureMonths = Number(req.body.loanTenureMonths);
    const employmentStability = Number(req.body.employmentStability);

    if (
      !Number.isFinite(monthlyIncome) ||
      monthlyIncome <= 0 ||
      !Number.isFinite(requestedAmount) ||
      requestedAmount <= 0 ||
      !Number.isFinite(existingMonthlyDebt) ||
      existingMonthlyDebt < 0 ||
      !Number.isFinite(repaymentHistoryScore) ||
      repaymentHistoryScore < 0 ||
      repaymentHistoryScore > 100 ||
      !Number.isFinite(loanTenureMonths) ||
      loanTenureMonths <= 0 ||
      !Number.isFinite(employmentStability) ||
      employmentStability < 0 ||
      employmentStability > 3
    ) {
      res.status(400).json({ error: 'Invalid financial parameters for credit risk model.' });
      return;
    }

    const prediction = creditRiskModel.predict({
      monthlyIncome,
      requestedAmount,
      existingMonthlyDebt,
      repaymentHistoryScore,
      loanTenureMonths,
      employmentStability,
    });
    res.json({ prediction });
  });

  // ---------------- LOANS WORKFLOW ----------------
  app.get('/api/loans', requireAuth, (req: AuthenticatedRequest, res) => {
    let rows: any[];
    if (req.user!.role === 'borrower') {
      rows = db
        .prepare('SELECT * FROM loans WHERE borrower_id = ? ORDER BY created_at DESC')
        .all(req.user!.sub) as any[];
    } else {
      rows = db.prepare('SELECT * FROM loans ORDER BY created_at DESC').all() as any[];
    }
    res.json({ loans: rows.map(formatLoanRow) });
  });

  app.get('/api/loans/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db.prepare('SELECT * FROM loans WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: 'Loan not found.' });
      return;
    }
    if (req.user!.role === 'borrower' && row.borrower_id !== req.user!.sub) {
      res.status(403).json({ error: 'Borrowers can only access their own loans.' });
      return;
    }
    const repayments = db
      .prepare('SELECT * FROM repayments WHERE loan_id = ? ORDER BY created_at DESC')
      .all(row.id);
    const documents = db
      .prepare('SELECT * FROM ipfs_documents WHERE loan_id = ? ORDER BY created_at DESC')
      .all(row.id);
    const verificationDocuments = db
      .prepare('SELECT * FROM loan_documents WHERE user_id = ? ORDER BY uploaded_at DESC')
      .all(row.borrower_id);
    const contractTxs = db
      .prepare('SELECT * FROM contract_executions WHERE loan_id = ? ORDER BY timestamp DESC')
      .all(row.id);
    const sigRow = db.prepare('SELECT * FROM user_signatures WHERE user_id = ?').get(row.borrower_id);
    const signatureAuditEvents = db
      .prepare('SELECT * FROM signature_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 20')
      .all(row.borrower_id);
    const documentAuditEvents = db
      .prepare('SELECT * FROM document_audit_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT 30')
      .all(row.borrower_id);

    res.json({
      loan: formatLoanRow(row),
      repayments,
      documents,
      verificationDocuments,
      contractTxs,
      borrowerSignature: formatSignatureRow(sigRow),
      signatureAuditEvents,
      documentAuditEvents,
    });
  });

  app.post('/api/loans/apply', requireAuth, requireRole(['borrower']), async (req: AuthenticatedRequest, res) => {
    try {
      // GATE 1: Verify completed user profile
      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.sub) as any;
      const profileRow = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(req.user!.sub) as any;
      if (!userRow || userRow.profile_status !== 'COMPLETED' || !profileRow || !profileRow.confirmed) {
        res.status(400).json({
          error: 'Profile is incomplete. Please complete all 4 steps of your profile before applying for a loan.',
          missingStep: 'profile',
        });
        return;
      }

      // GATE 2: Verify Demo Identity & KYC
      const kycRow = db.prepare('SELECT * FROM identity_verifications WHERE user_id = ?').get(req.user!.sub) as any;
      if (
        userRow.identity_status !== 'Verified' ||
        !kycRow ||
        !kycRow.digital_signature_verified ||
        kycRow.name_match_status !== 'Matched'
      ) {
        res.status(400).json({
          error: 'Digital Identity & Demo KYC verification is pending. Complete KYC details, identity document upload, and signed verification first.',
          missingStep: 'identity',
        });
        return;
      }

      const purpose = typeof req.body.purpose === 'string' ? req.body.purpose.trim() : profileRow.loan_purpose || 'Personal Credit';
      const termsAccepted = Boolean(req.body.termsAccepted);
      if (!termsAccepted) {
        res.status(400).json({
          error: 'You must accept the FinTrust Smart Loan Terms & Conditions before submitting.',
          missingStep: 'terms',
        });
        return;
      }

      // GATE 3: Verify all dynamic mandatory documents are uploaded
      const requiredSpecs = getRequiredDocumentsForBorrower(profileRow.employment_type, purpose);
      const uploadedDocs = db
        .prepare(`SELECT id, doc_key, status FROM loan_documents WHERE user_id = ? AND category = 'loan'`)
        .all(req.user!.sub) as any[];
      const uploadedKeys = new Set(uploadedDocs.filter((d) => d.status !== 'Rejected').map((d) => d.doc_key));
      const missingDocs = requiredSpecs.filter((s) => !uploadedKeys.has(s.docKey));
      if (missingDocs.length > 0) {
        res.status(400).json({
          error: `Missing mandatory sample documents: ${missingDocs.map((m) => m.docType).join(', ')}.`,
          missingStep: 'documents',
          missingDocs: missingDocs.map((m) => m.docType),
        });
        return;
      }

      const monthlyIncome = Number(req.body.monthlyIncome);
      const requestedAmount = Number(req.body.requestedAmount);
      const existingMonthlyDebt = Number(req.body.existingMonthlyDebt ?? 0);
      const repaymentHistoryScore = Number(req.body.repaymentHistoryScore);
      const loanTenureMonths = Math.round(Number(req.body.loanTenureMonths));
      const employmentStability = Math.round(Number(req.body.employmentStability));

      if (
        !Number.isFinite(monthlyIncome) ||
        monthlyIncome < 1000 ||
        !Number.isFinite(requestedAmount) ||
        requestedAmount < 1000 ||
        requestedAmount > 5000000 ||
        !Number.isFinite(existingMonthlyDebt) ||
        existingMonthlyDebt < 0 ||
        !Number.isFinite(repaymentHistoryScore) ||
        repaymentHistoryScore < 0 ||
        repaymentHistoryScore > 100 ||
        !Number.isFinite(loanTenureMonths) ||
        loanTenureMonths < 3 ||
        loanTenureMonths > 60 ||
        employmentStability < 0 ||
        employmentStability > 3
      ) {
        res.status(400).json({ error: 'Please enter valid financial parameters within allowed bounds.' });
        return;
      }

      const prediction = creditRiskModel.predict({
        monthlyIncome,
        requestedAmount,
        existingMonthlyDebt,
        repaymentHistoryScore,
        loanTenureMonths,
        employmentStability,
      });

      const countRow = db.prepare('SELECT COUNT(*) as cnt FROM loans').get() as { cnt: number };
      const loanId = `LN-2026-${1001 + countRow.cnt}`;
      const now = new Date().toISOString();
      const contractAddress = smartContractEngine.getArtifact().contractAddress;

      const contractReceipt = smartContractEngine.executeRegisterApplication({
        loanId,
        borrowerAddress: req.user!.walletAddress,
        principalAmount: requestedAmount,
        existingState: null,
      });
      saveContractReceipt(contractReceipt);

      db.prepare(
        `INSERT INTO loans (
          id, borrower_id, borrower_name, borrower_did, borrower_wallet, purpose,
          monthly_income, requested_amount, existing_monthly_debt, repayment_history_score,
          loan_tenure_months, employment_stability, status, outstanding_balance, total_repaid,
          risk_category, risk_prediction_json, contract_address, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, 0, ?, ?, ?, ?, ?)`
      ).run(
        loanId,
        req.user!.sub,
        userRow.full_name,
        req.user!.did,
        req.user!.walletAddress,
        purpose || 'Personal Credit',
        monthlyIncome,
        requestedAmount,
        existingMonthlyDebt,
        repaymentHistoryScore,
        loanTenureMonths,
        employmentStability,
        requestedAmount,
        prediction.riskCategory,
        JSON.stringify(prediction),
        contractAddress,
        now,
        now
      );

      // Link uploaded documents to this loan ID
      db.prepare(`UPDATE loan_documents SET loan_id = ? WHERE user_id = ? AND category = 'loan' AND loan_id IS NULL`).run(
        loanId,
        req.user!.sub
      );

      const appBlock = await appendLedgerBlock({
        loanId,
        eventType: 'LOAN_APPLIED',
        actorDid: req.user!.did,
        payload: {
          borrowerName: userRow.full_name,
          requestedAmount,
          loanTenureMonths,
          purpose,
          documentsVerifiedCount: uploadedDocs.length,
          contractTxHash: contractReceipt.txHash,
        },
      });

      const aiBlock = await appendLedgerBlock({
        loanId,
        eventType: 'AI_RISK_ASSESSED',
        actorDid: 'did:fintrust:ml-engine:rf-v1',
        payload: {
          riskCategory: prediction.riskCategory,
          probabilities: prediction.probabilities,
          debtToIncomeRatio: prediction.debtToIncomeRatio,
          proposedEmi: prediction.proposedEmi,
        },
      });

      createNotification(
        req.user!.sub,
        `Loan ${loanId} Submitted`,
        `Your application for ₹${requestedAmount.toLocaleString('en-IN')} was scored as ${prediction.riskCategory} and sealed on the ledger.`,
        'success'
      );

      const saved = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
      res.status(201).json({
        loan: formatLoanRow(saved),
        ledgerBlocks: [appBlock, aiBlock],
        contractReceipt,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to submit loan application.' });
    }
  });

  // Lender Approve / Reject
  app.post('/api/loans/:id/decision', requireAuth, requireRole(['lender']), async (req: AuthenticatedRequest, res) => {
    try {
      const loanRow = db.prepare('SELECT * FROM loans WHERE id = ?').get(req.params.id) as any;
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }
      const decision = req.body.decision;
      const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
      if (decision !== 'Approved' && decision !== 'Rejected') {
        res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
        return;
      }
      if (reason.length < 4) {
        res.status(400).json({ error: 'Please provide a clear underwriting decision reason.' });
        return;
      }

      const currentState = toContractState(loanRow);
      const receipt =
        decision === 'Approved'
          ? smartContractEngine.executeApproveLoan({
              loanId: loanRow.id,
              lenderAddress: req.user!.walletAddress,
              reason,
              state: currentState,
            })
          : smartContractEngine.executeRejectLoan({
              loanId: loanRow.id,
              lenderAddress: req.user!.walletAddress,
              reason,
              state: currentState,
            });

      saveContractReceipt(receipt);
      if (receipt.status === 'REVERTED') {
        res.status(400).json({ error: receipt.revertReason, contractReceipt: receipt });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE loans
         SET status = ?, decision_reason = ?, lender_id = ?, lender_name = ?, lender_did = ?, updated_at = ?
         WHERE id = ?`
      ).run(decision, reason, req.user!.sub, req.user!.fullName, req.user!.did, now, loanRow.id);

      const block = await appendLedgerBlock({
        loanId: loanRow.id,
        eventType: decision === 'Approved' ? 'LOAN_APPROVED' : 'LOAN_REJECTED',
        actorDid: req.user!.did,
        payload: {
          lenderName: req.user!.fullName,
          decision,
          reason,
          contractTxHash: receipt.txHash,
        },
      });

      createNotification(
        loanRow.borrower_id,
        `Loan ${loanRow.id} ${decision}`,
        `Lender ${req.user!.fullName} ${decision.toLowerCase()} your application: ${reason}`,
        decision === 'Approved' ? 'success' : 'error'
      );

      const updated = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanRow.id);
      res.json({ loan: formatLoanRow(updated), contractReceipt: receipt, ledgerBlock: block });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to record lender decision.' });
    }
  });

  // Lender Simulated Smart Contract Disbursement
  app.post('/api/loans/:id/disburse', requireAuth, requireRole(['lender']), async (req: AuthenticatedRequest, res) => {
    try {
      const loanRow = db.prepare('SELECT * FROM loans WHERE id = ?').get(req.params.id) as any;
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }

      const currentState = toContractState(loanRow);
      const receipt = smartContractEngine.executeDisburseLoan({
        loanId: loanRow.id,
        lenderAddress: req.user!.walletAddress,
        state: currentState,
      });
      saveContractReceipt(receipt);

      if (receipt.status === 'REVERTED') {
        res.status(400).json({ error: receipt.revertReason, contractReceipt: receipt });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(`UPDATE loans SET status = 'Disbursed', updated_at = ? WHERE id = ?`).run(now, loanRow.id);

      const block = await appendLedgerBlock({
        loanId: loanRow.id,
        eventType: 'LOAN_DISBURSED',
        actorDid: req.user!.did,
        payload: {
          disbursedAmount: loanRow.requested_amount,
          borrowerWallet: loanRow.borrower_wallet,
          contractTxHash: receipt.txHash,
        },
      });

      createNotification(
        loanRow.borrower_id,
        `Loan ${loanRow.id} Disbursed`,
        `₹${Number(loanRow.requested_amount).toLocaleString('en-IN')} has been disbursed via FinTrustLoanManager.sol.`,
        'success'
      );

      const updated = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanRow.id);
      res.json({ loan: formatLoanRow(updated), contractReceipt: receipt, ledgerBlock: block });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Disbursement failed.' });
    }
  });

  // Borrower Repayment
  app.post('/api/loans/:id/repay', requireAuth, requireRole(['borrower']), async (req: AuthenticatedRequest, res) => {
    try {
      const loanRow = db.prepare('SELECT * FROM loans WHERE id = ?').get(req.params.id) as any;
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }
      if (loanRow.borrower_id !== req.user!.sub) {
        res.status(403).json({ error: 'You can only make repayments on your own loans.' });
        return;
      }

      const amount = Number(req.body.amount);
      const currentState = toContractState(loanRow);
      const receipt = smartContractEngine.executeRecordRepayment({
        loanId: loanRow.id,
        borrowerAddress: req.user!.walletAddress,
        amount,
        state: currentState,
      });
      saveContractReceipt(receipt);

      if (receipt.status === 'REVERTED' || !receipt.resultingState) {
        res.status(400).json({ error: receipt.revertReason || 'Repayment reverted.', contractReceipt: receipt });
        return;
      }

      const nextBalance = receipt.resultingState.outstandingBalance;
      const nextStatus = receipt.resultingState.status;
      const nextTotalRepaid = Number(loanRow.total_repaid) + Math.round(amount);
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE loans SET outstanding_balance = ?, total_repaid = ?, status = ?, updated_at = ? WHERE id = ?`
      ).run(nextBalance, nextTotalRepaid, nextStatus, now, loanRow.id);

      const block = await appendLedgerBlock({
        loanId: loanRow.id,
        eventType: 'REPAYMENT_COMPLETED',
        actorDid: req.user!.did,
        payload: {
          amountPaid: Math.round(amount),
          remainingBalance: nextBalance,
          status: nextStatus,
          contractTxHash: receipt.txHash,
        },
      });

      const repId = `REP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      db.prepare(
        `INSERT INTO repayments (id, loan_id, borrower_id, amount, remaining_balance, contract_tx_hash, ledger_tx_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(repId, loanRow.id, req.user!.sub, Math.round(amount), nextBalance, receipt.txHash, block.txId, now);

      const updated = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanRow.id);
      res.json({
        loan: formatLoanRow(updated),
        repayment: {
          id: repId,
          amount: Math.round(amount),
          remainingBalance: nextBalance,
          contractTxHash: receipt.txHash,
          ledgerTxId: block.txId,
          createdAt: now,
        },
        contractReceipt: receipt,
        ledgerBlock: block,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Repayment failed.' });
    }
  });

  app.get('/api/repayments', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows =
      req.user!.role === 'borrower'
        ? db.prepare('SELECT * FROM repayments WHERE borrower_id = ? ORDER BY created_at DESC').all(req.user!.sub)
        : db.prepare('SELECT * FROM repayments ORDER BY created_at DESC').all();
    res.json({ repayments: rows });
  });

  // ---------------- SMART CONTRACT INSPECTOR & SUITE ----------------
  app.get('/api/smart-contract/info', requireAuth, (_req, res) => {
    const artifact = smartContractEngine.getArtifact();
    const executions = db
      .prepare('SELECT * FROM contract_executions ORDER BY timestamp DESC LIMIT 50')
      .all();
    res.json({ artifact, executions });
  });

  app.post('/api/smart-contract/verify-suite', requireAuth, (req: AuthenticatedRequest, res) => {
    const receipts = smartContractEngine.runInvariantVerificationSuite(req.user!.walletAddress);
    for (const r of receipts) {
      saveContractReceipt(r);
    }
    res.json({ receipts });
  });

  // ---------------- BLOCKCHAIN EXPLORER & TAMPER DETECTION ----------------
  app.get('/api/blockchain/ledger', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM ledger_blocks ORDER BY block_index DESC').all() as any[];
    const blocks: LedgerBlock[] = rows.map((r) => ({
      blockIndex: r.block_index,
      txId: r.tx_id,
      loanId: r.loan_id,
      eventType: r.event_type,
      actorDid: r.actor_did,
      timestamp: r.timestamp,
      payloadJson: r.payload_json,
      previousHash: r.previous_hash,
      currentHash: r.current_hash,
      signature: r.signature,
    }));
    res.json({
      blocks,
      tamperedCount: rows.filter((r) => r.payload_json !== r.original_payload_json).length,
    });
  });

  app.post('/api/blockchain/verify', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM ledger_blocks ORDER BY block_index ASC').all() as any[];
    const blocks: LedgerBlock[] = rows.map((r) => ({
      blockIndex: r.block_index,
      txId: r.tx_id,
      loanId: r.loan_id,
      eventType: r.event_type,
      actorDid: r.actor_did,
      timestamp: r.timestamp,
      payloadJson: r.payload_json,
      previousHash: r.previous_hash,
      currentHash: r.current_hash,
      signature: r.signature,
    }));
    const verification = verifyLedgerChain(blocks);
    res.json({ verification });
  });

  app.post('/api/blockchain/tamper-demo', requireAuth, requireRole(['admin']), (req, res) => {
    const txId = typeof req.body.txId === 'string' ? req.body.txId.trim() : '';
    const tamperedValue = typeof req.body.tamperedValue === 'string' ? req.body.tamperedValue.trim() : '';
    if (!txId || !tamperedValue) {
      res.status(400).json({ error: 'Transaction ID and tampered payload value are required.' });
      return;
    }

    const row = db.prepare('SELECT * FROM ledger_blocks WHERE tx_id = ?').get(txId) as any;
    if (!row) {
      res.status(404).json({ error: 'Block transaction not found.' });
      return;
    }

    const mutatedPayload = JSON.stringify({
      ...JSON.parse(row.payload_json),
      tamperNote: tamperedValue,
    });

    db.prepare('UPDATE ledger_blocks SET payload_json = ? WHERE tx_id = ?').run(mutatedPayload, txId);
    res.json({ message: `Block ${txId} payload modified in database without hash update.` });
  });

  app.post('/api/blockchain/restore-demo', requireAuth, requireRole(['admin']), (req, res) => {
    const txId = typeof req.body.txId === 'string' ? req.body.txId.trim() : '';
    if (txId) {
      db.prepare('UPDATE ledger_blocks SET payload_json = original_payload_json WHERE tx_id = ?').run(txId);
    } else {
      db.prepare('UPDATE ledger_blocks SET payload_json = original_payload_json').run();
    }
    res.json({ message: 'Ledger payload restored to original sealed state.' });
  });

  // ---------------- IPFS DOCUMENT STORAGE ----------------
  app.get('/api/ipfs/documents', requireAuth, (req: AuthenticatedRequest, res) => {
    let docs: any[];
    if (req.user!.role === 'borrower') {
      docs = db
        .prepare(
          `SELECT d.* FROM ipfs_documents d
           LEFT JOIN loans l ON d.loan_id = l.id
           WHERE l.borrower_id = ? OR d.uploaded_by_did = ?
           ORDER BY d.created_at DESC`
        )
        .all(req.user!.sub, req.user!.did);
    } else {
      docs = db.prepare('SELECT * FROM ipfs_documents ORDER BY created_at DESC').all();
    }
    res.json({
      documents: docs,
      pinataConfigured: isPinataConfigured(),
      storageMode: isPinataConfigured() ? 'pinata' : 'local-ipfs-blockstore',
    });
  });

  app.post('/api/ipfs/generate-agreement', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const loanId = typeof req.body.loanId === 'string' ? req.body.loanId.trim() : '';
      const loanRow = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId) as any;
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }
      if (req.user!.role === 'borrower' && loanRow.borrower_id !== req.user!.sub) {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }

      // Retrieve borrower's uploaded signature and block generation if missing (never insert blank/fake signatures)
      const borrowerSigRow = db
        .prepare('SELECT * FROM user_signatures WHERE user_id = ?')
        .get(loanRow.borrower_id) as any;
      if (!borrowerSigRow) {
        res.status(400).json({
          error:
            'Borrower signature has not been uploaded yet. Please ask the borrower to upload their PNG, JPG, or PDF signature before generating the signed loan confirmation PDF.',
          missingSignature: true,
        });
        return;
      }

      const resolvedBorrowerSigPath = path.resolve(borrowerSigRow.render_image_path);
      if (
        !resolvedBorrowerSigPath.startsWith(USER_SIGNATURES_DIR + path.sep) ||
        !fs.existsSync(resolvedBorrowerSigPath)
      ) {
        res.status(400).json({
          error: 'Borrower signature file could not be loaded from storage. Please ask the borrower to re-upload their signature.',
          missingSignature: true,
        });
        return;
      }

      const borrowerSignatureBuffer = fs.readFileSync(resolvedBorrowerSigPath);

      let lenderSignatureBuffer: Buffer | null = null;
      let lenderSignatureId: string | undefined;
      if (loanRow.lender_id) {
        const lenderSigRow = db
          .prepare('SELECT * FROM user_signatures WHERE user_id = ?')
          .get(loanRow.lender_id) as any;
        if (lenderSigRow?.render_image_path) {
          const resolvedLenderSigPath = path.resolve(lenderSigRow.render_image_path);
          if (
            resolvedLenderSigPath.startsWith(USER_SIGNATURES_DIR + path.sep) &&
            fs.existsSync(resolvedLenderSigPath)
          ) {
            lenderSignatureBuffer = fs.readFileSync(resolvedLenderSigPath);
            lenderSignatureId = lenderSigRow.id;
          }
        }
      }

      const prediction = JSON.parse(loanRow.risk_prediction_json);
      const createdAt = new Date().toISOString();
      const pdfBuffer = await generateLoanAgreementPdf({
        loanId: loanRow.id,
        borrowerName: loanRow.borrower_name,
        borrowerDid: loanRow.borrower_did,
        lenderName: loanRow.lender_name || 'FinTrust Credit Pool',
        lenderDid: loanRow.lender_did || 'did:fintrust:authority:pool',
        principalAmount: loanRow.requested_amount,
        tenureMonths: loanRow.loan_tenure_months,
        estimatedEmi: prediction.proposedEmi,
        riskCategory: loanRow.risk_category,
        contractAddress: loanRow.contract_address,
        decisionReason: loanRow.decision_reason || 'Standard underwriting terms',
        createdAt,
        borrowerSignatureBuffer,
        borrowerSignatureId: borrowerSigRow.id,
        borrowerSignatureStatus: borrowerSigRow.status,
        borrowerSignatureTimestamp: borrowerSigRow.verified_at || borrowerSigRow.uploaded_at,
        borrowerSignatureDigest: borrowerSigRow.signature_digest_hex || borrowerSigRow.sha256_hex,
        lenderSignatureBuffer,
        lenderSignatureId,
      });

      const fileName = `${loanRow.id}-agreement.pdf`;
      const ipfsRes = await storeToIpfs(pdfBuffer, fileName);
      const docId = `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      db.prepare(
        `INSERT INTO ipfs_documents (
          id, cid, loan_id, file_name, doc_type, size_bytes, sha256_hex, storage_mode, gateway_url, uploaded_by_did, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        docId,
        ipfsRes.cid,
        loanRow.id,
        fileName,
        'Generated Signed Loan Agreement PDF',
        ipfsRes.sizeBytes,
        ipfsRes.sha256Hex,
        ipfsRes.storageMode,
        ipfsRes.gatewayUrl,
        req.user!.did,
        createdAt
      );

      db.prepare('UPDATE loans SET ipfs_cid = ?, updated_at = ? WHERE id = ?').run(ipfsRes.cid, createdAt, loanRow.id);

      recordSignatureAudit({
        userId: loanRow.borrower_id,
        signatureId: borrowerSigRow.id,
        loanId: loanRow.id,
        action: 'APPLIED_TO_PDF',
        details: `Borrower signature ${borrowerSigRow.id} embedded into confirmation PDF ${fileName} (CID=${ipfsRes.cid.slice(0, 16)}...).`,
        actorId: req.user!.sub,
      });

      const ledgerBlock = await appendLedgerBlock({
        loanId: loanRow.id,
        eventType: 'IPFS_AGREEMENT_ANCHORED',
        actorDid: req.user!.did,
        payload: {
          cid: ipfsRes.cid,
          fileName,
          sizeBytes: ipfsRes.sizeBytes,
          storageMode: ipfsRes.storageMode,
          borrowerSignatureId: borrowerSigRow.id,
          borrowerSignatureStatus: borrowerSigRow.status,
        },
      });

      const docRow = db.prepare('SELECT * FROM ipfs_documents WHERE id = ?').get(docId);
      res.status(201).json({ document: docRow, ledgerBlock });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to generate and store agreement to IPFS.' });
    }
  });

  app.post('/api/ipfs/upload', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const loanId = typeof req.body.loanId === 'string' ? req.body.loanId.trim() : '';
      const rawName = typeof req.body.fileName === 'string' ? req.body.fileName.trim() : 'document.pdf';
      const base64Data = typeof req.body.base64Data === 'string' ? req.body.base64Data.trim() : '';

      if (!loanId || !base64Data) {
        res.status(400).json({ error: 'Loan ID and PDF file data are required.' });
        return;
      }

      const loanRow = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId) as any;
      if (!loanRow) {
        res.status(404).json({ error: 'Loan not found.' });
        return;
      }
      if (req.user!.role === 'borrower' && loanRow.borrower_id !== req.user!.sub) {
        res.status(403).json({ error: 'Borrowers can only attach documents to their own loans.' });
        return;
      }

      const cleanedBase64 = base64Data.replace(/^data:application\/pdf;base64,/, '');
      const buffer = Buffer.from(cleanedBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'PDF size must be between 1 byte and 5 MB.' });
        return;
      }
      if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({ error: 'Invalid file format. Only valid PDF files (%PDF-) are accepted.' });
        return;
      }

      const safeFileName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'loan-document.pdf';
      const ipfsRes = await storeToIpfs(buffer, safeFileName);
      const docId = `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO ipfs_documents (
          id, cid, loan_id, file_name, doc_type, size_bytes, sha256_hex, storage_mode, gateway_url, uploaded_by_did, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        docId,
        ipfsRes.cid,
        loanId,
        safeFileName,
        'Uploaded PDF Document',
        ipfsRes.sizeBytes,
        ipfsRes.sha256Hex,
        ipfsRes.storageMode,
        ipfsRes.gatewayUrl,
        req.user!.did,
        createdAt
      );

      db.prepare('UPDATE loans SET ipfs_cid = ?, updated_at = ? WHERE id = ?').run(ipfsRes.cid, createdAt, loanId);

      const ledgerBlock = await appendLedgerBlock({
        loanId,
        eventType: 'IPFS_AGREEMENT_ANCHORED',
        actorDid: req.user!.did,
        payload: {
          cid: ipfsRes.cid,
          fileName: safeFileName,
          sizeBytes: ipfsRes.sizeBytes,
          storageMode: ipfsRes.storageMode,
        },
      });

      const docRow = db.prepare('SELECT * FROM ipfs_documents WHERE id = ?').get(docId);
      res.status(201).json({ document: docRow, ledgerBlock });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'IPFS upload failed.' });
    }
  });

  app.get('/api/ipfs/retrieve/:cid', requireAuth, (req, res) => {
    const cid = req.params.cid.replace(/[^a-zA-Z0-9]/g, '');
    const docMeta = db.prepare('SELECT * FROM ipfs_documents WHERE cid = ?').get(cid) as any;
    const buffer = retrieveFromLocalIpfs(cid);
    if (!buffer) {
      res.status(404).json({ error: 'CID not found in IPFS blockstore.' });
      return;
    }

    const fileName = docMeta?.file_name || `${cid}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    res.setHeader('X-IPFS-CID', cid);
    res.send(buffer);
  });

  app.get('/api/ipfs/inspect/:cid', requireAuth, (req, res) => {
    const cid = req.params.cid.replace(/[^a-zA-Z0-9]/g, '');
    const docMeta = db.prepare('SELECT * FROM ipfs_documents WHERE cid = ?').get(cid) as any;
    const buffer = retrieveFromLocalIpfs(cid);
    if (!docMeta && !buffer) {
      res.status(404).json({ error: 'No document found matching that CID.' });
      return;
    }
    res.json({
      found: true,
      cid,
      metadata: docMeta || null,
      verifiedBytes: buffer ? buffer.length : 0,
    });
  });

  // ---------------- ADMIN / AUDITOR OVERVIEW ----------------
  app.get('/api/admin/overview', requireAuth, requireRole(['admin']), (_req, res) => {
    const users = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all().map(sanitizeUserRow);
    const loans = db.prepare('SELECT * FROM loans ORDER BY created_at DESC').all().map(formatLoanRow);
    const blocksRows = db.prepare('SELECT * FROM ledger_blocks ORDER BY block_index ASC').all() as any[];
    const blocks: LedgerBlock[] = blocksRows.map((r) => ({
      blockIndex: r.block_index,
      txId: r.tx_id,
      loanId: r.loan_id,
      eventType: r.event_type,
      actorDid: r.actor_did,
      timestamp: r.timestamp,
      payloadJson: r.payload_json,
      previousHash: r.previous_hash,
      currentHash: r.current_hash,
      signature: r.signature,
    }));
    const verification = verifyLedgerChain(blocks);
    const documents = db.prepare('SELECT * FROM ipfs_documents ORDER BY created_at DESC').all();
    const userDocuments = db.prepare('SELECT * FROM loan_documents ORDER BY uploaded_at DESC').all();
    const contractExecutions = db.prepare('SELECT * FROM contract_executions ORDER BY timestamp DESC').all();

    res.json({
      users,
      loans,
      ledgerCount: blocks.length,
      verification,
      documents,
      userDocuments,
      contractExecutions,
      recentTimeline: [...blocks].reverse().slice(0, 20),
    });
  });

  // Vite dev / static production middleware
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinTrust server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FinTrust server:', err);
  process.exit(1);
});

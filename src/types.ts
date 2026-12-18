export type UserRole = 'borrower' | 'lender' | 'admin' | 'auditor';

export type ProfileCompletionStatus = 'INCOMPLETE' | 'COMPLETED';
export type IdentityVerificationStatus = 'Not Started' | 'Pending' | 'Verified' | 'Rejected';
export type DocumentSubmissionStatus =
  | 'Documents Pending'
  | 'Under Review'
  | 'All Required Documents Submitted';
export type BiometricAuthStatus = 'Not Enabled' | 'Device Supported' | 'Enabled';
export type SignatureStatus = 'Not Uploaded' | 'Uploaded' | 'Verified';

export type EmploymentCategory =
  | 'Salaried'
  | 'Self-Employed'
  | 'Student'
  | 'Business Owner'
  | 'Freelancer';

export type PageRoute =
  | 'landing'
  | 'login'
  | 'register'
  | 'welcome-onboarding'
  | 'profile-wizard'
  | 'identity-kyc'
  | 'borrower-dashboard'
  | 'loan-apply'
  | 'ai-risk'
  | 'lender-dashboard'
  | 'lender-review'
  | 'blockchain'
  | 'smart-contract'
  | 'ipfs'
  | 'admin-dashboard'
  | 'repay'
  | 'profile';

export type LenderAdminSection =
  | 'overview'
  | 'all-loans'
  | 'pending-loans'
  | 'approved-loans'
  | 'rejected-loans'
  | 'borrowers'
  | 'ai-risk'
  | 'documents'
  | 'signatures'
  | 'identity'
  | 'agreements'
  | 'disbursements'
  | 'repayments'
  | 'payment-management'
  | 'blockchain'
  | 'smart-contract'
  | 'notifications'
  | 'settings';

export type AuditorSection =
  | 'overview'
  | 'blockchain-explorer'
  | 'loan-transactions'
  | 'loan-timeline'
  | 'transaction-verification'
  | 'tamper-detection'
  | 'hash-verification'
  | 'smart-contract-logs'
  | 'disbursement-audit'
  | 'repayment-audit'
  | 'identity-audit'
  | 'document-integrity'
  | 'audit-reports'
  | 'system-logs'
  | 'settings';

export interface VerifiableCredential {
  '@context': string[];
  type: string[];
  id: string;
  issuer: string;
  issuanceDate: string;
  credentialSubject: {
    id: string;
    fullName: string;
    email: string;
    role: UserRole;
    walletAddress: string;
    kycTier: string;
  };
  proof: {
    type: string;
    created: string;
    verificationMethod: string;
    proofPurpose: string;
    signature: string;
  };
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  did: string;
  walletAddress: string;
  credential: VerifiableCredential;
  avatarUrl: string;
  profileStatus: ProfileCompletionStatus;
  identityStatus: IdentityVerificationStatus;
  documentStatus: DocumentSubmissionStatus;
  biometricStatus: BiometricAuthStatus;
  signatureStatus: SignatureStatus;
  createdAt: string;
}

export interface DetailedUserProfile {
  userId: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  email: string;
  mobileNumber: string;
  avatarDataUrl: string;
  nationality: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  occupation: string;
  employmentStatus: string;
  companyName: string;
  incomeSource: string;
  workExperienceYears: number;
  educationQualification: string;
  employmentType: EmploymentCategory;
  monthlyIncome: number;
  monthlyExpenses: number;
  existingLoansCount: number;
  existingMonthlyEmi: number;
  repaymentHistoryScore: number;
  preferredLoanAmount: number;
  loanPurpose: string;
  notificationPrefs: {
    emailAlerts?: boolean;
    loanUpdates?: boolean;
    securityAlerts?: boolean;
  };
  accountPrefs: {
    currency?: string;
    twoFactorPrompt?: boolean;
    theme?: string;
  };
  completionPercent: number;
  confirmed: boolean;
  updatedAt: string;
}

export interface IdentityVerificationRecord {
  userId: string;
  demoAadhaarRef: string;
  demoPanRef: string;
  dateOfBirth: string;
  nameMatchStatus: 'Matched' | 'Mismatch' | 'Pending';
  identityStatus: IdentityVerificationStatus;
  digitalSignatureVerified: boolean;
  signatureHex: string;
  credentialTimestamp: string;
  biometricEnabled: boolean;
  biometricCredentialId: string;
  biometricDeviceStatus: string;
  alternativePinVerified: boolean;
  updatedAt: string;
}

export interface SignatureRecord {
  id: string;
  userId: string;
  fileName: string;
  mimeType: string;
  sha256Hex: string;
  status: SignatureStatus;
  consentConfirmed: boolean;
  consentTimestamp: string;
  consentStatement?: string;
  integritySealHex?: string;
  signatureDigestHex: string;
  uploadedAt: string;
  verifiedAt: string;
  previewUrl: string;
}

export interface SignatureAuditEvent {
  id: string;
  user_id: string;
  signature_id: string;
  loan_id: string | null;
  action: string;
  details: string;
  actor_id: string;
  timestamp: string;
}

export interface WebAuthnCredentialRecord {
  id: string;
  deviceLabel: string;
  rpId: string;
  aaguid: string;
  transports: string[];
  counter: number;
  userVerified?: boolean;
  deviceType?: string;
  createdAt: string;
  lastUsedAt: string;
  revoked: boolean;
}

export interface BiometricAuditEvent {
  id: string;
  user_id: string;
  credential_id: string;
  event_type: string;
  details: string;
  timestamp: string;
}

export interface DocumentAuditEvent {
  id: string;
  doc_id: string;
  user_id: string;
  loan_id: string | null;
  doc_key: string;
  required_category: string;
  detected_category: string;
  classification_result: string;
  ai_confidence: number;
  status: string;
  reason: string;
  file_name: string;
  timestamp: string;
}

export interface StoredDocumentRecord {
  id: string;
  user_id: string;
  loan_id: string | null;
  category: 'kyc' | 'loan';
  doc_key: string;
  doc_type: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  status: 'Not Uploaded' | 'Uploaded' | 'Under Review' | 'Verified' | 'Rejected';
  review_status: string;
  required_category?: string;
  detected_category?: string;
  ocr_status?: string;
  ocr_text_preview?: string;
  ai_confidence?: number;
  classification_result?: string;
  rejection_reason?: string;
  verified_at?: string;
  reupload_count?: number;
  sha256_hex: string;
  ipfs_cid: string | null;
  uploaded_at: string;
}

export interface DocumentRequirementItem {
  docKey: string;
  docType: string;
  classifierCategory?: string;
  description: string;
  required: boolean;
  status: 'Not Uploaded' | 'Uploaded' | 'Under Review' | 'Verified' | 'Rejected';
  document: StoredDocumentRecord | null;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  loan_id?: string | null;
  schedule_id?: string | null;
  repayment_amount?: number | null;
  due_date?: string | null;
  notification_date?: string;
  channel_summary?: string;
  dedupe_key?: string | null;
  title: string;
  message: string;
  type: string;
  read: number;
  created_at: string;
}

export interface NotificationProviderStatus {
  emailConfigured: boolean;
  emailProvider: 'resend' | 'smtp' | 'none';
  emailFrom: string;
  emailStatusMessage: string;
  smsConfigured: boolean;
  smsProvider: 'twilio' | 'none';
  smsFrom: string;
  smsStatusMessage: string;
}

export interface ChannelDispatchResult {
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  status: 'DELIVERED_IN_APP' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED' | 'SKIPPED';
  provider: string;
  recipient: string;
  messageId: string;
  errorMessage: string;
}

export interface NotificationDeliveryLogRecord {
  id: string;
  notification_id: string | null;
  user_id: string;
  loan_id: string | null;
  schedule_id: string | null;
  receipt_id: string | null;
  trigger_type: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  recipient: string;
  provider: string;
  status: 'DELIVERED_IN_APP' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED' | 'SKIPPED';
  provider_message_id: string;
  error_message: string;
  payload_summary: string;
  created_at: string;
}

export interface LoginActivityRecord {
  id: string;
  user_id: string;
  method: string;
  device_label: string;
  status: string;
  timestamp: string;
}

export type RiskCategory = 'Low Risk' | 'Medium Risk' | 'High Risk';

export interface FeatureImpact {
  feature: string;
  label: string;
  valueDisplay: string;
  importanceWeight: number;
  impactDirection: 'positive' | 'neutral' | 'negative';
  note: string;
}

export interface CreditPredictionResult {
  riskCategory: RiskCategory;
  probabilities: {
    low: number;
    medium: number;
    high: number;
  };
  riskScoreNormalized: number;
  proposedEmi: number;
  debtToIncomeRatio: number;
  loanToAnnualIncomeRatio: number;
  featureImpacts: FeatureImpact[];
  explanation: string;
  modelName: string;
  treesVoted: number;
}

export type LoanStatus = 'Pending' | 'Approved' | 'Rejected' | 'Disbursed' | 'Repaid';

export interface LoanRecord {
  id: string;
  borrowerId: string;
  borrowerName: string;
  borrowerDid: string;
  borrowerWallet: string;
  purpose: string;
  monthlyIncome: number;
  requestedAmount: number;
  existingMonthlyDebt: number;
  repaymentHistoryScore: number;
  loanTenureMonths: number;
  employmentStability: number;
  status: LoanStatus;
  outstandingBalance: number;
  totalRepaid: number;
  riskCategory: RiskCategory;
  riskPrediction: CreditPredictionResult;
  decisionReason: string;
  lenderId: string | null;
  lenderName: string | null;
  lenderDid: string | null;
  ipfsCid: string | null;
  contractAddress: string;
  createdAt: string;
  updatedAt: string;
}

export interface RepaymentRecord {
  id: string;
  loan_id: string;
  borrower_id: string;
  borrower_name?: string;
  borrower_email?: string;
  borrower_did?: string;
  schedule_id?: string | null;
  amount: number;
  previous_balance?: number;
  remaining_balance: number;
  payment_method?: string;
  status?: 'SUCCESS' | 'FAILED' | 'PENDING';
  receipt_id?: string | null;
  receipt_number?: string | null;
  contract_tx_hash: string;
  ledger_tx_id: string;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export interface RepaymentScheduleRecord {
  id: string;
  loan_id: string;
  borrower_id: string;
  borrower_name?: string;
  borrower_email?: string;
  borrower_did?: string;
  installment_number: number;
  amount: number;
  due_date: string;
  reminder_date: string;
  frequency: 'Monthly' | 'Bi-Weekly' | 'Quarterly' | 'One-Time';
  status: 'Upcoming' | 'Pending' | 'Overdue' | 'Paid' | 'Cancelled';
  paid_amount: number;
  paid_at: string;
  reminder_sent_for_due_date?: string;
  overdue_sent_for_due_date?: string;
  requested_amount?: number;
  outstanding_balance?: number;
  total_repaid?: number;
  loan_status?: string;
  purpose?: string;
  loan_tenure_months?: number;
  created_at: string;
  updated_at: string;
}

export interface PaymentReceiptRecord {
  id: string;
  receipt_number: string;
  repayment_id: string;
  loan_id: string;
  borrower_id: string;
  borrower_name: string;
  amount_paid: number;
  previous_balance: number;
  remaining_balance: number;
  payment_status: string;
  payment_method: string;
  contract_tx_hash: string;
  ledger_tx_id: string;
  sha256_hex: string;
  ipfs_cid: string | null;
  pdf_path: string;
  generated_at: string;
}

export interface LedgerBlock {
  blockIndex: number;
  txId: string;
  loanId: string;
  eventType: string;
  actorDid: string;
  timestamp: string;
  payloadJson: string;
  previousHash: string;
  currentHash: string;
  signature: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  checkedBlocks: number;
  verifiedCount?: number;
  failedCount?: number;
  verifiedAt: string;
  headHash: string;
  validatorAddress?: string;
  mismatches: Array<{
    blockIndex: number;
    txId: string;
    loanId: string;
    eventType: string;
    issue: 'HASH_MISMATCH' | 'PREVIOUS_HASH_BROKEN' | 'SIGNATURE_INVALID';
    storedHash: string;
    recalculatedHash: string;
    expectedPreviousHash?: string;
    actualPreviousHash?: string;
  }>;
  blockStatuses?: Array<{
    blockIndex: number;
    txId: string;
    loanId: string;
    eventType: string;
    hashValid: boolean;
    linkValid: boolean;
    signatureValid: boolean;
    verified: boolean;
    storedHash: string;
    recalculatedHash: string;
  }>;
}

export interface ContractExecutionReceipt {
  id?: string;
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
  tx_hash?: string;
  method_name?: string;
  loan_id?: string;
  caller_address?: string;
  calldata_hex?: string;
  revert_reason?: string | null;
  gas_used?: number;
  block_number?: number;
}

export interface IpfsDocumentRecord {
  id: string;
  cid: string;
  loan_id: string;
  file_name: string;
  doc_type: string;
  mime_type?: string;
  size_bytes: number;
  sha256_hex: string;
  storage_mode: 'pinata' | 'local-ipfs-blockstore';
  external_verified?: number | boolean;
  pinata_error?: string;
  gateway_url: string;
  uploaded_by_did: string;
  created_at: string;
}

export interface ModelEvaluationReport {
  modelType: string;
  datasetSize: number;
  trainSize: number;
  testSize: number;
  numTrees: number;
  maxDepth: number;
  accuracy: number;
  classes: RiskCategory[];
  confusionMatrix: number[][];
  classMetrics: Array<{
    riskClass: RiskCategory;
    precision: number;
    recall: number;
    f1Score: number;
    support: number;
  }>;
  featureImportances: Array<{
    feature: string;
    label: string;
    importance: number;
  }>;
  sensitiveAttributesExcluded: string[];
  trainedAt: string;
}

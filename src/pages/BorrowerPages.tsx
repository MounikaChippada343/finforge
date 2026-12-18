import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Lock,
  ShieldCheck,
  Upload,
  UserCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { syncLoanApplicationToFirestore, syncLoanDocumentToFirestore, syncRepaymentToFirestore } from '../lib/firebase';
import {
  DetailedUserProfile,
  DocumentRequirementItem,
  LoanRecord,
  NotificationRecord,
  RepaymentRecord,
  StoredDocumentRecord,
} from '../types';
import { StatusCards } from '../components/StatusCards';
import { formatINR, LoanStatusLabel, RiskCategoryLabel } from '../components/StatusText';

export function BorrowerDashboardPage() {
  const { user, token, navigate, apiFetch, notify } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [loanRes, repRes, profRes] = await Promise.all([
          apiFetch<{ loans: LoanRecord[] }>('/api/loans'),
          apiFetch<{ repayments: RepaymentRecord[] }>('/api/repayments'),
          apiFetch<{ notifications: NotificationRecord[] }>('/api/profile'),
        ]);
        if (active) {
          setLoans(loanRes.loans);
          setRepayments(repRes.repayments);
          setNotifications(profRes.notifications || []);
        }
      } catch (err: any) {
        notify('error', err.message || 'Failed to load borrower dashboard.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [apiFetch, notify]);

  async function markNotificationRead(id: string) {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: 1 } : n)));
    } catch {
      // ignore
    }
  }

  async function downloadAgreement(cid: string, loanId: string) {
    try {
      const res = await fetch(`/api/ipfs/retrieve/${cid}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to retrieve agreement PDF from IPFS.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${loanId}-agreement.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('success', `Downloaded agreement ${loanId}-agreement.pdf from IPFS.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  const primaryLoan = loans[0] || null;
  const totalLoanAmount = loans.reduce((sum, l) => sum + l.requestedAmount, 0);
  const totalOutstanding = loans
    .filter((l) => l.status === 'Disbursed' || l.status === 'Approved')
    .reduce((sum, l) => sum + l.outstandingBalance, 0);
  const upcomingEmi =
    loans.find((l) => l.status === 'Disbursed')?.riskPrediction?.proposedEmi ||
    primaryLoan?.riskPrediction?.proposedEmi ||
    0;

  const chartData = loans.map((l) => ({
    loanId: l.id,
    Principal: l.requestedAmount,
    Repaid: l.totalRepaid,
    Outstanding: l.outstandingBalance,
  }));

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Welcome, {user?.fullName}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5 font-mono">
            DID: {user?.did}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {user?.profileStatus !== 'COMPLETED' && (
            <button
              type="button"
              onClick={() => navigate('profile-wizard')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <UserCheck className="w-4 h-4" />
              <span>Complete Your Profile</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('loan-apply')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>Apply for Loan</span>
          </button>
          {loans.some((l) => l.status === 'Disbursed') && (
            <button
              type="button"
              onClick={() => navigate('repay')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A1628] hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <CreditCard className="w-4 h-4" />
              <span>Make Repayment</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Required Onboarding & Verification Status Cards */}
      {user && <StatusCards user={user} onNavigate={(r) => navigate(r)} />}

      {/* Financial KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Loan Amount</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums">
            {formatINR(totalLoanAmount)}
          </p>
          <p className="text-xs text-slate-400 mt-1">{loans.length} application(s)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Application Status</p>
          <div className="mt-3">
            {primaryLoan ? (
              <LoanStatusLabel status={primaryLoan.status} />
            ) : (
              <span className="text-sm font-medium text-slate-500">No Applications</span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-2 font-mono">
            {primaryLoan ? primaryLoan.id : 'Ready after verification'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">AI Risk Category</p>
          <div className="mt-3">
            {primaryLoan ? (
              <RiskCategoryLabel risk={primaryLoan.riskCategory} />
            ) : (
              <span className="text-sm font-medium text-slate-500">Not Scored</span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-2">Random Forest v1</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Outstanding Balance</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums">
            {formatINR(totalOutstanding)}
          </p>
          <p className="text-xs text-slate-400 mt-1">Smart contract tracked</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Upcoming Repayment</p>
          <p className="font-mono text-2xl font-semibold text-blue-600 mt-2 tabular-nums">
            {formatINR(upcomingEmi)}
          </p>
          <p className="text-xs text-slate-400 mt-1">Estimated monthly EMI</p>
        </div>
      </div>

      {/* Notifications Inbox */}
      {notifications.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600" />
              <span>Account Notifications</span>
            </h3>
            <span className="text-xs font-mono text-slate-500">
              {notifications.filter((n) => !n.read).length} unread
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {notifications.slice(0, 5).map((n) => (
              <div key={n.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className={`font-semibold ${n.read ? 'text-slate-600' : 'text-slate-900'}`}>
                    {n.title}
                  </span>
                  <p className="text-slate-500 mt-0.5">{n.message}</p>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="text-blue-600 font-semibold hover:underline whitespace-nowrap self-start sm:self-auto"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {loans.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h3 className="font-display text-lg font-bold text-slate-900">No Loan Applications Yet</h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mt-2">
            Complete your 4-step profile, Digital KYC verification, and required document checklist to apply for a
            smart loan.
          </p>
          <button
            type="button"
            onClick={() => navigate('loan-apply')}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
          >
            <span>Open Loan Application</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold text-slate-900">Your Loan Applications</h3>
              <button
                type="button"
                onClick={() => navigate('ai-risk', primaryLoan?.id)}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                Inspect AI Assessment
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="pb-3 font-medium">Loan ID</th>
                    <th className="pb-3 font-medium text-right">Principal</th>
                    <th className="pb-3 font-medium text-right">Balance</th>
                    <th className="pb-3 font-medium pl-4">AI Risk</th>
                    <th className="pb-3 font-medium">Status</th>
                    <th className="pb-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loans.map((loan) => (
                    <tr key={loan.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 font-mono text-xs font-medium text-slate-900">
                        <div>{loan.id}</div>
                        <div className="text-[11px] font-sans text-slate-500 truncate max-w-[160px]">
                          {loan.purpose}
                        </div>
                      </td>
                      <td className="py-3.5 text-right font-mono tabular-nums text-slate-900">
                        {formatINR(loan.requestedAmount)}
                      </td>
                      <td className="py-3.5 text-right font-mono tabular-nums text-slate-700">
                        {formatINR(loan.outstandingBalance)}
                      </td>
                      <td className="py-3.5 pl-4">
                        <RiskCategoryLabel risk={loan.riskCategory} />
                      </td>
                      <td className="py-3.5">
                        <LoanStatusLabel status={loan.status} />
                      </td>
                      <td className="py-3.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => navigate('ai-risk', loan.id)}
                          className="text-xs font-medium text-blue-600 hover:underline"
                        >
                          AI Report
                        </button>
                        {loan.ipfsCid && (
                          <button
                            type="button"
                            onClick={() => downloadAgreement(loan.ipfsCid!, loan.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-1">
              Repayment & Balance Breakdown
            </h3>
            <p className="text-xs text-slate-500 mb-4">Principal, cumulative repayments, and outstanding balance</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="loanId" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="Repaid" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Outstanding" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Recent Repayment Transactions */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display text-base font-bold text-slate-900">Recent Repayment Transactions</h3>
          <button
            type="button"
            onClick={() => navigate('repay')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            Go to Repayment Portal
          </button>
        </div>

        {repayments.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">
            No repayments recorded yet. Once your loan is disbursed by a lender, repayments appear here with on-chain
            hashes.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="pb-3 font-medium">Repayment ID</th>
                  <th className="pb-3 font-medium">Loan ID</th>
                  <th className="pb-3 font-medium text-right">Amount Paid</th>
                  <th className="pb-3 font-medium text-right">Remaining Balance</th>
                  <th className="pb-3 font-medium pl-4">Ledger Tx</th>
                  <th className="pb-3 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {repayments.map((rep) => (
                  <tr key={rep.id}>
                    <td className="py-3 font-mono text-xs font-medium text-slate-900">{rep.id}</td>
                    <td className="py-3 font-mono text-xs text-slate-600">{rep.loan_id}</td>
                    <td className="py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {formatINR(rep.amount)}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums text-slate-900">
                      {formatINR(rep.remaining_balance)}
                    </td>
                    <td className="py-3 pl-4 font-mono text-xs text-blue-600">{rep.ledger_tx_id}</td>
                    <td className="py-3 text-xs text-slate-500 font-mono">
                      {new Date(rep.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function LoanApplicationPage() {
  const { user, token, apiFetch, refreshUser, navigate, notify } = useAuth();
  const [loading, setLoading] = useState(true);
  const [purpose, setPurpose] = useState('');
  const [monthlyIncome, setMonthlyIncome] = useState('');
  const [requestedAmount, setRequestedAmount] = useState('');
  const [existingMonthlyDebt, setExistingMonthlyDebt] = useState('0');
  const [repaymentHistoryScore, setRepaymentHistoryScore] = useState('80');
  const [loanTenureMonths, setLoanTenureMonths] = useState('12');
  const [employmentStability, setEmploymentStability] = useState('3');
  const [employmentType, setEmploymentType] = useState('Salaried');
  const [requirements, setRequirements] = useState<DocumentRequirementItem[]>([]);
  const [docCompletionPercent, setDocCompletionPercent] = useState(0);
  const [allDocsUploaded, setAllDocsUploaded] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [docFeedback, setDocFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    docType: string;
    detectedCategory?: string;
    confidence?: number;
    ocrStatus?: string;
    message: string;
  } | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadRequirements(empType: string, loanPurp: string) {
    const q = new URLSearchParams({ employmentType: empType, purpose: loanPurp });
    const reqRes = await apiFetch<{
      requirements: DocumentRequirementItem[];
      allUploaded: boolean;
      completionPercent: number;
    }>(`/api/documents/requirements?${q.toString()}`);
    setRequirements(reqRes.requirements);
    setAllDocsUploaded(reqRes.allUploaded);
    setDocCompletionPercent(reqRes.completionPercent);
  }

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const profRes = await apiFetch<{ profile: DetailedUserProfile | null }>('/api/profile');
        if (!active) return;
        const p = profRes.profile;
        if (p) {
          setPurpose(p.loanPurpose || '');
          setMonthlyIncome(p.monthlyIncome ? String(p.monthlyIncome) : '');
          setRequestedAmount(p.preferredLoanAmount ? String(p.preferredLoanAmount) : '');
          setExistingMonthlyDebt(p.existingMonthlyEmi !== undefined ? String(p.existingMonthlyEmi) : '0');
          setRepaymentHistoryScore(p.repaymentHistoryScore !== undefined ? String(p.repaymentHistoryScore) : '80');
          setEmploymentType(p.employmentType || 'Salaried');
          setEmploymentStability(
            p.employmentType === 'Salaried'
              ? p.workExperienceYears >= 2
                ? '3'
                : '2'
              : p.employmentType === 'Student'
                ? '1'
                : '1'
          );
          await loadRequirements(p.employmentType || 'Salaried', p.loanPurpose || '');
        }
      } catch (err: any) {
        if (active) notify('error', err.message || 'Failed to load profile.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  // Re-evaluate required document checklist dynamically if purpose changes
  useEffect(() => {
    if (!loading && user?.profileStatus === 'COMPLETED' && user?.identityStatus === 'Verified') {
      void loadRequirements(employmentType, purpose);
    }
  }, [purpose, employmentType]);

  async function handleDocUpload(spec: DocumentRequirementItem, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'].includes(file.type.toLowerCase())) {
      notify('error', 'Only PDF, JPG, JPEG, or PNG files are accepted.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('error', 'Maximum file size is 5 MB.');
      return;
    }

    setUploadingKey(spec.docKey);
    setDocFeedback(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });

      const response = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          category: 'loan',
          docKey: spec.docKey,
          docType: spec.docType,
          requiredCategory: spec.classifierCategory || spec.docType,
          fileName: file.name,
          mimeType: file.type.toLowerCase(),
          base64Data,
        }),
      });
      const res = await response.json().catch(() => ({}));

      if (res.document) {
        void syncLoanDocumentToFirestore({
          id: res.document.id,
          uid: res.document.user_id,
          docKey: res.document.doc_key,
          docType: res.document.doc_type,
          fileName: res.document.file_name,
          mimeType: res.document.mime_type,
          sizeBytes: res.document.size_bytes,
          status: res.document.status,
          requiredCategory: res.document.required_category,
          detectedCategory: res.document.detected_category,
          ocrStatus: res.document.ocr_status,
          aiConfidence: res.document.ai_confidence,
          classificationResult: res.document.classification_result,
          rejectionReason: res.document.rejection_reason,
          sha256Hex: res.document.sha256_hex,
          ipfsCid: res.document.ipfs_cid,
          uploadedAt: res.document.uploaded_at,
        });
      }

      await refreshUser();
      await loadRequirements(employmentType, purpose);

      if (response.status === 422 || res.accepted === false) {
        const msg =
          res.error ||
          res.document?.rejection_reason ||
          `Uploaded document did not match "${spec.classifierCategory || spec.docType}".`;
        setDocFeedback({
          type: 'error',
          docType: spec.docType,
          detectedCategory: res.document?.detected_category || res.classification?.detectedCategory,
          confidence: res.document?.ai_confidence ?? res.classification?.aiConfidence,
          ocrStatus: res.document?.ocr_status || res.classification?.ocrStatus,
          message: msg,
        });
        notify('error', msg);
      } else if (!response.ok) {
        throw new Error(res.error || `Document upload failed (${response.status}).`);
      } else if (res.document?.status === 'Under Review') {
        const msg = `Uploaded "${res.document.file_name}". AI marked it Under Review for manual verification.`;
        setDocFeedback({
          type: 'info',
          docType: spec.docType,
          detectedCategory: res.document.detected_category,
          confidence: res.document.ai_confidence,
          ocrStatus: res.document.ocr_status,
          message: msg,
        });
        notify('info', msg);
      } else {
        const msg = `Verified ${spec.docType}: detected "${res.document.detected_category}" (${Math.round(
          (res.document.ai_confidence || 0) * 100
        )}% confidence).`;
        setDocFeedback({
          type: 'success',
          docType: spec.docType,
          detectedCategory: res.document.detected_category,
          confidence: res.document.ai_confidence,
          ocrStatus: res.document.ocr_status,
          message: msg,
        });
        notify('success', msg);
      }
    } catch (err: any) {
      setDocFeedback({
        type: 'error',
        docType: spec.docType,
        message: err.message || 'Document upload failed.',
      });
      notify('error', err.message || 'Document upload failed.');
    } finally {
      setUploadingKey(null);
      e.target.value = '';
    }
  }

  async function downloadSampleDocPdf(docKey: string) {
    try {
      const res = await fetch(`/api/documents/sample-pdf/${docKey}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to download synthetic sample PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `synthetic-${docKey}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function previewUploadedDoc(docId: string) {
    try {
      const res = await fetch(`/api/documents/file/${docId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to load preview.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${docId}`;
        a.click();
      }
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  const incomeNum = Math.max(1, Number(monthlyIncome) || 1);
  const reqNum = Math.max(0, Number(requestedAmount) || 0);
  const debtNum = Math.max(0, Number(existingMonthlyDebt) || 0);
  const tenureNum = Math.max(1, Number(loanTenureMonths) || 12);
  const estEmi = Math.round(reqNum / tenureNum);
  const estDti = (((debtNum + estEmi) / incomeNum) * 100).toFixed(1);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!allDocsUploaded) {
      setError('Upload all mandatory sample documents before submitting your loan application.');
      return;
    }
    if (!termsAccepted) {
      setError('Please accept the FinTrust Smart Loan Terms & Conditions.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ loan: LoanRecord }>('/api/loans/apply', {
        method: 'POST',
        body: JSON.stringify({
          purpose,
          monthlyIncome: Number(monthlyIncome),
          requestedAmount: Number(requestedAmount),
          existingMonthlyDebt: Number(existingMonthlyDebt),
          repaymentHistoryScore: Number(repaymentHistoryScore),
          loanTenureMonths: Number(loanTenureMonths),
          employmentStability: Number(employmentStability),
          termsAccepted: true,
        }),
      });

      void syncLoanApplicationToFirestore({
        id: res.loan.id,
        borrowerId: res.loan.borrowerId,
        borrowerName: res.loan.borrowerName,
        purpose: res.loan.purpose,
        requestedAmount: res.loan.requestedAmount,
        outstandingBalance: res.loan.outstandingBalance,
        status: res.loan.status,
        riskCategory: res.loan.riskCategory,
        ipfsCid: res.loan.ipfsCid,
        createdAt: res.loan.createdAt,
        updatedAt: res.loan.updatedAt,
      });

      notify(
        'success',
        `Loan ${res.loan.id} submitted! AI scored: ${res.loan.riskCategory} and anchored on Blockchain Ledger.`
      );
      navigate('ai-risk', res.loan.id);
    } catch (err: any) {
      setError(err.message || 'Application submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  // GATE 1: Incomplete Profile
  if (user?.profileStatus !== 'COMPLETED') {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-amber-200 rounded-xl p-8 text-center space-y-4">
        <Lock className="w-10 h-10 text-amber-600 mx-auto" />
        <h2 className="font-display text-xl font-bold text-slate-900">Profile Completion Required</h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          Your account profile is currently marked <span className="font-semibold text-amber-700">INCOMPLETE</span>.
          Complete all 4 steps of your profile before applying for a loan.
        </p>
        <button
          type="button"
          onClick={() => navigate('profile-wizard')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
        >
          <span>Complete Your Profile</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  // GATE 2: Unverified Demo KYC
  if (user?.identityStatus !== 'Verified') {
    return (
      <div className="max-w-3xl mx-auto bg-white border border-amber-200 rounded-xl p-8 text-center space-y-4">
        <ShieldCheck className="w-10 h-10 text-blue-600 mx-auto" />
        <h2 className="font-display text-xl font-bold text-slate-900">Digital Identity & Demo KYC Required</h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          Your identity verification status is <span className="font-semibold">{user?.identityStatus}</span>. Complete
          simulated Demo KYC references, identity document upload, and signed verification challenge first.
        </p>
        <button
          type="button"
          onClick={() => navigate('identity-kyc')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
        >
          <span>Complete Identity & Demo KYC</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-6">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Smart Loan Application & Document Checklist</h2>
          <p className="text-sm text-slate-500 mt-1">
            Profile and Demo KYC verified. Upload all required <span className="font-semibold">{employmentType}</span>{' '}
            documents below before submitting.
          </p>
        </div>
        <div className="text-right shrink-0">
          <span className="text-xs text-slate-500 block">Document Completion</span>
          <span className="font-mono text-lg font-bold text-blue-700 tabular-nums">{docCompletionPercent}%</span>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Mandatory Document Checklist with AI Verification Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-blue-600" />
              <span>AI-Verified Mandatory Documents ({employmentType})</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Every uploaded file undergoes multimodal OCR and content-type validation. Mismatched documents or
              unrelated screenshots are rejected automatically.
            </p>
          </div>
          <div className="w-44 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${allDocsUploaded ? 'bg-emerald-600' : 'bg-blue-600'}`}
              style={{ width: `${docCompletionPercent}%` }}
            />
          </div>
        </div>

        {docFeedback && (
          <div
            className={`p-4 rounded-xl border text-xs space-y-1 ${
              docFeedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : docFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
          >
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {docFeedback.type === 'error'
                  ? `Rejected Upload for ${docFeedback.docType}`
                  : `AI Document Check — ${docFeedback.docType}`}
              </span>
            </div>
            <p>{docFeedback.message}</p>
            {docFeedback.detectedCategory && (
              <p className="font-mono text-[11px] opacity-90">
                Detected: {docFeedback.detectedCategory} · Confidence:{' '}
                {typeof docFeedback.confidence === 'number' ? `${Math.round(docFeedback.confidence * 100)}%` : 'N/A'} ·
                OCR: {docFeedback.ocrStatus || 'N/A'}
              </p>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="pb-2.5 pr-3 font-medium">Required Document</th>
                <th className="pb-2.5 pr-3 font-medium">Uploaded File</th>
                <th className="pb-2.5 pr-3 font-medium">Detected Type</th>
                <th className="pb-2.5 pr-3 font-medium">Format</th>
                <th className="pb-2.5 pr-3 font-medium">Confidence</th>
                <th className="pb-2.5 pr-3 font-medium">OCR</th>
                <th className="pb-2.5 pr-3 font-medium">Status</th>
                <th className="pb-2.5 pr-3 font-medium">Rejection Reason</th>
                <th className="pb-2.5 pr-3 font-medium">Upload Date</th>
                <th className="pb-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requirements.map((reqItem) => {
                const isBusy = uploadingKey === reqItem.docKey;
                const doc = reqItem.document;
                const statusColor =
                  reqItem.status === 'Verified'
                    ? 'text-emerald-700'
                    : reqItem.status === 'Rejected'
                      ? 'text-red-700'
                      : reqItem.status === 'Under Review'
                        ? 'text-blue-700'
                        : 'text-amber-700';

                return (
                  <tr key={reqItem.docKey} className={reqItem.status === 'Rejected' ? 'bg-red-50/40' : ''}>
                    <td className="py-3.5 pr-3 align-top">
                      <div className="font-semibold text-slate-900">{reqItem.docType}</div>
                      <div className="text-[11px] text-slate-500 max-w-[190px]">{reqItem.description}</div>
                    </td>
                    <td className="py-3.5 pr-3 align-top font-mono text-slate-800 max-w-[140px] break-all">
                      {doc ? doc.file_name : '—'}
                    </td>
                    <td className="py-3.5 pr-3 align-top text-slate-800">
                      {doc?.detected_category || '—'}
                    </td>
                    <td className="py-3.5 pr-3 align-top font-mono text-slate-600 uppercase">
                      {doc?.mime_type ? doc.mime_type.replace('application/', '').replace('image/', '') : '—'}
                    </td>
                    <td className="py-3.5 pr-3 align-top font-mono text-slate-800">
                      {typeof doc?.ai_confidence === 'number' ? `${Math.round(doc.ai_confidence * 100)}%` : '—'}
                    </td>
                    <td className="py-3.5 pr-3 align-top font-mono text-slate-600">
                      {doc?.ocr_status || '—'}
                    </td>
                    <td className={`py-3.5 pr-3 align-top font-semibold whitespace-nowrap ${statusColor}`}>
                      {reqItem.status}
                    </td>
                    <td className="py-3.5 pr-3 align-top text-red-700 max-w-[200px]">
                      {doc?.rejection_reason || '—'}
                    </td>
                    <td className="py-3.5 pr-3 align-top font-mono text-slate-500 whitespace-nowrap">
                      {doc ? new Date(doc.uploaded_at).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3.5 align-top text-right">
                      <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => downloadSampleDocPdf(reqItem.docKey)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                        >
                          <Download className="w-3 h-3" />
                          <span>Sample</span>
                        </button>
                        {doc && (
                          <button
                            type="button"
                            onClick={() => previewUploadedDoc(doc.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-blue-600"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>View</span>
                          </button>
                        )}
                        <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0A1628] hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap">
                          <Upload className="w-3 h-3" />
                          <span>
                            {isBusy
                              ? 'Analyzing...'
                              : reqItem.status === 'Rejected'
                                ? 'Re-upload'
                                : doc
                                  ? 'Replace'
                                  : 'Upload'}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            disabled={isBusy}
                            onChange={(e) => handleDocUpload(reqItem, e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Loan Financial Parameters Form */}
      <form onSubmit={handleSubmit} className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <label htmlFor="loan-purpose" className="block text-sm font-medium text-slate-700 mb-1">
              Loan Purpose *
            </label>
            <input
              id="loan-purpose"
              type="text"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="e.g., Higher Education Tuition / Working Capital"
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="monthly-income" className="block text-sm font-medium text-slate-700 mb-1">
                Monthly Income (₹) *
              </label>
              <input
                id="monthly-income"
                type="number"
                min={1000}
                required
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="requested-amount" className="block text-sm font-medium text-slate-700 mb-1">
                Requested Loan Amount (₹) *
              </label>
              <input
                id="requested-amount"
                type="number"
                min={1000}
                max={5000000}
                required
                value={requestedAmount}
                onChange={(e) => setRequestedAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="existing-debt" className="block text-sm font-medium text-slate-700 mb-1">
                Existing Monthly Debt (₹) *
              </label>
              <input
                id="existing-debt"
                type="number"
                min={0}
                required
                value={existingMonthlyDebt}
                onChange={(e) => setExistingMonthlyDebt(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="repay-score" className="block text-sm font-medium text-slate-700 mb-1">
                Previous Repayment History (0 – 100) *
              </label>
              <input
                id="repay-score"
                type="number"
                min={0}
                max={100}
                required
                value={repaymentHistoryScore}
                onChange={(e) => setRepaymentHistoryScore(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="loan-tenure" className="block text-sm font-medium text-slate-700 mb-1">
                Loan Tenure (Months) *
              </label>
              <select
                id="loan-tenure"
                value={loanTenureMonths}
                onChange={(e) => setLoanTenureMonths(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="6">6 Months</option>
                <option value="12">12 Months</option>
                <option value="18">18 Months</option>
                <option value="24">24 Months</option>
                <option value="36">36 Months</option>
                <option value="48">48 Months</option>
              </select>
            </div>

            <div>
              <label htmlFor="emp-stability" className="block text-sm font-medium text-slate-700 mb-1">
                Employment / Income Stability *
              </label>
              <select
                id="emp-stability"
                value={employmentStability}
                onChange={(e) => setEmploymentStability(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="3">Salaried (2+ Years Continuous)</option>
                <option value="2">Salaried (&lt; 2 Years)</option>
                <option value="1">Self-Employed / Contract / Student</option>
                <option value="0">Variable / Freelance Income</option>
              </select>
            </div>
          </div>

          <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              I accept the FinTrust Smart Loan Terms &amp; Conditions and consent to Random Forest credit risk scoring,
              Solidity smart contract registration, and immutable ledger recording.
            </span>
          </label>

          <div className="pt-1">
            <button
              type="submit"
              disabled={submitting || !allDocsUploaded || !termsAccepted}
              className="w-full sm:w-auto px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              {submitting
                ? 'Running ML Model & Sealing Ledger...'
                : !allDocsUploaded
                  ? 'Upload All Required Documents to Submit'
                  : 'Submit Application & Run AI Credit Risk'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#0A1628] text-white rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="font-display text-base font-bold">Pre-Submission Readiness</h3>
            <p className="text-xs text-slate-400 mt-1">
              Calculated from your verified profile and financial parameters.
            </p>

            <div className="mt-6 space-y-4">
              <div className="pb-3 border-b border-slate-800 flex justify-between text-sm">
                <span className="text-slate-400">Profile &amp; Demo KYC</span>
                <span className="font-mono text-emerald-400 text-xs">Verified</span>
              </div>
              <div className="pb-3 border-b border-slate-800 flex justify-between items-center text-sm">
                <span className="text-slate-400">Uploaded Signature</span>
                {user?.signatureStatus === 'Not Uploaded' || !user?.signatureStatus ? (
                  <button
                    type="button"
                    onClick={() => navigate('identity-kyc')}
                    className="font-mono text-xs text-amber-400 hover:underline"
                  >
                    Not Uploaded (Upload →)
                  </button>
                ) : (
                  <span className="font-mono text-xs text-emerald-400">{user.signatureStatus}</span>
                )}
              </div>
              <div className="pb-3 border-b border-slate-800 flex justify-between text-sm">
                <span className="text-slate-400">Documents Verified</span>
                <span className="font-mono font-semibold tabular-nums">{docCompletionPercent}%</span>
              </div>
              <div className="pb-3 border-b border-slate-800 flex justify-between text-sm">
                <span className="text-slate-400">Estimated Monthly EMI</span>
                <span className="font-mono font-semibold tabular-nums">{formatINR(estEmi)}</span>
              </div>
              <div className="pb-3 border-b border-slate-800 flex justify-between text-sm">
                <span className="text-slate-400">Projected DTI (with EMI)</span>
                <span className="font-mono font-semibold tabular-nums">{estDti}%</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed mt-6">
            Sensitive demographic attributes and real government identifiers are strictly excluded from the ML risk model.
          </p>
        </div>
      </form>
    </div>
  );
}

export function LoanRepaymentPage() {
  const { user, apiFetch, notify, navigate } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<string>('');
  const [amount, setAmount] = useState('5000');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function refresh() {
    const [loanRes, repRes] = await Promise.all([
      apiFetch<{ loans: LoanRecord[] }>('/api/loans'),
      apiFetch<{ repayments: RepaymentRecord[] }>('/api/repayments'),
    ]);
    setLoans(loanRes.loans);
    setRepayments(repRes.repayments);
    const active = loanRes.loans.find((l) => l.status === 'Disbursed') || loanRes.loans[0];
    if (active && !selectedLoanId) {
      setSelectedLoanId(active.id);
    }
  }

  useEffect(() => {
    refresh()
      .catch((err: any) => notify('error', err.message))
      .finally(() => setLoading(false));
  }, []);

  const selectedLoan = loans.find((l) => l.id === selectedLoanId) || null;

  async function handleRepay(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLoan || !user) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        loan: LoanRecord;
        repayment: {
          id: string;
          amount: number;
          remainingBalance: number;
          contractTxHash: string;
          createdAt: string;
        };
        ledgerBlock: { txId: string };
      }>(`/api/loans/${selectedLoan.id}/repay`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(amount) }),
      });

      void syncRepaymentToFirestore({
        id: res.repayment.id,
        loanId: selectedLoan.id,
        borrowerId: user.id,
        amount: res.repayment.amount,
        remainingBalance: res.repayment.remainingBalance,
        contractTxHash: res.repayment.contractTxHash,
        createdAt: res.repayment.createdAt,
      });

      notify(
        'success',
        `Repayment of ${formatINR(Number(amount))} confirmed! Remaining balance: ${formatINR(
          res.loan.outstandingBalance
        )} (Block ${res.ledgerBlock.txId}).`
      );
      await refresh();
    } catch (err: any) {
      notify('error', err.message || 'Repayment reverted by smart contract.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  const repayableLoans = loans.filter((l) => l.status === 'Disbursed' || l.status === 'Repaid');

  return (
    <div className="space-y-6">
      {repayableLoans.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h3 className="font-display text-lg font-bold text-slate-900">No Disbursed Loans Active</h3>
          <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
            Repayments become available once a lender approves and executes smart-contract disbursement for your loan.
          </p>
          <button
            type="button"
            onClick={() => navigate('borrower-dashboard')}
            className="mt-5 px-4 py-2 rounded-lg bg-[#0A1628] text-white text-sm font-medium"
          >
            Back to Borrower Overview
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Execute Loan Repayment</h2>
              <p className="text-xs text-slate-500 mt-1">
                Calls <code className="font-mono text-blue-600">recordRepayment()</code> on FinTrustLoanManager.sol
                and logs a SHA-256 ledger block.
              </p>
            </div>

            <div>
              <label htmlFor="repay-loan-select" className="block text-sm font-medium text-slate-700 mb-1">
                Select Disbursed Loan
              </label>
              <select
                id="repay-loan-select"
                value={selectedLoanId}
                onChange={(e) => setSelectedLoanId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {repayableLoans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id} — {formatINR(l.outstandingBalance)} remaining ({l.status})
                  </option>
                ))}
              </select>
            </div>

            {selectedLoan && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Principal</span>
                  <span className="font-mono tabular-nums font-medium">{formatINR(selectedLoan.requestedAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Repaid</span>
                  <span className="font-mono tabular-nums text-emerald-700 font-medium">
                    {formatINR(selectedLoan.totalRepaid)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200">
                  <span className="font-semibold text-slate-900">Outstanding Balance</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700">
                    {formatINR(selectedLoan.outstandingBalance)}
                  </span>
                </div>
              </div>
            )}

            <form onSubmit={handleRepay} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="repay-amount" className="text-sm font-medium text-slate-700">
                    Repayment Amount (₹)
                  </label>
                  <button
                    type="button"
                    onClick={() => setAmount('5000')}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Preset ₹5,000
                  </button>
                </div>
                <input
                  id="repay-amount"
                  type="number"
                  min={1}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedLoan || selectedLoan.status === 'Repaid'}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {selectedLoan?.status === 'Repaid'
                    ? 'Loan Fully Repaid'
                    : submitting
                      ? 'Executing Smart Contract...'
                      : 'Submit Repayment'}
                </span>
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            <h3 className="font-display text-base font-bold text-slate-900 mb-4">Verified Repayment History</h3>
            {repayments.length === 0 ? (
              <p className="text-sm text-slate-500">No repayments recorded yet for this account.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="pb-3 font-medium">Loan ID</th>
                      <th className="pb-3 font-medium text-right">Paid</th>
                      <th className="pb-3 font-medium text-right">New Balance</th>
                      <th className="pb-3 font-medium pl-4">Contract Tx Hash</th>
                      <th className="pb-3 font-medium">Ledger Block</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {repayments.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 font-mono text-xs text-slate-900">{r.loan_id}</td>
                        <td className="py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          {formatINR(r.amount)}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-slate-900">
                          {formatINR(r.remaining_balance)}
                        </td>
                        <td className="py-3 pl-4 font-mono text-xs text-slate-500 truncate max-w-[140px]">
                          {r.contract_tx_hash.slice(0, 14)}...
                        </td>
                        <td className="py-3 font-mono text-xs text-blue-600">{r.ledger_tx_id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

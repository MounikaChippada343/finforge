import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileCheck2,
  FileSignature,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useAuthImageUrl } from '../lib/webauthn';
import {
  DocumentAuditEvent,
  IpfsDocumentRecord,
  LoanRecord,
  RepaymentRecord,
  SignatureAuditEvent,
  SignatureRecord,
  StoredDocumentRecord,
} from '../types';
import { formatINR, LoanStatusLabel, RiskCategoryLabel } from '../components/StatusText';

export function LenderDashboardPage() {
  const { apiFetch, navigate, notify } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [repayments, setRepayments] = useState<RepaymentRecord[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadPortfolio = useCallback(
    async (silent = true) => {
      if (!silent) setRefreshing(true);
      try {
        const [loanRes, repRes] = await Promise.all([
          apiFetch<{ loans: LoanRecord[] }>('/api/loans'),
          apiFetch<{ repayments: RepaymentRecord[] }>('/api/repayments'),
        ]);
        setLoans(loanRes.loans);
        setRepayments(repRes.repayments);
      } catch (err: any) {
        if (!silent) notify('error', err.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch, notify]
  );

  useEffect(() => {
    void loadPortfolio(false);
    const intervalId = window.setInterval(() => {
      void loadPortfolio(true);
    }, 8000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadPortfolio(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [loadPortfolio]);

  const totalApps = loans.length;
  const pendingApps = loans.filter((l) => l.status === 'Pending').length;
  const approvedOrDisbursed = loans.filter(
    (l) => l.status === 'Approved' || l.status === 'Disbursed' || l.status === 'Repaid'
  ).length;
  const rejectedApps = loans.filter((l) => l.status === 'Rejected').length;

  const riskDist = [
    { name: 'Low Risk', value: loans.filter((l) => l.riskCategory === 'Low Risk').length, color: '#16a34a' },
    { name: 'Medium Risk', value: loans.filter((l) => l.riskCategory === 'Medium Risk').length, color: '#d97706' },
    { name: 'High Risk', value: loans.filter((l) => l.riskCategory === 'High Risk').length, color: '#dc2626' },
  ].filter((d) => d.value > 0);

  const filtered = loans.filter((l) => {
    const matchStatus = filter === 'ALL' || l.status === filter;
    const matchSearch =
      !search.trim() ||
      l.id.toLowerCase().includes(search.toLowerCase()) ||
      l.borrowerName.toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchSearch;
  });

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">Lender Portfolio & Underwriting</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Inspect borrower cash-flow metrics, AI credit risk scores, smart-contract disbursements, and repayments.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadPortfolio(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('lender-review')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold whitespace-nowrap"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Open Review Queue</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Applications</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-2 tabular-nums">{totalApps}</p>
          <p className="text-xs text-slate-400 mt-1">Across all risk tiers</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Pending Applications</p>
          <p className="font-mono text-2xl font-semibold text-amber-700 mt-2 tabular-nums">{pendingApps}</p>
          <p className="text-xs text-slate-400 mt-1">Awaiting decision</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Approved & Disbursed</p>
          <p className="font-mono text-2xl font-semibold text-emerald-700 mt-2 tabular-nums">
            {approvedOrDisbursed}
          </p>
          <p className="text-xs text-slate-400 mt-1">Active credit lines</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Rejected Loans</p>
          <p className="font-mono text-2xl font-semibold text-red-700 mt-2 tabular-nums">{rejectedApps}</p>
          <p className="text-xs text-slate-400 mt-1">Blocked by underwriting</p>
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-bold text-slate-900">Portfolio Risk Distribution</h3>
          <p className="text-xs text-slate-500 mb-4">Random Forest predictions across submitted applications</p>
          <div className="h-56">
            {riskDist.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">No loan data</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={riskDist} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={3}>
                    {riskDist.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="flex justify-center gap-6 text-xs text-slate-600 mt-2">
            {riskDist.map((d) => (
              <span key={d.name} className="font-medium">
                {d.name}: <span className="font-mono font-semibold">{d.value}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-bold text-slate-900">Loan Principal vs Repayments</h3>
          <p className="text-xs text-slate-500 mb-4">Monitoring disbursed exposure and collections</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={loans.map((l) => ({
                  id: l.id,
                  Principal: l.requestedAmount,
                  Repaid: l.totalRepaid,
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="id" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Bar dataKey="Principal" fill="#0A1628" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Repaid" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Applications Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <h3 className="font-display text-base font-bold text-slate-900">Recent Loan Activities</h3>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search borrower or ID..."
                className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {['ALL', 'Pending', 'Approved', 'Disbursed', 'Rejected'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'ALL' ? 'All' : tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="pb-3 font-medium">Loan ID</th>
                <th className="pb-3 font-medium">Borrower</th>
                <th className="pb-3 font-medium text-right">Amount</th>
                <th className="pb-3 font-medium text-right">Balance</th>
                <th className="pb-3 font-medium pl-4">AI Risk</th>
                <th className="pb-3 font-medium">Status</th>
                <th className="pb-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((loan) => (
                <tr key={loan.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 font-mono text-xs font-semibold text-slate-900">{loan.id}</td>
                  <td className="py-3.5">
                    <div className="font-medium text-slate-900">{loan.borrowerName}</div>
                    <div className="text-[11px] font-mono text-slate-400 truncate max-w-[180px]">
                      {loan.borrowerDid}
                    </div>
                  </td>
                  <td className="py-3.5 text-right font-mono tabular-nums text-slate-900">
                    {formatINR(loan.requestedAmount)}
                  </td>
                  <td className="py-3.5 text-right font-mono tabular-nums text-slate-600">
                    {formatINR(loan.outstandingBalance)}
                  </td>
                  <td className="py-3.5 pl-4">
                    <RiskCategoryLabel risk={loan.riskCategory} />
                  </td>
                  <td className="py-3.5">
                    <LoanStatusLabel status={loan.status} />
                  </td>
                  <td className="py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => navigate('lender-review', loan.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#0A1628] hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {repayments.length > 0 && (
          <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 flex justify-between">
            <span>Total monitored repayments logged: {repayments.length}</span>
            <span className="font-mono font-semibold text-slate-700">
              Collected: {formatINR(repayments.reduce((s, r) => s + r.amount, 0))}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function LoanReviewPage() {
  const { user, token, apiFetch, selectedLoanId, navigate, notify } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [verificationDocs, setVerificationDocs] = useState<StoredDocumentRecord[]>([]);
  const [borrowerSignature, setBorrowerSignature] = useState<SignatureRecord | null>(null);
  const [signatureAuditEvents, setSignatureAuditEvents] = useState<SignatureAuditEvent[]>([]);
  const [documentAuditEvents, setDocumentAuditEvents] = useState<DocumentAuditEvent[]>([]);
  const [agreementError, setAgreementError] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);

  const borrowerSigImgUrl = useAuthImageUrl(borrowerSignature?.previewUrl, token);

  const loadDocsForLoan = useCallback(
    async (id: string) => {
      if (!id) return;
      setAgreementError(null);
      try {
        const detail = await apiFetch<{
          verificationDocuments: StoredDocumentRecord[];
          borrowerSignature: SignatureRecord | null;
          signatureAuditEvents: SignatureAuditEvent[];
          documentAuditEvents: DocumentAuditEvent[];
        }>(`/api/loans/${id}`);
        setVerificationDocs(detail.verificationDocuments || []);
        setBorrowerSignature(detail.borrowerSignature || null);
        setSignatureAuditEvents(detail.signatureAuditEvents || []);
        setDocumentAuditEvents(detail.documentAuditEvents || []);
      } catch {
        setVerificationDocs([]);
        setBorrowerSignature(null);
        setSignatureAuditEvents([]);
        setDocumentAuditEvents([]);
      }
    },
    [apiFetch]
  );

  const refresh = useCallback(
    async (silent = true) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await apiFetch<{ loans: LoanRecord[] }>('/api/loans');
        setLoans(res.loans);
        const chosen =
          (selectedLoanId && res.loans.find((l) => l.id === selectedLoanId)) ||
          res.loans.find((l) => l.status === 'Pending') ||
          res.loans[0];
        const targetId = activeId || chosen?.id || '';
        if (targetId) {
          if (!activeId) setActiveId(targetId);
          await loadDocsForLoan(targetId);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [activeId, apiFetch, loadDocsForLoan, selectedLoanId]
  );

  useEffect(() => {
    refresh(false)
      .catch((err: any) => notify('error', err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (selectedLoanId && selectedLoanId !== activeId) {
      setActiveId(selectedLoanId);
    }
  }, [selectedLoanId]);

  useEffect(() => {
    if (activeId) {
      void loadDocsForLoan(activeId);
    }
  }, [activeId, loadDocsForLoan]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refresh(true);
    }, 8000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refresh(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [refresh]);

  const loan = loans.find((l) => l.id === activeId) || null;

  async function handleReviewDocument(docId: string, status: 'Under Review' | 'Verified' | 'Rejected') {
    try {
      await apiFetch(`/api/documents/${docId}/review`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      await loadDocsForLoan(activeId);
      notify('success', `Document marked as ${status}.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function previewBorrowerDoc(docId: string) {
    try {
      const res = await fetch(`/api/documents/file/${docId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to load document.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleDecision(decision: 'Approved' | 'Rejected') {
    if (!loan) return;
    if (reason.trim().length < 4) {
      notify('error', 'Please enter a clear underwriting reason before submitting.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/loans/${loan.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      });
      notify('success', `Loan ${loan.id} marked ${decision} in Smart Contract and Blockchain Ledger.`);
      setReason('');
      await refresh();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateSignedPdf() {
    if (!loan) return;
    setGeneratingPdf(true);
    setAgreementError(null);
    try {
      const res = await fetch('/api/ipfs/generate-agreement', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ loanId: loan.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Unable to generate signed loan confirmation PDF.';
        setAgreementError(msg);
        notify('error', msg);
        return;
      }
      const docMeta = data.document as IpfsDocumentRecord;
      notify('success', `Generated signed loan confirmation PDF (${docMeta.cid.slice(0, 16)}...)`);
      await refresh();
    } catch (err: any) {
      setAgreementError(err.message);
      notify('error', err.message);
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function downloadSignedAgreement(cid: string, loanId: string) {
    try {
      const res = await fetch(`/api/ipfs/retrieve/${cid}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Unable to download signed agreement PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${loanId}-agreement.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleDisburse() {
    if (!loan) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ contractReceipt: { txHash: string } }>(`/api/loans/${loan.id}/disburse`, {
        method: 'POST',
      });
      notify(
        'success',
        `Simulated disbursement executed! Contract Tx: ${res.contractReceipt.txHash.slice(0, 16)}...`
      );
      await refresh();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">Loan Approval & Disbursement Console</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Evaluate borrower ratios, verify uploaded documents, record decisions, and trigger Solidity disbursement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void refresh(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>
          <select
            aria-label="Select loan to review"
            value={activeId}
            onChange={(e) => setActiveId(e.target.value)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono bg-white"
          >
            {loans.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id} · {l.borrowerName} ({l.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!loan ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          No loan applications available to review.
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Borrower Financials & AI Risk */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {loan.borrowerName} · <span className="font-mono text-base">{loan.id}</span>
                  </h3>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">{loan.borrowerDid}</p>
                </div>
                <div className="flex items-center gap-4">
                  <RiskCategoryLabel risk={loan.riskCategory} />
                  <LoanStatusLabel status={loan.status} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Requested Principal</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {formatINR(loan.requestedAmount)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Monthly Income</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {formatINR(loan.monthlyIncome)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Existing Monthly Debt</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {formatINR(loan.existingMonthlyDebt)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Repayment Score</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {loan.repaymentHistoryScore} / 100
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Tenure / Est. EMI</p>
                  <p className="font-mono font-bold text-slate-900 mt-1 tabular-nums">
                    {loan.loanTenureMonths}m · {formatINR(loan.riskPrediction.proposedEmi)}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Debt-to-Income</p>
                  <p className="font-mono font-bold text-blue-700 mt-1 tabular-nums">
                    {(loan.riskPrediction.debtToIncomeRatio * 100).toFixed(1)}%
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-1.5">AI Model Assessment Explanation</h4>
                <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-4 leading-relaxed">
                  {loan.riskPrediction.explanation}
                </p>
              </div>
            </div>

            {/* Borrower Uploaded Verification Documents with AI Inspection Metadata */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-blue-600" />
                  <span>Borrower Verification Documents (AI OCR &amp; Underwriting)</span>
                </h3>
                <span className="text-xs font-mono text-slate-500">{verificationDocs.length} file(s)</span>
              </div>

              {verificationDocs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No uploaded verification documents attached to this borrower account.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="pb-2.5 pr-3 font-medium">Required</th>
                        <th className="pb-2.5 pr-3 font-medium">Filename</th>
                        <th className="pb-2.5 pr-3 font-medium">Detected Type</th>
                        <th className="pb-2.5 pr-3 font-medium">Format</th>
                        <th className="pb-2.5 pr-3 font-medium">Confidence</th>
                        <th className="pb-2.5 pr-3 font-medium">OCR</th>
                        <th className="pb-2.5 pr-3 font-medium">Status</th>
                        <th className="pb-2.5 pr-3 font-medium">Rejection Reason</th>
                        <th className="pb-2.5 pr-3 font-medium">Uploaded</th>
                        <th className="pb-2.5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {verificationDocs.map((doc) => (
                        <tr key={doc.id} className={doc.status === 'Rejected' ? 'bg-red-50/40' : ''}>
                          <td className="py-3 pr-3 font-semibold text-slate-900">
                            {doc.required_category || doc.doc_type}
                          </td>
                          <td className="py-3 pr-3 font-mono text-slate-700 max-w-[150px] break-all">
                            <div>{doc.file_name}</div>
                            {doc.ocr_text_preview && (
                              <div className="text-[10px] text-slate-400 truncate max-w-[140px]" title={doc.ocr_text_preview}>
                                OCR: {doc.ocr_text_preview}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-slate-800">{doc.detected_category || '—'}</td>
                          <td className="py-3 pr-3 font-mono uppercase text-slate-500">
                            {doc.mime_type.replace('application/', '').replace('image/', '')}
                          </td>
                          <td className="py-3 pr-3 font-mono text-slate-800">
                            {typeof doc.ai_confidence === 'number' ? `${Math.round(doc.ai_confidence * 100)}%` : '—'}
                          </td>
                          <td className="py-3 pr-3 font-mono text-slate-600">{doc.ocr_status || '—'}</td>
                          <td
                            className={`py-3 pr-3 font-semibold whitespace-nowrap ${
                              doc.status === 'Verified'
                                ? 'text-emerald-700'
                                : doc.status === 'Rejected'
                                  ? 'text-red-700'
                                  : 'text-blue-700'
                            }`}
                          >
                            {doc.status}
                          </td>
                          <td className="py-3 pr-3 text-red-700 max-w-[180px]">{doc.rejection_reason || '—'}</td>
                          <td className="py-3 pr-3 font-mono text-slate-500 whitespace-nowrap">
                            {new Date(doc.uploaded_at).toLocaleDateString()}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => previewBorrowerDoc(doc.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 font-semibold text-blue-600"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Inspect</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewDocument(doc.id, 'Verified')}
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                              >
                                Verify
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewDocument(doc.id, 'Rejected')}
                                className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold"
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {documentAuditEvents.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-1.5">
                  <p className="text-xs font-bold text-slate-800">Document AI &amp; Review Audit History</p>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {documentAuditEvents.slice(0, 8).map((ev) => (
                      <div key={ev.id} className="text-[11px] flex justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
                        <div>
                          <span className="font-mono font-semibold text-slate-800">{ev.file_name}</span> →{' '}
                          <span className={ev.status === 'Rejected' ? 'text-red-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                            {ev.classification_result} ({ev.status})
                          </span>
                          {ev.reason ? <span className="text-slate-600"> · {ev.reason}</span> : null}
                        </div>
                        <span className="font-mono text-slate-400 whitespace-nowrap shrink-0">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Borrower & Lender Signature Verification Panel */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileSignature className="w-4 h-4 text-blue-600" />
                  <span>Borrower &amp; Lender Signature Status</span>
                </h3>
                <span
                  className={`text-xs font-mono font-bold ${
                    borrowerSignature?.status === 'Verified'
                      ? 'text-emerald-700'
                      : borrowerSignature?.status === 'Uploaded'
                        ? 'text-blue-700'
                        : 'text-amber-700'
                  }`}
                >
                  Borrower: {borrowerSignature?.status || 'Not Uploaded'}
                </span>
              </div>

              {borrowerSignature ? (
                <div className="grid sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-5 p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center min-h-[90px]">
                    {borrowerSigImgUrl ? (
                      <img
                        src={borrowerSigImgUrl}
                        alt="Borrower signature preview"
                        className="max-h-16 max-w-full object-contain bg-white p-1 rounded border border-slate-200"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">Loading signature image...</span>
                    )}
                  </div>
                  <div className="sm:col-span-7 text-xs space-y-1 font-mono text-slate-700">
                    <div>Signature ID: {borrowerSignature.id} ({borrowerSignature.fileName})</div>
                    <div>Uploaded: {new Date(borrowerSignature.uploadedAt).toLocaleString()}</div>
                    <div className="truncate">Image SHA-256: {borrowerSignature.sha256Hex}</div>
                    <div>
                      Consent Recorded:{' '}
                      {borrowerSignature.consentConfirmed
                        ? `Yes (${new Date(borrowerSignature.consentTimestamp || borrowerSignature.verifiedAt).toLocaleString()})`
                        : 'Pending explicit borrower consent'}
                    </div>
                    {(borrowerSignature.integritySealHex || borrowerSignature.signatureDigestHex) && (
                      <div className="truncate text-emerald-700">
                        Integrity Seal: {borrowerSignature.integritySealHex || borrowerSignature.signatureDigestHex}
                      </div>
                    )}
                    <div>Lender Execution Identity: {user?.fullName} ({user?.did.slice(0, 22)}...)</div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>Borrower signature missing:</strong> The borrower has not uploaded their PNG, JPG, or PDF
                    signature yet. Generating a signed loan confirmation PDF is blocked until the borrower uploads
                    their signature.
                  </span>
                </div>
              )}

              {signatureAuditEvents.length > 0 && (
                <div className="text-[11px] text-slate-600 pt-2 border-t border-slate-100">
                  Latest signature event: <span className="font-mono font-semibold">{signatureAuditEvents[0].action}</span> —{' '}
                  {signatureAuditEvents[0].details}
                </div>
              )}
            </div>
          </div>

          {/* Decision & Smart Contract Disbursement Actions */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6 h-fit">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">Underwriting Decision</h3>
              <p className="text-xs text-slate-500 mt-1">
                Decisions update FinTrustLoanManager.sol and seal an immutable ledger block.
              </p>
            </div>

            {loan.status === 'Pending' ? (
              <div className="space-y-4">
                <div>
                  <label htmlFor="decision-reason" className="block text-sm font-medium text-slate-700 mb-1">
                    Reason for Approval or Rejection
                  </label>
                  <textarea
                    id="decision-reason"
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g., Verified low DTI, KYC documents confirmed, and strong repayment score."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setReason(
                        `Approved: ${loan.riskCategory} rating with ${(
                          loan.riskPrediction.debtToIncomeRatio * 100
                        ).toFixed(1)}% DTI and verified borrower documents.`
                      )
                    }
                    className="text-xs font-medium text-blue-600 hover:underline"
                  >
                    Autofill Approval Reason
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecision('Approved')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Approve Loan</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDecision('Rejected')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Reject Loan</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-sm">
                <div className="font-semibold text-slate-900">Recorded Decision: {loan.status}</div>
                <p className="text-slate-600 text-xs">{loan.decisionReason || 'No note recorded.'}</p>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <h4 className="font-display text-sm font-bold text-slate-900">
                Smart Contract Simulated Disbursement
              </h4>
              <p className="text-xs text-slate-500">
                Calls <code className="font-mono text-blue-600">disburseLoan(&quot;{loan.id}&quot;)</code>. Solidity
                enforces Approved status and blocks duplicate or rejected disbursements.
              </p>

              <button
                type="button"
                disabled={busy || loan.status !== 'Approved'}
                onClick={handleDisburse}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-sm font-semibold transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>
                  {loan.status === 'Disbursed' || loan.status === 'Repaid'
                    ? 'Already Disbursed'
                    : loan.status === 'Approved'
                      ? `Disburse ${formatINR(loan.requestedAmount)} via Smart Contract`
                      : 'Approval Required Before Disbursement'}
                </span>
              </button>

              {(loan.status === 'Approved' || loan.status === 'Disbursed') && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={generatingPdf}
                    onClick={handleGenerateSignedPdf}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0A1628] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
                  >
                    <FileSignature className="w-3.5 h-3.5" />
                    <span>
                      {generatingPdf
                        ? 'Embedding Borrower Signature & Pinning PDF...'
                        : 'Generate Signed Confirmation PDF'}
                    </span>
                  </button>

                  {agreementError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-800">
                      {agreementError}
                    </div>
                  )}

                  {loan.ipfsCid && (
                    <button
                      type="button"
                      onClick={() => downloadSignedAgreement(loan.ipfsCid!, loan.id)}
                      className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Signed Agreement PDF</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => navigate('ipfs', loan.id)}
                    className="w-full py-2.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors"
                  >
                    Open IPFS Document Vault
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

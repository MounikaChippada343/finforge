import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { CreditPredictionResult, LoanRecord, ModelEvaluationReport } from '../types';
import { formatINR, RiskCategoryLabel } from '../components/StatusText';

export function AiRiskAssessmentPage() {
  const { apiFetch, selectedLoanId, notify } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [activeLoanId, setActiveLoanId] = useState<string>('');
  const [report, setReport] = useState<ModelEvaluationReport | null>(null);
  const [simPrediction, setSimPrediction] = useState<CreditPredictionResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  // Interactive what-if inputs
  const [simIncome, setSimIncome] = useState('65000');
  const [simAmount, setSimAmount] = useState('30000');
  const [simDebt, setSimDebt] = useState('5000');
  const [simHistory, setSimHistory] = useState('88');
  const [simTenure, setSimTenure] = useState('12');
  const [simStability, setSimStability] = useState('3');

  useEffect(() => {
    async function load() {
      try {
        const [loansRes, reportRes] = await Promise.all([
          apiFetch<{ loans: LoanRecord[] }>('/api/loans'),
          apiFetch<ModelEvaluationReport>('/api/ml/report'),
        ]);
        setLoans(loansRes.loans);
        setReport(reportRes);
        const preferred =
          (selectedLoanId && loansRes.loans.find((l) => l.id === selectedLoanId)) || loansRes.loans[0];
        if (preferred) {
          setActiveLoanId(preferred.id);
        }
      } catch (err: any) {
        notify('error', err.message || 'Failed to load AI assessment.');
      }
    }
    load();
  }, [apiFetch, selectedLoanId, notify]);

  const selectedLoan = loans.find((l) => l.id === activeLoanId) || null;
  const displayedPrediction = simPrediction || selectedLoan?.riskPrediction || null;

  async function runSimulator(e: React.FormEvent) {
    e.preventDefault();
    setSimLoading(true);
    try {
      const res = await apiFetch<{ prediction: CreditPredictionResult }>('/api/ml/predict', {
        method: 'POST',
        body: JSON.stringify({
          monthlyIncome: Number(simIncome),
          requestedAmount: Number(simAmount),
          existingMonthlyDebt: Number(simDebt),
          repaymentHistoryScore: Number(simHistory),
          loanTenureMonths: Number(simTenure),
          employmentStability: Number(simStability),
        }),
      });
      setSimPrediction(res.prediction);
      notify('info', `Simulated prediction: ${res.prediction.riskCategory}`);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setSimLoading(false);
    }
  }

  const probData = displayedPrediction
    ? [
        { name: 'Low Risk', value: Math.round(displayedPrediction.probabilities.low * 100), color: '#16a34a' },
        { name: 'Medium Risk', value: Math.round(displayedPrediction.probabilities.medium * 100), color: '#d97706' },
        { name: 'High Risk', value: Math.round(displayedPrediction.probabilities.high * 100), color: '#dc2626' },
      ]
    : [];

  return (
    <div className="space-y-8">
      {/* Loan Selector & Active Prediction Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            Explainable Random Forest Credit Risk Engine
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Trained on 1,200 synthetic non-sensitive financial records (15 CART Decision Trees, Gini impurity).
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {loans.length > 0 && (
            <select
              aria-label="Select loan application"
              value={activeLoanId}
              onChange={(e) => {
                setActiveLoanId(e.target.value);
                setSimPrediction(null);
              }}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white font-mono"
            >
              {loans.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id} · {l.borrowerName} ({formatINR(l.requestedAmount)})
                </option>
              ))}
            </select>
          )}
          {simPrediction && (
            <button
              type="button"
              onClick={() => setSimPrediction(null)}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 whitespace-nowrap"
            >
              Reset to Saved Loan
            </button>
          )}
        </div>
      </div>

      {displayedPrediction ? (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Prediction Result + Explanation */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">
                  {simPrediction ? 'Live What-If Simulation Output' : `Stored Assessment for ${selectedLoan?.id}`}
                </p>
                <div className="mt-1.5 flex items-center gap-3">
                  <RiskCategoryLabel risk={displayedPrediction.riskCategory} />
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs font-mono text-slate-600">
                    {displayedPrediction.treesVoted} Ensemble Trees Voted
                  </span>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Projected DTI (with EMI)</p>
                <p className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {(displayedPrediction.debtToIncomeRatio * 100).toFixed(1)}%
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-1.5">Why This Risk Category Was Assigned</h3>
              <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-4">
                {displayedPrediction.explanation}
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Factor-by-Factor Impact Breakdown</h3>
              <div className="space-y-2.5">
                {displayedPrediction.featureImpacts.map((f) => (
                  <div
                    key={f.feature}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {f.impactDirection === 'positive' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : f.impactDirection === 'neutral' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span className="text-sm font-semibold text-slate-900">{f.label}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 pl-6">{f.note}</p>
                    </div>
                    <div className="pl-6 sm:pl-0 text-left sm:text-right shrink-0">
                      <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {f.valueDisplay}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        Model Weight {(f.importanceWeight * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Probability Chart + Live Simulator */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="font-display text-base font-bold text-slate-900 mb-1">
                Ensemble Vote Distribution (%)
              </h3>
              <p className="text-xs text-slate-500 mb-4">Share of decision trees predicting each risk tier</p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={probData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={92} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v: any) => `${v}%`} />
                    <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                      {probData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <form onSubmit={runSimulator} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-blue-600" />
                <h3 className="font-display text-base font-bold text-slate-900">Test Model Live (What-If)</h3>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Monthly Income (₹)</span>
                  <input
                    type="number"
                    value={simIncome}
                    onChange={(e) => setSimIncome(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Loan Amount (₹)</span>
                  <input
                    type="number"
                    value={simAmount}
                    onChange={(e) => setSimAmount(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Existing Debt (₹)</span>
                  <input
                    type="number"
                    value={simDebt}
                    onChange={(e) => setSimDebt(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Repayment Score (0-100)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={simHistory}
                    onChange={(e) => setSimHistory(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Tenure (Months)</span>
                  <input
                    type="number"
                    min={3}
                    max={60}
                    value={simTenure}
                    onChange={(e) => setSimTenure(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600 font-medium">Stability (0-3)</span>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={simStability}
                    onChange={(e) => setSimStability(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={simLoading}
                className="w-full py-2.5 rounded-lg bg-[#0A1628] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
              >
                {simLoading ? 'Scoring...' : 'Run Random Forest Classifier'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
          Submit a loan application or use the What-If simulator below to inspect live ML credit risk predictions.
        </div>
      )}

      {/* Model Evaluation Report & Confusion Matrix */}
      {report && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <BrainCircuit className="w-5 h-5 text-blue-600" />
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Model Evaluation & Validation Report
                </h3>
                <p className="text-xs text-slate-500">
                  {report.modelType} · {report.trainSize} Train / {report.testSize} Held-Out Test Samples
                </p>
              </div>
            </div>
            <div className="text-left md:text-right">
              <span className="text-xs text-slate-500">Test Set Accuracy</span>
              <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {(report.accuracy * 100).toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            {/* 3x3 Confusion Matrix */}
            <div className="lg:col-span-6">
              <h4 className="text-sm font-semibold text-slate-900 mb-3">
                3×3 Confusion Matrix (Actual Rows vs Predicted Columns)
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2.5 text-left border-b border-slate-200">Actual \ Predicted</th>
                      {report.classes.map((c) => (
                        <th key={c} className="p-2.5 text-center border-b border-slate-200">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.confusionMatrix.map((row, rIdx) => (
                      <tr key={report.classes[rIdx]} className="border-b border-slate-100 last:border-b-0">
                        <td className="p-2.5 font-semibold text-slate-800 bg-slate-50/50">
                          {report.classes[rIdx]}
                        </td>
                        {row.map((val, cIdx) => (
                          <td
                            key={cIdx}
                            className={`p-2.5 text-center font-mono tabular-nums font-semibold ${
                              rIdx === cIdx ? 'bg-blue-50 text-blue-800' : 'text-slate-600'
                            }`}
                          >
                            {val}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 text-left font-medium">Class</th>
                      <th className="py-2 text-right font-medium">Precision</th>
                      <th className="py-2 text-right font-medium">Recall</th>
                      <th className="py-2 text-right font-medium">F1-Score</th>
                      <th className="py-2 text-right font-medium">Support</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.classMetrics.map((m) => (
                      <tr key={m.riskClass}>
                        <td className="py-2 font-medium text-slate-800">{m.riskClass}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{(m.precision * 100).toFixed(1)}%</td>
                        <td className="py-2 text-right font-mono tabular-nums">{(m.recall * 100).toFixed(1)}%</td>
                        <td className="py-2 text-right font-mono tabular-nums">{(m.f1Score * 100).toFixed(1)}%</td>
                        <td className="py-2 text-right font-mono tabular-nums">{m.support}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Global Feature Importances & Fairness */}
            <div className="lg:col-span-6 space-y-5">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-3">Global Gini Feature Importances</h4>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={report.featureImportances.map((f) => ({
                        name: f.label,
                        pct: Number((f.importance * 100).toFixed(1)),
                      }))}
                      layout="vertical"
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={165} tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: any) => `${v}%`} />
                      <Bar dataKey="pct" fill="#2563eb" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <h4 className="text-xs font-semibold text-slate-900">
                  Fairness Safeguard — Excluded Sensitive Attributes
                </h4>
                <p className="text-xs text-slate-600 mt-1">
                  {report.sensitiveAttributesExcluded.join(' · ')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

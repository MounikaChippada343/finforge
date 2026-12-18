import React from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceLayout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { WelcomeOnboardingPage } from './pages/WelcomeOnboardingPage';
import { ProfileWizardPage } from './pages/ProfileWizardPage';
import { IdentityVerificationPage } from './pages/IdentityVerificationPage';
import { BorrowerDashboardPage, LoanApplicationPage, LoanRepaymentPage } from './pages/BorrowerPages';
import { AiRiskAssessmentPage } from './pages/AiRiskPage';
import { BlockchainExplorerPage, IpfsDocumentsPage, SmartContractPage } from './pages/TrustInfraPages';
import { ProfileSettingsPage } from './pages/AdminAndProfilePages';
import { LenderAdminWorkspace } from './pages/LenderAdminWorkspace';
import { AuditorWorkspace } from './pages/AuditorWorkspace';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-red-200 rounded-xl p-6 space-y-3 text-center">
            <XCircle className="w-8 h-8 text-red-600 mx-auto" />
            <h1 className="font-display text-lg font-bold text-slate-900">Application Error</h1>
            <p className="text-sm text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#0A1628] text-white text-xs font-semibold"
            >
              Reload FinTrust
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ToastStack() {
  const { toasts, dismissToast } = useAuth();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2.5 p-3.5 rounded-xl border shadow-lg text-xs font-medium bg-white ${
            t.type === 'success'
              ? 'border-emerald-200 text-emerald-900'
              : t.type === 'error'
                ? 'border-red-200 text-red-900'
                : 'border-slate-200 text-slate-800'
          }`}
        >
          {t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : t.type === 'error' ? (
            <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-relaxed">{t.text}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

function FinTrustRouter() {
  const { user, authReady, activeRoute } = useAuth();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">Verifying FinTrust session...</div>
      </div>
    );
  }

  if (activeRoute === 'landing') return <LandingPage />;
  if (activeRoute === 'login') return <LoginPage />;
  if (activeRoute === 'register') return <RegisterPage />;

  if (!user) {
    return <LoginPage />;
  }

  // Strictly route by authoritative backend DB role across the 3 completely separate dashboards:
  if (user.role === 'auditor') {
    return <AuditorWorkspace />;
  }

  if (user.role === 'lender' || user.role === 'admin') {
    return <LenderAdminWorkspace />;
  }

  // Borrower Dashboard (preserved 100% unchanged)
  let page: React.ReactNode = null;
  switch (activeRoute) {
    case 'welcome-onboarding':
      page = <WelcomeOnboardingPage />;
      break;
    case 'profile-wizard':
      page = <ProfileWizardPage />;
      break;
    case 'identity-kyc':
      page = <IdentityVerificationPage />;
      break;
    case 'borrower-dashboard':
      page = <BorrowerDashboardPage />;
      break;
    case 'loan-apply':
      page = <LoanApplicationPage />;
      break;
    case 'ai-risk':
      page = <AiRiskAssessmentPage />;
      break;
    case 'blockchain':
      page = <BlockchainExplorerPage />;
      break;
    case 'smart-contract':
      page = <SmartContractPage />;
      break;
    case 'ipfs':
      page = <IpfsDocumentsPage />;
      break;
    case 'repay':
      page = <LoanRepaymentPage />;
      break;
    case 'profile':
      page = <ProfileSettingsPage />;
      break;
    default:
      page = user.profileStatus === 'INCOMPLETE' ? <WelcomeOnboardingPage /> : <BorrowerDashboardPage />;
  }

  return <WorkspaceLayout>{page}</WorkspaceLayout>;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <FinTrustRouter />
        <ToastStack />
      </AuthProvider>
    </AppErrorBoundary>
  );
}

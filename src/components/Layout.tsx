import React, { useState } from 'react';
import {
  Activity,
  Blocks,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileCode2,
  FileText,
  HardDrive,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  ShieldCheck,
  UserCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PageRoute, UserRole } from '../types';

interface NavItem {
  route: PageRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { route: 'borrower-dashboard', label: 'Borrower Overview', icon: LayoutDashboard, roles: ['borrower'] },
  { route: 'profile-wizard', label: 'Complete Profile', icon: UserCheck, roles: ['borrower', 'lender'] },
  { route: 'identity-kyc', label: 'Digital KYC', icon: ShieldCheck, roles: ['borrower', 'lender'] },
  { route: 'loan-apply', label: 'Apply for Loan', icon: FileText, roles: ['borrower'] },
  { route: 'repay', label: 'Loan Repayment', icon: CreditCard, roles: ['borrower'] },
  { route: 'lender-dashboard', label: 'Lender Overview', icon: LayoutDashboard, roles: ['lender'] },
  { route: 'lender-review', label: 'Approval & Review', icon: ClipboardCheck, roles: ['lender'] },
  { route: 'admin-dashboard', label: 'Auditor Console', icon: ShieldCheck, roles: ['admin'] },
  { route: 'ai-risk', label: 'AI Risk Engine', icon: Activity, roles: ['borrower', 'lender', 'admin'] },
  { route: 'blockchain', label: 'Blockchain Explorer', icon: Blocks, roles: ['borrower', 'lender', 'admin'] },
  { route: 'smart-contract', label: 'Smart Contracts', icon: FileCode2, roles: ['borrower', 'lender', 'admin'] },
  { route: 'ipfs', label: 'IPFS Documents', icon: HardDrive, roles: ['borrower', 'lender', 'admin'] },
  { route: 'profile', label: 'Profile & Settings', icon: UserCircle2, roles: ['borrower', 'lender', 'admin'] },
];

const ROUTE_TITLES: Record<PageRoute, string> = {
  landing: 'FinTrust',
  login: 'Sign In',
  register: 'Create Account',
  'welcome-onboarding': 'Onboarding Checklist',
  'profile-wizard': 'Multi-Step Profile Creation',
  'identity-kyc': 'Digital Identity & Demo KYC',
  'borrower-dashboard': 'Borrower Dashboard',
  'loan-apply': 'Loan Application & Documents',
  'ai-risk': 'AI Credit Risk Assessment',
  'lender-dashboard': 'Lender Portfolio Dashboard',
  'lender-review': 'Loan Approval & Underwriting',
  blockchain: 'Blockchain Transaction Explorer',
  'smart-contract': 'Solidity Smart Contract Console',
  ipfs: 'IPFS Document Storage',
  'admin-dashboard': 'Admin & Auditor Compliance Console',
  repay: 'Loan Repayment Schedule',
  profile: 'Profile & Verification Dashboard',
};

const DEMO_STEPS = [
  '1. Register a brand-new Borrower account (Name, Email, Password, Confirm Password, Role) — starts with INCOMPLETE profile.',
  '2. Click "Complete Your Profile" on the Welcome screen and complete all 4 Profile Wizard steps.',
  '3. Open Digital KYC, generate mock DEMO Aadhaar/PAN refs, upload a sample KYC PDF, sign the challenge, and enroll WebAuthn or Alternative MFA.',
  '4. Open Apply for Loan, upload all required employment-specific sample documents, accept Terms, and submit.',
  '5. Inspect the Random Forest AI Credit Risk score and the sealed LOAN_APPLIED & AI_RISK_ASSESSED blockchain blocks.',
  '6. Sign in as Lender (Meera Nair), verify borrower documents in Approval & Review, approve the loan, and trigger Smart Contract disbursement.',
  '7. Generate & anchor the PDF Loan Agreement to IPFS (CIDv1) and test borrower repayment + Auditor tamper detection.',
];

export function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { user, activeRoute, navigate, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoGuideOpen, setDemoGuideOpen] = useState(false);

  if (!user) return <>{children}</>;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  const roleDisplay =
    user.role === 'admin' ? 'Compliance Auditor' : user.role === 'lender' ? 'Institutional Lender' : 'Borrower Account';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0A1628] text-slate-100 shrink-0 border-r border-slate-800">
        <div className="h-16 px-6 flex items-center border-b border-slate-800/80">
          <button
            type="button"
            onClick={() => navigate('landing')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
          >
            <Scale className="w-5 h-5 text-blue-400 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              FinTrust
            </span>
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => navigate(item.route)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <button
            type="button"
            onClick={() => setDemoGuideOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap"
          >
            <HelpCircle className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Verification Walkthrough</span>
          </button>

          <div className="flex items-center gap-3 px-2 pt-2">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0 bg-slate-800"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center font-display text-sm font-bold shrink-0">
                {user.fullName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white truncate">{user.fullName}</p>
              <p className="text-xs text-slate-400 truncate">{roleDisplay}</p>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-slate-400 hover:text-white rounded-md hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-[#0A1628] text-slate-100 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-lg font-bold text-white">FinTrust</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.route;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => {
                      navigate(item.route);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 text-sm font-medium text-white"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">FinTrust Workspace</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {ROUTE_TITLES[activeRoute]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden md:inline text-xs font-mono text-slate-500 truncate max-w-[220px]">
              {user.did}
            </span>
            {user.role === 'borrower' && user.profileStatus !== 'COMPLETED' && activeRoute !== 'profile-wizard' && (
              <button
                type="button"
                onClick={() => navigate('profile-wizard')}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Complete Profile
              </button>
            )}
            {user.role === 'borrower' && user.profileStatus === 'COMPLETED' && activeRoute !== 'loan-apply' && (
              <button
                type="button"
                onClick={() => navigate('loan-apply')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Apply for Loan
              </button>
            )}
            {user.role === 'lender' && activeRoute !== 'lender-review' && (
              <button
                type="button"
                onClick={() => navigate('lender-review')}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Review Applications
              </button>
            )}
            {user.role === 'admin' && activeRoute !== 'blockchain' && (
              <button
                type="button"
                onClick={() => navigate('blockchain')}
                className="px-4 py-2 rounded-lg bg-[#0A1628] hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Verify Ledger
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Demo Journey Guide Modal */}
      {demoGuideOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 shadow-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  End-to-End Verification &amp; Lending Workflow
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Follow these sequential steps to verify onboarding, KYC, document gating, ML, and blockchain auditability.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDemoGuideOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-slate-700">
              {DEMO_STEPS.map((step) => (
                <li key={step} className="flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-6 pt-4 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setDemoGuideOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#0A1628] text-white text-sm font-medium hover:bg-slate-800"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

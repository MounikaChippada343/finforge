import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Blocks,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  Fingerprint,
  GitCommitHorizontal,
  Hash,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuditorSection } from '../types';

interface AuditorShellProps {
  activeSection: AuditorSection;
  onSelectSection: (section: AuditorSection) => void;
  onRefresh: () => void;
  refreshing: boolean;
  chainValid: boolean;
  lastSyncedAt: string;
  children: React.ReactNode;
}

interface AuditorNavGroup {
  group: string;
  items: Array<{
    id: AuditorSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

export function AuditorShell({
  activeSection,
  onSelectSection,
  onRefresh,
  refreshing,
  chainValid,
  lastSyncedAt,
  children,
}: AuditorShellProps) {
  const { user, logout, navigate } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navGroups: AuditorNavGroup[] = [
    {
      group: 'Audit Command',
      items: [{ id: 'overview', label: 'Auditor Dashboard', icon: LayoutDashboard }],
    },
    {
      group: 'Blockchain & Lifecycle',
      items: [
        { id: 'blockchain-explorer', label: 'Blockchain Explorer', icon: Blocks },
        { id: 'loan-transactions', label: 'All Loan Transactions', icon: ScrollText },
        { id: 'loan-timeline', label: 'Loan Timeline', icon: GitCommitHorizontal },
      ],
    },
    {
      group: 'Cryptographic Verification',
      items: [
        { id: 'transaction-verification', label: 'Transaction Verification', icon: ShieldCheck },
        { id: 'tamper-detection', label: 'Tamper Detection', icon: AlertTriangle },
        { id: 'hash-verification', label: 'Hash Verification', icon: Hash },
      ],
    },
    {
      group: 'Contract & Financial Audit',
      items: [
        { id: 'smart-contract-logs', label: 'Smart Contract Logs', icon: FileCode2 },
        { id: 'disbursement-audit', label: 'Disbursement Audit', icon: Banknote },
        { id: 'repayment-audit', label: 'Repayment Audit', icon: Wallet },
      ],
    },
    {
      group: 'Identity, Docs & Reports',
      items: [
        { id: 'identity-audit', label: 'Digital Identity Audit', icon: Fingerprint },
        { id: 'document-integrity', label: 'Document Integrity Verification', icon: FileCheck2 },
        { id: 'audit-reports', label: 'Audit Reports', icon: FileSpreadsheet },
        { id: 'system-logs', label: 'System Activity Logs', icon: Activity },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const activeLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activeSection)?.label || 'Auditor Dashboard';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#071326] text-slate-200 select-none">
      <div className="px-5 py-5 border-b border-slate-800/90 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('landing')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="font-display font-bold text-sm text-white tracking-tight">FinTrust AuditNode</div>
            <div className="text-[11px] text-blue-300 font-medium">Read-Only Security Desk</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-slate-400 hover:text-white p-1"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.group}>
            <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {group.group}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 opacity-90" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-800/90 space-y-2.5">
        <div className="px-2.5 py-2 rounded-lg bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white truncate">{user?.fullName}</span>
            <Lock className="w-3 h-3 text-blue-300 shrink-0" />
          </div>
          <div className="text-[11px] text-blue-300 truncate">{user?.email}</div>
          <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">{user?.did}</div>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F8FF] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 border-r border-slate-800 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full shadow-2xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Audit Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-7 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Open audit navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#071326] truncate">
                {activeLabel}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                Independent Cryptographic Compliance Portal · Read-Only · Synced {lastSyncedAt || 'just now'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded border text-[11px] font-semibold uppercase tracking-wide ${
                chainValid
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {chainValid ? 'Chain Verified' : 'Chain Alert'}
            </span>
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 uppercase">
              Read-Only Auditor
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-7 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}

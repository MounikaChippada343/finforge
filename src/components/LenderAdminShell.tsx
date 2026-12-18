import React, { useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Blocks,
  BrainCircuit,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  FileCode2,
  FileSignature,
  FileText,
  Fingerprint,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LenderAdminSection } from '../types';

interface LenderAdminShellProps {
  activeSection: LenderAdminSection;
  onSelectSection: (section: LenderAdminSection) => void;
  onRefresh: () => void;
  refreshing: boolean;
  pendingCount: number;
  unreadNotifications: number;
  lastSyncedAt: string;
  children: React.ReactNode;
}

interface NavGroup {
  group: string;
  items: Array<{
    id: LenderAdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }>;
}

export function LenderAdminShell({
  activeSection,
  onSelectSection,
  onRefresh,
  refreshing,
  pendingCount,
  unreadNotifications,
  lastSyncedAt,
  children,
}: LenderAdminShellProps) {
  const { user, logout, navigate } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navGroups: NavGroup[] = [
    {
      group: 'Executive Overview',
      items: [{ id: 'overview', label: 'Lender/Admin Dashboard', icon: LayoutDashboard }],
    },
    {
      group: 'Loan Underwriting',
      items: [
        { id: 'all-loans', label: 'All Loan Applications', icon: FileText },
        { id: 'pending-loans', label: 'Pending Applications', icon: Clock, badge: pendingCount },
        { id: 'approved-loans', label: 'Approved Loans', icon: CheckCircle2 },
        { id: 'rejected-loans', label: 'Rejected Loans', icon: XCircle },
      ],
    },
    {
      group: 'Risk & Compliance',
      items: [
        { id: 'borrowers', label: 'Borrower Management', icon: Users },
        { id: 'ai-risk', label: 'AI Risk Assessment Reports', icon: BrainCircuit },
        { id: 'documents', label: 'Document Verification', icon: FileCheck2 },
        { id: 'signatures', label: 'Signature Verification', icon: FileSignature },
        { id: 'identity', label: 'Identity Verification', icon: Fingerprint },
      ],
    },
    {
      group: 'Servicing & Ledger',
      items: [
        { id: 'agreements', label: 'Loan Agreement Management', icon: FileText },
        { id: 'disbursements', label: 'Loan Disbursement', icon: Banknote },
        { id: 'repayments', label: 'Repayment Monitoring', icon: Wallet },
        { id: 'payment-management', label: 'Payment Management', icon: CreditCard },
        { id: 'blockchain', label: 'Blockchain Transactions', icon: Blocks },
        { id: 'smart-contract', label: 'Smart Contract Activity', icon: FileCode2 },
      ],
    },
    {
      group: 'Operations',
      items: [
        { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const activeLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activeSection)?.label || 'Lender/Admin Dashboard';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0A1628] text-slate-200 select-none">
      <div className="px-5 py-5 border-b border-slate-800/90 flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('landing')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div>
            <div className="font-display font-bold text-sm text-white tracking-tight">FinTrust Institutional</div>
            <div className="text-[11px] text-blue-300 font-medium">Lender &amp; Admin Desk</div>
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
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0 opacity-90" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                          active ? 'bg-blue-800 text-white' : 'bg-slate-800 text-blue-300'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-800/90 space-y-2.5">
        <div className="px-2.5 py-2 rounded-lg bg-slate-900/90 border border-slate-800">
          <div className="text-xs font-semibold text-white truncate">{user?.fullName}</div>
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
    <div className="min-h-screen bg-[#F5F8FC] text-slate-900 flex">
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

      {/* Main Institutional Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-7 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0A1628] truncate">
                {activeLabel}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                FinTrust Credit Operations · Synchronized {lastSyncedAt || 'just now'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#1D4ED8] uppercase tracking-wide">
              Role: {user?.role === 'admin' ? 'Lender / Admin' : 'Lender / Admin'}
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

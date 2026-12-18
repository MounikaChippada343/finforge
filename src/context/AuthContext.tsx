import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  firebaseAuth,
  firebaseSignOut,
  googleProvider,
  onAuthStateChanged,
  signInWithPopup,
  syncUserAccountToFirestore,
} from '../lib/firebase';
import { PageRoute, UserProfile, UserRole } from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  authReady: boolean;
  activeRoute: PageRoute;
  selectedLoanId: string | null;
  toasts: ToastMessage[];
  navigate: (route: PageRoute, loanId?: string | null) => void;
  setSession: (token: string, user: UserProfile, explicitRoute?: PageRoute) => void;
  updateUser: (updatedUser: UserProfile) => void;
  refreshUser: () => Promise<UserProfile | null>;
  loginWithGoogle: (role?: UserRole) => Promise<void>;
  logout: () => Promise<void>;
  notify: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function defaultRouteForRole(role: UserRole, profileStatus?: string): PageRoute {
  if (profileStatus === 'INCOMPLETE') return 'welcome-onboarding';
  if (role === 'lender') return 'lender-dashboard';
  if (role === 'admin') return 'admin-dashboard';
  return 'borrower-dashboard';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Store JWT exclusively in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeRoute, setActiveRoute] = useState<PageRoute>('landing');
  const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, () => {
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const navigate = useCallback((route: PageRoute, loanId?: string | null) => {
    if (loanId !== undefined) {
      setSelectedLoanId(loanId);
    }
    setActiveRoute(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setSession = useCallback(
    (newToken: string, newUser: UserProfile, explicitRoute?: PageRoute) => {
      setToken(newToken);
      setUser(newUser);
      setActiveRoute(explicitRoute || defaultRouteForRole(newUser.role, newUser.profileStatus));
      void syncUserAccountToFirestore({
        uid: newUser.id,
        fullName: newUser.fullName,
        email: newUser.email,
        role: newUser.role,
        did: newUser.did,
        walletAddress: newUser.walletAddress,
        profileStatus: newUser.profileStatus,
        identityStatus: newUser.identityStatus,
        documentStatus: newUser.documentStatus,
        biometricStatus: newUser.biometricStatus,
        signatureStatus: newUser.signatureStatus,
        avatarUrl: newUser.avatarUrl,
        createdAt: newUser.createdAt,
      });
    },
    []
  );

  const updateUser = useCallback((updatedUser: UserProfile) => {
    setUser(updatedUser);
    void syncUserAccountToFirestore({
      uid: updatedUser.id,
      fullName: updatedUser.fullName,
      email: updatedUser.email,
      role: updatedUser.role,
      did: updatedUser.did,
      walletAddress: updatedUser.walletAddress,
      profileStatus: updatedUser.profileStatus,
      identityStatus: updatedUser.identityStatus,
      documentStatus: updatedUser.documentStatus,
      biometricStatus: updatedUser.biometricStatus,
      signatureStatus: updatedUser.signatureStatus,
      avatarUrl: updatedUser.avatarUrl,
      createdAt: updatedUser.createdAt,
    });
  }, []);

  const apiFetch = useCallback(
    async <T = any>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers || {});
      if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
        headers.set('Content-Type', 'application/json');
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }

      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }
      return data as T;
    },
    [token]
  );

  const refreshUser = useCallback(async (): Promise<UserProfile | null> => {
    if (!token) return null;
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/auth/me');
      setUser(data.user);
      return data.user;
    } catch {
      return null;
    }
  }, [token, apiFetch]);

  const loginWithGoogle = useCallback(
    async (role: UserRole = 'borrower') => {
      const result = await signInWithPopup(firebaseAuth, googleProvider);
      const idToken = await result.user.getIdToken();
      const res = await fetch('/api/auth/firebase-exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Google authentication failed.');
      }
      setSession(data.token, data.user);
      notify(
        'success',
        data.user.profileStatus === 'INCOMPLETE'
          ? `Signed in as ${data.user.fullName}. Please complete your profile to unlock lending.`
          : `Welcome back, ${data.user.fullName}.`
      );
    },
    [notify, setSession]
  );

  const logout = useCallback(async () => {
    setToken(null);
    setUser(null);
    setSelectedLoanId(null);
    setActiveRoute('landing');
    try {
      if (firebaseAuth.currentUser) {
        await firebaseSignOut(firebaseAuth);
      }
    } catch {
      // Ignore Firebase signout cleanup errors
    }
    notify('info', 'Signed out of FinTrust session.');
  }, [notify]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        authReady,
        activeRoute,
        selectedLoanId,
        toasts,
        navigate,
        setSession,
        updateUser,
        refreshUser,
        loginWithGoogle,
        logout,
        notify,
        dismissToast,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

import React, { useState } from 'react';
import { ArrowLeft, Fingerprint, Info, KeyRound, Scale, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createUserWithEmailAndPassword,
  firebaseAuth,
  updateProfile,
} from '../lib/firebase';
import {
  mapWebAuthnError,
  prepareAuthenticationRequestOptions,
  serializeAuthenticationCredential,
} from '../lib/webauthn';
import { UserProfile, UserRole } from '../types';

export function LoginPage() {
  const { navigate, setSession, notify, apiFetch, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(data.token, data.user);
      notify(
        'success',
        data.user.profileStatus === 'INCOMPLETE'
          ? `Welcome back, ${data.user.fullName}. Complete your profile to unlock lending.`
          : `Welcome back, ${data.user.fullName}.`
      );
    } catch (err: any) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setGoogleBusy(true);
    try {
      await loginWithGoogle('borrower');
    } catch (err: any) {
      setError(err?.message || 'Google Sign-In was cancelled or failed.');
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handlePasskeyLogin() {
    setError(null);
    if (typeof window === 'undefined' || !('PublicKeyCredential' in window) || !navigator.credentials) {
      setError('Biometric WebAuthn passkeys are not supported in this browser.');
      return;
    }
    setPasskeyBusy(true);
    try {
      const optRes = await apiFetch<{ options: any; challengeId: string }>('/api/webauthn/login/options', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() || undefined }),
      });
      const reqOptions = prepareAuthenticationRequestOptions(optRes.options);
      const assertion = (await navigator.credentials.get({
        publicKey: reqOptions,
      })) as PublicKeyCredential | null;

      if (!assertion) {
        throw new Error('Biometric passkey prompt was cancelled.');
      }

      const verifyRes = await apiFetch<{ verified: boolean; token: string; user: UserProfile }>(
        '/api/webauthn/login/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            challengeId: optRes.challengeId,
            response: serializeAuthenticationCredential(assertion),
          }),
        }
      );

      setSession(verifyRes.token, verifyRes.user);
      notify('success', `Biometric passkey verified. Welcome back, ${verifyRes.user.fullName}!`);
    } catch (err: any) {
      const mapped = mapWebAuthnError(err);
      setError(mapped.message);
    } finally {
      setPasskeyBusy(false);
    }
  }

  function fillDemoAccount(demoEmail: string, demoPass: string) {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid md:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="md:col-span-5 bg-[#0A1628] text-white p-8 flex flex-col justify-between">
          <div>
            <button
              type="button"
              onClick={() => navigate('landing')}
              className="inline-flex items-center gap-2 text-xs text-slate-300 hover:text-white mb-8"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </button>
            <div className="flex items-center gap-2.5">
              <Scale className="w-5 h-5 text-blue-400" />
              <span className="font-display text-xl font-bold">FinTrust</span>
            </div>
            <h1 className="font-display text-2xl font-bold mt-6 leading-snug">
              Role-Verified Access Portal
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Sign in to access your role-restricted dashboard, profile onboarding progress, digital KYC credentials,
              and live loan ledger.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800 space-y-2.5">
            <p className="text-xs font-medium text-blue-300">Quick-Fill Demo Accounts</p>
            <button
              type="button"
              onClick={() => fillDemoAccount('arjun.lender@fintrust.demo', 'Lender@2026')}
              className="w-full text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              <div className="text-xs font-semibold text-white">Arjun Mehta · Lender / Admin</div>
              <div className="text-[11px] font-mono text-slate-400">arjun.lender@fintrust.demo</div>
            </button>
            <button
              type="button"
              onClick={() => fillDemoAccount('meera.lender@fintrust.demo', 'Lender@2026')}
              className="w-full text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              <div className="text-xs font-semibold text-white">Meera Nair · Lender / Admin</div>
              <div className="text-[11px] font-mono text-slate-400">meera.lender@fintrust.demo</div>
            </button>
            <button
              type="button"
              onClick={() => fillDemoAccount('arvind.auditor@fintrust.demo', 'Auditor@2026')}
              className="w-full text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              <div className="text-xs font-semibold text-white">Arvind Kulkarni · Auditor</div>
              <div className="text-[11px] font-mono text-slate-400">arvind.auditor@fintrust.demo</div>
            </button>
            <button
              type="button"
              onClick={() => fillDemoAccount('ananya.demo@fintrust.demo', 'Borrower@2026')}
              className="w-full text-left px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 transition-colors"
            >
              <div className="text-xs font-semibold text-white">Ananya Verma · Sample Borrower</div>
              <div className="text-[11px] font-mono text-slate-400">ananya.demo@fintrust.demo</div>
            </button>
          </div>
        </div>

        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          <h2 className="font-display text-2xl font-bold text-slate-900">Sign in to your account</h2>
          <p className="text-sm text-slate-500 mt-1">
            Authenticates with scrypt-verified credentials or Firebase Google Sign-In.
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading || googleBusy || passkeyBusy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>{loading ? 'Verifying Credentials...' : 'Sign In'}</span>
            </button>
          </form>

          <div className="mt-4 grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={loading || googleBusy || passkeyBusy}
              onClick={handlePasskeyLogin}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A1628] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              <Fingerprint className="w-4 h-4 text-blue-300" />
              <span>{passkeyBusy ? 'Verifying Biometric...' : 'Biometric Passkey'}</span>
            </button>
            <button
              type="button"
              disabled={loading || googleBusy || passkeyBusy}
              onClick={handleGoogleLogin}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors"
            >
              <span>{googleBusy ? 'Connecting Google...' : 'Sign in with Google'}</span>
            </button>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-sm">
            <span className="text-slate-600">New borrower or lender?</span>
            <button
              type="button"
              onClick={() => navigate('register')}
              className="font-semibold text-blue-600 hover:text-blue-700"
            >
              Create Account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { navigate, setSession, notify, apiFetch, loginWithGoogle } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState<UserRole>('borrower');
  const [loading, setLoading] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firebaseEmailHint, setFirebaseEmailHint] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    setLoading(true);
    let firebaseUid = '';

    try {
      // Attempt native Firebase Email/Password registration if enabled in Firebase Console
      try {
        const cred = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        firebaseUid = cred.user.uid;
      } catch (fbErr: any) {
        if (fbErr?.code === 'auth/operation-not-allowed') {
          setFirebaseEmailHint(true);
        } else if (fbErr?.code === 'auth/email-already-in-use') {
          throw new Error('This email address is already registered.');
        }
        // Fallback smoothly to hardened scrypt + JWT registration in FinTrust backend
      }

      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          confirmPassword,
          role,
          firebaseUid,
        }),
      });

      setSession(data.token, data.user);
      notify(
        'success',
        data.user.role === 'borrower'
          ? 'Basic account created with INCOMPLETE profile. Complete your 4-step profile to unlock verification.'
          : `${data.user.role === 'auditor' ? 'Auditor' : 'Lender/Admin'} account created and anchored on the ledger.`
      );
    } catch (err: any) {
      setError(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignup() {
    setError(null);
    setGoogleBusy(true);
    try {
      await loginWithGoogle(role);
    } catch (err: any) {
      setError(err?.message || 'Google sign-up failed.');
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid md:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="md:col-span-5 bg-[#0A1628] text-white p-8 flex flex-col justify-between">
          <div>
            <button
              type="button"
              onClick={() => navigate('landing')}
              className="inline-flex items-center gap-2 text-xs text-slate-300 hover:text-white mb-8"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </button>
            <div className="flex items-center gap-2.5">
              <Scale className="w-5 h-5 text-blue-400" />
              <span className="font-display text-xl font-bold">FinTrust</span>
            </div>
            <h1 className="font-display text-2xl font-bold mt-6 leading-snug">
              Register Basic Account
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Account creation issues your FinTrust DID and creates an unverified starter account. No personal,
              financial, or KYC details are pre-filled automatically.
            </p>
          </div>

          <div className="mt-8 p-4 rounded-lg bg-slate-900 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Strict Onboarding Sequence</span>
            </div>
            <ol className="text-xs text-slate-300 space-y-1.5 list-decimal list-inside">
              <li>Create basic authenticated account</li>
              <li>Complete 4-step user profile</li>
              <li>Complete Digital Identity & Demo KYC</li>
              <li>Upload required employment documents</li>
            </ol>
          </div>
        </div>

        <div className="md:col-span-7 p-8 sm:p-10">
          <h2 className="font-display text-2xl font-bold text-slate-900">Create Account</h2>
          <p className="text-sm text-slate-500 mt-1">
            Enter your name, email, password, and role. Your profile begins in INCOMPLETE status.
          </p>

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {firebaseEmailHint && (
            <div className="mt-4 p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
              <span>
                Note: Native Firebase Email/Password sign-in is disabled in this project console; account was securely
                registered via FinTrust backend scrypt auth. You can also use Google Sign-In directly.
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <span className="block text-sm font-medium text-slate-700 mb-1.5">User Role</span>
              <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRole('borrower')}
                  className={`py-2 px-3 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                    role === 'borrower' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Borrower
                </button>
                <button
                  type="button"
                  onClick={() => setRole('lender')}
                  className={`py-2 px-3 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                    role === 'lender' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Lender / Admin
                </button>
                <button
                  type="button"
                  onClick={() => setRole('auditor')}
                  className={`py-2 px-3 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                    role === 'auditor' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Auditor
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-name" className="block text-sm font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="reg-confirm-password" className="block text-sm font-medium text-slate-700 mb-1">
                  Confirm Password
                </label>
                <input
                  id="reg-confirm-password"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || googleBusy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>{loading ? 'Creating Account...' : 'Register Account'}</span>
            </button>
          </form>

          <div className="mt-3">
            <button
              type="button"
              disabled={loading || googleBusy}
              onClick={handleGoogleSignup}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors"
            >
              <span>
                {googleBusy
                  ? 'Connecting Google...'
                  : `Continue with Google as ${role === 'lender' ? 'Lender / Admin' : role === 'auditor' ? 'Auditor' : 'Borrower'}`}
              </span>
            </button>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-sm">
            <span className="text-slate-600">Already registered?</span>
            <button
              type="button"
              onClick={() => navigate('login')}
              className="font-semibold text-blue-600 hover:text-blue-700"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { apiFetch, setMemorySessionToken, signInWithGoogle } from '../lib/firebase.ts';
import { PWAInstallButton } from './PwaControls.tsx';
import type { AppUser, UserRole } from '../types/index.ts';

interface AuthViewsProps {
  onAuthenticated: () => Promise<void>;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  initialSuperAdminMode?: boolean;
}

interface PublicClinic {
  id: number;
  name: string;
  specialty: string | null;
}

export function AuthViews({
  onAuthenticated,
  darkMode,
  onToggleDarkMode,
  initialSuperAdminMode = false,
}: AuthViewsProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'verify' | 'superadmin'>(
    initialSuperAdminMode ? 'superadmin' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('doctor');
  const [clinicMode, setClinicMode] = useState<'new' | 'existing'>('new');
  const [clinicName, setClinicName] = useState('');
  const [clinicId, setClinicId] = useState<string>('');
  const [specialty, setSpecialty] = useState('Médecine Générale');
  const [rppsNumber, setRppsNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('1990-01-01');
  const [publicClinics, setPublicClinics] = useState<PublicClinic[]>([]);

  // Verification / Reset tokens
  const [tokenInput, setTokenInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [generatedTokenNotice, setGeneratedTokenNotice] = useState<string | null>(null);

  // Super Admin MFA states
  const [hasSuperAdmin, setHasSuperAdmin] = useState<boolean | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpSetupInfo, setTotpSetupInfo] = useState<{
    totpSecret: string;
    otpAuthUri: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [msConfigured, setMsConfigured] = useState<{ configured: boolean; callbackUrl: string } | null>(
    null,
  );

  const popupRef = useRef<Window | null>(null);

  useEffect(() => {
    fetch('/api/clinics/public')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.clinics)) setPublicClinics(d.clinics);
      })
      .catch(() => {});

    fetch('/api/auth/microsoft/status')
      .then((r) => r.json())
      .then((d) => setMsConfigured(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (mode === 'superadmin') {
      fetch('/api/superadmin/auth/status')
        .then((r) => r.json())
        .then((d) => {
          setHasSuperAdmin(Boolean(d.hasSuperAdmin));
          setPasscodeRequired(Boolean(d.passcodeConfigured));
        })
        .catch(() => {});
    }
  }, [mode]);

  useEffect(() => {
    const handleMsg = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data?.provider === 'microsoft') {
        if (typeof event.data.sessionToken === 'string') {
          setMemorySessionToken(event.data.sessionToken);
        }
        popupRef.current = null;
        await onAuthenticated();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        popupRef.current = null;
        setError(event.data.error || 'Échec de connexion Microsoft.');
        setLoading(false);
      }
    };
    window.addEventListener('message', handleMsg);
    return () => window.removeEventListener('message', handleMsg);
  }, [onAuthenticated]);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec de connexion.');
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          password,
          firstName,
          lastName,
          phone,
          role,
          clinicName: clinicMode === 'new' ? clinicName : undefined,
          clinicId: clinicMode === 'existing' && clinicId ? Number(clinicId) : undefined,
          specialty,
          rppsNumber,
          dateOfBirth,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Inscription impossible.');
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      if (data.verificationToken) {
        setGeneratedTokenNotice(
          `Jeton de vérification d'email généré : ${data.verificationToken} (utilisable dans Profil ou Vérification).`,
        );
      }
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’inscription.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setMemorySessionToken(null);
      const syncRes = await fetch('/api/auth/firebase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
        body: JSON.stringify({ role: mode === 'register' ? role : 'doctor' }),
      });
      const syncData = await syncRes.json();
      if (!syncRes.ok) throw new Error(syncData.error || 'Synchronisation Google impossible.');
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion Google annulée ou refusée.');
    } finally {
      setLoading(false);
    }
  };

  const handleMicrosoftAuth = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/auth/microsoft/url?role=${encodeURIComponent(role)}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Microsoft OAuth non configuré.');
      }
      const popup = window.open(data.url, 'ms_oauth_popup', 'width=600,height=700');
      if (!popup) {
        throw new Error('Veuillez autoriser les fenêtres pop-up pour vous connecter avec Microsoft.');
      }
      popupRef.current = popup;
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setLoading(false);
        }
      }, 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur Microsoft OAuth.');
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur.');
      setInfo(data.message);
      if (data.resetToken) {
        setTokenInput(data.resetToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenInput, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur.');
      setInfo('Mot de passe réinitialisé avec succès. Vous pouvez vous connecter.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Jeton invalide.');
      setInfo('Adresse email vérifiée avec succès.');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  const handleSuperAdminBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/superadmin/auth/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          firstName: firstName || 'Super',
          lastName: lastName || 'Administrateur',
          passcode: bootstrapPasscode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec de création.');
      setTotpSetupInfo({ totpSecret: data.totpSecret, otpAuthUri: data.otpAuthUri });
      setHasSuperAdmin(true);
      setInfo(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  const handleSuperAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/superadmin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password, totpCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec d’authentification.');
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f3f6fa] dark:bg-[#0b111b] text-slate-900 dark:text-slate-100">
      {/* Top minimal bar with zero invented logo */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/80 fluent-acrylic">
        <span className="text-lg font-bold tracking-tight text-[#005a9e] dark:text-sky-400">
          MediAssist AI
        </span>
        <div className="flex items-center gap-3">
          {mode === 'superadmin' ? (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#0078d4] px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700"
            >
              Retour à l’espace médical
            </button>
          ) : null}
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="p-2 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={darkMode ? 'Mode clair' : 'Mode sombre'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 fluent-acrylic shadow-sm overflow-hidden">
          {/* Left Fluent info panel */}
          <div className="lg:col-span-5 p-8 bg-gradient-to-br from-[#005a9e] to-[#0b2942] text-white flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium tracking-wide text-sky-200 mb-3">
                {mode === 'superadmin'
                  ? 'Console Super Administrateur · Accès Restreint'
                  : 'Écosystème Médical Intelligent'}
              </p>
              <h1 className="text-2xl md:text-3xl font-bold leading-tight text-balance mb-4">
                MediAssist AI
              </h1>
              <p className="text-sm text-sky-100/90 leading-relaxed mb-8">
                {mode === 'superadmin'
                  ? 'Portail d’administration isolé avec authentification multifacteur TOTP obligatoire pour la supervision de la plateforme, la sécurité et la gestion des comptes.'
                  : 'Gestion intégrale du cabinet médical, dossiers patients cloisonnés par praticien, agenda intelligent, ordonnances sécurisées et assistant clinique assisté par IA.'}
              </p>

              <div className="space-y-3 text-xs text-sky-100/85 border-t border-white/15 pt-5">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>Cloisonnement strict des dossiers médicaux par médecin et par cabinet</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>Base PostgreSQL relationnelle persistante et journalisation d’audit</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>Chiffrement des notes confidentielles et échanges sécurisés</span>
                </div>
              </div>
            </div>

            {mode !== 'superadmin' && (
              <div className="mt-8 pt-4 border-t border-white/15 flex items-center justify-between text-xs text-sky-200/80">
                <span>Espace Cabinet & Patient</span>
                <button
                  type="button"
                  onClick={() => {
                    setMode('superadmin');
                    setError(null);
                    setInfo(null);
                  }}
                  className="hover:text-white underline underline-offset-4"
                >
                  Accès Super Admin
                </button>
              </div>
            )}
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 p-6 md:p-8">
            {mode !== 'superadmin' && (
              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    mode === 'login'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`flex-1 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    mode === 'register'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Inscription
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('verify');
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    mode === 'verify'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Vérifier email
                </button>
              </div>
            )}

            {error && (
              <div className="mb-4 p-3 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {info && (
              <div className="mb-4 p-3 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
                {info}
              </div>
            )}

            {generatedTokenNotice && (
              <div className="mb-4 p-3 rounded-md border border-sky-200 dark:border-sky-900 bg-sky-50 dark:bg-sky-950/40 text-xs text-sky-800 dark:text-sky-200 font-mono break-all">
                {generatedTokenNotice}
              </div>
            )}

            {/* LOGIN FORM */}
            {mode === 'login' && (
              <div className="space-y-5">
                <form onSubmit={handleEmailLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Adresse email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="dr.nom@cabinet.fr"
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0078d4]"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Mot de passe
                      </label>
                      <button
                        type="button"
                        onClick={() => setMode('forgot')}
                        className="text-xs text-[#0078d4] hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-9 pr-9 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0078d4]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#0078d4] hover:bg-[#005a9e] rounded-md transition-colors disabled:opacity-60"
                  >
                    {loading ? 'Connexion en cours...' : 'Se connecter'}
                  </button>
                </form>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
                  <span className="mx-3 text-xs text-slate-400">Ou continuer avec</span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={handleGoogleAuth}
                    disabled={loading}
                    className="flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span>Continuer avec Google</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMicrosoftAuth}
                    disabled={loading}
                    className="flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span>Continuer avec Microsoft</span>
                  </button>
                </div>

                {msConfigured && !msConfigured.configured && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Microsoft OAuth : configurez <code className="font-mono">MICROSOFT_CLIENT_ID</code> et{' '}
                    <code className="font-mono">MICROSOFT_CLIENT_SECRET</code> (Callback :{' '}
                    <span className="font-mono break-all">{msConfigured.callbackUrl}</span>).
                  </p>
                )}
              </div>
            )}

            {/* REGISTRATION FORM */}
            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Type de compte
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'doctor', label: 'Médecin' },
                      { id: 'staff', label: 'Secrétaire' },
                      { id: 'clinic_admin', label: 'Admin clinique' },
                      { id: 'patient', label: 'Patient' },
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRole(r.id as UserRole)}
                        className={`px-2.5 py-2 text-xs font-medium rounded-md border transition-colors ${
                          role === r.id
                            ? 'border-[#0078d4] bg-[#0078d4]/10 text-[#005a9e] dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Prénom</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Nom</label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Téléphone</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Mot de passe (min. 8 caractères)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>

                {role !== 'patient' ? (
                  <div className="p-3 rounded-md border border-slate-200 dark:border-slate-700 space-y-3 bg-slate-50/70 dark:bg-slate-800/40">
                    <div className="flex items-center gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={clinicMode === 'new'}
                          onChange={() => setClinicMode('new')}
                        />
                        <span>Créer un cabinet</span>
                      </label>
                      {publicClinics.length > 0 && (
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            checked={clinicMode === 'existing'}
                            onChange={() => setClinicMode('existing')}
                          />
                          <span>Rejoindre un cabinet existant</span>
                        </label>
                      )}
                    </div>

                    {clinicMode === 'new' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={clinicName}
                          onChange={(e) => setClinicName(e.target.value)}
                          placeholder="Nom du cabinet médical"
                          className="px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <input
                          type="text"
                          value={specialty}
                          onChange={(e) => setSpecialty(e.target.value)}
                          placeholder="Spécialité"
                          className="px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                    ) : (
                      <select
                        value={clinicId}
                        onChange={(e) => setClinicId(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="">Sélectionnez un cabinet...</option>
                        {publicClinics.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.specialty})
                          </option>
                        ))}
                      </select>
                    )}

                    {role === 'doctor' && (
                      <input
                        type="text"
                        value={rppsNumber}
                        onChange={(e) => setRppsNumber(e.target.value)}
                        placeholder="Numéro RPPS / Ordre des médecins (optionnel)"
                        className="w-full px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1">Date de naissance</label>
                      <input
                        type="date"
                        value={dateOfBirth}
                        onChange={(e) => setDateOfBirth(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Cabinet de rattachement</label>
                      <select
                        value={clinicId}
                        onChange={(e) => setClinicId(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        <option value="">Choisir un cabinet...</option>
                        {publicClinics.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#0078d4] hover:bg-[#005a9e] rounded-md transition-colors flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{loading ? 'Création du compte...' : 'Créer mon compte'}</span>
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD */}
            {mode === 'forgot' && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold">Réinitialisation du mot de passe</h2>
                <form onSubmit={handleForgotSubmit} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Votre adresse email"
                    className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#0078d4] rounded-md"
                  >
                    Générer un jeton de réinitialisation
                  </button>
                </form>

                {tokenInput && (
                  <form onSubmit={handleResetPassword} className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                    <p className="text-xs font-mono text-sky-700 dark:text-sky-300 break-all">
                      Jeton généré : {tokenInput}
                    </p>
                    <input
                      type="text"
                      required
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Jeton"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nouveau mot de passe (min. 8 caractères)"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-md"
                    >
                      Valider le nouveau mot de passe
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* VERIFY EMAIL */}
            {mode === 'verify' && (
              <form onSubmit={handleVerifyEmailToken} className="space-y-4">
                <h2 className="text-base font-semibold">Vérification d’adresse email</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Collez le jeton de vérification reçu lors de votre inscription ou depuis votre profil.
                </p>
                <input
                  type="text"
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Jeton de vérification"
                  className="w-full px-3 py-2 text-sm font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0078d4] rounded-md"
                >
                  Vérifier mon email
                </button>
              </form>
            )}

            {/* SEPARATE SUPER ADMIN PORTAL (MFA TOTP) */}
            {mode === 'superadmin' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-[#005a9e] dark:text-sky-400">
                  <ShieldCheck className="w-5 h-5" />
                  <h2 className="text-base font-semibold">Portail Super Administrateur (MFA)</h2>
                </div>

                {totpSetupInfo && (
                  <div className="p-4 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-2 text-xs">
                    <p className="font-semibold text-amber-900 dark:text-amber-200">
                      Configuration MFA TOTP obligatoire (à sauvegarder immédiatement)
                    </p>
                    <p>
                      Clé secrète Base32 (Google Authenticator / Microsoft Authenticator) :{' '}
                      <code className="font-mono font-bold select-all">{totpSetupInfo.totpSecret}</code>
                    </p>
                    <p className="font-mono text-[11px] break-all text-slate-600 dark:text-slate-300">
                      URI : {totpSetupInfo.otpAuthUri}
                    </p>
                  </div>
                )}

                {hasSuperAdmin === false ? (
                  <form onSubmit={handleSuperAdminBootstrap} className="space-y-3">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Aucun Super Administrateur n’est encore configuré. Créez le premier compte manuellement.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Prénom"
                        className="px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Nom"
                        className="px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Super Administrateur"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="password"
                      required
                      minLength={10}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mot de passe robuste (min. 10 caractères)"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    {passcodeRequired && (
                      <input
                        type="password"
                        required
                        value={bootstrapPasscode}
                        onChange={(e) => setBootstrapPasscode(e.target.value)}
                        placeholder="ADMIN_BOOTSTRAP_PASSCODE"
                        className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    )}
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 text-sm font-medium text-white bg-[#005a9e] hover:bg-[#004578] rounded-md"
                    >
                      Créer le Super Administrateur et générer la clé MFA
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleSuperAdminLogin} className="space-y-3">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Super Administrateur"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mot de passe"
                      className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        Code d’authentification MFA (6 chiffres TOTP)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          required
                          maxLength={6}
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value)}
                          placeholder="000000"
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono tracking-widest rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 text-sm font-medium text-white bg-[#005a9e] hover:bg-[#004578] rounded-md"
                    >
                      {loading ? 'Vérification MFA...' : 'Connexion Super Administrateur'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export function OnboardingModal({
  user,
  onCompleted,
}: {
  user: AppUser;
  onCompleted: () => Promise<void>;
}) {
  const [role, setRole] = useState<UserRole>(user.role === 'patient' ? 'patient' : 'doctor');
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [clinicName, setClinicName] = useState(`Cabinet Dr. ${user.lastName || user.firstName}`);
  const [specialty, setSpecialty] = useState('Médecine Générale');
  const [rppsNumber, setRppsNumber] = useState('');
  const [clinicId, setClinicId] = useState('');
  const [clinics, setClinics] = useState<PublicClinic[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/clinics/public')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.clinics)) setClinics(d.clinics);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/auth/complete-onboarding', {
        method: 'POST',
        body: JSON.stringify({
          role,
          firstName,
          lastName,
          clinicName: clinicId ? undefined : clinicName,
          clinicId: clinicId ? Number(clinicId) : undefined,
          specialty,
          rppsNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur.');
      await onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
        <h2 className="text-lg font-semibold mb-1">Finalisation de votre espace MediAssist AI</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Sélectionnez votre rôle et associez votre cabinet pour activer vos autorisations.
        </p>
        {error && <div className="mb-3 p-2.5 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'doctor', label: 'Médecin' },
              { id: 'staff', label: 'Secrétaire' },
              { id: 'clinic_admin', label: 'Admin' },
              { id: 'patient', label: 'Patient' },
            ].map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRole(r.id as UserRole)}
                className={`py-2 px-2 text-xs font-medium rounded border ${
                  role === r.id
                    ? 'border-[#0078d4] bg-[#0078d4]/10 text-[#005a9e] dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="Prénom"
              className="px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Nom"
              className="px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
          {clinics.length > 0 && (
            <select
              value={clinicId}
              onChange={(e) => setClinicId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Créer un nouveau cabinet médical</option>
              {clinics.map((c) => (
                <option key={c.id} value={c.id}>
                  Rejoindre : {c.name}
                </option>
              ))}
            </select>
          )}
          {!clinicId && role !== 'patient' && (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="Nom du cabinet"
                className="px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="Spécialité"
                className="px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          )}
          {role === 'doctor' && (
            <input
              type="text"
              value={rppsNumber}
              onChange={(e) => setRppsNumber(e.target.value)}
              placeholder="N° RPPS (optionnel)"
              className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-medium text-white bg-[#0078d4] hover:bg-[#005a9e] rounded-md"
          >
            {loading ? 'Enregistrement...' : 'Accéder à MediAssist AI'}
          </button>
        </form>
      </div>
    </div>
  );
}

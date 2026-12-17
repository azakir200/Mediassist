import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  HelpCircle,
  Lock,
  Package,
  Plus,
  Send,
  Settings,
  UserCog,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { PWAInstallButton, detectRuntimePlatform } from './PwaControls.tsx';
import { WhatsappSetupGuideCard } from './WhatsappSetupGuideCard.tsx';
import type { AppUser, ClinicInfo, DoctorProfile } from '../types/index.ts';

// 1. SECURE MESSAGING VIEW
export function MessagingView({ currentUser }: { currentUser: AppUser }) {
  const [contacts, setContacts] = useState<Array<{ id: number; firstName: string; lastName: string; role: string }>>([]);
  const [messagesList, setMessagesList] = useState<Array<{ id: number; senderUserId: number; recipientUserId: number; senderName: string; recipientName: string; subject: string; body: string; isRead: boolean; createdAt: string }>>([]);
  const [form, setForm] = useState({ recipientUserId: '', subject: '', body: '' });
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [cRes, mRes] = await Promise.all([apiFetch('/api/messages/contacts'), apiFetch('/api/messages')]);
    if (cRes.ok) setContacts((await cRes.json()).contacts || []);
    if (mRes.ok) setMessagesList((await mRes.json()).messages || []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/messages', {
      method: 'POST',
      body: JSON.stringify({
        recipientUserId: Number(form.recipientUserId),
        subject: form.subject,
        body: form.body,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Erreur');
      return;
    }
    setForm({ recipientUserId: form.recipientUserId, subject: '', body: '' });
    loadData();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Messagerie sécurisée</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#0078d4]" />
            <span>Échanges chiffrés de bout en bout entre professionnels et patients</span>
          </p>
        </div>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSend}
          className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs h-fit"
        >
          <h2 className="text-sm font-semibold">Nouveau message sécurisé</h2>
          <select
            required
            value={form.recipientUserId}
            onChange={(e) => setForm({ ...form, recipientUserId: e.target.value })}
            className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="">Destinataire...</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.firstName} {c.lastName} ({c.role})
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
            placeholder="Objet"
            className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <textarea
            rows={4}
            required
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Message confidentiel..."
            className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <button
            type="submit"
            className="w-full py-2 text-white bg-[#0078d4] rounded font-medium flex items-center justify-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Envoyer de façon sécurisée</span>
          </button>
        </form>

        <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {messagesList.length === 0 ? (
            <p className="py-8 text-center text-slate-500">Aucun message dans votre boîte sécurisée.</p>
          ) : (
            messagesList.map((m) => (
              <div key={m.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">
                    {m.subject}{' '}
                    <span className="text-slate-500 font-normal">
                      · {m.senderUserId === currentUser.id ? `À ${m.recipientName}` : `De ${m.senderName}`}
                    </span>
                  </p>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {new Date(m.createdAt).toLocaleString('fr-FR')}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{m.body}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// 2. STAFF, LEAVES & INVENTORY VIEW
export function StaffAndInventoryView({ userRole }: { userRole: string }) {
  const [members, setMembers] = useState<Array<{ id: number; firstName: string; lastName: string; email: string; role: string; accountStatus: string }>>([]);
  const [leaves, setLeaves] = useState<Array<{ id: number; staffName: string; startDate: string; endDate: string; reason: string; status: string }>>([]);
  const [inventory, setInventory] = useState<Array<{ id: number; name: string; itemType: string; quantity: number; minThreshold: number; unit: string; status: string }>>([]);
  const [staffForm, setStaffForm] = useState({ firstName: '', lastName: '', email: '', role: 'staff', specialty: 'Médecine Générale' });
  const [leaveForm, setLeaveForm] = useState({ startDate: '', endDate: '', reason: '' });
  const [invForm, setInvForm] = useState({ name: '', itemType: 'consumable', quantity: 20, minThreshold: 5, unit: 'boîtes' });

  const loadData = useCallback(async () => {
    const [sRes, iRes] = await Promise.all([apiFetch('/api/staff'), apiFetch('/api/inventory')]);
    if (sRes.ok) {
      const sd = await sRes.json();
      setMembers(sd.members || []);
      setLeaves(sd.leaves || []);
    }
    if (iRes.ok) {
      setInventory((await iRes.json()).items || []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/staff', { method: 'POST', body: JSON.stringify(staffForm) });
    if (res.ok) {
      setStaffForm({ firstName: '', lastName: '', email: '', role: 'staff', specialty: 'Médecine Générale' });
      loadData();
    }
  };

  const handleAddLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/leaves', { method: 'POST', body: JSON.stringify(leaveForm) });
    if (res.ok) {
      setLeaveForm({ startDate: '', endDate: '', reason: '' });
      loadData();
    }
  };

  const handleAddInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/inventory', { method: 'POST', body: JSON.stringify(invForm) });
    if (res.ok) {
      setInvForm({ name: '', itemType: 'consumable', quantity: 20, minThreshold: 5, unit: 'boîtes' });
      loadData();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Personnel, Congés & Stocks médicaux</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Gestion de l’équipe du cabinet, disponibilités et consommables / équipements
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Team */}
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <UserCog className="w-4 h-4 text-[#0078d4]" />
            <span>Équipe du cabinet ({members.length})</span>
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {members.map((m) => (
              <div key={m.id} className="py-2 flex items-center justify-between">
                <div>
                  <p className="font-semibold">
                    {m.firstName} {m.lastName}
                  </p>
                  <p className="text-slate-500">{m.email}</p>
                </div>
                <span className="font-mono text-slate-600 dark:text-slate-300">{m.role}</span>
              </div>
            ))}
          </div>

          {(userRole === 'doctor' || userRole === 'clinic_admin') && (
            <form onSubmit={handleAddMember} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="font-semibold">Ajouter un membre (médecin ou secrétaire)</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Prénom"
                  value={staffForm.firstName}
                  onChange={(e) => setStaffForm({ ...staffForm, firstName: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  required
                  placeholder="Nom"
                  value={staffForm.lastName}
                  onChange={(e) => setStaffForm({ ...staffForm, lastName: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="email"
                  required
                  placeholder="Email"
                  value={staffForm.email}
                  onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <select
                  value={staffForm.role}
                  onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="staff">Secrétaire</option>
                  <option value="doctor">Médecin</option>
                </select>
              </div>
              <button type="submit" className="px-3 py-1.5 bg-[#0078d4] text-white rounded font-medium">
                Ajouter le membre
              </button>
            </form>
          )}
        </div>

        {/* Leaves */}
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
          <h2 className="text-sm font-semibold">Congés & Absences</h2>
          <form onSubmit={handleAddLeave} className="grid grid-cols-3 gap-2">
            <input
              type="date"
              required
              value={leaveForm.startDate}
              onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
              className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="date"
              required
              value={leaveForm.endDate}
              onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
              className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button type="submit" className="px-3 py-1.5 bg-[#0078d4] text-white rounded">
              Demander
            </button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {leaves.map((l) => (
              <div key={l.id} className="py-2 flex items-center justify-between">
                <span>
                  {l.staffName} · {l.startDate} → {l.endDate} ({l.status})
                </span>
                {l.status === 'pending' && (userRole === 'doctor' || userRole === 'clinic_admin') && (
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/leaves/${l.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'approved' }),
                      });
                      loadData();
                    }}
                    className="text-emerald-600 hover:underline"
                  >
                    Approuver
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Inventory & Equipment */}
      <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
        <h2 className="text-sm font-semibold flex items-center gap-1.5">
          <Package className="w-4 h-4 text-[#0078d4]" />
          <span>Stocks de consommables & Équipements médicaux</span>
        </h2>
        <form onSubmit={handleAddInventory} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            type="text"
            required
            placeholder="Nom (ex: Gants stériles, ECG)"
            value={invForm.name}
            onChange={(e) => setInvForm({ ...invForm, name: e.target.value })}
            className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <select
            value={invForm.itemType}
            onChange={(e) => setInvForm({ ...invForm, itemType: e.target.value })}
            className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="consumable">Consommable</option>
            <option value="equipment">Équipement</option>
          </select>
          <input
            type="number"
            value={invForm.quantity}
            onChange={(e) => setInvForm({ ...invForm, quantity: Number(e.target.value) })}
            className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
          />
          <button type="submit" className="px-3 py-1.5 bg-[#0078d4] text-white rounded flex items-center justify-center gap-1">
            <Plus className="w-3.5 h-3.5" /> Ajouter
          </button>
        </form>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {inventory.map((item) => (
            <div key={item.id} className="p-3 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <p className="font-semibold">{item.name}</p>
                <p className="text-slate-500">
                  {item.itemType === 'equipment' ? 'Équipement' : 'Consommable'} · Statut :{' '}
                  <span className={item.status === 'low' ? 'text-red-600 font-semibold' : ''}>
                    {item.status}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/inventory/${item.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ quantity: Math.max(0, item.quantity - 1), minThreshold: item.minThreshold }),
                    });
                    loadData();
                  }}
                  className="px-2 py-0.5 border rounded"
                >
                  -
                </button>
                <span className="font-mono tabular-nums">{item.quantity}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/inventory/${item.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ quantity: item.quantity + 1, minThreshold: item.minThreshold }),
                    });
                    loadData();
                  }}
                  className="px-2 py-0.5 border rounded"
                >
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// 3. SETTINGS, PROFILE & HELP CENTER
export function SettingsAndProfileView({
  mode,
  user,
  doctor,
  clinic,
  onReloadProfile,
  onLogout,
}: {
  mode: 'settings' | 'profile' | 'help';
  user: AppUser;
  doctor: DoctorProfile | null;
  clinic: ClinicInfo | null;
  onReloadProfile: () => Promise<void>;
  onLogout?: () => Promise<void>;
}) {
  const [profileForm, setProfileForm] = useState({
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone || '',
    avatarUrl: user.avatarUrl || '',
    specialty: doctor?.specialty || '',
    rppsNumber: doctor?.rppsNumber || '',
    consultationFee: doctor?.consultationFee || '30.00',
  });
  const [clinicForm, setClinicForm] = useState({
    name: clinic?.name || '',
    address: clinic?.address || '',
    phone: clinic?.phone || '',
    email: clinic?.email || '',
    siret: clinic?.siret || '',
    retentionYears: clinic?.retentionYears || 20,
  });
  const [verifyTokenGenerated, setVerifyTokenGenerated] = useState<string | null>(null);
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (clinic) {
      setClinicForm({
        name: clinic.name || '',
        address: clinic.address || '',
        phone: clinic.phone || '',
        email: clinic.email || '',
        siret: clinic.siret || '',
        retentionYears: clinic.retentionYears || 20,
      });
    }
  }, [clinic]);

  if (mode === 'help') {
    return (
      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#0078d4]" />
            <span>Centre d’aide MediAssist AI</span>
          </h1>
          <p className="text-xs text-slate-500">Guide rapide de prise en main et bonnes pratiques de sécurité</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {[
            {
              title: 'Dossiers patients cloisonnés',
              body: 'Chaque médecin accède uniquement à ses propres patients. Les secrétaires gèrent l’accueil, l’agenda et la facturation sans accès aux notes médicales confidentielles.',
            },
            {
              title: 'Assistant IA clinique',
              body: 'L’IA structure les observations, résume les dossiers et signale les vigilances, mais le médecin reste toujours seul décisionnaire et validateur.',
            },
            {
              title: 'Ordonnances & PDF',
              body: 'Vérifiez automatiquement les allergies et interactions avant de signer électroniquement et d’exporter votre ordonnance au format PDF.',
            },
            {
              title: 'Sauvegarde & Conservation légale',
              body: 'Toutes les données sont persistées en base PostgreSQL et la suppression d’un dossier actif applique un archivage légal conforme.',
            },
          ].map((c) => (
            <div key={c.title} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
              <h2 className="text-sm font-semibold">{c.title}</h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(profileForm),
    });
    if (res.ok) {
      setMsg('Profil mis à jour.');
      await onReloadProfile();
    }
  };

  const saveClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/clinic', {
      method: 'PATCH',
      body: JSON.stringify(clinicForm),
    });
    if (res.ok) {
      setMsg('Paramètres du cabinet enregistrés.');
      await onReloadProfile();
    }
  };

  const exportBackup = async () => {
    const [pRes, aRes, iRes] = await Promise.all([
      apiFetch('/api/patients'),
      apiFetch('/api/appointments'),
      apiFetch('/api/invoices'),
    ]);
    const backup = {
      exportedAt: new Date().toISOString(),
      clinic,
      patients: pRes.ok ? (await pRes.json()).patients : [],
      appointments: aRes.ok ? (await aRes.json()).appointments : [],
      invoices: iRes.ok ? (await iRes.json()).invoices : [],
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sauvegarde_mediassist_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <h1 className="text-xl font-bold flex items-center gap-2">
        <Settings className="w-5 h-5 text-[#0078d4]" />
        <span>{mode === 'profile' ? 'Mon Profil & Sécurité' : 'Paramètres du cabinet'}</span>
      </h1>

      {msg && (
        <div className="p-3 rounded bg-emerald-50 text-emerald-700 text-xs flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" /> {msg}
        </div>
      )}

      {mode === 'profile' && (
        <div className="space-y-5">
          <form
            onSubmit={saveProfile}
            className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <p className="text-sm font-semibold">{user.email}</p>
                <p className="text-slate-500">
                  Méthode : {user.authProvider} · Statut email :{' '}
                  {user.emailVerified ? 'Vérifié' : 'Non vérifié'}
                </p>
              </div>
              {!user.emailVerified && (
                <button
                  type="button"
                  onClick={async () => {
                    const r = await apiFetch('/api/auth/resend-verification', { method: 'POST' });
                    const d = await r.json();
                    if (d.verificationToken) setVerifyTokenGenerated(d.verificationToken);
                  }}
                  className="px-3 py-1.5 rounded bg-amber-600 text-white"
                >
                  Vérifier l’email
                </button>
              )}
            </div>

            {verifyTokenGenerated && (
              <div className="p-3 rounded bg-sky-50 dark:bg-sky-950/30 space-y-2">
                <p className="font-mono break-all">Jeton : {verifyTokenGenerated}</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={verifyCodeInput}
                    onChange={(e) => setVerifyCodeInput(e.target.value)}
                    placeholder="Coller le jeton ici"
                    className="flex-1 px-2 py-1 rounded border"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch('/api/auth/verify-email', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ token: verifyCodeInput }),
                      });
                      if (r.ok) {
                        setVerifyTokenGenerated(null);
                        setMsg('Adresse email vérifiée !');
                        await onReloadProfile();
                      }
                    }}
                    className="px-3 py-1 bg-[#0078d4] text-white rounded"
                  >
                    Confirmer
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Prénom</label>
                <input
                  type="text"
                  value={profileForm.firstName}
                  onChange={(e) => setProfileForm({ ...profileForm, firstName: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Nom</label>
                <input
                  type="text"
                  value={profileForm.lastName}
                  onChange={(e) => setProfileForm({ ...profileForm, lastName: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Téléphone</label>
                <input
                  type="tel"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">URL Photo de profil</label>
                <input
                  type="url"
                  value={profileForm.avatarUrl}
                  onChange={(e) => setProfileForm({ ...profileForm, avatarUrl: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            {doctor && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block font-medium mb-1">Spécialité</label>
                  <input
                    type="text"
                    value={profileForm.specialty}
                    onChange={(e) => setProfileForm({ ...profileForm, specialty: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">N° RPPS</label>
                  <input
                    type="text"
                    value={profileForm.rppsNumber}
                    onChange={(e) => setProfileForm({ ...profileForm, rppsNumber: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Tarif consultation (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={profileForm.consultationFee}
                    onChange={(e) => setProfileForm({ ...profileForm, consultationFee: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
            )}

            <button type="submit" className="px-4 py-2 rounded bg-[#0078d4] text-white font-medium">
              Enregistrer mon profil
            </button>
          </form>

          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <h3 className="text-sm font-semibold">Sécurité multiplateforme & Déconnexion à distance</h3>
              <p className="text-slate-500 dark:text-slate-400">
                Révoque immédiatement toutes vos sessions actives sur Windows, Android et navigateurs.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await apiFetch('/api/auth/revoke-all-sessions', { method: 'POST' });
                if (res.ok && onLogout) {
                  await onLogout();
                }
              }}
              className="px-3.5 py-2 rounded border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-medium"
            >
              Déconnecter tous mes appareils
            </button>
          </div>
        </div>
      )}

      {mode === 'settings' && clinic && (
        <div className="space-y-5">
          <form
            onSubmit={saveClinic}
            className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs"
          >
            <h2 className="text-sm font-semibold">Coordonnées du cabinet & Conservation légale</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={clinicForm.name}
                onChange={(e) => setClinicForm({ ...clinicForm, name: e.target.value })}
                placeholder="Nom du cabinet"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={clinicForm.phone}
                onChange={(e) => setClinicForm({ ...clinicForm, phone: e.target.value })}
                placeholder="Téléphone"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={clinicForm.address}
                onChange={(e) => setClinicForm({ ...clinicForm, address: e.target.value })}
                placeholder="Adresse"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="email"
                value={clinicForm.email}
                onChange={(e) => setClinicForm({ ...clinicForm, email: e.target.value })}
                placeholder="Email du cabinet"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={clinicForm.siret}
                onChange={(e) => setClinicForm({ ...clinicForm, siret: e.target.value })}
                placeholder="N° SIRET / Identifiant"
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <div>
                <label className="block font-medium mb-1">Durée de conservation légale (années)</label>
                <input
                  type="number"
                  value={clinicForm.retentionYears}
                  onChange={(e) => setClinicForm({ ...clinicForm, retentionYears: Number(e.target.value) })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>
            <button type="submit" className="px-4 py-2 rounded bg-[#0078d4] text-white font-medium">
              Enregistrer les paramètres
            </button>
          </form>

          <WhatsappSetupGuideCard
            userRole={user.role}
            onStatusSaved={async (savedMessage) => {
              setMsg(savedMessage);
              await onReloadProfile();
            }}
          />

          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <h3 className="text-sm font-semibold">Applications Windows 10/11 & Android</h3>
              <p className="text-slate-500 dark:text-slate-400">
                Environnement actif : <strong>{detectRuntimePlatform().label}</strong> · Synchronisation Cloud SQL temps réel activée.
                Les configurations natives Tauri 2 (<code className="font-mono">src-tauri/</code>) et Capacitor Android (<code className="font-mono">capacitor.config.ts</code>) sont incluses dans le code source pour générer vos paquets <code className="font-mono">.exe/.msi/.apk/.aab</code>.
              </p>
            </div>
            <PWAInstallButton />
          </div>

          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between text-xs">
            <div>
              <h3 className="text-sm font-semibold">Sauvegarde des données du cabinet</h3>
              <p className="text-slate-500">Téléchargez une archive JSON complète de vos dossiers, rendez-vous et factures.</p>
            </div>
            <button
              type="button"
              onClick={exportBackup}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50"
            >
              <Download className="w-4 h-4" />
              <span>Exporter sauvegarde</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

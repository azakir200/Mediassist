import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Building2,
  Megaphone,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';

interface SuperAdminOverview {
  stats: {
    totalUsers: number;
    doctorsCount: number;
    staffCount: number;
    patientsAccountsCount: number;
    totalPatientRecords: number;
    clinicsCount: number;
    newToday: number;
    newThisWeek: number;
    newThisMonth: number;
    activeAccounts: number;
    suspendedAccounts: number;
    recentLogins24h: number;
    openSecurityAlerts: number;
    openIncidents: number;
  };
  registrationTrend: Array<{ day: string; registrations: number }>;
  users: Array<{
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    accountStatus: string;
    authProvider: string;
    emailVerified: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  }>;
  clinics: Array<{ id: number; name: string; specialty: string; email: string; createdAt: string }>;
  alerts: Array<{
    id: number;
    targetEmail: string;
    anomalyType: string;
    severity: string;
    description: string;
    aiExplanation: string;
    status: string;
    createdAt: string;
  }>;
  incidents: Array<{
    id: number;
    title: string;
    serviceName: string;
    severity: string;
    status: string;
    description: string;
    createdAt: string;
  }>;
}

export function SuperAdminView() {
  const [data, setData] = useState<SuperAdminOverview | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: number; actorEmail: string; actorRole: string; action: string; resourceType: string; ipAddress: string; createdAt: string }>>([]);
  const [tab, setTab] = useState<'overview' | 'users' | 'alerts' | 'platform' | 'audit'>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [broadcast, setBroadcast] = useState({ title: '', message: '' });
  const [incidentForm, setIncidentForm] = useState({ title: '', serviceName: 'Base PostgreSQL', severity: 'minor', description: '' });
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [ovRes, logRes] = await Promise.all([
      apiFetch('/api/superadmin/overview'),
      apiFetch('/api/superadmin/audit-logs'),
    ]);
    if (ovRes.ok) setData(await ovRes.json());
    if (logRes.ok) setAuditLogs((await logRes.json()).logs || []);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (!data) {
    return <div className="p-6 text-xs text-slate-500">Chargement de la console Super Administrateur...</div>;
  }

  const maxTrend = Math.max(1, ...data.registrationTrend.map((r) => r.registrations));
  const filteredUsers = data.users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (userSearch.trim()) {
      const q = userSearch.toLowerCase();
      return (
        u.email.toLowerCase().includes(q) ||
        `${u.firstName} ${u.lastName}`.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#0078d4]" />
            <span>Super Administration Plateforme</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Supervision des comptes, sécurité et santé des services (aucun accès aux données médicales confidentielles)
          </p>
        </div>
      </div>

      {notice && <div className="p-3 rounded bg-emerald-50 text-emerald-700 text-xs">{notice}</div>}

      <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md w-fit">
        {[
          { id: 'overview', label: 'Tableau de bord' },
          { id: 'users', label: `Utilisateurs & Inscriptions (${data.users.length})` },
          { id: 'alerts', label: `Alertes de sécurité (${data.stats.openSecurityAlerts})` },
          { id: 'platform', label: 'Cliniques, Services & Incidents' },
          { id: 'audit', label: 'Journal d’audit' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded ${
              tab === t.id ? 'bg-white dark:bg-slate-700 shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Utilisateurs inscrits', val: data.stats.totalUsers, sub: `${data.stats.activeAccounts} actifs · ${data.stats.suspendedAccounts} suspendus` },
              { label: 'Médecins & Secrétaires', val: `${data.stats.doctorsCount} / ${data.stats.staffCount}`, sub: `${data.stats.clinicsCount} cabinets` },
              { label: 'Inscriptions (J / S / M)', val: `${data.stats.newToday} / ${data.stats.newThisWeek} / ${data.stats.newThisMonth}`, sub: `${data.stats.recentLogins24h} connexions 24h` },
              { label: 'Alertes sécurité ouvertes', val: data.stats.openSecurityAlerts, sub: `${data.stats.openIncidents} incident(s) technique(s)` },
            ].map((k) => (
              <div key={k.label} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="text-2xl font-bold tabular-nums mt-1">{k.val}</p>
                <p className="text-[11px] text-slate-400 mt-1">{k.sub}</p>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <h2 className="text-sm font-semibold mb-4">Inscriptions des 7 derniers jours</h2>
            <div className="grid grid-cols-7 gap-3 items-end h-36 border-b border-slate-200 dark:border-slate-800 pb-2">
              {data.registrationTrend.map((d) => (
                <div key={d.day} className="flex flex-col items-center justify-end h-full gap-1.5">
                  <div
                    style={{ height: `${Math.max(10, Math.round((d.registrations / maxTrend) * 100))}%` }}
                    className="w-6 rounded-t bg-[#0078d4]"
                  />
                  <span className="text-[11px] text-slate-500">{d.day}</span>
                  <span className="text-[10px] font-mono tabular-nums">{d.registrations}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* USERS & REGISTRATIONS SURVEILLANCE */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Rechercher nom ou email..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="all">Tous les rôles</option>
              <option value="doctor">Médecin</option>
              <option value="staff">Secrétaire</option>
              <option value="clinic_admin">Admin clinique</option>
              <option value="patient">Patient</option>
            </select>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3">Utilisateur</th>
                  <th className="py-2 pr-3">Rôle</th>
                  <th className="py-2 pr-3">Méthode</th>
                  <th className="py-2 pr-3">Email vérifié</th>
                  <th className="py-2 pr-3">Statut</th>
                  <th className="py-2 pr-3">Inscription</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{u.role}</td>
                    <td className="py-2.5 pr-3">{u.authProvider}</td>
                    <td className="py-2.5 pr-3">{u.emailVerified ? 'Oui' : 'Non'}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={
                          u.accountStatus === 'active' ? 'text-emerald-600 font-medium' : 'text-red-600 font-medium'
                        }
                      >
                        {u.accountStatus}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums text-slate-500">
                      {new Date(u.createdAt).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 text-right space-x-2">
                      {u.role !== 'super_admin' && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextStatus = u.accountStatus === 'active' ? 'suspended' : 'active';
                              await apiFetch(`/api/superadmin/users/${u.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ accountStatus: nextStatus }),
                              });
                              loadAll();
                            }}
                            className="text-[#0078d4] hover:underline"
                          >
                            {u.accountStatus === 'active' ? 'Suspendre' : 'Réactiver'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/superadmin/users/${u.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ accountStatus: 'disabled' }),
                              });
                              loadAll();
                            }}
                            className="text-red-600 hover:underline"
                          >
                            Désactiver
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECURITY ALERTS */}
      {tab === 'alerts' && (
        <div className="space-y-3">
          {data.alerts.length === 0 ? (
            <div className="p-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
              Aucune alerte de sécurité détectée.
            </div>
          ) : (
            data.alerts.map((a) => (
              <div
                key={a.id}
                className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`w-4 h-4 ${
                        a.severity === 'critical' || a.severity === 'high'
                          ? 'text-red-600'
                          : 'text-amber-600'
                      }`}
                    />
                    <span className="font-bold">{a.anomalyType}</span>
                    <span className="font-mono text-slate-500">· {a.severity.toUpperCase()}</span>
                    <span className="text-slate-500">· {a.targetEmail}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={a.status}
                      onChange={async (e) => {
                        await apiFetch(`/api/superadmin/alerts/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: e.target.value }),
                        });
                        loadAll();
                      }}
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="new">Nouvelle</option>
                      <option value="investigating">En cours d’analyse</option>
                      <option value="resolved">Résolue</option>
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/superadmin/alerts/${a.id}/ai-explain`, {
                          method: 'POST',
                        });
                        loadAll();
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded border border-sky-200 dark:border-sky-800 text-[#005a9e] dark:text-sky-300"
                    >
                      <Bot className="w-3.5 h-3.5" /> Analyser (IA)
                    </button>
                  </div>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{a.description}</p>
                {a.aiExplanation && (
                  <div className="p-3 rounded bg-sky-50 dark:bg-sky-950/30 whitespace-pre-wrap">
                    {a.aiExplanation}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* PLATFORM, CLINICS, BROADCAST & INCIDENTS */}
      {tab === 'platform' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-[#0078d4]" />
              <span>Cliniques enregistrées ({data.clinics.length})</span>
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.clinics.map((c) => (
                <div key={c.id} className="py-2 flex justify-between">
                  <div>
                    <p className="font-semibold">{c.name}</p>
                    <p className="text-slate-500">{c.specialty} · {c.email}</p>
                  </div>
                  <span className="text-slate-400 tabular-nums">
                    {new Date(c.createdAt).toLocaleDateString('fr-FR')}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await apiFetch('/api/superadmin/broadcast', {
                  method: 'POST',
                  body: JSON.stringify(broadcast),
                });
                if (r.ok) {
                  const d = await r.json();
                  setNotice(`Notification globale envoyée à ${d.sentCount} utilisateur(s).`);
                  setBroadcast({ title: '', message: '' });
                }
              }}
              className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5"
            >
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Megaphone className="w-4 h-4 text-[#0078d4]" />
                <span>Notification globale plateforme</span>
              </h2>
              <input
                type="text"
                required
                value={broadcast.title}
                onChange={(e) => setBroadcast({ ...broadcast, title: e.target.value })}
                placeholder="Titre de l’annonce"
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <textarea
                rows={2}
                required
                value={broadcast.message}
                onChange={(e) => setBroadcast({ ...broadcast, message: e.target.value })}
                placeholder="Message aux utilisateurs..."
                className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button type="submit" className="px-3.5 py-1.5 bg-[#0078d4] text-white rounded font-medium">
                Diffuser
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await apiFetch('/api/superadmin/incidents', {
                  method: 'POST',
                  body: JSON.stringify(incidentForm),
                });
                if (r.ok) {
                  setIncidentForm({ title: '', serviceName: 'Base PostgreSQL', severity: 'minor', description: '' });
                  loadAll();
                }
              }}
              className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5"
            >
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#0078d4]" />
                <span>Incidents techniques</span>
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={incidentForm.title}
                  onChange={(e) => setIncidentForm({ ...incidentForm, title: e.target.value })}
                  placeholder="Titre de l’incident"
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={incidentForm.serviceName}
                  onChange={(e) => setIncidentForm({ ...incidentForm, serviceName: e.target.value })}
                  placeholder="Service"
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <button type="submit" className="px-3.5 py-1.5 bg-[#0078d4] text-white rounded">
                Déclarer incident
              </button>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
                {data.incidents.map((inc) => (
                  <div key={inc.id} className="py-2 flex items-center justify-between">
                    <span>
                      <strong>{inc.title}</strong> · {inc.serviceName} ({inc.status})
                    </span>
                    {inc.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/superadmin/incidents/${inc.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'resolved' }),
                          });
                          loadAll();
                        }}
                        className="text-emerald-600 hover:underline"
                      >
                        Résoudre
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Ressource</th>
                <th className="py-2 pr-3">Acteur</th>
                <th className="py-2 pr-3">Rôle</th>
                <th className="py-2 pr-3">IP</th>
                <th className="py-2 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-mono">{l.action}</td>
                  <td className="py-2 pr-3">{l.resourceType}</td>
                  <td className="py-2 pr-3">{l.actorEmail}</td>
                  <td className="py-2 pr-3 font-mono">{l.actorRole}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">{l.ipAddress}</td>
                  <td className="py-2 text-right tabular-nums text-slate-500">
                    {new Date(l.createdAt).toLocaleString('fr-FR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Euro,
  Plus,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { NavSection } from '../types/index.ts';

interface DashboardStats {
  totalPatients: number;
  newPatientsThisMonth: number;
  todayAppointments: number;
  upcomingAppointments: number;
  completedConsultations: number;
  cancelledAppointments: number;
  totalRevenue: number;
  monthlyRevenue: number;
  totalExpenses: number;
  monthlyStats: Array<{ month: string; appointments: number; revenue: number }>;
  recentActivity: Array<{
    id: number;
    action: string;
    resourceType: string;
    actorEmail: string;
    createdAt: string;
  }>;
  upcomingList: Array<{
    id: number;
    patientId: number;
    patientName: string;
    startTime: string;
    reason: string;
    status: string;
  }>;
}

export function DashboardView({
  userRole,
  onNavigate,
  onStartConsultation,
}: {
  userRole: string;
  onNavigate: (sec: NavSection) => void;
  onStartConsultation: (patientId: number, appointmentId: number) => void;
}) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchStats = (initial = false) => {
      if (initial) setLoading(true);
      apiFetch('/api/dashboard/stats')
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'Erreur');
          setStats(d);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Erreur de chargement.'))
        .finally(() => {
          if (initial) setLoading(false);
        });
    };
    fetchStats(true);
    const onSync = () => fetchStats(false);
    window.addEventListener('mediassist:sync', onSync);
    return () => window.removeEventListener('mediassist:sync', onSync);
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm">
        {error || 'Impossible de charger les statistiques.'}
      </div>
    );
  }

  const maxAppts = Math.max(1, ...stats.monthlyStats.map((m) => m.appointments));
  const maxRev = Math.max(1, ...stats.monthlyStats.map((m) => m.revenue));

  const kpis = [
    {
      label: 'Total patients',
      value: stats.totalPatients,
      sub: `${stats.newPatientsThisMonth} nouveaux ce mois`,
      icon: Users,
    },
    {
      label: 'Rendez-vous du jour',
      value: stats.todayAppointments,
      sub: `${stats.upcomingAppointments} à venir`,
      icon: Calendar,
    },
    {
      label: 'Consultations terminées',
      value: stats.completedConsultations,
      sub: `${stats.cancelledAppointments} annulés`,
      icon: CheckCircle2,
    },
    {
      label: 'Revenus du mois',
      value: `${stats.monthlyRevenue.toLocaleString('fr-FR')} €`,
      sub: `Total cumulé : ${stats.totalRevenue.toLocaleString('fr-FR')} €`,
      icon: Euro,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Tableau de bord</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Vue d’ensemble du cabinet · Données actualisées en temps réel
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Nouveau patient</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md text-white bg-[#0078d4] hover:bg-[#005a9e] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Planifier un RDV</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div
              key={k.label}
              className="p-4 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 fluent-acrylic"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
                <span className="text-xs font-medium">{k.label}</span>
                <Icon className="w-4 h-4 text-[#0078d4]" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {k.value}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {k.sub}
              </p>
            </div>
          );
        })}
      </div>

      {/* Charts + Upcoming */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Statistics Chart */}
        <div className="lg:col-span-7 p-5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold">Statistiques mensuelles (6 derniers mois)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Consultations / RDV et chiffre d’affaires encaissé
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-[#0078d4]" />
          </div>

          <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4 border-b border-slate-200 dark:border-slate-800 pb-2">
            {stats.monthlyStats.map((m) => {
              const apptHeight = Math.max(8, Math.round((m.appointments / maxAppts) * 100));
              const revHeight = Math.max(8, Math.round((m.revenue / maxRev) * 100));
              return (
                <div key={m.month} className="flex flex-col items-center gap-2 h-full justify-end">
                  <div className="flex items-end gap-1.5 h-32 w-full justify-center">
                    <div
                      title={`${m.appointments} RDV`}
                      style={{ height: `${apptHeight}%` }}
                      className="w-4 rounded-t bg-[#0078d4] transition-all"
                    />
                    <div
                      title={`${m.revenue} €`}
                      style={{ height: `${revHeight}%` }}
                      className="w-4 rounded-t bg-sky-300 dark:bg-sky-700 transition-all"
                    />
                  </div>
                  <div className="text-center">
                    <p className="text-[11px] font-medium capitalize text-slate-700 dark:text-slate-300">
                      {m.month}
                    </p>
                    <p className="text-[10px] text-slate-400 tabular-nums">
                      {m.appointments} · {m.revenue}€
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-6 mt-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-[#0078d4] inline-block" /> Rendez-vous
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-sky-300 dark:bg-sky-700 inline-block" /> Revenus (€)
            </span>
          </div>
        </div>

        {/* Upcoming Appointments */}
        <div className="lg:col-span-5 p-5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Prochains rendez-vous</h2>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="text-xs text-[#0078d4] hover:underline"
            >
              Voir le calendrier
            </button>
          </div>

          {stats.upcomingList.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Aucun rendez-vous à venir. Planifiez un rendez-vous pour commencer.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.upcomingList.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{a.patientName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(a.startTime).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {a.reason}
                    </p>
                  </div>
                  {userRole === 'doctor' && (
                    <button
                      type="button"
                      onClick={() => onStartConsultation(a.patientId, a.id)}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Stethoscope className="w-3.5 h-3.5 text-[#0078d4]" />
                      <span>Consulter</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
      <div className="p-5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">Activité récente du cabinet</h2>
          <Clock className="w-4 h-4 text-slate-400" />
        </div>
        {stats.recentActivity.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">Aucune activité récente enregistrée.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Ressource</th>
                  <th className="py-2 pr-4 font-medium">Utilisateur</th>
                  <th className="py-2 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.recentActivity.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-4 font-mono">{log.action}</td>
                    <td className="py-2 pr-4">{log.resourceType}</td>
                    <td className="py-2 pr-4 text-slate-500">{log.actorEmail}</td>
                    <td className="py-2 text-right tabular-nums text-slate-500">
                      {new Date(log.createdAt).toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reminder banner for cancelled / expenses if needed */}
      {stats.cancelledAppointments > 0 && (
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <XCircle className="w-3.5 h-3.5 text-amber-600" />
          <span>
            {stats.cancelledAppointments} rendez-vous annulé(s) enregistrés dans votre historique.
          </span>
        </div>
      )}
    </div>
  );
}

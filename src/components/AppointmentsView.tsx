import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  MessageCircle,
  Plus,
  Search,
  Send,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { AppointmentItem, PatientRecord } from '../types/index.ts';

export function AppointmentsView({
  userRole,
  onStartConsultation,
}: {
  userRole: string;
  onStartConsultation: (patientId: number, appointmentId: number) => void;
}) {
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [waitlist, setWaitlist] = useState<Array<{ id: number; patientId: number; patientName: string; priority: string; reason: string; status: string }>>([]);
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month' | 'waitlist' | 'whatsapp'>('week');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [waStatus, setWaStatus] = useState<{
    cloudApiConfigured: boolean;
    clinicWhatsappNumber: string;
    webhookUrl: string;
  } | null>(null);
  const [waLogs, setWaLogs] = useState<Array<{
    id: number;
    patientName: string;
    phoneNumber: string;
    direction: string;
    messageType: string;
    content: string;
    deliveryStatus: string;
    createdAt: string;
  }>>([]);
  const [waBusinessNumberInput, setWaBusinessNumberInput] = useState('');
  const [waBatchLinks, setWaBatchLinks] = useState<Array<{
    appointmentId: number;
    patientName: string;
    waUrl: string;
    sentViaApi: boolean;
  }>>([]);
  const [waModalAppt, setWaModalAppt] = useState<AppointmentItem | null>(null);
  const [waForm, setWaForm] = useState({ messageType: 'reminder', customMessage: '' });
  const [waPreparedResult, setWaPreparedResult] = useState<{
    sentViaApi: boolean;
    waUrl: string;
    message: string;
  } | null>(null);
  const [waBusy, setWaBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AppointmentItem | null>(null);
  const [form, setForm] = useState({
    patientId: '',
    date: new Date().toISOString().slice(0, 10),
    time: '09:00',
    durationMinutes: 30,
    reason: 'Consultation générale',
    notes: '',
    status: 'confirmed',
    isUrgent: false,
  });
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);
  const [waitlistForm, setWaitlistForm] = useState({ patientId: '', priority: 'normal', reason: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [apRes, patRes, wlRes, waStRes, waLgRes] = await Promise.all([
        apiFetch('/api/appointments'),
        apiFetch('/api/patients'),
        apiFetch('/api/waitlist'),
        apiFetch('/api/whatsapp/status'),
        apiFetch('/api/whatsapp/logs'),
      ]);
      if (apRes.ok) {
        const d = await apRes.json();
        setAppointments(d.appointments || []);
      }
      if (patRes.ok) {
        const d = await patRes.json();
        setPatients(d.patients || []);
      }
      if (wlRes.ok) {
        const d = await wlRes.json();
        setWaitlist(d.entries || []);
      }
      if (waStRes.ok) {
        const d = await waStRes.json();
        setWaStatus(d);
        setWaBusinessNumberInput(d.clinicWhatsappNumber || '');
      }
      if (waLgRes.ok) {
        const d = await waLgRes.json();
        setWaLogs(d.logs || []);
      }
    } catch {
      setError('Erreur de chargement du calendrier.');
    }
  }, []);

  useEffect(() => {
    loadData();
    const onSync = (e: Event) => {
      const ev = (e as CustomEvent<{ type?: string }>).detail;
      if (!ev?.type || ev.type === 'appointment:changed' || ev.type === 'patient:changed') {
        loadData();
      }
    };
    window.addEventListener('mediassist:sync', onSync);
    return () => window.removeEventListener('mediassist:sync', onSync);
  }, [loadData]);

  const openNew = () => {
    setEditing(null);
    setConflictWarning(null);
    setForm({
      patientId: patients[0] ? String(patients[0].id) : '',
      date: anchorDate.toISOString().slice(0, 10),
      time: '09:00',
      durationMinutes: 30,
      reason: 'Consultation générale',
      notes: '',
      status: 'confirmed',
      isUrgent: false,
    });
    setModalOpen(true);
  };

  const openEdit = (a: AppointmentItem) => {
    setEditing(a);
    setConflictWarning(null);
    const dt = new Date(a.startTime);
    setForm({
      patientId: String(a.patientId),
      date: dt.toISOString().slice(0, 10),
      time: dt.toTimeString().slice(0, 5),
      durationMinutes: a.durationMinutes,
      reason: a.reason,
      notes: a.notes || '',
      status: a.status,
      isUrgent: a.isUrgent,
    });
    setModalOpen(true);
  };

  const saveAppointment = async (ignoreConflict = false) => {
    setError(null);
    setConflictWarning(null);
    const startTime = new Date(`${form.date}T${form.time}:00`);
    const payload = {
      patientId: Number(form.patientId),
      startTime: startTime.toISOString(),
      durationMinutes: Number(form.durationMinutes),
      reason: form.reason,
      notes: form.notes,
      status: form.status,
      isUrgent: form.isUrgent,
      ignoreConflict,
    };

    const res = await apiFetch(editing ? `/api/appointments/${editing.id}` : '/api/appointments', {
      method: editing ? 'PATCH' : 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.status === 409) {
      setConflictWarning(data.error);
      return;
    }
    if (!res.ok) {
      setError(data.error || 'Erreur lors de la sauvegarde.');
      return;
    }
    setModalOpen(false);
    await loadData();
  };

  const updateStatus = async (id: number, status: string) => {
    await apiFetch(`/api/appointments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    loadData();
  };

  const sendReminder = async (id: number) => {
    const res = await apiFetch(`/api/appointments/${id}/remind`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setNotice(data.message);
      loadData();
    }
  };

  const deleteAppt = async (id: number) => {
    await apiFetch(`/api/appointments/${id}`, { method: 'DELETE' });
    loadData();
  };

  const addWaitlistEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waitlistForm.patientId) return;
    const res = await apiFetch('/api/waitlist', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(waitlistForm.patientId),
        priority: waitlistForm.priority,
        reason: waitlistForm.reason,
      }),
    });
    if (res.ok) {
      setWaitlistForm({ patientId: '', priority: 'normal', reason: '' });
      loadData();
    }
  };

  const filtered = appointments.filter((a) => {
    if (statusFilter !== 'all' && a.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        (a.patientName || '').toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const shiftDate = (days: number) => {
    const next = new Date(anchorDate);
    next.setDate(next.getDate() + days);
    setAnchorDate(next);
  };

  // Compute days for week or month view
  const getWeekDays = () => {
    const start = new Date(anchorDate);
    const day = start.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    start.setDate(start.getDate() + diff);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  };

  const getMonthDays = () => {
    const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const daysInMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const d = new Date(first);
      d.setDate(i + 1);
      return d;
    });
  };

  const statusLabel: Record<string, string> = {
    pending: 'En attente',
    confirmed: 'Confirmé',
    completed: 'Terminé',
    cancelled: 'Annulé',
    no_show: 'Absent',
  };

  const isSameDay = (d1: Date, d2: Date) =>
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Calendrier & Rendez-vous</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Détection automatique des conflits horaires, rappels et liste d’attente
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md text-white bg-[#0078d4] hover:bg-[#005a9e]"
        >
          <Plus className="w-4 h-4" />
          <span>Nouveau rendez-vous</span>
        </button>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
      {notice && <div className="p-3 rounded bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 text-xs">{notice}</div>}

      {/* Toolbar */}
      <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
          {[
            { id: 'day', label: 'Jour' },
            { id: 'week', label: 'Semaine' },
            { id: 'month', label: 'Mois' },
            { id: 'waitlist', label: `Liste d’attente (${waitlist.filter((w) => w.status === 'waiting').length})` },
            { id: 'whatsapp', label: 'WhatsApp RDV' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id as typeof viewMode)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                viewMode === m.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftDate(viewMode === 'month' ? -30 : viewMode === 'week' ? -7 : -1)}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(new Date())}
            className="px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700"
          >
            Aujourd’hui
          </button>
          <span className="text-xs font-semibold px-2 capitalize">
            {anchorDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
          </span>
          <button
            type="button"
            onClick={() => shiftDate(viewMode === 'month' ? 30 : viewMode === 'week' ? 7 : 1)}
            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Patient ou motif..."
              className="pl-8 pr-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="all">Tous statuts</option>
            <option value="pending">En attente</option>
            <option value="confirmed">Confirmé</option>
            <option value="completed">Terminé</option>
            <option value="cancelled">Annulé</option>
            <option value="no_show">Absent</option>
          </select>
        </div>
      </div>

      {/* DAY VIEW */}
      {viewMode === 'day' && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h2 className="text-sm font-semibold capitalize">
            {anchorDate.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          {filtered.filter((a) => isSameDay(new Date(a.startTime), anchorDate)).length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Aucun rendez-vous pour cette journée.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered
                .filter((a) => isSameDay(new Date(a.startTime), anchorDate))
                .map((a) => (
                  <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">
                        <span className="font-mono text-[#0078d4] mr-2">
                          {new Date(a.startTime).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {a.patientName}
                        {a.isUrgent && <span className="ml-2 text-xs text-red-600 font-bold">URGENT</span>}
                      </p>
                      <p className="text-xs text-slate-500">
                        {a.reason} · {a.durationMinutes} min · {statusLabel[a.status] || a.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {userRole === 'doctor' && a.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => onStartConsultation(a.patientId, a.id)}
                          className="px-2.5 py-1 text-xs rounded bg-[#0078d4] text-white flex items-center gap-1"
                        >
                          <Stethoscope className="w-3 h-3" /> Consulter
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => sendReminder(a.id)}
                        className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700"
                        title="Envoyer rappel"
                      >
                        <Bell className="w-3 h-3 inline mr-1" />
                        {a.reminderSent ? 'Rappelé' : 'Rappel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWaModalAppt(a);
                          setWaPreparedResult(null);
                          setWaForm({ messageType: a.status === 'cancelled' ? 'cancellation' : 'reminder', customMessage: '' });
                        }}
                        className="px-2.5 py-1 text-xs rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center gap-1"
                      >
                        <MessageCircle className="w-3 h-3" /> WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(a)}
                        className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700"
                      >
                        Modifier / Déplacer
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAppt(a.id)}
                        className="p-1.5 text-red-600 rounded hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* WEEK VIEW */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
          {getWeekDays().map((day) => {
            const dayAppts = filtered.filter((a) => isSameDay(new Date(a.startTime), day));
            const today = isSameDay(day, new Date());
            return (
              <div
                key={day.toISOString()}
                className={`rounded-lg border p-3 min-h-[220px] flex flex-col ${
                  today
                    ? 'border-[#0078d4] bg-sky-50/30 dark:bg-sky-950/15'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="pb-2 mb-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-semibold capitalize">
                    {day.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">{dayAppts.length}</span>
                </div>
                <div className="space-y-2 flex-1">
                  {dayAppts.map((a) => (
                    <div
                      key={a.id}
                      onClick={() => openEdit(a)}
                      className="p-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:border-[#0078d4] cursor-pointer text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px] text-[#0078d4] dark:text-sky-400">
                        <span>
                          {new Date(a.startTime).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span>{a.durationMinutes}m</span>
                      </div>
                      <p className="font-semibold truncate">{a.patientName}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {statusLabel[a.status] || a.status} · {a.reason}
                      </p>
                      <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                        {userRole === 'doctor' && a.status !== 'completed' && a.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => onStartConsultation(a.patientId, a.id)}
                            className="text-[11px] text-[#0078d4] hover:underline"
                          >
                            Consulter
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setWaModalAppt(a);
                            setWaPreparedResult(null);
                            setWaForm({ messageType: 'reminder', customMessage: '' });
                          }}
                          className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
                          title="Envoyer un message WhatsApp"
                        >
                          WhatsApp
                        </button>
                        {a.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => updateStatus(a.id, 'confirmed')}
                            className="text-[11px] text-emerald-600 hover:underline ml-auto"
                          >
                            Confirmer
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MONTH VIEW */}
      {viewMode === 'month' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
          {getMonthDays().map((day) => {
            const countDay = filtered.filter((a) => isSameDay(new Date(a.startTime), day)).length;
            return (
              <button
                key={day.toISOString()}
                type="button"
                onClick={() => {
                  setAnchorDate(day);
                  setViewMode('day');
                }}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#0078d4] text-left h-20 flex flex-col justify-between"
              >
                <span className="text-xs font-semibold tabular-nums">{day.getDate()}</span>
                {countDay > 0 && (
                  <span className="text-[11px] text-[#0078d4] font-medium tabular-nums">
                    {countDay} RDV
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* WAITLIST & EMERGENCIES */}
      {viewMode === 'waitlist' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={addWaitlistEntry}
            className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 h-fit"
          >
            <h2 className="text-sm font-semibold">Ajouter à la liste d’attente / urgence</h2>
            <select
              required
              value={waitlistForm.patientId}
              onChange={(e) => setWaitlistForm({ ...waitlistForm, patientId: e.target.value })}
              className="w-full px-2.5 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Sélectionner un patient...</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName} {p.firstName}
                </option>
              ))}
            </select>
            <select
              value={waitlistForm.priority}
              onChange={(e) => setWaitlistForm({ ...waitlistForm, priority: e.target.value })}
              className="w-full px-2.5 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="normal">Priorité normale</option>
              <option value="urgent">Urgent</option>
              <option value="emergency">Urgence vitale / immédiate</option>
            </select>
            <input
              type="text"
              required
              value={waitlistForm.reason}
              onChange={(e) => setWaitlistForm({ ...waitlistForm, reason: e.target.value })}
              placeholder="Motif"
              className="w-full px-2.5 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button type="submit" className="w-full py-2 text-xs font-medium text-white bg-[#0078d4] rounded">
              Ajouter à la file
            </button>
          </form>

          <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {waitlist.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Liste d’attente vide.</p>
            ) : (
              waitlist.map((w) => (
                <div key={w.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold">
                      {w.patientName} ·{' '}
                      <span className={w.priority !== 'normal' ? 'text-red-600' : 'text-slate-500'}>
                        {w.priority.toUpperCase()}
                      </span>
                    </p>
                    <p className="text-slate-500">{w.reason} · Statut : {w.status}</p>
                  </div>
                  {w.status === 'waiting' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/waitlist/${w.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'scheduled' }),
                        });
                        loadData();
                      }}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700"
                    >
                      Marquer pris en charge
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* WHATSAPP APPOINTMENT MANAGEMENT TAB */}
      {viewMode === 'whatsapp' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <span>Gestion des RDV par WhatsApp</span>
                </h2>
                <span className={`font-medium ${waStatus?.cloudApiConfigured ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {waStatus?.cloudApiConfigured ? 'Cloud API active' : 'Mode lien direct wa.me'}
                </span>
              </div>

              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Envoyez des confirmations, rappels et reports sur le WhatsApp du patient depuis n’importe quel rendez-vous.
                Avec Meta WhatsApp Cloud API configuré côté serveur, les patients peuvent répondre{' '}
                <code className="font-mono">CONFIRMER</code>, <code className="font-mono">ANNULER</code>,{' '}
                <code className="font-mono">MES RDV</code> ou <code className="font-mono">RDV AAAA-MM-JJ HH:MM</code>.
              </p>

              {(userRole === 'doctor' || userRole === 'clinic_admin') && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <label className="block font-medium">Numéro WhatsApp public du cabinet</label>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={waBusinessNumberInput}
                      onChange={(e) => setWaBusinessNumberInput(e.target.value)}
                      placeholder="+33612345678"
                      className="flex-1 px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const r = await apiFetch('/api/whatsapp/settings', {
                          method: 'PATCH',
                          body: JSON.stringify({ whatsappNumber: waBusinessNumberInput }),
                        });
                        if (r.ok) {
                          setNotice('Numéro WhatsApp du cabinet enregistré.');
                          loadData();
                        }
                      }}
                      className="px-3 py-2 bg-[#0078d4] text-white rounded font-medium"
                    >
                      Enregistrer
                    </button>
                  </div>
                </div>
              )}

              {waStatus?.webhookUrl && (
                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/70 space-y-1">
                  <p className="font-medium text-slate-600 dark:text-slate-300">URL Webhook Meta Cloud API :</p>
                  <p className="font-mono text-[11px] break-all select-all text-slate-500">{waStatus.webhookUrl}</p>
                </div>
              )}

              <button
                type="button"
                disabled={waBusy}
                onClick={async () => {
                  setWaBusy(true);
                  setError(null);
                  try {
                    const r = await apiFetch('/api/whatsapp/remind-upcoming', { method: 'POST' });
                    const d = await r.json();
                    if (!r.ok) throw new Error(d.error || 'Erreur');
                    setWaBatchLinks(d.preparedLinks || []);
                    setNotice(
                      d.processedCount === 0
                        ? 'Aucun rendez-vous à rappeler dans les prochaines 48h.'
                        : `${d.processedCount} rappel(s) WhatsApp traité(s) (${d.sentApiCount} envoyé(s) automatiquement).`,
                    );
                    loadData();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Erreur WhatsApp.');
                  } finally {
                    setWaBusy(false);
                  }
                }}
                className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Rappeler les RDV à venir (48h) par WhatsApp</span>
              </button>

              {waBatchLinks.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <p className="font-semibold">Liens directs prêts à envoyer :</p>
                  {waBatchLinks.map((item) => (
                    <div key={item.appointmentId} className="flex items-center justify-between py-1">
                      <span>{item.patientName}</span>
                      {item.sentViaApi ? (
                        <span className="text-emerald-600 font-medium">Envoyé (API)</span>
                      ) : (
                        <a
                          href={item.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0078d4] hover:underline flex items-center gap-1"
                        >
                          Ouvrir WhatsApp <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
              <h2 className="text-sm font-semibold">Journal des échanges WhatsApp RDV ({waLogs.length})</h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
                {waLogs.length === 0 ? (
                  <p className="py-8 text-center text-slate-500">Aucun message WhatsApp enregistré pour le moment.</p>
                ) : (
                  waLogs.map((log) => (
                    <div key={log.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">
                          {log.direction === 'inbound' ? '⬅ Entrant' : '➡ Sortant'} · {log.patientName} ({log.phoneNumber})
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {new Date(log.createdAt).toLocaleString('fr-FR')}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{log.content}</p>
                      <p className="text-[11px] text-slate-400">
                        Type : {log.messageType} · Statut : {log.deliveryStatus}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Add / Edit Appointment */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
            <h2 className="text-base font-bold flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#0078d4]" />
              <span>{editing ? 'Modifier / Déplacer le rendez-vous' : 'Planifier un rendez-vous'}</span>
            </h2>

            {conflictWarning && (
              <div className="p-3 rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4" /> {conflictWarning}
                </p>
                <button
                  type="button"
                  onClick={() => saveAppointment(true)}
                  className="underline font-medium"
                >
                  Forcer l’enregistrement malgré le chevauchement
                </button>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Patient *</label>
                <select
                  required
                  value={form.patientId}
                  onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">Sélectionner un patient...</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.lastName} {p.firstName} ({p.phone || p.dateOfBirth})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">Date</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Heure</label>
                  <input
                    type="time"
                    value={form.time}
                    onChange={(e) => setForm({ ...form, time: e.target.value })}
                    className="w-full px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Durée (min)</label>
                  <select
                    value={form.durationMinutes}
                    onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                    className="w-full px-2 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    {[15, 20, 30, 45, 60].map((d) => (
                      <option key={d} value={d}>
                        {d} min
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Motif de consultation</label>
                <input
                  type="text"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Statut</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="pending">En attente</option>
                    <option value="confirmed">Confirmé</option>
                    <option value="completed">Terminé</option>
                    <option value="cancelled">Annulé</option>
                    <option value="no_show">Absent</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isUrgent}
                    onChange={(e) => setForm({ ...form, isUrgent: e.target.checked })}
                  />
                  <span>Rendez-vous urgent</span>
                </label>
              </div>

              <div>
                <label className="block font-medium mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 text-xs rounded border border-slate-300 dark:border-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => saveAppointment(false)}
                className="px-4 py-2 text-xs font-medium rounded text-white bg-[#0078d4] hover:bg-[#005a9e] flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal WhatsApp Message for an Appointment */}
      {waModalAppt && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 text-xs">
            <h2 className="text-base font-bold flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-600" />
              <span>WhatsApp — {waModalAppt.patientName}</span>
            </h2>
            <p className="text-slate-500">
              RDV du {new Date(waModalAppt.startTime).toLocaleString('fr-FR')} · {waModalAppt.reason}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block font-medium mb-1">Type de message</label>
                <select
                  value={waForm.messageType}
                  onChange={(e) => setWaForm({ ...waForm, messageType: e.target.value })}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="reminder">Rappel de rendez-vous</option>
                  <option value="confirmation">Confirmation de rendez-vous</option>
                  <option value="reschedule">Reprogrammation / Changement d’horaire</option>
                  <option value="cancellation">Annulation de rendez-vous</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Message personnalisé (optionnel)</label>
                <textarea
                  rows={3}
                  value={waForm.customMessage}
                  onChange={(e) => setWaForm({ ...waForm, customMessage: e.target.value })}
                  placeholder="Laisser vide pour générer automatiquement le message médical adapté..."
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            {waPreparedResult && (
              <div className="p-3 rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
                <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                  {waPreparedResult.sentViaApi
                    ? 'Message envoyé automatiquement via WhatsApp Cloud API.'
                    : 'Message prêt — cliquez ci-dessous pour l’envoyer dans WhatsApp :'}
                </p>
                <p className="text-slate-700 dark:text-slate-300">{waPreparedResult.message}</p>
                <a
                  href={waPreparedResult.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 text-white font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ouvrir WhatsApp</span>
                </a>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setWaModalAppt(null)}
                className="px-3.5 py-2 rounded border border-slate-300 dark:border-slate-700"
              >
                Fermer
              </button>
              <button
                type="button"
                disabled={waBusy}
                onClick={async () => {
                  setWaBusy(true);
                  setError(null);
                  try {
                    const res = await apiFetch(`/api/whatsapp/appointments/${waModalAppt.id}/send`, {
                      method: 'POST',
                      body: JSON.stringify(waForm),
                    });
                    const d = await res.json();
                    if (!res.ok) throw new Error(d.error || 'Erreur WhatsApp');
                    setWaPreparedResult({ sentViaApi: d.sentViaApi, waUrl: d.waUrl, message: d.message });
                    loadData();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Erreur.');
                  } finally {
                    setWaBusy(false);
                  }
                }}
                className="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{waBusy ? 'Préparation...' : 'Préparer / Envoyer WhatsApp'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

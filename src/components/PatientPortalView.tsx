import { useCallback, useEffect, useState } from 'react';
import { Calendar, Download, FileText, MessageCircle, Receipt } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { exportInvoicePdf, exportMedicalDocumentPdf, exportPrescriptionPdf } from '../lib/pdfExport.ts';
import type {
  AppointmentItem,
  InvoiceRecord,
  MedicalDocRecord,
  NavSection,
  PatientRecord,
  PrescriptionRecord,
} from '../types/index.ts';

interface PortalBundle {
  patient: PatientRecord | null;
  clinicWhatsappNumber?: string;
  appointments: AppointmentItem[];
  prescriptions: PrescriptionRecord[];
  documents: MedicalDocRecord[];
  labResults: Array<{ id: number; testName: string; resultValue: string; unit: string; performedAt: string }>;
  invoices: InvoiceRecord[];
  availableDoctors: Array<{ id: number; name: string; specialty: string; clinicName: string }>;
}

export function PatientPortalView({ activeSection }: { activeSection: NavSection }) {
  const [bundle, setBundle] = useState<PortalBundle | null>(null);
  const [publicClinics, setPublicClinics] = useState<Array<{ id: number; name: string }>>([]);
  const [clinicId, setClinicId] = useState('');
  const [profileForm, setProfileForm] = useState({
    phone: '',
    address: '',
    dateOfBirth: '1990-01-01',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });
  const [bookForm, setBookForm] = useState({
    doctorId: '',
    date: new Date().toISOString().slice(0, 10),
    time: '10:00',
    reason: 'Consultation',
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await apiFetch('/api/portal/overview');
    if (res.ok) {
      const d = (await res.json()) as PortalBundle;
      setBundle(d);
      if (d.patient) {
        setProfileForm({
          phone: d.patient.phone || '',
          address: d.patient.address || '',
          dateOfBirth: d.patient.dateOfBirth || '1990-01-01',
          emergencyContactName: d.patient.emergencyContactName || '',
          emergencyContactPhone: d.patient.emergencyContactPhone || '',
        });
      }
      if (d.availableDoctors.length > 0 && !bookForm.doctorId) {
        setBookForm((prev) => ({ ...prev, doctorId: String(d.availableDoctors[0]!.id) }));
      }
    }
  }, [bookForm.doctorId]);

  useEffect(() => {
    loadOverview();
    fetch('/api/clinics/public')
      .then((r) => r.json())
      .then((d) => setPublicClinics(d.clinics || []))
      .catch(() => {});
  }, [loadOverview]);

  const handleSavePortalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/portal/profile', {
      method: 'PATCH',
      body: JSON.stringify({ ...profileForm, clinicId: clinicId ? Number(clinicId) : undefined }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Erreur');
      return;
    }
    setNotice('Informations enregistrées.');
    await loadOverview();
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await apiFetch('/api/portal/appointments', {
      method: 'POST',
      body: JSON.stringify({
        doctorId: Number(bookForm.doctorId),
        startTime: new Date(`${bookForm.date}T${bookForm.time}:00`).toISOString(),
        reason: bookForm.reason,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || 'Créneau indisponible');
      return;
    }
    setNotice('Demande de rendez-vous enregistrée.');
    loadOverview();
  };

  if (!bundle) {
    return <div className="p-6 text-xs text-slate-500">Chargement de votre espace patient...</div>;
  }

  if (!bundle.patient) {
    return (
      <div className="max-w-lg mx-auto p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <h1 className="text-lg font-bold">Activer votre dossier patient</h1>
        <p className="text-xs text-slate-500">
          Choisissez votre cabinet médical et complétez vos coordonnées pour prendre rendez-vous et consulter vos documents.
        </p>
        {error && <div className="p-2.5 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
        <form onSubmit={handleSavePortalProfile} className="space-y-3 text-xs">
          <select
            required
            value={clinicId}
            onChange={(e) => setClinicId(e.target.value)}
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="">Sélectionner un cabinet médical...</option>
            {publicClinics.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            required
            value={profileForm.dateOfBirth}
            onChange={(e) => setProfileForm({ ...profileForm, dateOfBirth: e.target.value })}
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <input
            type="tel"
            placeholder="Téléphone"
            value={profileForm.phone}
            onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <button type="submit" className="w-full py-2.5 bg-[#0078d4] text-white rounded font-medium">
            Activer mon espace patient
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">
          Bonjour {bundle.patient.firstName} {bundle.patient.lastName}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Espace patient personnel · Accès strictement réservé à vos informations
        </p>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 text-emerald-700 text-xs">{notice}</div>}

      {(activeSection === 'dashboard' || activeSection === 'appointments') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleBook}
            className="lg:col-span-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs h-fit"
          >
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#0078d4]" />
              <span>Prendre rendez-vous en ligne</span>
            </h2>
            <select
              required
              value={bookForm.doctorId}
              onChange={(e) => setBookForm({ ...bookForm, doctorId: e.target.value })}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              {bundle.availableDoctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.specialty})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                required
                value={bookForm.date}
                onChange={(e) => setBookForm({ ...bookForm, date: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="time"
                required
                value={bookForm.time}
                onChange={(e) => setBookForm({ ...bookForm, time: e.target.value })}
                className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <input
              type="text"
              required
              value={bookForm.reason}
              onChange={(e) => setBookForm({ ...bookForm, reason: e.target.value })}
              placeholder="Motif"
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button type="submit" className="w-full py-2 bg-[#0078d4] text-white rounded font-medium">
              Réserver ce créneau
            </button>
            {bundle.clinicWhatsappNumber && (
              <a
                href={`https://wa.me/${bundle.clinicWhatsappNumber.replace(/\D/g, '')}?text=${encodeURIComponent(
                  `Bonjour, je souhaite demander un rendez-vous le ${bookForm.date} à ${bookForm.time} (${bookForm.reason}) — ${bundle.patient.firstName} ${bundle.patient.lastName}.`,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 rounded border border-emerald-600 text-emerald-700 dark:text-emerald-300 font-medium flex items-center justify-center gap-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Demander ce RDV via WhatsApp</span>
              </a>
            )}
          </form>

          <div className="lg:col-span-8 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">Mes rendez-vous ({bundle.appointments.length})</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {bundle.appointments.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {new Date(a.startTime).toLocaleString('fr-FR')} · {a.doctorName}
                    </p>
                    <p className="text-slate-500">
                      {a.reason} · Statut : {a.status}
                    </p>
                  </div>
                  {a.status !== 'cancelled' && a.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/portal/appointments/${a.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ action: 'cancel' }),
                        });
                        loadOverview();
                      }}
                      className="text-red-600 hover:underline"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {(activeSection === 'dashboard' || activeSection === 'documents') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#0078d4]" />
              <span>Mes ordonnances ({bundle.prescriptions.length})</span>
            </h2>
            {bundle.prescriptions.map((rx) => (
              <div key={rx.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <p className="font-mono font-semibold">{rx.prescriptionNumber}</p>
                  <p className="text-slate-500">{rx.issueDate}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportPrescriptionPdf({
                      prescription: {
                        ...rx,
                        patientName: `${bundle.patient?.firstName} ${bundle.patient?.lastName}`,
                      },
                      clinic: null,
                      doctor: null,
                      doctorName: 'Médecin prescripteur',
                    })
                  }
                  className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
            <h2 className="text-sm font-semibold">Documents autorisés ({bundle.documents.length})</h2>
            {bundle.documents.map((doc) => (
              <div key={doc.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{doc.title}</p>
                  <p className="text-slate-500">{new Date(doc.createdAt).toLocaleDateString('fr-FR')}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportMedicalDocumentPdf({
                      document: {
                        ...doc,
                        patientName: `${bundle.patient?.firstName} ${bundle.patient?.lastName}`,
                      },
                      clinic: null,
                      doctor: null,
                      doctorName: 'Médecin',
                    })
                  }
                  className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {(activeSection === 'dashboard' || activeSection === 'billing') && (
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Receipt className="w-4 h-4 text-[#0078d4]" />
            <span>Mes factures ({bundle.invoices.length})</span>
          </h2>
          {bundle.invoices.map((inv) => (
            <div key={inv.id} className="py-2 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
              <span>
                <span className="font-mono mr-2">{inv.invoiceNumber}</span>
                {inv.description} · {inv.status}
              </span>
              <div className="flex items-center gap-3">
                <span className="font-semibold tabular-nums">{inv.totalAmount} €</span>
                <button
                  type="button"
                  onClick={() => exportInvoicePdf({ invoice: inv, clinic: null })}
                  className="text-[#0078d4] hover:underline"
                >
                  PDF
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeSection === 'profile' && (
        <form
          onSubmit={handleSavePortalProfile}
          className="max-w-lg p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs"
        >
          <h2 className="text-sm font-semibold">Modifier mes informations personnelles</h2>
          <input
            type="tel"
            value={profileForm.phone}
            onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
            placeholder="Téléphone"
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <input
            type="text"
            value={profileForm.address}
            onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
            placeholder="Adresse"
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <input
            type="text"
            value={profileForm.emergencyContactName}
            onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })}
            placeholder="Personne à contacter en cas d'urgence"
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <input
            type="tel"
            value={profileForm.emergencyContactPhone}
            onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })}
            placeholder="Téléphone urgence"
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
          <button type="submit" className="px-4 py-2 bg-[#0078d4] text-white rounded font-medium">
            Mettre à jour
          </button>
        </form>
      )}
    </div>
  );
}

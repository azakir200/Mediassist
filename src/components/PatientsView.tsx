import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Bot,
  Download,
  FilePlus2,
  FlaskConical,
  Plus,
  Search,
  ShieldAlert,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { downloadCsv } from '../lib/pdfExport.ts';
import type { PatientRecord } from '../types/index.ts';

interface PatientsViewProps {
  userRole: string;
  selectedPatientId: number | null;
  onSelectPatient: (id: number | null) => void;
  onStartConsultation: (patientId: number) => void;
  onCreatePrescription: (patientId: number) => void;
}

interface PatientDetailBundle {
  patient: PatientRecord;
  allergies: Array<{ id: number; allergen: string; reaction: string; severity: string; notes: string }>;
  medicalHistory: Array<{ id: number; category: string; title: string; description: string; diagnosedDate: string; status: string }>;
  consultations: Array<{ id: number; chiefComplaint: string; diagnosis: string; observations: string; status: string; createdAt: string }>;
  prescriptions: Array<{ id: number; prescriptionNumber: string; issueDate: string; isValidated: boolean }>;
  documents: Array<{ id: number; docType: string; title: string; isValidated: boolean; createdAt: string }>;
  labResults: Array<{ id: number; testName: string; category: string; resultValue: string; referenceRange: string; unit: string; isAbnormal: boolean; performedAt: string; aiExplanation: string }>;
  invoices: Array<{ id: number; invoiceNumber: string; totalAmount: string; status: string; issuedAt: string }>;
}

export function PatientsView({
  userRole,
  selectedPatientId,
  onSelectPatient,
  onStartConsultation,
  onCreatePrescription,
}: PatientsViewProps) {
  const [patientsList, setPatientsList] = useState<PatientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('all');
  const [showArchived, setShowArchived] = useState(false);

  const [detail, setDetail] = useState<PatientDetailBundle | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'history' | 'labs' | 'records'>('overview');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [labExplanation, setLabExplanation] = useState<Record<number, string>>({});

  // Create/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    gender: 'Femme',
    phone: '',
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
    bloodGroup: 'Inconnu',
    chronicConditions: '',
    regularMedications: '',
    doctorPrivateNotes: '',
    consentSigned: true,
    photoUrl: '',
  });

  // Sub-forms inside patient file
  const [newAllergy, setNewAllergy] = useState({ allergen: '', reaction: '', severity: 'moderate' });
  const [newHistory, setNewHistory] = useState({ category: 'chronic', title: '', description: '', diagnosedDate: '' });
  const [newLab, setNewLab] = useState({
    testName: '',
    category: 'biology',
    resultValue: '',
    referenceRange: '',
    unit: '',
    isAbnormal: false,
    visibleToPatient: true,
  });

  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (genderFilter !== 'all') params.set('gender', genderFilter);
      if (showArchived) params.set('archived', 'true');
      const res = await apiFetch(`/api/patients?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur de chargement');
      setPatientsList(data.patients || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  }, [search, genderFilter, showArchived]);

  useEffect(() => {
    loadPatients();
    const onSync = (e: Event) => {
      const ev = (e as CustomEvent<{ type?: string }>).detail;
      if (!ev?.type || ev.type === 'patient:changed') {
        loadPatients();
      }
    };
    window.addEventListener('mediassist:sync', onSync);
    return () => window.removeEventListener('mediassist:sync', onSync);
  }, [loadPatients]);

  const loadPatientDetail = useCallback(async (id: number) => {
    setError(null);
    setAiSummary(null);
    try {
      const res = await apiFetch(`/api/patients/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossible de charger la fiche');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Accès refusé ou introuvable.');
      onSelectPatient(null);
    }
  }, [onSelectPatient]);

  useEffect(() => {
    if (selectedPatientId) {
      loadPatientDetail(selectedPatientId);
    } else {
      setDetail(null);
    }
  }, [selectedPatientId, loadPatientDetail]);

  const openCreateModal = () => {
    setEditingPatient(null);
    setForm({
      firstName: '',
      lastName: '',
      dateOfBirth: '1990-01-01',
      gender: 'Femme',
      phone: '',
      email: '',
      address: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: '',
      bloodGroup: 'Inconnu',
      chronicConditions: '',
      regularMedications: '',
      doctorPrivateNotes: '',
      consentSigned: true,
      photoUrl: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (p: PatientRecord) => {
    setEditingPatient(p);
    setForm({
      firstName: p.firstName,
      lastName: p.lastName,
      dateOfBirth: p.dateOfBirth,
      gender: p.gender,
      phone: p.phone || '',
      email: p.email || '',
      address: p.address || '',
      emergencyContactName: p.emergencyContactName || '',
      emergencyContactPhone: p.emergencyContactPhone || '',
      emergencyContactRelation: p.emergencyContactRelation || '',
      bloodGroup: p.bloodGroup || 'Inconnu',
      chronicConditions: p.chronicConditions || '',
      regularMedications: p.regularMedications || '',
      doctorPrivateNotes: p.doctorPrivateNotes || '',
      consentSigned: p.consentSigned,
      photoUrl: p.photoUrl || '',
    });
    setModalOpen(true);
  };

  const handleSavePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const url = editingPatient ? `/api/patients/${editingPatient.id}` : '/api/patients';
      const method = editingPatient ? 'PATCH' : 'POST';
      const res = await apiFetch(url, { method, body: JSON.stringify(form) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur d’enregistrement');
      setModalOpen(false);
      await loadPatients();
      if (data.patient?.id) {
        onSelectPatient(data.patient.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const handleArchiveOrDelete = async (id: number) => {
    const res = await apiFetch(`/api/patients/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Erreur');
      return;
    }
    onSelectPatient(null);
    await loadPatients();
  };

  const handleAiSummarize = async () => {
    if (!detail) return;
    setAiLoading(true);
    try {
      const res = await apiFetch('/api/ai/patient-summary', {
        method: 'POST',
        body: JSON.stringify({ patientId: detail.patient.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur IA');
      setAiSummary(`${data.summary}\n\n— ${data.disclaimer}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleExplainLab = async (lab: PatientDetailBundle['labResults'][0]) => {
    try {
      const res = await apiFetch('/api/ai/explain-lab', {
        method: 'POST',
        body: JSON.stringify(lab),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur IA');
      setLabExplanation((prev) => ({ ...prev, [lab.id]: data.explanation }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA');
    }
  };

  const handleAddAllergy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newAllergy.allergen.trim()) return;
    const res = await apiFetch(`/api/patients/${detail.patient.id}/allergies`, {
      method: 'POST',
      body: JSON.stringify(newAllergy),
    });
    if (res.ok) {
      setNewAllergy({ allergen: '', reaction: '', severity: 'moderate' });
      loadPatientDetail(detail.patient.id);
    }
  };

  const handleAddHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newHistory.title.trim()) return;
    const res = await apiFetch(`/api/patients/${detail.patient.id}/history`, {
      method: 'POST',
      body: JSON.stringify(newHistory),
    });
    if (res.ok) {
      setNewHistory({ category: 'chronic', title: '', description: '', diagnosedDate: '' });
      loadPatientDetail(detail.patient.id);
    }
  };

  const handleAddLab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newLab.testName.trim()) return;
    const res = await apiFetch(`/api/patients/${detail.patient.id}/labs`, {
      method: 'POST',
      body: JSON.stringify(newLab),
    });
    if (res.ok) {
      setNewLab({
        testName: '',
        category: 'biology',
        resultValue: '',
        referenceRange: '',
        unit: '',
        isAbnormal: false,
        visibleToPatient: true,
      });
      loadPatientDetail(detail.patient.id);
    }
  };

  const handleExportPatients = () => {
    downloadCsv(
      'patients_mediassist.csv',
      ['ID', 'Nom', 'Prénom', 'Date de naissance', 'Âge', 'Sexe', 'Téléphone', 'Email', 'Groupe sanguin'],
      patientsList.map((p) => [
        p.id,
        p.lastName,
        p.firstName,
        p.dateOfBirth,
        p.age ?? '',
        p.gender,
        p.phone,
        p.email,
        p.bloodGroup,
      ]),
    );
  };

  const handleImportPatients = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const parsed = JSON.parse(importJson);
      const list = Array.isArray(parsed) ? parsed : parsed.patients;
      const res = await apiFetch('/api/patients/import', {
        method: 'POST',
        body: JSON.stringify({ patients: list }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Importation échouée');
      setImportOpen(false);
      setImportJson('');
      loadPatients();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Format JSON invalide.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Gestion des patients</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {userRole === 'doctor'
              ? 'Dossiers strictement cloisonnés à votre patientèle'
              : 'Dossiers administratifs du cabinet (données médicales confidentielles masquées)'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPatients}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importer</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md text-white bg-[#0078d4] hover:bg-[#005a9e]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau patient</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List */}
        <div className={`${detail ? 'lg:col-span-4' : 'lg:col-span-12'} space-y-3`}>
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher nom, tél, email..."
                className="w-full pl-8 pr-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="all">Tous</option>
              <option value="Femme">Femme</option>
              <option value="Homme">Homme</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              <span>Archivés</span>
            </label>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {loading ? (
              <div className="p-6 text-center text-xs text-slate-500">Chargement des patients...</div>
            ) : patientsList.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium">Aucun patient enregistré</p>
                <p className="text-xs text-slate-500">
                  Créez votre première fiche patient ou importez une liste existante.
                </p>
              </div>
            ) : (
              patientsList.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPatient(p.id)}
                  className={`w-full text-left p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-center justify-between gap-3 ${
                    selectedPatientId === p.id ? 'bg-[#0078d4]/8 dark:bg-sky-500/10' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {p.photoUrl ? (
                      <img
                        src={p.photoUrl}
                        alt={p.firstName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-md object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center justify-center shrink-0">
                        {p.firstName[0]}
                        {p.lastName[0]}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {p.lastName.toUpperCase()} {p.firstName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                        {p.age} ans · {p.gender} · {p.phone || 'Sans tél.'}
                      </p>
                    </div>
                  </div>
                  {p.archivedAt && (
                    <span className="text-[11px] text-amber-600 font-medium shrink-0">Archivé</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Patient File */}
        {detail && (
          <div className="lg:col-span-8 space-y-4">
            <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-md bg-[#0078d4]/10 text-[#005a9e] dark:text-sky-300 font-bold text-base flex items-center justify-center">
                    {detail.patient.firstName[0]}
                    {detail.patient.lastName[0]}
                  </div>
                  <div>
                    <h2 className="text-lg font-bold">
                      {detail.patient.firstName} {detail.patient.lastName}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Né(e) le {detail.patient.dateOfBirth} ({detail.patient.age} ans) ·{' '}
                      {detail.patient.gender} · Groupe : {detail.patient.bloodGroup || 'Inconnu'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {userRole === 'doctor' && (
                    <>
                      <button
                        type="button"
                        onClick={handleAiSummarize}
                        disabled={aiLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-sky-200 dark:border-sky-800 text-[#005a9e] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                      >
                        <Bot className="w-3.5 h-3.5" />
                        <span>{aiLoading ? 'Synthèse...' : 'Résumer (IA)'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartConsultation(detail.patient.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded text-white bg-[#0078d4] hover:bg-[#005a9e]"
                      >
                        <Stethoscope className="w-3.5 h-3.5" />
                        <span>Consulter</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCreatePrescription(detail.patient.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        <span>Ordonnance</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(detail.patient)}
                    className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Modifier
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchiveOrDelete(detail.patient.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50"
                    title="Archiver / Supprimer selon conservation légale"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {aiSummary && (
                <div className="mt-4 p-4 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-xs whitespace-pre-wrap leading-relaxed">
                  {aiSummary}
                </div>
              )}

              {/* Sub-navigation */}
              <div className="flex flex-wrap gap-1 mt-4 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
                {[
                  { id: 'overview', label: 'Coordonnées & Profil' },
                  ...(userRole === 'doctor'
                    ? [
                        { id: 'history', label: `Allergies (${detail.allergies.length}) & Antécédents` },
                        { id: 'labs', label: `Analyses & Examens (${detail.labResults.length})` },
                        { id: 'records', label: 'Consultations & Docs' },
                      ]
                    : []),
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id as typeof detailTab)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      detailTab === t.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab 1: Overview */}
              {detailTab === 'overview' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 text-xs">
                  <div className="space-y-2">
                    <p>
                      <span className="text-slate-500">Téléphone :</span> {detail.patient.phone || '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">Email :</span> {detail.patient.email || '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">Adresse :</span> {detail.patient.address || '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">Contact d’urgence :</span>{' '}
                      {detail.patient.emergencyContactName
                        ? `${detail.patient.emergencyContactName} (${detail.patient.emergencyContactRelation}) · ${detail.patient.emergencyContactPhone}`
                        : '—'}
                    </p>
                    <p>
                      <span className="text-slate-500">Consentement RGPD/Santé :</span>{' '}
                      {detail.patient.consentSigned
                        ? `Signé le ${detail.patient.consentDate}`
                        : 'Non signé'}
                    </p>
                    <p>
                      <span className="text-slate-500">Conservation légale :</span>{' '}
                      Jusqu’au {detail.patient.retentionUntil || '20 ans'}
                    </p>
                  </div>
                  {userRole === 'doctor' && (
                    <div className="space-y-2">
                      <p>
                        <span className="text-slate-500">Maladies chroniques :</span>{' '}
                        {detail.patient.chronicConditions || 'Aucune'}
                      </p>
                      <p>
                        <span className="text-slate-500">Médicaments habituels :</span>{' '}
                        {detail.patient.regularMedications || 'Aucun'}
                      </p>
                      <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                        <p className="text-[11px] font-semibold text-slate-500 mb-1">
                          Notes confidentielles du médecin (chiffrées)
                        </p>
                        <p>{detail.patient.doctorPrivateNotes || 'Aucune note'}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Allergies & Medical History (Doctor only) */}
              {detailTab === 'history' && userRole === 'doctor' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-red-600" />
                      <span>Allergies</span>
                    </h3>
                    <div className="space-y-2">
                      {detail.allergies.map((a) => (
                        <div
                          key={a.id}
                          className="p-2.5 rounded border border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20 text-xs"
                        >
                          <p className="font-semibold text-red-700 dark:text-red-300">
                            {a.allergen} · {a.severity}
                          </p>
                          <p className="text-slate-600 dark:text-slate-400">{a.reaction}</p>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddAllergy} className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <input
                        type="text"
                        required
                        value={newAllergy.allergen}
                        onChange={(e) => setNewAllergy({ ...newAllergy, allergen: e.target.value })}
                        placeholder="Allergène (ex: Pénicilline, Arachide)"
                        className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newAllergy.reaction}
                          onChange={(e) => setNewAllergy({ ...newAllergy, reaction: e.target.value })}
                          placeholder="Réaction"
                          className="flex-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <select
                          value={newAllergy.severity}
                          onChange={(e) => setNewAllergy({ ...newAllergy, severity: e.target.value })}
                          className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="mild">Légère</option>
                          <option value="moderate">Modérée</option>
                          <option value="severe">Sévère</option>
                          <option value="life_threatening">Vitale</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#0078d4] rounded"
                      >
                        Ajouter allergie
                      </button>
                    </form>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold">Antécédents médicaux</h3>
                    <div className="space-y-2">
                      {detail.medicalHistory.map((h) => (
                        <div
                          key={h.id}
                          className="p-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          <p className="font-semibold">
                            {h.title} · <span className="text-slate-500 font-normal">{h.category}</span>
                          </p>
                          <p className="text-slate-600 dark:text-slate-400">{h.description}</p>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddHistory} className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex gap-2">
                        <select
                          value={newHistory.category}
                          onChange={(e) => setNewHistory({ ...newHistory, category: e.target.value })}
                          className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        >
                          <option value="chronic">Chronique</option>
                          <option value="surgical">Chirurgical</option>
                          <option value="family">Familial</option>
                          <option value="vaccination">Vaccination</option>
                        </select>
                        <input
                          type="text"
                          required
                          value={newHistory.title}
                          onChange={(e) => setNewHistory({ ...newHistory, title: e.target.value })}
                          placeholder="Intitulé"
                          className="flex-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <input
                        type="text"
                        value={newHistory.description}
                        onChange={(e) => setNewHistory({ ...newHistory, description: e.target.value })}
                        placeholder="Précisions"
                        className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 text-xs font-medium text-white bg-[#0078d4] rounded"
                      >
                        Ajouter antécédent
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* Tab 3: Labs & Imaging */}
              {detailTab === 'labs' && userRole === 'doctor' && (
                <div className="space-y-4 mt-4">
                  <form onSubmit={handleAddLab} className="grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40">
                    <input
                      type="text"
                      required
                      value={newLab.testName}
                      onChange={(e) => setNewLab({ ...newLab, testName: e.target.value })}
                      placeholder="Examen (ex: Glycémie, Radio thorax)"
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      required
                      value={newLab.resultValue}
                      onChange={(e) => setNewLab({ ...newLab, resultValue: e.target.value })}
                      placeholder="Résultat"
                      className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      value={newLab.unit}
                      onChange={(e) => setNewLab({ ...newLab, unit: e.target.value })}
                      placeholder="Unité"
                      className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      value={newLab.referenceRange}
                      onChange={(e) => setNewLab({ ...newLab, referenceRange: e.target.value })}
                      placeholder="Norme"
                      className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#0078d4] rounded"
                    >
                      Enregistrer
                    </button>
                  </form>

                  <div className="space-y-2">
                    {detail.labResults.map((l) => (
                      <div
                        key={l.id}
                        className="p-3 rounded border border-slate-200 dark:border-slate-700 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold flex items-center gap-1.5">
                              <FlaskConical className="w-3.5 h-3.5 text-[#0078d4]" />
                              <span>{l.testName}</span>
                              <span className="font-mono text-slate-500">
                                ({l.resultValue} {l.unit})
                              </span>
                            </p>
                            <p className="text-slate-500">
                              Référence : {l.referenceRange || '—'} · Date : {l.performedAt}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleExplainLab(l)}
                            className="px-2.5 py-1 rounded border border-sky-200 dark:border-sky-800 text-[#005a9e] dark:text-sky-300 text-xs"
                          >
                            Expliquer (IA)
                          </button>
                        </div>
                        {labExplanation[l.id] && (
                          <div className="p-2.5 rounded bg-sky-50 dark:bg-sky-950/30 whitespace-pre-wrap">
                            {labExplanation[l.id]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab 4: Consultations & Documents history */}
              {detailTab === 'records' && userRole === 'doctor' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 text-xs">
                  <div>
                    <h3 className="font-semibold mb-2">Consultations ({detail.consultations.length})</h3>
                    <div className="space-y-2">
                      {detail.consultations.map((c) => (
                        <div key={c.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-700">
                          <p className="font-medium">{c.chiefComplaint || 'Consultation'}</p>
                          <p className="text-slate-500">{c.diagnosis || c.observations}</p>
                          <p className="text-[11px] text-slate-400 mt-1">
                            {new Date(c.createdAt).toLocaleDateString('fr-FR')} · {c.status}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="font-semibold mb-2">Ordonnances ({detail.prescriptions.length}) & Documents ({detail.documents.length})</h3>
                    <div className="space-y-2">
                      {detail.prescriptions.map((rx) => (
                        <div key={rx.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-700 flex justify-between">
                          <span className="font-mono">{rx.prescriptionNumber}</span>
                          <span>{rx.issueDate}</span>
                        </div>
                      ))}
                      {detail.documents.map((d) => (
                        <div key={d.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-700 flex justify-between">
                          <span>{d.title}</span>
                          <span className="text-slate-500">{d.docType}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create/Edit Patient Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <h2 className="text-base font-bold mb-4">
              {editingPatient ? 'Modifier le dossier patient' : 'Nouveau dossier patient'}
            </h2>
            <form onSubmit={handleSavePatient} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Prénom *</label>
                  <input
                    type="text"
                    required
                    value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Nom *</label>
                  <input
                    type="text"
                    required
                    value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Date de naissance *</label>
                  <input
                    type="date"
                    required
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium mb-1">Sexe</label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="Femme">Femme</option>
                    <option value="Homme">Homme</option>
                    <option value="Autre">Autre</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Téléphone</label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Adresse</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Contact urgence (Nom)"
                  value={form.emergencyContactName}
                  onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="tel"
                  placeholder="Tél. urgence"
                  value={form.emergencyContactPhone}
                  onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  placeholder="Lien (ex: Conjoint)"
                  value={form.emergencyContactRelation}
                  onChange={(e) => setForm({ ...form, emergencyContactRelation: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>

              {userRole === 'doctor' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Groupe sanguin</label>
                      <select
                        value={form.bloodGroup}
                        onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        {['Inconnu', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium mb-1">Maladies chroniques</label>
                      <input
                        type="text"
                        value={form.chronicConditions}
                        onChange={(e) => setForm({ ...form, chronicConditions: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Médicaments habituels</label>
                    <input
                      type="text"
                      value={form.regularMedications}
                      onChange={(e) => setForm({ ...form, regularMedications: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Notes confidentielles du médecin</label>
                    <textarea
                      rows={2}
                      value={form.doctorPrivateNotes}
                      onChange={(e) => setForm({ ...form, doctorPrivateNotes: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </>
              )}

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.consentSigned}
                  onChange={(e) => setForm({ ...form, consentSigned: e.target.checked })}
                />
                <span>Consentement patient recueilli pour la conservation sécurisée du dossier</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded border border-slate-300 dark:border-slate-700"
                >
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 rounded text-white bg-[#0078d4] hover:bg-[#005a9e]">
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold">Importer des dossiers patients (JSON)</h2>
            <p className="text-xs text-slate-500">
              Format attendu : tableau JSON d’objets avec <code className="font-mono">firstName</code>,{' '}
              <code className="font-mono">lastName</code>, <code className="font-mono">dateOfBirth</code>.
            </p>
            <form onSubmit={handleImportPatients} className="space-y-3">
              <textarea
                rows={6}
                required
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder='[{"firstName":"Claire","lastName":"Dupont","dateOfBirth":"1985-04-12","phone":"0601020304"}]'
                className="w-full p-2.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700"
                >
                  Fermer
                </button>
                <button type="submit" className="px-3.5 py-1.5 text-xs rounded text-white bg-[#0078d4]">
                  Importer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

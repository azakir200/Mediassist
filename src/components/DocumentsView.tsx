import { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, Download, FileCheck, Plus } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { exportMedicalDocumentPdf } from '../lib/pdfExport.ts';
import type { ClinicInfo, DoctorProfile, MedicalDocRecord, PatientRecord } from '../types/index.ts';

const DOC_TYPES = [
  { id: 'certificate', label: 'Certificat médical' },
  { id: 'sick_leave', label: 'Arrêt de travail' },
  { id: 'report', label: 'Compte rendu médical' },
  { id: 'lab_request', label: 'Demande d’analyses' },
  { id: 'radiology_request', label: 'Demande de radiologie' },
  { id: 'referral', label: 'Lettre d’orientation spécialiste' },
  { id: 'attestation', label: 'Attestation médicale' },
];

export function DocumentsView({
  clinic,
  doctor,
  doctorName,
}: {
  clinic: ClinicInfo | null;
  doctor: DoctorProfile | null;
  doctorName: string;
}) {
  const [docs, setDocs] = useState<MedicalDocRecord[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [form, setForm] = useState({
    patientId: '',
    docType: 'certificate',
    title: 'Certificat médical',
    content: '',
    visibleToPatient: true,
    validateNow: false,
  });
  const [aiInstructions, setAiInstructions] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [dRes, pRes] = await Promise.all([apiFetch('/api/documents'), apiFetch('/api/patients')]);
    if (dRes.ok) {
      const dd = await dRes.json();
      setDocs(dd.documents || []);
    }
    if (pRes.ok) {
      const pd = await pRes.json();
      setPatients(pd.patients || []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAiDraft = async () => {
    setAiLoading(true);
    setError(null);
    const pat = patients.find((p) => String(p.id) === form.patientId);
    const typeLabel = DOC_TYPES.find((t) => t.id === form.docType)?.label || form.docType;
    try {
      const res = await apiFetch('/api/ai/draft-document', {
        method: 'POST',
        body: JSON.stringify({
          docType: typeLabel,
          patientName: pat ? `${pat.firstName} ${pat.lastName}` : '[Nom du patient]',
          instructions: aiInstructions || `Rédiger un(e) ${typeLabel}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur IA');
      setForm((prev) => ({ ...prev, content: data.draft }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent, validateNow: boolean) => {
    e.preventDefault();
    setError(null);
    if (!form.patientId || !form.content.trim()) {
      setError('Sélectionnez un patient et renseignez le contenu.');
      return;
    }
    const res = await apiFetch('/api/documents', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(form.patientId),
        docType: form.docType,
        title: form.title,
        content: form.content,
        isValidated: validateNow,
        visibleToPatient: validateNow && form.visibleToPatient,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Erreur.');
      return;
    }
    setForm((prev) => ({ ...prev, content: '' }));
    loadData();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">Documents médicaux</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Certificats, arrêts de travail, demandes d’examens, lettres d’orientation et export PDF
        </p>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#0078d4]" />
            <span>Nouveau document médical</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Patient *</label>
              <select
                value={form.patientId}
                onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="">Choisir un patient...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.lastName} {p.firstName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Type de document</label>
              <select
                value={form.docType}
                onChange={(e) => {
                  const lbl = DOC_TYPES.find((t) => t.id === e.target.value)?.label || '';
                  setForm({ ...form, docType: e.target.value, title: lbl });
                }}
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                {DOC_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <input
            type="text"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Titre du document"
            className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />

          <div className="p-3 rounded border border-sky-200 dark:border-sky-900 bg-sky-50/50 dark:bg-sky-950/20 space-y-2">
            <label className="block font-medium text-[#005a9e] dark:text-sky-300">
              Préparer un projet avec l’assistant IA
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiInstructions}
                onChange={(e) => setAiInstructions(e.target.value)}
                placeholder="Ex: Arrêt de travail de 5 jours pour syndrome grippal..."
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={handleAiDraft}
                disabled={aiLoading}
                className="px-3 py-1.5 rounded text-white bg-[#0078d4] flex items-center gap-1 shrink-0"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>{aiLoading ? 'Rédaction...' : 'Générer'}</span>
              </button>
            </div>
          </div>

          <textarea
            rows={8}
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            placeholder="Contenu du document médical..."
            className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          />

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.visibleToPatient}
              onChange={(e) => setForm({ ...form, visibleToPatient: e.target.checked })}
            />
            <span>Rendre disponible sur l’espace patient après validation</span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={(e) => handleCreate(e, false)}
              className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700"
            >
              Enregistrer brouillon
            </button>
            <button
              type="button"
              onClick={(e) => handleCreate(e, true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded text-white bg-[#0078d4] hover:bg-[#005a9e] font-semibold"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Valider et publier</span>
            </button>
          </div>
        </div>

        {/* Documents Archive */}
        <div className="lg:col-span-6 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <FileCheck className="w-4 h-4 text-[#0078d4]" />
            <span>Documents émis ({docs.length})</span>
          </h2>
          {docs.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">Aucun document médical enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {docs.map((d) => (
                <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{d.title}</p>
                    <p className="text-slate-500 truncate">
                      {d.patientName} · {new Date(d.createdAt).toLocaleDateString('fr-FR')} ·{' '}
                      {d.isValidated ? 'Validé' : 'Brouillon'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!d.isValidated && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/documents/${d.id}/validate`, {
                            method: 'POST',
                            body: JSON.stringify({ visibleToPatient: true }),
                          });
                          loadData();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white"
                      >
                        Valider
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        exportMedicalDocumentPdf({ document: d, clinic, doctor, doctorName })
                      }
                      className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

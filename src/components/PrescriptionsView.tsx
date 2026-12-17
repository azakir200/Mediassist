import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { exportPrescriptionPdf } from '../lib/pdfExport.ts';
import type {
  ClinicInfo,
  DoctorProfile,
  MedicationItem,
  PatientRecord,
  PrescriptionItemInput,
  PrescriptionRecord,
} from '../types/index.ts';

export function PrescriptionsView({
  initialPatientId,
  clinic,
  doctor,
  doctorName,
}: {
  initialPatientId: number | null;
  clinic: ClinicInfo | null;
  doctor: DoctorProfile | null;
  doctorName: string;
}) {
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [medSearch, setMedSearch] = useState('');
  const [medResults, setMedResults] = useState<MedicationItem[]>([]);

  const [patientId, setPatientId] = useState(initialPatientId ? String(initialPatientId) : '');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [recommendations, setRecommendations] = useState('');
  const [items, setItems] = useState<PrescriptionItemInput[]>([]);
  const [safetyWarnings, setSafetyWarnings] = useState<
    Array<{ severity: 'warning' | 'critical'; message: string }>
  >([]);
  const [aiGuidance, setAiGuidance] = useState<string | null>(null);
  const [aiNotes, setAiNotes] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Signature pad
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSigned, setHasSigned] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [pRes, rxRes, medRes] = await Promise.all([
      apiFetch('/api/patients'),
      apiFetch('/api/prescriptions'),
      apiFetch('/api/medications'),
    ]);
    if (pRes.ok) {
      const pd = await pRes.json();
      setPatients(pd.patients || []);
    }
    if (rxRes.ok) {
      const rd = await rxRes.json();
      setPrescriptions(rd.prescriptions || []);
    }
    if (medRes.ok) {
      const md = await medRes.json();
      setMedResults(md.medications || []);
    }
  }, []);

  useEffect(() => {
    loadData();
    const onSync = (e: Event) => {
      const ev = (e as CustomEvent<{ type?: string }>).detail;
      if (!ev?.type || ev.type === 'prescription:changed' || ev.type === 'patient:changed') {
        loadData();
      }
    };
    window.addEventListener('mediassist:sync', onSync);
    return () => window.removeEventListener('mediassist:sync', onSync);
  }, [loadData]);

  useEffect(() => {
    if (initialPatientId) setPatientId(String(initialPatientId));
  }, [initialPatientId]);

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await apiFetch(`/api/medications?q=${encodeURIComponent(medSearch.trim())}`);
      if (res.ok) {
        const d = await res.json();
        setMedResults(d.medications || []);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [medSearch]);

  // Real-time allergy & interaction check whenever patientId or items change
  useEffect(() => {
    if (!patientId || items.length === 0) {
      setSafetyWarnings([]);
      return;
    }
    apiFetch('/api/prescriptions/check-safety', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(patientId),
        medications: items.map((i) => i.medicationName),
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.warnings)) setSafetyWarnings(d.warnings);
      })
      .catch(() => {});
  }, [patientId, items]);

  const addMedFromCatalog = (med: MedicationItem) => {
    setItems((prev) => [
      ...prev,
      {
        medicationId: med.id,
        medicationName: med.name,
        dosage: med.standardDosage || '1 unité',
        frequency: '2 fois par jour',
        duration: '7 jours',
        instructions: med.contraindications ? `Vigilance : ${med.contraindications}` : '',
      },
    ]);
  };

  const addCustomMed = () => {
    setItems((prev) => [
      ...prev,
      {
        medicationName: '',
        dosage: '',
        frequency: '',
        duration: '',
        instructions: '',
      },
    ]);
  };

  const updateItem = (idx: number, patch: Partial<PrescriptionItemInput>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const handleAiAssist = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ai/prescription-assist', {
        method: 'POST',
        body: JSON.stringify({
          patientId: patientId ? Number(patientId) : null,
          clinicalNotes: aiNotes,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur IA');
      setAiGuidance(`${data.guidance}\n\n— ${data.disclaimer}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA');
    } finally {
      setAiLoading(false);
    }
  };

  // Signature canvas handlers
  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0f172a';
    setIsDrawing(true);
  };

  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
    setHasSigned(true);
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasSigned(false);
  };

  const handleCreatePrescription = async (validateAndSign: boolean) => {
    setError(null);
    setSuccess(null);
    if (!patientId || items.length === 0) {
      setError('Sélectionnez un patient et ajoutez au moins un médicament.');
      return;
    }
    if (validateAndSign && !hasSigned && !doctor?.signatureDataUrl) {
      setError('Veuillez apposer votre signature dans le cadre avant de valider l’ordonnance.');
      return;
    }

    const sigDataUrl = hasSigned
      ? canvasRef.current?.toDataURL('image/png')
      : doctor?.signatureDataUrl || '';

    const res = await apiFetch('/api/prescriptions', {
      method: 'POST',
      body: JSON.stringify({
        patientId: Number(patientId),
        issueDate,
        recommendations,
        items,
        warnings: safetyWarnings.map((w) => w.message),
        validateAndSign,
        doctorSignatureUrl: sigDataUrl,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Erreur lors de la création.');
      return;
    }
    setSuccess(
      `Ordonnance ${data.prescription.prescriptionNumber} ${
        validateAndSign ? 'validée et signée.' : 'enregistrée en brouillon.'
      }`,
    );
    setItems([]);
    setRecommendations('');
    clearSignature();
    await loadData();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">Générateur intelligent d’ordonnances</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Base médicamenteuse, détection d’allergies et d’interactions, signature médicale et export PDF
        </p>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
      {success && <div className="p-3 rounded bg-emerald-50 text-emerald-700 text-xs">{success}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Medication catalog + AI */}
        <div className="lg:col-span-4 space-y-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold">Base de médicaments</h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="search"
                value={medSearch}
                onChange={(e) => setMedSearch(e.target.value)}
                placeholder="Rechercher molécule, spécialité..."
                className="w-full pl-8 pr-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {medResults.map((m) => (
                <div key={m.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{m.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {m.genericName} · {m.category}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addMedFromCatalog(m)}
                    className="shrink-0 p-1.5 rounded bg-[#0078d4]/10 text-[#005a9e] dark:text-sky-300 hover:bg-[#0078d4]/20"
                    title="Ajouter à l'ordonnance"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-[#0078d4]" />
              <span>Assistant IA Ordonnance</span>
            </h2>
            <textarea
              rows={2}
              value={aiNotes}
              onChange={(e) => setAiNotes(e.target.value)}
              placeholder="Indications cliniques pour vérifier les précautions..."
              className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button
              type="button"
              onClick={handleAiAssist}
              disabled={aiLoading}
              className="w-full py-1.5 text-xs font-medium rounded border border-sky-200 dark:border-sky-800 text-[#005a9e] dark:text-sky-300 hover:bg-sky-50"
            >
              {aiLoading ? 'Vérification...' : 'Analyser précautions & conseils'}
            </button>
            {aiGuidance && (
              <div className="p-2.5 rounded bg-sky-50 dark:bg-sky-950/30 text-xs whitespace-pre-wrap max-h-60 overflow-y-auto">
                {aiGuidance}
              </div>
            )}
          </div>
        </div>

        {/* Right: Prescription Builder */}
        <div className="lg:col-span-8 space-y-4">
          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Patient *</label>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="">Choisir un patient...</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.lastName} {p.firstName} ({p.dateOfBirth})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Date</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>

            {safetyWarnings.length > 0 && (
              <div className="p-3 rounded border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 space-y-1.5">
                {safetyWarnings.map((w, i) => (
                  <p key={i} className="flex items-start gap-2 text-red-700 dark:text-red-300 font-medium">
                    {w.severity === 'critical' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{w.message}</span>
                  </p>
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Médicaments prescrits ({items.length})</span>
                <button
                  type="button"
                  onClick={addCustomMed}
                  className="text-[#0078d4] hover:underline font-medium"
                >
                  + Ligne personnalisée
                </button>
              </div>

              {items.length === 0 ? (
                <p className="p-6 text-center text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded">
                  Ajoutez un médicament depuis le catalogue à gauche ou cliquez sur « Ligne personnalisée ».
                </p>
              ) : (
                items.map((it, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="Médicament"
                        value={it.medicationName}
                        onChange={(e) => updateItem(idx, { medicationName: e.target.value })}
                        className="sm:col-span-2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-medium"
                      />
                      <input
                        type="text"
                        placeholder="Dosage"
                        value={it.dosage}
                        onChange={(e) => updateItem(idx, { dosage: e.target.value })}
                        className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        placeholder="Durée (ex: 7 jours)"
                        value={it.duration}
                        onChange={(e) => updateItem(idx, { duration: e.target.value })}
                        className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Fréquence / Posologie"
                        value={it.frequency}
                        onChange={(e) => updateItem(idx, { frequency: e.target.value })}
                        className="flex-1 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        placeholder="Instructions"
                        value={it.instructions}
                        onChange={(e) => updateItem(idx, { instructions: e.target.value })}
                        className="flex-1 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div>
              <label className="block font-medium mb-1">Recommandations générales</label>
              <textarea
                rows={2}
                value={recommendations}
                onChange={(e) => setRecommendations(e.target.value)}
                placeholder="Hydratation, repos, surveillance..."
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            {/* Doctor signature pad */}
            <div className="p-3 rounded border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Signature professionnelle du médecin (obligatoire pour validation)</span>
                <button type="button" onClick={clearSignature} className="text-slate-500 hover:underline">
                  Effacer
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={420}
                height={90}
                onPointerDown={startDraw}
                onPointerMove={draw}
                onPointerUp={() => setIsDrawing(false)}
                onPointerLeave={() => setIsDrawing(false)}
                className="w-full max-w-md h-24 rounded border border-slate-300 bg-white touch-none cursor-crosshair"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleCreatePrescription(false)}
                className="px-3.5 py-2 rounded border border-slate-300 dark:border-slate-700"
              >
                Enregistrer brouillon
              </button>
              <button
                type="button"
                onClick={() => handleCreatePrescription(true)}
                className="flex items-center gap-1.5 px-4 py-2 rounded text-white bg-[#0078d4] hover:bg-[#005a9e] font-semibold"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Valider et signer l’ordonnance</span>
              </button>
            </div>
          </div>

          {/* Prescription History */}
          <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold">Historique des ordonnances ({prescriptions.length})</h2>
            {prescriptions.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune ordonnance émise pour le moment.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {prescriptions.map((rx) => (
                  <div key={rx.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">
                        <span className="font-mono text-[#0078d4] mr-2">{rx.prescriptionNumber}</span>
                        {rx.patientName}
                      </p>
                      <p className="text-slate-500">
                        {rx.issueDate} · {rx.items.length} médicament(s) ·{' '}
                        {rx.isValidated ? 'Validée & Signée' : 'Brouillon'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!rx.isValidated && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/prescriptions/${rx.id}/validate`, {
                              method: 'POST',
                              body: JSON.stringify({}),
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
                          exportPrescriptionPdf({ prescription: rx, clinic, doctor, doctorName })
                        }
                        className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
                      >
                        <Printer className="w-3.5 h-3.5" /> Imprimer
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

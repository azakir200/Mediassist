import { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2, FilePlus2, Stethoscope } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { PatientRecord } from '../types/index.ts';

interface ConsultationRow {
  id: number;
  patientId: number;
  patientName: string;
  chiefComplaint: string;
  diagnosis: string;
  observations: string;
  status: string;
  createdAt: string;
}

export function ConsultationsView({
  initialPatientId,
  initialAppointmentId,
  onOpenPrescriptionForPatient,
}: {
  initialPatientId: number | null;
  initialAppointmentId: number | null;
  onOpenPrescriptionForPatient: (patientId: number) => void;
}) {
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [history, setHistory] = useState<ConsultationRow[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);

  const [form, setForm] = useState({
    patientId: initialPatientId ? String(initialPatientId) : '',
    appointmentId: initialAppointmentId ? String(initialAppointmentId) : '',
    chiefComplaint: '',
    symptoms: '',
    symptomDuration: '',
    heightCm: '',
    weightKg: '',
    bloodPressure: '',
    temperatureC: '',
    heartRateBpm: '',
    oxygenSaturation: '',
    observations: '',
    diagnosis: '',
    requestedExams: '',
    proposedTreatment: '',
    nextConsultationDate: '',
    generateInvoice: true,
    consultationFee: '30.00',
  });

  const [aiResult, setAiResult] = useState<{
    structuredSymptoms: string[];
    suggestedQuestions: string[];
    missingInformation: string[];
    draftObservation: string;
    potentialAlerts: string[];
    followUpSuggestions: string[];
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([apiFetch('/api/patients'), apiFetch('/api/consultations')]);
    if (pRes.ok) {
      const pd = await pRes.json();
      setPatients(pd.patients || []);
    }
    if (cRes.ok) {
      const cd = await cRes.json();
      setHistory(cd.consultations || []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (initialPatientId) {
      setForm((prev) => ({
        ...prev,
        patientId: String(initialPatientId),
        appointmentId: initialAppointmentId ? String(initialAppointmentId) : prev.appointmentId,
      }));
    }
  }, [initialPatientId, initialAppointmentId]);

  const handleAiAssist = async () => {
    setAiLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/ai/consultation-assist', {
        method: 'POST',
        body: JSON.stringify({
          patientId: form.patientId ? Number(form.patientId) : null,
          chiefComplaint: form.chiefComplaint,
          symptoms: form.symptoms,
          symptomDuration: form.symptomDuration,
          bloodPressure: form.bloodPressure,
          temperatureC: form.temperatureC,
          heartRateBpm: form.heartRateBpm,
          oxygenSaturation: form.oxygenSaturation,
          observations: form.observations,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur IA');
      setAiResult(data.assistance);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCompleteConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId) {
      setError('Veuillez sélectionner un patient.');
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      let consultId = activeId;
      if (!consultId) {
        const createRes = await apiFetch('/api/consultations', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            patientId: Number(form.patientId),
            appointmentId: form.appointmentId ? Number(form.appointmentId) : null,
          }),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error || 'Erreur');
        consultId = createData.consultation.id;
        setActiveId(consultId);
      }

      const compRes = await apiFetch(`/api/consultations/${consultId}/complete`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      const compData = await compRes.json();
      if (!compRes.ok) throw new Error(compData.error || 'Erreur lors de la finalisation');

      setMessage(
        `Consultation enregistrée dans le dossier médical${
          compData.invoice ? ` et facture ${compData.invoice.invoiceNumber} générée.` : '.'
        }`,
      );
      setActiveId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSaving(false);
    }
  };

  const selectedPatient = patients.find((p) => String(p.id) === form.patientId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Module de consultation médicale</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Constantes vitales, examen clinique, assistance IA et clôture dans le dossier
          </p>
        </div>
        {form.patientId && (
          <button
            type="button"
            onClick={() => onOpenPrescriptionForPatient(Number(form.patientId))}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#0078d4]" />
            <span>Rédiger une ordonnance pour ce patient</span>
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}
      {message && <div className="p-3 rounded bg-emerald-50 text-emerald-700 text-xs">{message}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Consultation Form */}
        <form
          onSubmit={handleCompleteConsultation}
          className="lg:col-span-8 p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    {p.lastName} {p.firstName} ({p.age} ans)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Motif de consultation</label>
              <input
                type="text"
                required
                value={form.chiefComplaint}
                onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })}
                placeholder="Ex: Douleur thoracique, Fièvre, Suivi HTA"
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          {selectedPatient && (
            <div className="p-3 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 flex flex-wrap gap-4 text-[11px]">
              <span>
                <strong>Âge :</strong> {selectedPatient.age} ans
              </span>
              <span>
                <strong>Groupe :</strong> {selectedPatient.bloodGroup || 'Inconnu'}
              </span>
              <span>
                <strong>Chroniques :</strong> {selectedPatient.chronicConditions || 'Aucune'}
              </span>
              <span>
                <strong>Traitements :</strong> {selectedPatient.regularMedications || 'Aucun'}
              </span>
            </div>
          )}

          {/* Vitals */}
          <div>
            <p className="font-semibold mb-2">Constantes vitales</p>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <input
                type="text"
                value={form.heightCm}
                onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                placeholder="Taille (cm)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
              <input
                type="text"
                value={form.weightKg}
                onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                placeholder="Poids (kg)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
              <input
                type="text"
                value={form.bloodPressure}
                onChange={(e) => setForm({ ...form, bloodPressure: e.target.value })}
                placeholder="Tension (120/80)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
              <input
                type="text"
                value={form.temperatureC}
                onChange={(e) => setForm({ ...form, temperatureC: e.target.value })}
                placeholder="Temp (°C)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
              <input
                type="text"
                value={form.heartRateBpm}
                onChange={(e) => setForm({ ...form, heartRateBpm: e.target.value })}
                placeholder="FC (bpm)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
              <input
                type="text"
                value={form.oxygenSaturation}
                onChange={(e) => setForm({ ...form, oxygenSaturation: e.target.value })}
                placeholder="SpO2 (%)"
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Symptômes</label>
              <textarea
                rows={2}
                value={form.symptoms}
                onChange={(e) => setForm({ ...form, symptoms: e.target.value })}
                placeholder="Décrivez les symptômes rapportés par le patient..."
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Durée des symptômes</label>
              <input
                type="text"
                value={form.symptomDuration}
                onChange={(e) => setForm({ ...form, symptomDuration: e.target.value })}
                placeholder="Ex: 3 jours"
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium">Observations cliniques</label>
              <button
                type="button"
                onClick={handleAiAssist}
                disabled={aiLoading}
                className="flex items-center gap-1 text-[#0078d4] hover:underline font-medium"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>{aiLoading ? 'Analyse IA...' : 'Organiser avec l’assistant IA'}</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={form.observations}
              onChange={(e) => setForm({ ...form, observations: e.target.value })}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Diagnostic (renseigné par le médecin)</label>
              <input
                type="text"
                value={form.diagnosis}
                onChange={(e) => setForm({ ...form, diagnosis: e.target.value })}
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Examens demandés</label>
              <input
                type="text"
                value={form.requestedExams}
                onChange={(e) => setForm({ ...form, requestedExams: e.target.value })}
                placeholder="Ex: NFS, CRP, Radio thorax"
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Traitement proposé</label>
              <input
                type="text"
                value={form.proposedTreatment}
                onChange={(e) => setForm({ ...form, proposedTreatment: e.target.value })}
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Prochaine consultation</label>
              <input
                type="date"
                value={form.nextConsultationDate}
                onChange={(e) => setForm({ ...form, nextConsultationDate: e.target.value })}
                className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.generateInvoice}
                  onChange={(e) => setForm({ ...form, generateInvoice: e.target.checked })}
                />
                <span>Créer la facture</span>
              </label>
              {form.generateInvoice && (
                <input
                  type="number"
                  step="0.01"
                  value={form.consultationFee}
                  onChange={(e) => setForm({ ...form, consultationFee: e.target.value })}
                  className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 tabular-nums"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-md text-white bg-[#0078d4] hover:bg-[#005a9e]"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Enregistrement...' : 'Terminer la consultation'}</span>
            </button>
          </div>
        </form>

        {/* Right AI Panel & Recent Consultations */}
        <div className="lg:col-span-4 space-y-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#0078d4]" />
              <span>Aide clinique IA</span>
            </h2>
            {!aiResult ? (
              <p className="text-xs text-slate-500">
                Cliquez sur « Organiser avec l’assistant IA » pour structurer les symptômes, obtenir des questions complémentaires et repérer les informations manquantes.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 p-2 rounded">
                  Proposition préparatoire : vérification et validation médicale obligatoires.
                </p>
                {aiResult.potentialAlerts.length > 0 && (
                  <div>
                    <p className="font-semibold text-red-600">Vigilances :</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {aiResult.potentialAlerts.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="font-semibold">Questions suggérées :</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                    {aiResult.suggestedQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
                {aiResult.missingInformation.length > 0 && (
                  <div>
                    <p className="font-semibold">Informations manquantes :</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-500">
                      {aiResult.missingInformation.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="font-semibold mb-1">Projet d’observation :</p>
                  <p className="p-2 rounded bg-slate-50 dark:bg-slate-800">{aiResult.draftObservation}</p>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        observations: prev.observations
                          ? `${prev.observations}\n${aiResult.draftObservation}`
                          : aiResult.draftObservation,
                      }))
                    }
                    className="mt-1.5 text-[#0078d4] hover:underline font-medium"
                  >
                    Insérer dans les observations
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-[#0078d4]" />
              <span>Consultations récentes</span>
            </h2>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune consultation enregistrée.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {history.slice(0, 6).map((c) => (
                  <div key={c.id} className="py-2">
                    <p className="font-semibold">{c.patientName}</p>
                    <p className="text-slate-500 truncate">
                      {c.chiefComplaint} {c.diagnosis ? `· ${c.diagnosis}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {new Date(c.createdAt).toLocaleDateString('fr-FR')}
                    </p>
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

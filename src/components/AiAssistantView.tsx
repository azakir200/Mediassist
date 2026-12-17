import { useEffect, useState } from 'react';
import { Bot, Send, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { PatientRecord } from '../types/index.ts';

interface ChatTurn {
  role: 'doctor' | 'assistant';
  text: string;
}

export function AiAssistantView() {
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [contextSummary, setContextSummary] = useState('');
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/patients')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.patients)) setPatients(d.patients);
      })
      .catch(() => {});
  }, []);

  const loadPatientContext = async (id: string) => {
    setSelectedPatientId(id);
    if (!id) {
      setContextSummary('');
      return;
    }
    const res = await apiFetch(`/api/patients/${id}`);
    if (res.ok) {
      const d = await res.json();
      const pat = d.patient as PatientRecord;
      const algs = (d.allergies || []).map((a: { allergen: string }) => a.allergen).join(', ');
      setContextSummary(
        `Patient ${pat.age} ans, Sexe: ${pat.gender}, Allergies: ${algs || 'Aucune'}, Chroniques: ${pat.chronicConditions || 'Aucune'}, Traitements: ${pat.regularMedications || 'Aucun'}`,
      );
    }
  };

  const sendMessage = async (promptOverride?: string) => {
    const msg = (promptOverride || input).trim();
    if (!msg) return;
    setError(null);
    if (!promptOverride) setInput('');
    setTurns((prev) => [...prev, { role: 'doctor', text: msg }]);
    setLoading(true);
    try {
      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message: msg, context: contextSummary }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur de l’assistant IA.');
      setTurns((prev) => [...prev, { role: 'assistant', text: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur IA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Assistant IA médical</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Aide à la synthèse clinique, préparation de comptes rendus et vérification des vigilances
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-[#0078d4]" />
          <span>Aide décisionnelle uniquement — Validation médicale obligatoire</span>
        </div>
      </div>

      {error && <div className="p-3 rounded bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 text-xs">
            <label className="block font-semibold">Contexte patient (anonymisé pour l’IA)</label>
            <select
              value={selectedPatientId}
              onChange={(e) => loadPatientContext(e.target.value)}
              className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              <option value="">Aucun patient sélectionné</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName} {p.firstName} ({p.age} ans)
                </option>
              ))}
            </select>
            {contextSummary && (
              <p className="p-2.5 rounded bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                {contextSummary}
              </p>
            )}
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs">
            <p className="font-semibold mb-1">Actions rapides</p>
            {[
              'Propose une liste structurée de questions d’interrogatoire à poser pour préciser ce tableau.',
              'Rédige une trame de compte rendu de consultation claire et professionnelle.',
              'Quelles informations cliniques complémentaires seraient utiles pour sécuriser le suivi ?',
              'Quelles précautions et interactions médicamenteuses dois-je vérifier compte tenu du terrain ?',
            ].map((prompt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="w-full text-left p-2.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-[540px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {turns.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 max-w-md mx-auto space-y-2">
                <Bot className="w-8 h-8 text-[#0078d4]" />
                <p className="font-semibold text-sm text-slate-700 dark:text-slate-200">
                  Assistant Clinique MediAssist AI
                </p>
                <p>
                  Posez une question clinique, demandez d’organiser des symptômes ou de préparer un courrier médical. Toutes les propositions doivent être validées par le médecin.
                </p>
              </div>
            ) : (
              turns.map((t, i) => (
                <div
                  key={i}
                  className={`p-3.5 rounded-lg text-xs whitespace-pre-wrap leading-relaxed ${
                    t.role === 'doctor'
                      ? 'bg-[#0078d4] text-white ml-10'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 mr-10'
                  }`}
                >
                  {t.text}
                </div>
              ))
            )}
            {loading && <p className="text-xs text-slate-400">Rédaction de la réponse clinique...</p>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Saisissez votre demande clinique..."
              className="flex-1 px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0078d4]"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0078d4] hover:bg-[#005a9e] rounded flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Envoyer</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

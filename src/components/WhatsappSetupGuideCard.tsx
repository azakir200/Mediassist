import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  MessageCircle,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import type { UserRole } from '../types/index.ts';

interface WhatsappStatusPayload {
  cloudApiConfigured: boolean;
  accessTokenConfigured?: boolean;
  phoneNumberIdConfigured?: boolean;
  verifyTokenConfigured: boolean;
  appSecretConfigured?: boolean;
  businessNumberConfigured?: boolean;
  clinicWhatsappNumber: string;
  webhookUrl: string;
}

const ENV_TEMPLATE = `WHATSAPP_ACCESS_TOKEN="EAAG..."
WHATSAPP_PHONE_NUMBER_ID="123456789012345"
WHATSAPP_VERIFY_TOKEN="mediassist_webhook_secret_2026"
WHATSAPP_APP_SECRET="votre_app_secret_meta"
WHATSAPP_BUSINESS_NUMBER="+33612345678"`;

export function WhatsappSetupGuideCard({
  userRole,
  onStatusSaved,
}: {
  userRole: UserRole;
  onStatusSaved?: (msg: string) => void;
}) {
  const [status, setStatus] = useState<WhatsappStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [businessNumber, setBusinessNumber] = useState('');
  const [savingNumber, setSavingNumber] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/whatsapp/status');
      if (res.ok) {
        const data = (await res.json()) as WhatsappStatusPayload;
        setStatus(data);
        setBusinessNumber(data.clinicWhatsappNumber || '');
      }
    } catch {
      // Ignore silent fetch errors on view init
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const resolvedWebhookUrl = status?.webhookUrl
    ? status.webhookUrl.startsWith('http')
      ? status.webhookUrl
      : `${window.location.origin}${status.webhookUrl}`
    : `${window.location.origin}/api/webhooks/whatsapp`;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  const saveBusinessNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingNumber(true);
    try {
      const res = await apiFetch('/api/whatsapp/settings', {
        method: 'PATCH',
        body: JSON.stringify({ whatsappNumber: businessNumber }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Impossible d’enregistrer le numéro WhatsApp.');
        return;
      }
      await loadStatus();
      onStatusSaved?.('Numéro WhatsApp public du cabinet enregistré.');
    } catch {
      setError('Erreur réseau lors de la sauvegarde du numéro WhatsApp.');
    } finally {
      setSavingNumber(false);
    }
  };

  const envItems = [
    {
      name: 'WHATSAPP_ACCESS_TOKEN',
      required: true,
      configured: Boolean(status?.accessTokenConfigured),
      hint: 'Jeton permanent d’utilisateur système généré dans Meta Business Manager (permissions whatsapp_business_messaging et whatsapp_business_management).',
    },
    {
      name: 'WHATSAPP_PHONE_NUMBER_ID',
      required: true,
      configured: Boolean(status?.phoneNumberIdConfigured),
      hint: 'Identifiant numérique du numéro expéditeur affiché dans Meta Developers > WhatsApp > API Setup.',
    },
    {
      name: 'WHATSAPP_VERIFY_TOKEN',
      required: true,
      configured: Boolean(status?.verifyTokenConfigured),
      hint: 'Chaîne secrète libre de votre choix à saisir à l’identique lors de la validation du Webhook Meta.',
    },
    {
      name: 'WHATSAPP_APP_SECRET',
      required: true,
      configured: Boolean(status?.appSecretConfigured),
      hint: 'Clé secrète de l’application Meta (Paramètres de l’app > Général) utilisée pour vérifier la signature HMAC X-Hub-Signature-256.',
    },
    {
      name: 'WHATSAPP_BUSINESS_NUMBER',
      required: false,
      configured: Boolean(status?.businessNumberConfigured),
      hint: 'Numéro WhatsApp public par défaut (format international, ex. +33612345678). Peut aussi être défini ci-dessous pour le cabinet.',
    },
  ];

  const canEditClinicNumber = userRole === 'doctor' || userRole === 'clinic_admin';

  return (
    <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-emerald-600" />
            <span>Configuration Meta WhatsApp Cloud API</span>
          </h2>
          <p className="text-slate-500 dark:text-slate-400">
            Activez l’envoi automatique des rappels RDV et la réception des réponses patients (CONFIRMER, ANNULER, MES RDV, RDV).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!loading && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium border ${
                status?.cloudApiConfigured
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              {status?.cloudApiConfigured ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Cloud API active</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Mode lien direct wa.me</span>
                </>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium"
          >
            <span>{guideOpen ? 'Masquer le guide' : 'Afficher le guide'}</span>
            {guideOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Clinic public number + Webhook URL row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form onSubmit={saveBusinessNumber} className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
          <label className="block font-semibold text-slate-700 dark:text-slate-200">
            Numéro WhatsApp public du cabinet
          </label>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Affiché aux patients dans leur portail pour écrire ou demander un rendez-vous via WhatsApp.
          </p>
          <div className="flex gap-2 pt-1">
            <input
              type="tel"
              value={businessNumber}
              disabled={!canEditClinicNumber}
              onChange={(e) => setBusinessNumber(e.target.value)}
              placeholder="+33612345678"
              className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
            />
            {canEditClinicNumber && (
              <button
                type="submit"
                disabled={savingNumber}
                className="px-3 py-1.5 rounded bg-[#0078d4] hover:bg-[#106ebe] text-white font-medium disabled:opacity-60"
              >
                {savingNumber ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            )}
          </div>
        </form>

        <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Webhook className="w-3.5 h-3.5 text-[#0078d4]" />
              <span>URL de rappel Webhook (Callback URL)</span>
            </span>
            <button
              type="button"
              onClick={() => copyText('webhook', resolvedWebhookUrl)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
            >
              {copiedKey === 'webhook' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copiedKey === 'webhook' ? 'Copié' : 'Copier'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            À coller dans Meta Developers &gt; WhatsApp &gt; Configuration &gt; Webhook (abonnement champ <code className="font-mono">messages</code>).
          </p>
          <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] break-all select-all text-slate-700 dark:text-slate-300">
            {resolvedWebhookUrl}
          </div>
        </div>
      </div>

      {/* Expandable Step-by-Step Guide */}
      {guideOpen && (
        <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {/* Security notice */}
          <div className="p-3 rounded-md bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#0078d4] shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-slate-700 dark:text-slate-200">
              <p className="font-semibold">Stockage sécurisé côté serveur uniquement</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Conformément aux bonnes pratiques de cybersécurité médicale, les jetons et clés secrètes Meta ne sont jamais saisis ni stockés dans le navigateur. Configurez les 5 variables ci-dessous dans les <strong>Secrets / Variables d’environnement serveur</strong> (panneau Secrets d’AI Studio ou fichier <code className="font-mono">.env</code> / Cloud Run).
              </p>
            </div>
          </div>

          {/* 4-step procedure */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-100">1. Créer l’app Meta for Developers</span>
                <a
                  href="https://developers.facebook.com/apps"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#0078d4] hover:underline"
                >
                  <span>Ouvrir Meta</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>Créez une application de type <strong>Business</strong> reliée à votre compte Meta Business Manager.</li>
                <li>Dans le tableau de bord de l’app, ajoutez le produit <strong>WhatsApp</strong>.</li>
                <li>Associez votre numéro professionnel (ou utilisez le numéro de test fourni pour les essais).</li>
              </ol>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="font-semibold text-slate-800 dark:text-slate-100 block">
                2. Générer le jeton permanent &amp; Phone Number ID
              </span>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>Dans <strong>WhatsApp &gt; API Setup</strong>, copiez le <strong>Phone Number ID</strong> (<code className="font-mono">WHATSAPP_PHONE_NUMBER_ID</code>).</li>
                <li>Pour un jeton qui n’expire pas après 24h, allez dans <strong>Paramètres d’entreprise &gt; Utilisateurs système</strong>, créez un utilisateur Admin et générez un jeton (<code className="font-mono">WHATSAPP_ACCESS_TOKEN</code>).</li>
                <li>Cochez les autorisations <code className="font-mono">whatsapp_business_messaging</code> et <code className="font-mono">whatsapp_business_management</code>.</li>
              </ol>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="font-semibold text-slate-800 dark:text-slate-100 block">
                3. Configurer le Webhook &amp; la signature HMAC
              </span>
              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>Dans <strong>WhatsApp &gt; Configuration</strong>, cliquez sur <em>Modifier</em> sous Webhook.</li>
                <li>Collez l’URL de rappel ci-dessus et saisissez votre jeton de vérification (<code className="font-mono">WHATSAPP_VERIFY_TOKEN</code>).</li>
                <li>Cliquez sur <strong>Gérer</strong> et abonnez-vous au champ <code className="font-mono">messages</code>.</li>
                <li>Dans <strong>Paramètres de l’app &gt; Général</strong>, récupérez la <strong>Clé secrète</strong> (<code className="font-mono">WHATSAPP_APP_SECRET</code>).</li>
              </ol>
            </div>

            <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="font-semibold text-slate-800 dark:text-slate-100 block">
                4. Commandes automatiques reconnues par MediAssist AI
              </span>
              <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <li><code className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">CONFIRMER</code> : confirme le prochain rendez-vous du patient.</li>
                <li><code className="font-mono font-semibold text-red-600 dark:text-red-400">ANNULER</code> : annule le rendez-vous à venir et libère le créneau.</li>
                <li><code className="font-mono font-semibold text-[#0078d4]">MES RDV</code> : renvoie automatiquement la liste des prochains rendez-vous.</li>
                <li><code className="font-mono font-semibold text-[#0078d4]">RDV AAAA-MM-JJ HH:MM</code> : pré-réserve un créneau si disponible et notifie le cabinet.</li>
              </ul>
            </div>
          </div>

          {/* Environment Variables Live Checklist */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#0078d4]" />
                <span>Variables d’environnement serveur requises (état en direct)</span>
              </h3>
              <button
                type="button"
                onClick={() => copyText('env', ENV_TEMPLATE)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-medium"
              >
                {copiedKey === 'env' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copiedKey === 'env' ? 'Modèle .env copié' : 'Copier le modèle .env'}</span>
              </button>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden">
              {envItems.map((item) => (
                <div
                  key={item.name}
                  className="p-2.5 bg-white dark:bg-slate-900/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {item.name}
                      </code>
                      <span className="text-[10px] text-slate-400">
                        {item.required ? 'Requis pour Cloud API' : 'Optionnel'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.hint}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => copyText(item.name, item.name)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] inline-flex items-center gap-1"
                      title={`Copier ${item.name}`}
                    >
                      {copiedKey === item.name ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Nom</span>
                    </button>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        item.configured
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.configured ? 'Configurée' : 'Non détectée'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

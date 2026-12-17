import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { BellRing, Download, Maximize2, Minimize2, MonitorSmartphone, WifiOff, X } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function detectRuntimePlatform(): {
  platform: 'windows-tauri' | 'android-capacitor' | 'pwa-standalone' | 'web';
  label: string;
} {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return { platform: 'windows-tauri', label: 'Windows Desktop (Tauri)' };
  }
  if (Capacitor.isNativePlatform()) {
    return { platform: 'android-capacitor', label: 'Android (Capacitor)' };
  }
  if (
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true)
  ) {
    return { platform: 'pwa-standalone', label: 'Application installée' };
  }
  return { platform: 'web', label: 'Navigateur Web' };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      '__TAURI_INTERNALS__' in window ||
      Capacitor.isNativePlatform();
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Installer MediAssist AI sur Windows / Android"
        className={`flex items-center gap-1.5 rounded-md bg-[#0078d4] hover:bg-[#005a9e] text-white font-medium transition-colors ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Installer l’app</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title="Installer sur Windows 10/11 ou Android"
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
      >
        <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden xl:inline">Installer</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Installer MediAssist AI</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Dans Safari : touchez <strong>Partager</strong> puis{' '}
                <strong>Sur l’écran d’accueil</strong>.
              </p>
            ) : (
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  <strong>Windows 10 / 11 (Edge ou Chrome) :</strong> cliquez sur l’icône{' '}
                  <em>Installer l’application</em> dans la barre d’adresse (ou Menu → Applications →
                  Installer MediAssist AI) pour obtenir un raccourci bureau, une icône barre des tâches
                  et une fenêtre dédiée.
                </p>
                <p>
                  <strong>Android (Chrome) :</strong> ouvrez le menu ⋮ puis touchez{' '}
                  <strong>Installer l’application</strong>.
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-medium rounded-md bg-[#0078d4] text-white"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function FullscreenToggle() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggle = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if blocked by iframe/browser policy
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={isFullscreen ? 'Quitter le mode plein écran' : 'Mode plein écran'}
      className="hidden sm:flex p-2 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
    >
      {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </button>
  );
}

export function SystemNotificationToggle() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  if (permission === 'unsupported' || permission === 'granted') return null;

  const enable = async () => {
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      // ignore
    }
  };

  return (
    <button
      type="button"
      onClick={enable}
      title="Activer les notifications système (Windows / Android)"
      className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
    >
      <BellRing className="w-3.5 h-3.5 text-[#0078d4]" />
      <span className="hidden xl:inline">Alertes OS</span>
    </button>
  );
}

export function OfflineIndicator() {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (online) return null;

  return (
    <div className="fixed bottom-16 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-md bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      <span>Hors connexion — Synchronisation automatique dès le retour du réseau.</span>
    </div>
  );
}

export interface SyncEventMessage {
  type: string;
  title?: string;
  message?: string;
  timestamp: string;
}

export function useRealtimeSync(
  enabled: boolean,
  onSyncEvent: (ev: SyncEventMessage) => void,
  onRemoteRevoked: () => void,
) {
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      try {
        const res = await apiFetch('/api/events/stream', { signal: abort.signal });
        if (!res.ok || !res.body) {
          setConnected(false);
          return;
        }
        setConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!abort.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine.slice(6)) as SyncEventMessage;
              if (parsed.type === 'session:revoked') {
                onRemoteRevoked();
                return;
              }
              if (parsed.type) {
                onSyncEvent(parsed);
                if (
                  parsed.title &&
                  typeof Notification !== 'undefined' &&
                  Notification.permission === 'granted'
                ) {
                  new Notification(`MediAssist AI — ${parsed.title}`, {
                    body: parsed.message || 'Synchronisation multi-appareils effectuée.',
                    icon: '/pwa-192x192.png',
                  });
                }
              }
            } catch {
              // ignore malformed keepalive frame
            }
          }
        }
      } catch {
        setConnected(false);
      }
      if (!abort.signal.aborted) {
        setConnected(false);
        timer = setTimeout(connect, 5000);
      }
    };

    connect();
    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [enabled, onSyncEvent, onRemoteRevoked]);

  return { connected };
}

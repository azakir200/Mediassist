import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, auth, logOutFirebase, setMemorySessionToken } from './lib/firebase.ts';
import { AuthViews, OnboardingModal } from './components/AuthViews.tsx';
import { FluentShell } from './components/FluentShell.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { PatientsView } from './components/PatientsView.tsx';
import { AppointmentsView } from './components/AppointmentsView.tsx';
import { ConsultationsView } from './components/ConsultationsView.tsx';
import { PrescriptionsView } from './components/PrescriptionsView.tsx';
import { AiAssistantView } from './components/AiAssistantView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { BillingView } from './components/BillingView.tsx';
import {
  MessagingView,
  SettingsAndProfileView,
  StaffAndInventoryView,
} from './components/MessagingAndStaffView.tsx';
import { PatientPortalView } from './components/PatientPortalView.tsx';
import { SuperAdminView } from './components/SuperAdminView.tsx';
import { OfflineIndicator, useRealtimeSync, type SyncEventMessage } from './components/PwaControls.tsx';
import type { AppUser, ClinicInfo, DoctorProfile, NavSection } from './types/index.ts';

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AppUser | null>(null);
  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [clinic, setClinic] = useState<ClinicInfo | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);
  const [consultPatientId, setConsultPatientId] = useState<number | null>(null);
  const [consultAppointmentId, setConsultAppointmentId] = useState<number | null>(null);
  const [rxPatientId, setRxPatientId] = useState<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const loadCurrentSession = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setDoctor(data.doctor ?? null);
        setClinic(data.clinic ?? null);
        setNeedsOnboarding(Boolean(data.needsOnboarding));
        if (data.user?.role === 'super_admin') {
          setActiveSection('superadmin');
        }
      } else {
        setUser(null);
        setDoctor(null);
        setClinic(null);
        setNeedsOnboarding(false);
      }
    } catch {
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, () => {
      loadCurrentSession();
    });
    return () => unsub();
  }, [loadCurrentSession]);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      await logOutFirebase();
    } catch {
      // ignore
    }
    setMemorySessionToken(null);
    setUser(null);
    setDoctor(null);
    setClinic(null);
    setActiveSection('dashboard');
  }, []);

  const handleSyncEvent = useCallback((ev: SyncEventMessage) => {
    window.dispatchEvent(new CustomEvent('mediassist:sync', { detail: ev }));
  }, []);

  useRealtimeSync(Boolean(user), handleSyncEvent, handleLogout);

  // Check upcoming appointments within 15 minutes for OS reminder notifications
  useEffect(() => {
    if (!user || user.role === 'super_admin') return;
    const notified = new Set<number>();
    const checkReminders = async () => {
      try {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        const endpoint = user.role === 'patient' ? '/api/portal/overview' : '/api/appointments';
        const res = await apiFetch(endpoint);
        if (!res.ok) return;
        const data = await res.json();
        const list = (data.appointments || []) as Array<{
          id: number;
          startTime: string;
          status: string;
          patientName?: string;
          doctorName?: string;
          reason?: string;
        }>;
        const now = Date.now();
        for (const a of list) {
          if (a.status === 'cancelled' || a.status === 'completed' || notified.has(a.id)) continue;
          const diffMin = (new Date(a.startTime).getTime() - now) / 60000;
          if (diffMin >= 0 && diffMin <= 15) {
            notified.add(a.id);
            new Notification('MediAssist AI — Rappel de rendez-vous', {
              body: `${a.patientName || a.doctorName || 'Consultation'} dans ${Math.max(1, Math.round(diffMin))} min (${a.reason || 'Rendez-vous'})`,
              icon: '/pwa-192x192.png',
            });
          }
        }
      } catch {
        // ignore transient errors
      }
    };
    const timer = setInterval(checkReminders, 60000);
    return () => clearInterval(timer);
  }, [user]);

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f6fa] dark:bg-[#0b111b] text-slate-600 dark:text-slate-300 text-sm">
        Initialisation de MediAssist AI...
      </div>
    );
  }

  if (!user) {
    const isAdminHash = window.location.hash === '#/superadmin';
    return (
      <AuthViews
        onAuthenticated={loadCurrentSession}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        initialSuperAdminMode={isAdminHash}
      />
    );
  }

  const doctorName = `Dr. ${user.firstName} ${user.lastName}`;

  return (
    <>
      {needsOnboarding && <OnboardingModal user={user} onCompleted={loadCurrentSession} />}

      <FluentShell
        user={user}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onOpenPatientFromSearch={(pid) => {
          setSelectedPatientId(pid);
          setActiveSection('patients');
        }}
        onLogout={handleLogout}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
      >
        {user.role === 'super_admin' ? (
          activeSection === 'profile' ? (
            <SettingsAndProfileView
              mode="profile"
              user={user}
              doctor={null}
              clinic={null}
              onReloadProfile={loadCurrentSession}
            />
          ) : (
            <SuperAdminView />
          )
        ) : user.role === 'patient' ? (
          activeSection === 'messages' ? (
            <MessagingView currentUser={user} />
          ) : (
            <PatientPortalView activeSection={activeSection} />
          )
        ) : (
          <>
            {activeSection === 'dashboard' && (
              <DashboardView
                userRole={user.role}
                onNavigate={setActiveSection}
                onStartConsultation={(pid, aid) => {
                  setConsultPatientId(pid);
                  setConsultAppointmentId(aid);
                  setActiveSection('consultations');
                }}
              />
            )}

            {activeSection === 'patients' && (
              <PatientsView
                userRole={user.role}
                selectedPatientId={selectedPatientId}
                onSelectPatient={setSelectedPatientId}
                onStartConsultation={(pid) => {
                  setConsultPatientId(pid);
                  setConsultAppointmentId(null);
                  setActiveSection('consultations');
                }}
                onCreatePrescription={(pid) => {
                  setRxPatientId(pid);
                  setActiveSection('prescriptions');
                }}
              />
            )}

            {activeSection === 'appointments' && (
              <AppointmentsView
                userRole={user.role}
                onStartConsultation={(pid, aid) => {
                  setConsultPatientId(pid);
                  setConsultAppointmentId(aid);
                  setActiveSection('consultations');
                }}
              />
            )}

            {activeSection === 'consultations' && user.role === 'doctor' && (
              <ConsultationsView
                initialPatientId={consultPatientId}
                initialAppointmentId={consultAppointmentId}
                onOpenPrescriptionForPatient={(pid) => {
                  setRxPatientId(pid);
                  setActiveSection('prescriptions');
                }}
              />
            )}

            {activeSection === 'prescriptions' && user.role === 'doctor' && (
              <PrescriptionsView
                initialPatientId={rxPatientId}
                clinic={clinic}
                doctor={doctor}
                doctorName={doctorName}
              />
            )}

            {activeSection === 'ai' && user.role === 'doctor' && <AiAssistantView />}

            {activeSection === 'documents' && user.role === 'doctor' && (
              <DocumentsView clinic={clinic} doctor={doctor} doctorName={doctorName} />
            )}

            {activeSection === 'billing' && <BillingView clinic={clinic} />}

            {activeSection === 'messages' && <MessagingView currentUser={user} />}

            {activeSection === 'staff' && <StaffAndInventoryView userRole={user.role} />}

            {(activeSection === 'settings' ||
              activeSection === 'profile' ||
              activeSection === 'help') && (
              <SettingsAndProfileView
                mode={activeSection}
                user={user}
                doctor={doctor}
                clinic={clinic}
                onReloadProfile={loadCurrentSession}
                onLogout={handleLogout}
              />
            )}
          </>
        )}
      </FluentShell>
      <OfflineIndicator />
    </>
  );
}

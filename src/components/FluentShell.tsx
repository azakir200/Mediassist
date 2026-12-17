import { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileCheck,
  FileText,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Receipt,
  Search,
  Settings,
  Shield,
  Stethoscope,
  Sun,
  UserCircle,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import {
  FullscreenToggle,
  PWAInstallButton,
  SystemNotificationToggle,
} from './PwaControls.tsx';
import type { AppUser, NavSection } from '../types/index.ts';

interface FluentShellProps {
  user: AppUser;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onOpenPatientFromSearch: (patientId: number) => void;
  onLogout: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  children: React.ReactNode;
}

interface NotificationRow {
  id: number;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export function FluentShell({
  user,
  activeSection,
  onSelectSection,
  onOpenPatientFromSearch,
  onLogout,
  darkMode,
  onToggleDarkMode,
  children,
}: FluentShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    patients: Array<{ id: number; firstName: string; lastName: string; phone: string; dateOfBirth?: string }>;
    invoices: Array<{ id: number; invoiceNumber: string; totalAmount: string }>;
  } | null>(null);

  const loadNotifications = async () => {
    try {
      const res = await apiFetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
      }
    } catch {
      // ignore transient notification errors
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [activeSection]);

  useEffect(() => {
    if (!searchQuery.trim() || user.role === 'super_admin' || user.role === 'patient') {
      setSearchResults(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(searchQuery.trim())}`);
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data);
        }
      } catch {
        // ignore
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery, user.role]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  // Role-based navigation (Super Admin strictly isolated; Staff limited; Patient limited)
  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> =
    user.role === 'super_admin'
      ? [
          { id: 'superadmin', label: 'Administration', icon: Shield },
          { id: 'profile', label: 'Profil & Sécurité', icon: UserCircle },
        ]
      : user.role === 'patient'
        ? [
            { id: 'dashboard', label: 'Mon Espace', icon: LayoutDashboard },
            { id: 'appointments', label: 'Mes Rendez-vous', icon: Calendar },
            { id: 'documents', label: 'Mes Documents', icon: FileText },
            { id: 'billing', label: 'Mes Factures', icon: Receipt },
            { id: 'messages', label: 'Messagerie', icon: MessageSquare },
            { id: 'profile', label: 'Mon Profil', icon: UserCircle },
          ]
        : [
            { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
            { id: 'patients', label: 'Patients', icon: Users },
            { id: 'appointments', label: 'Rendez-vous', icon: Calendar },
            ...(user.role === 'doctor'
              ? [
                  { id: 'consultations' as NavSection, label: 'Consultations', icon: Stethoscope },
                  { id: 'prescriptions' as NavSection, label: 'Ordonnances', icon: FileText },
                  { id: 'ai' as NavSection, label: 'Assistant IA', icon: Bot },
                  { id: 'documents' as NavSection, label: 'Documents', icon: FileCheck },
                ]
              : []),
            { id: 'billing', label: 'Facturation', icon: Receipt },
            { id: 'messages', label: 'Messagerie', icon: MessageSquare },
            { id: 'staff', label: 'Personnel & Stock', icon: UserCog },
            { id: 'settings', label: 'Paramètres', icon: Settings },
            { id: 'help', label: 'Centre d’aide', icon: HelpCircle },
          ];

  const roleLabels: Record<string, string> = {
    doctor: 'Médecin',
    staff: 'Secrétaire médicale',
    clinic_admin: 'Admin clinique',
    patient: 'Patient',
    super_admin: 'Super Administrateur',
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand header — plain text only, zero invented logo */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800/70">
        {!collapsed && (
          <span className="text-base font-bold tracking-tight text-[#005a9e] dark:text-sky-400 whitespace-nowrap">
            MediAssist AI
          </span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex p-1.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          title={collapsed ? 'Développer le menu' : 'Réduire le menu'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation list */}
      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setMobileMenuOpen(false);
              }}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0078d4]/12 text-[#005a9e] dark:bg-sky-500/15 dark:text-sky-300'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Bottom account & logout */}
      <div className="p-2 border-t border-slate-200/70 dark:border-slate-800/70 space-y-1">
        <button
          type="button"
          onClick={() => {
            onSelectSection('profile');
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800/70 text-left"
        >
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={`${user.firstName} ${user.lastName}`}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-md object-cover shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-md bg-[#0078d4] text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {(user.firstName[0] || user.email[0] || 'U').toUpperCase()}
            </div>
          )}
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {roleLabels[user.role] || user.role}
              </p>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Déconnexion</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f3f6fa] dark:bg-[#0b111b] text-slate-900 dark:text-slate-100">
      {/* Desktop Acrylic Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/85 fluent-acrylic transition-all duration-150 ${
          collapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Windows 10 Fluent Top Bar */}
        <header className="h-14 px-4 md:px-6 flex items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-slate-900/75 fluent-acrylic sticky top-0 z-30">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>

            {user.role !== 'super_admin' && user.role !== 'patient' ? (
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Recherche globale (patient, téléphone, facture...)"
                  className="w-full pl-9 pr-3 py-1.5 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/80 focus:outline-none focus:ring-2 focus:ring-[#0078d4]"
                />
                {searchResults && (
                  <div className="absolute left-0 right-0 mt-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 z-50 max-h-72 overflow-y-auto">
                    {searchResults.patients.length === 0 && searchResults.invoices.length === 0 ? (
                      <p className="text-xs text-slate-500 p-2">Aucun résultat trouvé.</p>
                    ) : (
                      <>
                        {searchResults.patients.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setSearchResults(null);
                              onOpenPatientFromSearch(p.id);
                            }}
                            className="w-full text-left px-3 py-2 text-xs rounded hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span className="font-medium">
                              {p.firstName} {p.lastName}
                            </span>
                            <span className="text-slate-500 font-mono">{p.phone || p.dateOfBirth}</span>
                          </button>
                        ))}
                        {searchResults.invoices.map((inv) => (
                          <button
                            key={inv.id}
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setSearchResults(null);
                              onSelectSection('billing');
                            }}
                            className="w-full text-left px-3 py-2 text-xs rounded hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span className="font-mono">{inv.invoiceNumber}</span>
                            <span className="tabular-nums">{inv.totalAmount} €</span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {user.role === 'super_admin'
                  ? 'Console d’Administration Plateforme'
                  : 'Portail Patient Sécurisé'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton compact />
            <SystemNotificationToggle />
            <FullscreenToggle />
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-2 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
              title={darkMode ? 'Mode clair' : 'Mode sombre'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen(!notificationsOpen);
                  if (!notificationsOpen) loadNotifications();
                }}
                className="p-2 rounded-md hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 relative transition-colors"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 px-1 min-w-[16px] h-4 text-[10px] font-semibold bg-[#0078d4] text-white rounded flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-50 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-[11px] text-[#0078d4] hover:underline"
                      >
                        Tout marquer comme lu
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">
                        Aucune notification pour le moment.
                      </p>
                    ) : (
                      notifications.slice(0, 10).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs ${
                            n.isRead ? 'opacity-70' : 'bg-sky-50/50 dark:bg-sky-950/20'
                          }`}
                        >
                          <p className="font-medium text-slate-900 dark:text-slate-100">{n.title}</p>
                          <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1 tabular-nums">
                            {new Date(n.createdAt).toLocaleString('fr-FR')}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-4 md:p-6 pb-20 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>

        {/* Android / Mobile Touch Bottom Navigation Bar */}
        <nav
          aria-label="Navigation mobile"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-900/95 fluent-acrylic flex items-center justify-around px-1 py-1"
        >
          {navItems.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-md text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-[#0078d4] dark:text-sky-400 bg-[#0078d4]/8'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-[72px]">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            <Menu className="w-5 h-5" />
            <span>Plus</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

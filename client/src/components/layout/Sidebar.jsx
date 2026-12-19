/**
 * @file components/layout/Sidebar.jsx
 * @description Role-aware collapsible sidebar navigation with SaaS clinic branding and dark mode toggle.
 */

import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Users, Calendar, ClipboardList, Stethoscope, DollarSign,
  FileText, Activity, ChevronLeft, ChevronRight,
  Moon, Sun, LogOut, Pill, LayoutDashboard, Settings, CreditCard, ShieldCheck,
} from 'lucide-react';
import { cn } from '../../utils/cn';
import { useAuthStore } from '../../store/authStore';
import { useLanguage } from '../../utils/LanguageContext';

const NAV_CONFIG = {
  super_admin: [
    { path: '/admin', label: 'Platform Overview', icon: ShieldCheck },
  ],
  receptionist: [
    { path: '/reception/dashboard',    label: 'Dashboard',     icon: LayoutDashboard },
    { path: '/reception/patients',     label: 'Patients',      icon: Users, feature: 'patients' },
    { path: '/reception/appointments', label: 'Appointments',  icon: Calendar, feature: 'appointments' },
    { path: '/reception/queue',        label: "Today's Queue", icon: ClipboardList, feature: 'appointments' },
    { path: '/reception/financial',    label: 'Financial',     icon: DollarSign, feature: 'financial' },
    { path: '/reception/activity',     label: 'My Activity History', icon: Activity },
  ],
  assistant_doctor: [
    { path: '/assistant/queue',    label: 'Today & Waiting List', icon: ClipboardList },
    { path: '/assistant/patients', label: 'Patients',     icon: Users, feature: 'patients' },
    { path: '/assistant/activity', label: 'My Activity History', icon: Activity },
  ],
  main_doctor: [
    { path: '/doctor/queue',     label: 'Today & Waiting List', icon: ClipboardList },
    { path: '/doctor/patients',  label: 'Patient Records', icon: Users, feature: 'patients' },
    { path: '/doctor/drugs',     label: 'Drug Database',   icon: Pill, feature: 'drugs' },
    { path: '/doctor/templates', label: 'Medical Reports', icon: FileText, feature: 'templates' },
    { path: '/doctor/reports',   label: 'Accounts',        icon: Activity, feature: 'financial' },
    { path: '/doctor/activity',  label: 'My Activity History', icon: ClipboardList },
    { path: '/doctor/settings',  label: 'Clinic Settings', icon: Settings, ownerOnly: true },
    { path: '/doctor/billing',   label: 'Billing & Plan',  icon: CreditCard, feature: 'billing', ownerOnly: true },
  ],
};

const ROLE_LABELS = {
  super_admin:      'Platform Admin',
  receptionist:     'Receptionist',
  assistant_doctor: 'Assistant Doctor',
  main_doctor:      'Main Doctor',
};

export function Sidebar({ isDark, onToggleDark, onNavigate }) {
  const [collapsed, setCollapsed] = useState(false);
  const { user, clinic, logout } = useAuthStore();
  const { t, language } = useLanguage();
  const isRTL = language === 'ar';
  const navigate = useNavigate();

  const enabledFeatures = clinic?.enabled_features || [];
  const navItems = (NAV_CONFIG[user?.role] || []).filter(item =>
    (!item.feature || enabledFeatures.includes(item.feature)) && (!item.ownerOnly || user?.is_owner),
  );

  const handleLogout = async () => {
    onNavigate?.();
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <aside
      className={cn(
        'flex flex-col h-full bg-slate-900 text-slate-100 transition-all duration-300 ease-in-out shrink-0',
        collapsed ? 'w-16' : 'w-60',
      )}
    >
      {/* ── Clinic Branding ───────────────────────────────────── */}
      <div className={cn('flex items-center gap-3 px-4 py-5 border-b border-slate-700 overflow-hidden', collapsed && 'justify-center px-0')}>
        <div className="w-8 h-8 shrink-0 rounded-lg bg-primary-500 flex items-center justify-center">
          <Stethoscope size={18} className="text-white" />
        </div>
        {!collapsed && (
          <div className="truncate">
            <p className="text-sm font-bold text-white leading-tight truncate">
              {user?.role === 'super_admin' ? t('SaaS Platform') : (clinic?.name || t('Ob/Gyn Clinic'))}
            </p>
            <p className="text-xs text-slate-400 leading-tight truncate">
              {t(ROLE_LABELS[user?.role])}
              {clinic?.slug ? ` · ${clinic.slug}` : ''}
            </p>
          </div>
        )}
      </div>

      {/* ── Navigation Links ──────────────────────────────────── */}
      <nav className="flex-1 px-2 py-4 space-y-0.5 overflow-y-auto overflow-x-hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/admin'}
              onClick={() => onNavigate?.()}
              title={collapsed ? t(item.label) : undefined}
              className={({ isActive }) =>
                cn(
                  'nav-item flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium',
                  isActive
                    ? 'bg-primary-600 text-white'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100',
                  collapsed && 'justify-center px-0',
                )
              }
            >
              <Icon size={18} className="shrink-0" />
              {!collapsed && <span className="truncate">{t(item.label)}</span>}
            </NavLink>
          );
        })}
      </nav>

      {/* ── Bottom Controls ───────────────────────────────────── */}
      <div className="border-t border-slate-700 px-2 py-3 space-y-1">
        <button
          onClick={onToggleDark}
          title={t(isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode')}
          className={cn(
            'flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors',
            collapsed && 'justify-center px-0',
          )}
        >
          {isDark ? <Sun size={18} className="shrink-0" /> : <Moon size={18} className="shrink-0" />}
          {!collapsed && <span>{t(isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode')}</span>}
        </button>

        <button
          onClick={handleLogout}
          title={t('Logout')}
          className={cn(
            'flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm text-slate-400 hover:bg-red-900/40 hover:text-red-300 transition-colors',
            collapsed && 'justify-center px-0',
          )}
        >
          <LogOut size={18} className="shrink-0" />
          {!collapsed && <span>{t('Logout')}</span>}
        </button>

        {!collapsed && (
          <div className="px-3 pt-2 pb-1 border-t border-slate-700 mt-1">
            <p className="text-xs font-medium text-slate-200 truncate">{user?.full_name}</p>
          </div>
        )}
      </div>

      <button
        onClick={() => setCollapsed(!collapsed)}
        className={cn(
          'hidden md:flex absolute top-1/2 -translate-y-1/2 w-6 h-6 bg-slate-700 hover:bg-slate-600 rounded-full items-center justify-center text-slate-400 hover:text-white transition-colors shadow z-10',
          isRTL ? '-left-3' : '-right-3',
        )}
        title={t(collapsed ? 'Expand sidebar' : 'Collapse sidebar')}
        aria-label={t(collapsed ? 'Expand sidebar' : 'Collapse sidebar')}
      >
        {collapsed
          ? (isRTL ? <ChevronLeft size={12} /> : <ChevronRight size={12} />)
          : (isRTL ? <ChevronRight size={12} /> : <ChevronLeft size={12} />)}
      </button>
    </aside>
  );
}

/**
 * @file components/layout/AppLayout.jsx
 * @description Shared app shell layout: sidebar + header + main content area.
 * Handles dark mode state and provides the layout structure for all role modules.
 */

import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { useLanguage } from '../../utils/LanguageContext';
import { getCookiePreference, setCookiePreference } from '../../utils/cookiePreferences';
import { ReceptionInitialExamProvider } from './ReceptionInitialExamProvider';

export function AppLayout() {
  const { user, clinic } = useAuthStore();
  const { t } = useLanguage();
  const { data: updateResponse } = useQuery({
    queryKey: ['platform-updates', 'latest'],
    queryFn: api.platformUpdates.getLatest,
    enabled: Boolean(user && user.role !== 'super_admin'),
    staleTime: 5 * 60 * 1000,
  });
  const latestUpdate = updateResponse?.data;

  useEffect(() => {
    document.title = user?.role === 'super_admin'
      ? `${t('Platform Admin')} | ${t('SaaS Platform')}`
      : `${clinic?.name || t('Ob/Gyn Clinic')} | ${t('Clinic System')}`;
  }, [user?.role, clinic?.name, t]);
  // ── Mobile sidebar drawer state ────────────────────────────
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // ── Dark mode preference (respect OS preference when unset) ──
  const [isDark, setIsDark] = useState(() => {
    const stored = getCookiePreference('clinic-theme');
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
  }, [isDark]);

  const toggleDark = () => {
    setIsDark((prev) => {
      const next = !prev;
      setCookiePreference('clinic-theme', next ? 'dark' : 'light');
      return next;
    });
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* ── Sidebar (desktop static + mobile drawer) ─────────── */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}
      <div
        className={`fixed inset-y-0 start-0 z-50 h-full transition-transform duration-300 md:static md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full md:rtl:translate-x-0'
        }`}
      >
        <Sidebar
          isDark={isDark}
          onToggleDark={toggleDark}
          onNavigate={() => setMobileMenuOpen(false)}
        />
      </div>

      {/* ── Main Content ─────────────────────────────────────── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header onOpenMenu={() => setMobileMenuOpen(true)} />
        <main className="flex-1 overflow-y-auto p-5">
          {latestUpdate && (
            <aside className="mb-4 rounded-lg border border-primary-200 bg-primary-50 px-4 py-3 text-sm text-primary-950 dark:border-primary-900 dark:bg-primary-950/40 dark:text-primary-100">
              <strong>{latestUpdate.title}{latestUpdate.version ? ` · ${latestUpdate.version}` : ''}</strong>
              <p className="mt-1 whitespace-pre-wrap">{latestUpdate.body}</p>
            </aside>
          )}
          {user?.role === 'receptionist'
            ? <ReceptionInitialExamProvider><Outlet /></ReceptionInitialExamProvider>
            : <Outlet />}
        </main>
      </div>
    </div>
  );
}

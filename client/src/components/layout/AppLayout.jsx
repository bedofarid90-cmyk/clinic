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
  // ── Dark mode (persisted to localStorage) ─────────────────
  const [isDark, setIsDark] = useState(() => {
    try { return localStorage.getItem('clinic-theme') === 'dark'; } catch { return false; }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('clinic-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('clinic-theme', 'light');
    }
  }, [isDark]);

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* ── Sidebar ─────────────────────────────────────────── */}
      <div className="relative h-full">
        <Sidebar isDark={isDark} onToggleDark={() => setIsDark(d => !d)} />
      </div>

      {/* ── Main Content ─────────────────────────────────────── */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-5">
          {latestUpdate && (
            <aside className="mb-4 rounded-lg border border-primary-200 bg-primary-50 px-4 py-3 text-sm text-primary-950 dark:border-primary-900 dark:bg-primary-950/40 dark:text-primary-100">
              <strong>{latestUpdate.title}{latestUpdate.version ? ` · ${latestUpdate.version}` : ''}</strong>
              <p className="mt-1 whitespace-pre-wrap">{latestUpdate.body}</p>
            </aside>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/**
 * @file components/layout/AppLayout.jsx
 * @description Shared app shell layout: sidebar + header + main content area.
 * Handles dark mode state and provides the layout structure for all role modules.
 */

import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';

export function AppLayout() {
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
          <Outlet />
        </main>
      </div>
    </div>
  );
}

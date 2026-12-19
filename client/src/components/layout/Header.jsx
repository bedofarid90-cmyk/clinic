/**
 * @file components/layout/Header.jsx
 * @description Top header with dynamic clinic tenant branding, live clock, subscription badge, and queue indicator.
 */

import React, { useState, useEffect } from 'react';
import dayjs from 'dayjs';
import { Activity, Menu, Sparkles } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { Badge } from '../ui/Badge';
import { LanguageSwitcher, useLanguage } from '../../utils/LanguageContext';

const ROLE_BADGE_VARIANT = {
  super_admin:      'purple',
  receptionist:     'info',
  assistant_doctor: 'warning',
  main_doctor:      'primary',
};

const ROLE_SHORT = {
  super_admin:      'Platform Admin',
  receptionist:     'Reception',
  assistant_doctor: 'Assistant',
  main_doctor:      'Doctor',
};

function LiveClock() {
  const [now, setNow] = useState(() => dayjs());
  useEffect(() => {
    const timer = setInterval(() => setNow(dayjs()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="text-center hidden md:block">
      <p className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-none">
        {now.format('dddd, DD MMMM YYYY')}
      </p>
      <p dir="ltr" className="text-base font-bold text-primary-600 dark:text-primary-400 leading-tight tabular-nums">
        {now.format('hh:mm:ss A')}
      </p>
    </div>
  );
}

export function Header({ onOpenMenu }) {
  const { user, clinic } = useAuthStore();
  const { t } = useLanguage();

  return (
    <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-3 sm:px-5 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
      {/* ── Start: Mobile Menu + Dynamic Clinic Name ──────────── */}
      <div className="flex items-center gap-2.5 min-w-0">
        {onOpenMenu && (
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label={t('Open menu')}
            className="p-2 -ms-1 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
          >
            <Menu size={20} />
          </button>
        )}
        <Activity size={18} className="text-primary-600 dark:text-primary-400 shrink-0" />
        <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate hidden sm:block">
          {user?.role === 'super_admin'
            ? t('Ob/Gyn SaaS Control Center')
            : (clinic?.name || 'Ob/Gyn Clinic Cloud')}
        </h1>
        {clinic?.plan_id && user?.role !== 'super_admin' && (
          <Badge variant={clinic.subscription_status === 'trialing' ? 'warning' : 'success'} size="sm" className="hidden md:inline-flex">
            <Sparkles size={11} />
            {t(clinic.plan_id)}
            {clinic.subscription_status === 'trialing' ? ` · ${t('Trial')}` : ''}
          </Badge>
        )}
      </div>

      {/* ── Center: Live Date & Time (isolated re-renders) ────── */}
      <LiveClock />

      {/* ── End: Language + User ──────────────────────────────── */}
      <div className="flex items-center gap-3">
        <LanguageSwitcher />
        <div className="flex items-center gap-2 border-s border-slate-200 dark:border-slate-700 ps-3">
          <div className="text-end hidden sm:block">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-none">{user?.full_name}</p>
          </div>
          <Badge variant={ROLE_BADGE_VARIANT[user?.role] || 'default'} size="sm">
            {t(ROLE_SHORT[user?.role] || user?.role)}
          </Badge>
        </div>
      </div>
    </header>
  );
}

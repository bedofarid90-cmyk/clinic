/**
 * @file components/layout/Header.jsx
 * @description Top header with dynamic clinic tenant branding, live clock, subscription badge, and queue indicator.
 */

import React, { useState, useEffect } from 'react';
import dayjs from 'dayjs';
import { Activity, Sparkles } from 'lucide-react';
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

export function Header() {
  const { user, clinic } = useAuthStore();
  const { t } = useLanguage();
  const [now, setNow] = useState(dayjs());

  useEffect(() => {
    const timer = setInterval(() => setNow(dayjs()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-5 flex items-center justify-between gap-4 shrink-0">
      {/* ── Left: Dynamic Clinic Name ─────────────────────────── */}
      <div className="flex items-center gap-2.5 min-w-0">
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

      {/* ── Center: Live Date & Time ──────────────────────────── */}
      <div className="text-center hidden md:block">
        <p className="text-xs font-medium text-slate-600 dark:text-slate-400 leading-none">
          {now.format('dddd, DD MMMM YYYY')}
        </p>
        <p className="text-base font-bold text-primary-600 dark:text-primary-400 leading-tight tabular-nums">
          {now.format('HH:mm:ss')}
        </p>
      </div>

      {/* ── Right: Queue Indicator + User ────────────────────── */}
      <div className="flex items-center gap-3">
        <LanguageSwitcher />
        <div className="flex items-center gap-2 border-l border-slate-200 dark:border-slate-700 pl-3">
          <div className="text-right hidden sm:block">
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

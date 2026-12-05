/**
 * @file components/layout/Header.jsx
 * @description Top header with dynamic clinic tenant branding, live clock, subscription badge, and queue indicator.
 */

import React, { useState, useEffect } from 'react';
import dayjs from 'dayjs';
import { Activity, Bell, Sparkles } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useQueueStore } from '../../store/queueStore';
import { Badge } from '../ui/Badge';
import { cn } from '../../utils/cn';

const ROLE_BADGE_VARIANT = {
  super_admin:      'purple',
  receptionist:     'info',
  assistant_doctor: 'warning',
  main_doctor:      'primary',
};

const ROLE_SHORT = {
  super_admin:      'Super Admin',
  receptionist:     'Reception',
  assistant_doctor: 'Assistant',
  main_doctor:      'Doctor',
};

export function Header() {
  const { user, clinic } = useAuthStore();
  const { queue, startPolling, stopPolling } = useQueueStore();
  const [now, setNow] = useState(dayjs());

  useEffect(() => {
    const timer = setInterval(() => setNow(dayjs()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (user && user.role !== 'super_admin') {
      startPolling();
    }
    return () => stopPolling();
  }, [user, startPolling, stopPolling]);

  const activeCount = queue.filter(q =>
    !['completed', 'cancelled', 'booked'].includes(q.status)
  ).length;

  const readyForDoctor = queue.filter(q => q.status === 'ready_for_doctor').length;

  return (
    <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-5 flex items-center justify-between gap-4 shrink-0">
      {/* ── Left: Dynamic Clinic Name ─────────────────────────── */}
      <div className="flex items-center gap-2.5 min-w-0">
        <Activity size={18} className="text-primary-600 dark:text-primary-400 shrink-0" />
        <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate hidden sm:block">
          {user?.role === 'super_admin'
            ? 'Ob/Gyn SaaS Control Center'
            : (clinic?.name || 'Ob/Gyn Clinic Cloud')}
        </h1>
        {clinic?.plan_id && user?.role !== 'super_admin' && (
          <Badge variant={clinic.subscription_status === 'trialing' ? 'warning' : 'success'} size="sm" className="hidden md:inline-flex">
            <Sparkles size={11} />
            {clinic.plan_id.toUpperCase()}
            {clinic.subscription_status === 'trialing' ? ' · Trial' : ''}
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
        {user?.role !== 'super_admin' && (
          <div className="relative" title={`${activeCount} patients in queue • ${readyForDoctor} ready for doctor`}>
            <Bell size={18} className="text-slate-500 dark:text-slate-400" />
            {activeCount > 0 && (
              <span className={cn(
                'absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-0.5 rounded-full flex items-center justify-center text-[10px] font-bold text-white',
                readyForDoctor > 0 ? 'bg-orange-500' : 'bg-primary-500',
              )}>
                {activeCount}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 border-l border-slate-200 dark:border-slate-700 pl-3">
          <div className="text-right hidden sm:block">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-none">{user?.full_name}</p>
          </div>
          <Badge variant={ROLE_BADGE_VARIANT[user?.role] || 'default'} size="sm">
            {ROLE_SHORT[user?.role] || user?.role}
          </Badge>
        </div>
      </div>
    </header>
  );
}

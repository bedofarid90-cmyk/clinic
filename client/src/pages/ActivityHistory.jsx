import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, CalendarDays, ClipboardCheck, DollarSign, FileText, Pill, Stethoscope, Users } from 'lucide-react';
import dayjs from 'dayjs';
import { api } from '../api/index';
import { useAuthStore } from '../store/authStore';
import { useLanguage } from '../utils/LanguageContext';
import { clinicDate } from '../utils/clinicTime';
import { formatCurrency } from '../utils/formatters';

const ACTION_LABELS = {
  LOGIN: 'Signed in', LOGOUT: 'Signed out', CREATE: 'Created patient record', UPDATE: 'Updated patient record',
  CREATE_APPOINTMENT: 'Booked appointment', CANCEL_APPOINTMENT: 'Cancelled appointment',
  TRIAGE_SAVED: 'Saved initial examination data', START_CONSULTATION: 'Started consultation',
  UPDATE_CONSULTATION: 'Updated consultation', COMPLETE_CONSULTATION: 'Completed consultation',
  CREATE_PRESCRIPTION: 'Created prescription', UPDATE_PRESCRIPTION: 'Updated prescription',
  MARK_PRESCRIPTION_PRINTED: 'Printed prescription', RECORD_PAYMENT: 'Recorded payment', RECORD_REFUND: 'Recorded refund',
  UPLOAD_ULTRASOUND: 'Uploaded attachment', DELETE_ULTRASOUND: 'Deleted attachment',
  STATUS_CHECKED_IN: 'Checked in patient', STATUS_IN_TRIAGE: 'Moved patient to initial examination',
  STATUS_READY_FOR_DOCTOR: 'Marked patient ready for doctor', STATUS_IN_CONSULTATION: 'Started doctor visit', STATUS_COMPLETED: 'Completed visit',
  CREATE_STAFF: 'Added team account', UPDATE_STAFF: 'Updated team account', RESET_STAFF_PASSWORD: 'Reset team password', DEACTIVATE_STAFF: 'Deactivated team account',
  CREATE_DRUG: 'Added medicine', UPDATE_DRUG: 'Updated medicine', TOGGLE_DRUG_FAVORITE: 'Changed favorite medicine',
  CREATE_TEMPLATE: 'Created template', UPDATE_TEMPLATE: 'Updated template', DELETE_TEMPLATE: 'Deleted template',
  UPDATE_CLINIC_PROFILE: 'Updated clinic settings', UPDATE_ASSISTANT_LAB_SETTINGS: 'Updated assistant lab tests',
  UPLOAD_CLINIC_PRINT_TEMPLATE: 'Uploaded clinic print design', UPDATE_CLINIC_PRINT_LAYOUT: 'Updated print layout', DELETE_CLINIC_PRINT_TEMPLATE: 'Removed clinic print design',
  DELETE_UPLOAD: 'Deleted attachment', CREATE_SUBSCRIPTION_PLAN: 'Created subscription plan', UPDATE_SUBSCRIPTION_PLAN: 'Updated subscription plan',
};

function ActivityCard({ title, value, icon: Icon }) {
  return <article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><div className="flex items-center justify-between gap-2"><span className="text-xs text-slate-500">{title}</span><Icon size={17} className="text-primary-600" /></div><strong className="mt-2 block text-2xl">{value}</strong></article>;
}

export default function ActivityHistory() {
  const { t } = useLanguage();
  const { clinic, user } = useAuthStore();
  const [date, setDate] = useState(() => clinicDate(clinic?.timezone));
  const hasDailySummary = clinic?.plan_features?.includes('daily_summary');
  const { data: activityResponse, isLoading, isError } = useQuery({
    queryKey: ['activity', 'mine', date], queryFn: () => api.activity.getMine(date),
  });
  const { data: summaryResponse } = useQuery({
    queryKey: ['activity', 'daily-summary', date], queryFn: () => api.activity.getDailySummary(date),
    enabled: user?.role === 'main_doctor' && hasDailySummary,
  });
  const activities = activityResponse?.data?.activities || [];
  const counts = summaryResponse?.data?.counts;

  return <div className="space-y-5 animate-fade-in">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-xl font-bold">{t('My Activity History')}</h1><p className="text-sm text-slate-500">{t('Review the work recorded under your account for a selected clinic date.')}</p></div>
      <label className="text-sm font-medium">{t('Select date')}<input type="date" value={date} max={clinicDate(clinic?.timezone)} onChange={(event) => setDate(event.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900" /></label>
    </header>

    {counts && <section className="space-y-3"><h2 className="font-semibold">{t('Clinic Daily Summary')} · {dayjs(date).format('DD/MM/YYYY')}</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <ActivityCard title={t('Appointments')} value={counts.appointments} icon={CalendarDays} />
      <ActivityCard title={t('New patient files')} value={counts.patients_registered} icon={Users} />
      <ActivityCard title={t('Visits checked in')} value={counts.checked_in} icon={Stethoscope} />
      <ActivityCard title={t('Initial examinations completed')} value={counts.triage_completed} icon={ClipboardCheck} />
      <ActivityCard title={t('Consultations completed')} value={counts.consultations_completed} icon={Activity} />
      <ActivityCard title={t('Prescriptions')} value={counts.prescriptions} icon={Pill} />
      <ActivityCard title={t('Follow-up appointments')} value={counts.follow_ups} icon={FileText} />
      <ActivityCard title={t('Payments collected')} value={formatCurrency(counts.payments_collected)} icon={DollarSign} />
      <ActivityCard title={t('Refunds issued')} value={formatCurrency(counts.refunds_issued)} icon={DollarSign} />
    </div></section>}

    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700"><h2 className="font-semibold">{t('Actions recorded under your account')} · {activities.length}</h2></div>
      {isLoading ? <p className="p-6 text-center text-sm text-slate-500">{t('Loading activity…')}</p>
        : isError ? <p className="p-6 text-center text-sm text-rose-600">{t('Unable to load activity. Please try again.')}</p>
          : activities.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">{t('No recorded activity on this date.')}</p>
            : <ol className="divide-y divide-slate-100 dark:divide-slate-800">{activities.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div><p className="text-sm font-medium">{t(ACTION_LABELS[item.action] || item.action)}{item.entity_type ? <span className="ms-2 text-xs text-slate-500">{t(item.entity_type)}</span> : null}</p>
                {item.details && <p className="mt-1 break-words text-xs text-slate-500">{formatDetails(item.details, t)}</p>}</div>
              <time className="shrink-0 text-xs text-slate-500" dir="ltr">{dayjs(item.created_at).format('HH:mm')}</time>
            </li>)}</ol>}
    </section>
  </div>;
}

function formatDetails(details, t) {
  try {
    const parsed = JSON.parse(details);
    return Object.entries(parsed).map(([key, value]) => {
      const translatedKey = t(key);
      const label = translatedKey === key ? t(key.replace(/_/g, ' ')) : translatedKey;
      const readable = Array.isArray(value) ? value.join(', ') : value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—');
      return `${label}: ${readable}`;
    }).join(' · ');
  } catch { return details; }
}

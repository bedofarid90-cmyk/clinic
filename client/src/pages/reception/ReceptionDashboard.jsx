/**
 * @file pages/reception/ReceptionDashboard.jsx
 * @description Reception module dashboard — today's stats, quick registration, and live check-in.
 */

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Calendar, CheckCircle2, DollarSign, Plus, ClipboardList, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { StatCard } from '../../components/ui/StatCard';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { formatCurrency, getStatusColor, getStatusLabel, getVisitTypeLabel } from '../../utils/formatters';
import { useAuthStore } from '../../store/authStore';
import { clinicDate, formatClinicTime } from '../../utils/clinicTime';
import dayjs from 'dayjs';
import { useLanguage } from '../../utils/LanguageContext';

export default function ReceptionDashboard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { clinic } = useAuthStore();
  const { t, language } = useLanguage();
  const today = clinicDate(clinic?.timezone);
  const enabledFeatures = clinic?.enabled_features || [];
  const appointmentsEnabled = enabledFeatures.includes('appointments');
  const patientsEnabled = enabledFeatures.includes('patients');
  const financialEnabled = enabledFeatures.includes('financial');

  const { data: todayData, isLoading } = useQuery({
    queryKey: ['appointments', 'today'],
    queryFn: api.appointments.getToday,
    refetchInterval: 30_000,
    enabled: appointmentsEnabled,
  });
  const { data: finData } = useQuery({
    queryKey: ['financial', 'shift-end', today],
    queryFn: () => api.financial.getShiftEndReport(today),
    refetchInterval: 60_000,
    enabled: financialEnabled,
  });

  const checkIn = useMutation({
    mutationFn: (id) => api.appointments.updateStatus(id, 'checked_in'),
    onSuccess: () => {
      toast.success(t('Patient checked in!'));
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Check-in failed')),
  });

  const appointments = todayData?.data || [];
  const fin = finData?.data;

  const completedCount = appointments.filter(a => a.status === 'completed').length;
  const waitingCount = appointments.filter(a => ['checked_in', 'in_triage', 'ready_for_doctor'].includes(a.status)).length;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Reception Dashboard')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{dayjs(today).format('dddd, DD MMMM YYYY')}</p>
        </div>
        <div className="flex gap-2">
          {appointmentsEnabled && <Button
            variant="outline" size="sm"
            leftIcon={<ClipboardList size={15} />}
            onClick={() => navigate('/reception/queue')}
          >
            {t('View Queue')}
          </Button>}
          {patientsEnabled && <Button
            size="sm"
            leftIcon={<Plus size={15} />}
            onClick={() => navigate('/reception/patients/new')}
          >
            {t('New Patient')}
          </Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {appointmentsEnabled && <StatCard
          title={t("Today's Appointments")}
          value={appointments.length}
          icon={<Calendar size={20} />}
          iconBg="bg-blue-50 dark:bg-blue-900/30"
          iconColor="text-blue-600 dark:text-blue-400"
        />}
        <StatCard
          title={t('Currently Waiting')}
          value={waitingCount}
          icon={<ClipboardList size={20} />}
          iconBg="bg-amber-50 dark:bg-amber-900/30"
          iconColor="text-amber-600 dark:text-amber-400"
        />
        <StatCard
          title={t('Completed Today')}
          value={completedCount}
          icon={<CheckCircle2 size={20} />}
          iconBg="bg-green-50 dark:bg-green-900/30"
          iconColor="text-green-600 dark:text-green-400"
        />
        {financialEnabled && <StatCard
          title={t('Cash Collected')}
          value={formatCurrency(fin?.financial?.cash_collected || 0)}
          icon={<DollarSign size={20} />}
          iconBg="bg-primary-50 dark:bg-primary-900/30"
          iconColor="text-primary-600 dark:text-primary-400"
          subtitle={<span dir="rtl" className="flex flex-wrap items-center justify-between gap-x-2"><span>{t('Net:')}</span><bdi dir="ltr" className="whitespace-nowrap tabular-nums">{formatCurrency(fin?.financial?.net_cash_in_drawer || 0)}</bdi></span>}
        />}
      </div>

      {appointmentsEnabled && <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t("Today's Appointments")}</h2>
          <Button variant="ghost" size="sm" onClick={() => navigate('/reception/appointments')}>
            {t('Book New')}
          </Button>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center h-32 text-slate-400 text-sm">Loading...</div>
        ) : appointments.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-32 text-slate-400">
            <Calendar size={32} className="mb-2 opacity-40" />
            <p className="text-sm">{t('No appointments today')}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {appointments.map((appt) => (
              <div key={appt.id} className="flex items-center gap-4 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <div className="w-12 text-center shrink-0">
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{appt.appointment_time || '—'}</p>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{appt.patient_name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t(getVisitTypeLabel(appt.visit_type))}</p>
                  {appt.checked_in_at && <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400" dir="auto">
                    <Clock size={12} />{t('Arrival')}: <time dateTime={appt.checked_in_at} dir="ltr">{formatClinicTime(appt.checked_in_at, clinic?.timezone, language)}</time>
                  </p>}
                </div>
                <Badge className={getStatusColor(appt.status)} dot>
                  {t(getStatusLabel(appt.status))}
                </Badge>
                {appt.status === 'booked' && (
                  <Button
                    size="xs"
                    variant="success"
                    loading={checkIn.isPending}
                    onClick={() => checkIn.mutate(appt.id)}
                  >
                    {t('Check In')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>}
    </div>
  );
}

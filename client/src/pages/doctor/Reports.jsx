/**
 * @file pages/doctor/Reports.jsx
 * @description Financial & Revenue Analytics (Daily, Weekly, Monthly) with Recharts for Main Doctor.
 */

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { DollarSign, TrendingUp, Calendar, Activity } from 'lucide-react';
import { api } from '../../api/index';
import { StatCard } from '../../components/ui/StatCard';
import { Input } from '../../components/ui/Input';
import { formatCurrency, getVisitTypeLabel } from '../../utils/formatters';
import { useAuthStore } from '../../store/authStore';
import { clinicDate } from '../../utils/clinicTime';
import dayjs from 'dayjs';
import { useLanguage } from '../../utils/LanguageContext';

export default function DoctorReports() {
  const { t } = useLanguage();
  const { clinic } = useAuthStore();
  const today = clinicDate(clinic?.timezone);
  const [period, setPeriod] = useState('weekly');
  const [date, setDate] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));

  const { data: dailyData } = useQuery({
    queryKey: ['financial', 'daily', date],
    queryFn: () => api.financial.getDailyReport(date),
    enabled: period === 'daily',
  });

  const { data: weeklyData } = useQuery({
    queryKey: ['financial', 'weekly', date],
    queryFn: () => api.financial.getWeeklyReport(date),
    enabled: period === 'weekly',
  });

  const { data: monthlyData } = useQuery({
    queryKey: ['financial', 'monthly', month],
    queryFn: () => api.financial.getMonthlyReport(month),
    enabled: period === 'monthly',
  });

  const currentSummary =
    period === 'daily' ? dailyData?.data?.summary :
    period === 'weekly' ? weeklyData?.data?.summary :
    monthlyData?.data?.summary;

  const chartData =
    period === 'weekly'
      ? (weeklyData?.data?.dailyBreakdown || []).map(d => ({ name: dayjs(d.day).format('ddd DD'), revenue: d.gross, refunds: d.refunds }))
      : period === 'monthly'
      ? (monthlyData?.data?.weeklyBreakdown || []).map(w => ({ name: `Wk ${w.week_num}`, revenue: w.gross }))
      : (dailyData?.data?.byServiceType || []).map(s => ({ name: getVisitTypeLabel(s.service_type), revenue: s.total }));

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Accounts')}</h1>
          <p className="text-sm text-slate-500">{t('Review clinic revenue, refunds, and financial activity by date.')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {['daily', 'weekly', 'monthly'].map(p => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                  period === p ? 'bg-white dark:bg-slate-900 text-primary-600 shadow-sm' : 'text-slate-500'
                }`}
              >
                {t(p)}
              </button>
            ))}
          </div>
          {period === 'monthly' ? (
            <Input type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-40" />
          ) : (
            <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-40" />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title={t('Gross Revenue')}
          value={formatCurrency(currentSummary?.gross_income || 0)}
          icon={<DollarSign size={18} />}
        />
        <StatCard
          title={t('Refunds')}
          value={formatCurrency(currentSummary?.total_refunds || 0)}
          icon={<Activity size={18} />}
          iconBg="bg-red-50 dark:bg-red-900/20"
          iconColor="text-red-500"
        />
        <StatCard
          title={t('Net Revenue')}
          value={formatCurrency(currentSummary?.net_income || 0)}
          icon={<TrendingUp size={18} />}
          iconBg="bg-green-50 dark:bg-green-900/20"
          iconColor="text-green-600"
        />
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100 mb-4 flex items-center gap-2">
          <Calendar size={16} className="text-primary-600" />
          {t('Revenue Breakdown')} ({t(period)})
        </h2>
        {chartData.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-sm text-slate-400">{t('No financial records for this period.')}</div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(val) => formatCurrency(val)} />
                <Bar dataKey="revenue" fill="#0d9488" radius={[6, 6, 0, 0]} name={t('Revenue')} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

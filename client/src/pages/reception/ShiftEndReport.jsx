/**
 * @file pages/reception/ShiftEndReport.jsx
 * @description End-of-shift financial reconciliation report for reception.
 */

import React, { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import { Printer, DollarSign, RotateCcw } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { StatCard } from '../../components/ui/StatCard';
import { formatCurrency, getVisitTypeLabel, formatDateTime } from '../../utils/formatters';
import { clinicDate } from '../../utils/clinicTime';
import dayjs from 'dayjs';
import { useLanguage } from '../../utils/LanguageContext';

export default function ShiftEndReport() {
  const { t } = useLanguage();
  const { clinic } = useAuthStore();
  const [selectedDate, setSelectedDate] = React.useState(clinicDate(clinic?.timezone));
  const printRef = useRef();

  const { data, isLoading } = useQuery({
    queryKey: ['financial', 'shift-end', selectedDate],
    queryFn: () => api.financial.getShiftEndReport(selectedDate),
  });

  const report = data?.data;
  const fin = report?.financial;
  const grossReceipts = Number(fin?.gross_total) || 0;
  const totalRefunds = Number(fin?.total_refunds) || 0;
  const cashReceived = Number(fin?.cash_collected) || 0;
  const cashRefunds = Number(fin?.cash_refunds) || 0;
  const netReceipts = grossReceipts - totalRefunds;

  const handlePrint = useReactToPrint({ content: () => printRef.current });

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('Shift-End Report')}</h2>
          <p className="text-sm text-slate-500">{t('Daily financial reconciliation')}</p>
        </div>
        <div className="flex items-center gap-3">
          <Input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} />
          <Button size="sm" variant="outline" onClick={handlePrint} leftIcon={<Printer size={14} />}>{t('Print')}</Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-slate-400 text-sm">{t('Generating report...')}</div>
      ) : !report ? (
        <div className="text-center py-12 text-slate-400 text-sm">{t('No data for selected date.')}</div>
      ) : (
        <div ref={printRef} className="space-y-5">
          <div className="hidden print:block text-center border-b pb-3 mb-3">
            <h2 className="text-lg font-bold">{clinic?.name || t('Ob/Gyn Clinic')} — {t('Shift-End Report')}</h2>
            <p className="text-xs text-slate-500">{t('Date')}: {selectedDate}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              title={t('Gross Receipts (Before Refunds)')}
              value={formatCurrency(grossReceipts)}
              subtitle={<div dir="rtl" className="space-y-0.5">
                {[[t('Cash'), fin?.cash_collected], [t('Card'), fin?.card_collected], [t('Insurance'), fin?.insurance_collected]].map(([label, amount]) => (
                  <div key={label} className="flex items-center justify-between gap-2"><span>{label}</span><bdi dir="ltr" className="whitespace-nowrap tabular-nums">{formatCurrency(amount || 0)}</bdi></div>
                ))}
              </div>}
              icon={<DollarSign size={18} />}
              iconBg="bg-green-50"
              iconColor="text-green-600"
            />
            <StatCard
              title={t('Cash Received (Before Refunds)')}
              value={formatCurrency(cashReceived)}
              subtitle={t('Cash collected before refunds')}
              icon={<DollarSign size={18} />}
              iconBg="bg-blue-50"
              iconColor="text-blue-600"
            />
            <StatCard title={t('Total Refunds')} value={formatCurrency(totalRefunds)} subtitle={t('All refunds recorded for this date')} icon={<RotateCcw size={18} />} iconBg="bg-red-50" iconColor="text-red-500" />
            <StatCard
              title={t('Net Cash in Drawer')}
              value={formatCurrency(fin?.net_cash_in_drawer || 0)}
              icon={<DollarSign size={18} />}
              iconBg="bg-primary-50"
              iconColor="text-primary-600"
              subtitle={<div dir="rtl" className="space-y-0.5">
                <p>{t('Cash received minus cash refunds')}</p>
                <p dir="ltr" className="text-left break-words tabular-nums text-[11px]">{formatCurrency(cashReceived)} − {formatCurrency(cashRefunds)}</p>
              </div>}
            />
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-emerald-900 dark:text-emerald-200">{t('Net Revenue After Refunds')}</h3>
                <p className="mt-1 text-sm text-emerald-800/80 dark:text-emerald-300/80">{t('Gross receipts minus all refunds')}</p>
              </div>
              <div className="text-left" dir="ltr">
                <p className="text-xl font-bold text-emerald-900 dark:text-emerald-100">{formatCurrency(netReceipts)}</p>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                  {formatCurrency(grossReceipts)} − {formatCurrency(totalRefunds)} = {formatCurrency(netReceipts)}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">{t('Visit Breakdown')}</h3>
              <p className="text-xs text-slate-500">{t('Total completed')}: {report.completedVisits}</p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(report.visitCounts || []).map(row => (
                <div key={row.visit_type} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{t(getVisitTypeLabel(row.visit_type))}</p>
                    <p className="text-xs text-slate-500">{row.count} {t('visits')}</p>
                  </div>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">{formatCurrency(row.expected_revenue)}</p>
                </div>
              ))}
              {(!report.visitCounts || report.visitCounts.length === 0) && (
                <p className="px-5 py-4 text-sm text-slate-400">{t('No visits recorded for this date.')}</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">{t('All Transactions')}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    {['Time', 'Patient', 'Service', 'Method', 'Amount', 'Refund'].map(h => (
                      <th key={h} className="px-4 py-2 text-left text-xs font-semibold text-slate-600 dark:text-slate-400">{t(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(report.transactions || []).map(tx => (
                    <tr key={tx.id} className={tx.is_refund ? 'bg-red-50 dark:bg-red-900/10' : ''}>
                      <td className="px-4 py-2 text-xs text-slate-500">{dayjs(tx.recorded_at).format('HH:mm')}</td>
                      <td className="px-4 py-2 text-xs">{tx.patient_name || '—'}</td>
                      <td className="px-4 py-2 text-xs">{t(getVisitTypeLabel(tx.service_type))}</td>
                      <td className="px-4 py-2 text-xs capitalize">{t(tx.payment_method)}</td>
                      <td className="px-4 py-2 text-xs font-medium">{formatCurrency(tx.amount)}</td>
                      <td className="px-4 py-2 text-xs text-red-500">{tx.is_refund ? `-${formatCurrency(tx.refund_amount)}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(!report.transactions || report.transactions.length === 0) && (
                <p className="text-center py-6 text-sm text-slate-400">{t('No transactions recorded.')}</p>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-400 text-center">
            {t('Report generated at')} {formatDateTime(report.generatedAt)} {t('by')} {report.generatedBy}
          </p>
        </div>
      )}
    </div>
  );
}

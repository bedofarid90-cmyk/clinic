/**
 * @file pages/reception/Financial.jsx
 * @description Financial recording, shift-end reconciliation, and monthly reports for reception.
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Plus, Search, DollarSign, TrendingUp } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { StatCard } from '../../components/ui/StatCard';
import ShiftEndReport from './ShiftEndReport';
import { formatCurrency, getVisitTypeLabel } from '../../utils/formatters';
import { useAuthStore } from '../../store/authStore';
import { clinicDate } from '../../utils/clinicTime';
import { useLanguage } from '../../utils/LanguageContext';
import { useDebounce } from '../../hooks/useDebounce';

const SERVICE_TYPES = [
  { value: 'new_consultation', label: 'New Consultation' },
  { value: 'follow_up',        label: 'Follow-up' },
  { value: 'pregnancy_check',  label: 'Pregnancy Check' },
  { value: 'ultrasound_only',  label: 'Ultrasound Only' },
  { value: 'other',            label: 'Other' },
];
const PAYMENT_METHODS = [
  { value: 'cash',      label: 'Cash' },
  { value: 'card',      label: 'Card' },
  { value: 'insurance', label: 'Insurance' },
];

export default function ReceptionFinancial() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const { clinic } = useAuthStore();
  const [activeTab, setActiveTab] = useState('record');
  const [showRecord, setShowRecord] = useState(false);
  const [month, setMonth] = useState(clinicDate(clinic?.timezone).slice(0, 7));
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm({
    defaultValues: { payment_method: 'cash', is_refund: false, amount: '', service_type: 'new_consultation' },
    shouldUnregister: true,
  });

  const isRefund = watch('is_refund');

  const debouncedPatientSearch = useDebounce(patientSearch, 300);
  const { data: patientResults } = useQuery({
    queryKey: ['patients', { search: debouncedPatientSearch }],
    queryFn: () => api.patients.getAll({ search: debouncedPatientSearch, limit: 6 }),
    enabled: showRecord && debouncedPatientSearch.trim().length > 1,
  });

  const { data: monthlyData, isLoading: monthlyLoading } = useQuery({
    queryKey: ['financial', 'monthly', month],
    queryFn: () => api.financial.getMonthlyReport(month),
    enabled: activeTab === 'reports',
  });

  const { data: refundableData } = useQuery({
    queryKey: ['financial', 'refundable', selectedPatient?.id],
    queryFn: () => api.financial.getRefundablePayments(selectedPatient.id),
    enabled: showRecord && isRefund && Boolean(selectedPatient?.id),
  });

  const recordPayment = useMutation({
    mutationFn: (d) => api.financial.record({
      ...d,
      patient_id: selectedPatient?.id || null,
      amount: d.is_refund ? 0 : parseFloat(d.amount || 0),
      refund_amount: parseFloat(d.refund_amount || 0),
      refund_of_id: d.refund_of_id ? Number(d.refund_of_id) : undefined,
    }),
    onSuccess: () => {
      toast.success(t('Payment recorded!'));
      qc.invalidateQueries({ queryKey: ['financial'] });
      setShowRecord(false);
      setSelectedPatient(null);
      setPatientSearch('');
      reset();
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || t('Failed to record payment')),
  });

  const monthly = monthlyData?.data;
  const searchedPatients = patientResults?.data?.patients || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Financial')}</h1>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowRecord(true)}>{t('Record Payment')}</Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {[
          { id: 'record',  label: t('Shift-End Report') },
          { id: 'reports', label: t('Monthly Reports') },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-900 text-primary-600 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'record' && <ShiftEndReport />}

      {activeTab === 'reports' && (
        <div className="space-y-5 animate-fade-in">
          <div className="flex items-center gap-3">
            <Input type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-48" />
          </div>

          {monthlyLoading ? (
            <div className="text-center py-12 text-slate-400 text-sm">{t('Loading monthly summary...')}</div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <StatCard title={t('Gross Income')} value={formatCurrency(monthly?.summary?.gross_income || 0)} icon={<DollarSign size={18} />} />
                <StatCard title={t('Total Refunds')} value={formatCurrency(monthly?.summary?.total_refunds || 0)} icon={<DollarSign size={18} />} iconBg="bg-red-50 dark:bg-red-900/20" iconColor="text-red-500" />
                <StatCard title={t('Net Income')} value={formatCurrency(monthly?.summary?.net_income || 0)} icon={<TrendingUp size={18} />} iconBg="bg-green-50 dark:bg-green-900/20" iconColor="text-green-600" />
                <StatCard title={t('Transactions')} value={monthly?.summary?.total_transactions || 0} subtitle={`${monthly?.summary?.working_days || 0} ${t('active days')}`} />
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-3">{t('Revenue by Service Type')}</h3>
                {(monthly?.byService || []).length === 0 ? (
                  <p className="text-sm text-slate-400">{t('No financial records for')} {month}.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {monthly.byService.map(row => (
                      <div key={row.service_type} className="py-2.5 flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {getVisitTypeLabel(row.service_type)} ({row.count})
                        </span>
                        <span className="font-semibold text-primary-600 dark:text-primary-400">{formatCurrency(row.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        isOpen={showRecord}
        onClose={() => { setShowRecord(false); setSelectedPatient(null); setPatientSearch(''); reset(); }}
        title={t('Record Payment')}
        size="sm"
      >
        <form onSubmit={handleSubmit(d => recordPayment.mutate(d))} className="space-y-4">
          {/* Optional Patient link */}
          {!selectedPatient ? (
            <div>
              <Input
                label={t('Patient (Optional)')}
                placeholder={t('Search patient by name, phone, or code...')}
                leftAddon={<Search size={14} />}
                value={patientSearch}
                onChange={e => setPatientSearch(e.target.value)}
              />
              {searchedPatients.length > 0 && (
                <div className="mt-1 border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-36 overflow-y-auto">
                  {searchedPatients.map(p => (
                    <div
                      key={p.id}
                      className="px-3 py-1.5 cursor-pointer hover:bg-primary-50 dark:hover:bg-primary-900/20 text-xs"
                      onClick={() => { setSelectedPatient(p); setPatientSearch(''); }}
                    >
                      <p className="font-medium text-slate-900 dark:text-slate-100">{p.full_name}</p>
                      <p className="text-slate-400">{p.phone}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 rounded-lg px-3 py-2 text-xs">
              <span className="font-medium text-primary-800 dark:text-primary-200">{selectedPatient.full_name}</span>
              <button type="button" onClick={() => setSelectedPatient(null)} className="text-primary-600">{t('Clear')}</button>
            </div>
          )}

          {!isRefund && <Select label={t('Service Type')} required options={SERVICE_TYPES.map(o => ({ ...o, label: t(o.label) }))}
            error={errors.service_type?.message}
            {...register('service_type', { required: t('Required') })} />}
          {!isRefund && <Input label={t('Amount (EGP)')} type="number" min="0.01" step="0.01" required
            placeholder="350"
            error={errors.amount?.message}
            {...register('amount', { required: 'Amount required', min: { value: 0.01, message: 'Must be greater than zero' } })} />}
          <Select label={t('Payment Method')} options={PAYMENT_METHODS.map(o => ({ ...o, label: t(o.label) }))} {...register('payment_method')} />
          <div className="flex items-center gap-2">
            <input type="checkbox" id="is_refund" {...register('is_refund')} className="w-4 h-4 rounded" />
            <label htmlFor="is_refund" className="text-sm text-slate-700 dark:text-slate-300">{t('This is a refund')}</label>
          </div>
          {isRefund && (
            <>
              {!selectedPatient && <p className="text-xs text-amber-700">{t('Select the patient to load refundable payments.')}</p>}
              <Select label={t('Original Payment')} required options={[
                { value: '', label: t('Select a payment') },
                ...((refundableData?.data || []).map(p => ({ value: String(p.id), label: `#${p.id} · ${t(p.service_type?.replace(/_/g, ' '))} · ${formatCurrency(p.refundable_amount)} ${t('remaining')}` }))),
              ]} {...register('refund_of_id', { required: 'Select the original payment' })} />
              <Input label={t('Refund Amount (EGP)')} type="number" min="0.01" step="0.01" required
                {...register('refund_amount', { required: 'Refund amount required', valueAsNumber: true, min: { value: 0.01, message: 'Must be greater than zero' } })} />
            </>
          )}
          <Input label={t('Notes')} placeholder={t('Optional notes...')} {...register('notes')} />
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => { setShowRecord(false); setSelectedPatient(null); setPatientSearch(''); reset(); }}>{t('Cancel')}</Button>
            <Button type="submit" loading={recordPayment.isPending}>{t('Record Payment')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

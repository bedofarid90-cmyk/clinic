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
import dayjs from 'dayjs';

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
  const [activeTab, setActiveTab] = useState('record');
  const [showRecord, setShowRecord] = useState(false);
  const [month, setMonth] = useState(dayjs().format('YYYY-MM'));
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm({
    defaultValues: { payment_method: 'cash', is_refund: false, amount: '', service_type: 'new_consultation' },
  });

  const isRefund = watch('is_refund');

  const { data: patientResults } = useQuery({
    queryKey: ['patients', { search: patientSearch }],
    queryFn: () => api.patients.getAll({ search: patientSearch, limit: 6 }),
    enabled: showRecord && patientSearch.length > 1,
  });

  const { data: monthlyData, isLoading: monthlyLoading } = useQuery({
    queryKey: ['financial', 'monthly', month],
    queryFn: () => api.financial.getMonthlyReport(month),
    enabled: activeTab === 'reports',
  });

  const recordPayment = useMutation({
    mutationFn: (d) => api.financial.record({
      ...d,
      patient_id: selectedPatient?.id || null,
      amount: parseFloat(d.amount || 0),
      refund_amount: parseFloat(d.refund_amount || 0),
    }),
    onSuccess: () => {
      toast.success('Payment recorded!');
      qc.invalidateQueries({ queryKey: ['financial'] });
      setShowRecord(false);
      setSelectedPatient(null);
      setPatientSearch('');
      reset();
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || 'Failed to record payment'),
  });

  const monthly = monthlyData?.data;
  const searchedPatients = patientResults?.data?.patients || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Financial</h1>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowRecord(true)}>Record Payment</Button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl w-fit">
        {[
          { id: 'record',  label: 'Shift-End Report' },
          { id: 'reports', label: 'Monthly Reports' },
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
            <div className="text-center py-12 text-slate-400 text-sm">Loading monthly summary...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard title="Gross Income" value={formatCurrency(monthly?.summary?.gross_income || 0)} icon={<DollarSign size={18} />} />
                <StatCard title="Total Refunds" value={formatCurrency(monthly?.summary?.total_refunds || 0)} icon={<DollarSign size={18} />} iconBg="bg-red-50 dark:bg-red-900/20" iconColor="text-red-500" />
                <StatCard title="Net Income" value={formatCurrency(monthly?.summary?.net_income || 0)} icon={<TrendingUp size={18} />} iconBg="bg-green-50 dark:bg-green-900/20" iconColor="text-green-600" />
                <StatCard title="Transactions" value={monthly?.summary?.total_transactions || 0} subtitle={`${monthly?.summary?.working_days || 0} active days`} />
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-3">Revenue by Service Type</h3>
                {(monthly?.byService || []).length === 0 ? (
                  <p className="text-sm text-slate-400">No financial records for {month}.</p>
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
        title="Record Payment"
        size="sm"
      >
        <form onSubmit={handleSubmit(d => recordPayment.mutate(d))} className="space-y-4">
          {/* Optional Patient link */}
          {!selectedPatient ? (
            <div>
              <Input
                label="Patient (Optional)"
                placeholder="Search patient name or phone..."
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
                      <p className="text-slate-400">{p.patient_code} · {p.phone}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 rounded-lg px-3 py-2 text-xs">
              <span className="font-medium text-primary-800 dark:text-primary-200">{selectedPatient.full_name} ({selectedPatient.patient_code})</span>
              <button type="button" onClick={() => setSelectedPatient(null)} className="text-primary-600">Clear</button>
            </div>
          )}

          <Select label="Service Type" required options={SERVICE_TYPES}
            error={errors.service_type?.message}
            {...register('service_type', { required: 'Required' })} />
          <Input label="Amount (EGP)" type="number" min="0" step="10" required
            placeholder="e.g. 350"
            error={errors.amount?.message}
            {...register('amount', { required: 'Amount required', min: { value: 0, message: 'Must be positive' } })} />
          <Select label="Payment Method" options={PAYMENT_METHODS} {...register('payment_method')} />
          <div className="flex items-center gap-2">
            <input type="checkbox" id="is_refund" {...register('is_refund')} className="w-4 h-4 rounded" />
            <label htmlFor="is_refund" className="text-sm text-slate-700 dark:text-slate-300">This is a refund</label>
          </div>
          {isRefund && (
            <Input label="Refund Amount (EGP)" type="number" min="0" step="10"
              {...register('refund_amount', { valueAsNumber: true })} />
          )}
          <Input label="Notes" placeholder="Optional notes..." {...register('notes')} />
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => { setShowRecord(false); reset(); }}>Cancel</Button>
            <Button type="submit" loading={recordPayment.isPending}>Record Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

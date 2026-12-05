/**
 * @file pages/doctor/BillingPage.jsx
 * @description SaaS Plan Usage Meters, Plan Upgrade Checkout, and Subscription Invoices.
 */

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CreditCard, Check, Sparkles, Receipt } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { formatCurrency, formatDate } from '../../utils/formatters';

function UsageBar({ label, used, max, unit = '' }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
        <span className="text-slate-500">{used}{unit} / {max}{unit} ({pct}%)</span>
      </div>
      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${pct > 85 ? 'bg-red-500' : pct > 65 ? 'bg-amber-500' : 'bg-primary-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function BillingPage() {
  const qc = useQueryClient();
  const { setClinic } = useAuthStore();

  const { data, isLoading } = useQuery({
    queryKey: ['clinic', 'usage'],
    queryFn: api.clinic.getUsage,
  });

  const upgradeMutation = useMutation({
    mutationFn: api.clinic.upgradeSubscription,
    onSuccess: (res) => {
      toast.success(res.message || 'Plan updated!');
      if (res?.data?.clinic) setClinic(res.data.clinic);
      qc.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Upgrade failed'),
  });

  if (isLoading) return <div className="text-center py-12 text-sm text-slate-400">Loading subscription details...</div>;

  const { clinic, currentPlan, availablePlans = [], usage = {}, invoices = [] } = data?.data || {};

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Subscription & Billing</h1>
          <p className="text-sm text-slate-500">Manage your SaaS plan, quotas, and invoices</p>
        </div>
        <Badge variant={clinic?.subscription_status === 'active' ? 'success' : 'warning'} size="lg" dot>
          {currentPlan?.name} · {clinic?.subscription_status?.toUpperCase()}
        </Badge>
      </div>

      {/* Usage Quotas */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <CreditCard size={17} className="text-primary-600" /> Current Plan Usage
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <UsageBar label="Patient Records" used={usage.patients_count || 0} max={usage.max_patients || 0} />
          <UsageBar label="Active Staff Users" used={usage.users_count || 0} max={usage.max_users || 0} />
          <UsageBar label="Ultrasound Storage" used={usage.storage_used_mb || 0} max={usage.max_storage_mb || 0} unit=" MB" />
        </div>
        {clinic?.current_period_end && (
          <p className="text-xs text-slate-500">
            Current billing period ends on <strong>{formatDate(clinic.current_period_end)}</strong>
          </p>
        )}
      </div>

      {/* Available Plans */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {availablePlans.map((plan) => {
          const isCurrent = plan.id === clinic?.plan_id && clinic?.subscription_status === 'active';
          return (
            <div
              key={plan.id}
              className={`bg-white dark:bg-slate-900 rounded-xl border p-5 flex flex-col justify-between ${
                plan.id === 'pro'
                  ? 'border-primary-500 ring-1 ring-primary-500/30'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-bold text-slate-900 dark:text-slate-100">{plan.name}</h3>
                  {plan.id === 'pro' && (
                    <Badge variant="primary" size="sm"><Sparkles size={11} /> Popular</Badge>
                  )}
                </div>
                <p className="text-2xl font-extrabold text-primary-600 dark:text-primary-400 mb-4">
                  {formatCurrency(plan.price_monthly)} <span className="text-xs font-normal text-slate-500">/ month</span>
                </p>
                <ul className="space-y-2 mb-6">
                  {(plan.features || []).map((f, idx) => (
                    <li key={idx} className="text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2">
                      <Check size={14} className="text-green-500 shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                fullWidth
                variant={isCurrent ? 'outline' : 'primary'}
                loading={upgradeMutation.isPending}
                onClick={() => upgradeMutation.mutate(plan.id)}
              >
                {isCurrent ? 'Renew Current Plan' : `Switch to ${plan.name}`}
              </Button>
            </div>
          );
        })}
      </div>

      {/* Invoices */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Receipt size={17} className="text-primary-600" /> Billing History
          </h2>
        </div>
        {invoices.length === 0 ? (
          <p className="text-center py-8 text-sm text-slate-400">No invoices yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Plan</th>
                <th className="px-4 py-2.5 text-left">Amount</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-left">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invoices.map(inv => (
                <tr key={inv.id}>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{formatDate(inv.created_at)}</td>
                  <td className="px-4 py-2.5 font-medium">{inv.plan_name || inv.plan_id}</td>
                  <td className="px-4 py-2.5">{formatCurrency(inv.amount)}</td>
                  <td className="px-4 py-2.5">
                    <Badge variant={inv.status === 'paid' ? 'success' : 'info'} size="sm">{inv.status}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{inv.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

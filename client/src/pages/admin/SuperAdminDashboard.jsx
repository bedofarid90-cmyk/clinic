/**
 * @file pages/admin/SuperAdminDashboard.jsx
 * @description SaaS Platform Super Admin Control Center — MRR, tenant clinics, quotas, and suspension controls.
 */

import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Building2, DollarSign, Users, Activity, CheckCircle, Ban, PlusCircle } from 'lucide-react';
import { api } from '../../api/index';
import { StatCard } from '../../components/ui/StatCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { formatCurrency, formatDate } from '../../utils/formatters';

export default function SuperAdminDashboard() {
  const qc = useQueryClient();

  const { data: overviewData } = useQuery({
    queryKey: ['super-admin', 'overview'],
    queryFn: api.superAdmin.getOverview,
  });

  const { data: clinicsData, isLoading } = useQuery({
    queryKey: ['super-admin', 'clinics'],
    queryFn: api.superAdmin.getClinics,
  });

  const updateClinic = useMutation({
    mutationFn: ({ id, payload }) => api.superAdmin.updateClinic(id, payload),
    onSuccess: () => {
      toast.success('Clinic updated');
      qc.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Update failed'),
  });

  const overview = overviewData?.data || {};
  const clinics = clinicsData?.data || [];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Platform Overview</h1>
        <p className="text-sm text-slate-500">Multi-tenant SaaS metrics and clinic administration</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Monthly Recurring Revenue"
          value={formatCurrency(overview.mrr || 0)}
          icon={<DollarSign size={18} />}
          subtitle={`Total Paid: ${formatCurrency(overview.total_billing_revenue || 0)}`}
        />
        <StatCard
          title="Total Clinics"
          value={overview.total_clinics || 0}
          icon={<Building2 size={18} />}
          subtitle={`${overview.active_clinics || 0} active · ${overview.trialing_clinics || 0} trialing`}
        />
        <StatCard
          title="Platform Patients"
          value={overview.total_patients || 0}
          icon={<Users size={18} />}
          subtitle={`${overview.total_users || 0} staff accounts`}
        />
        <StatCard
          title="Total Visits"
          value={overview.total_visits || 0}
          icon={<Activity size={18} />}
        />
      </div>

      {/* Tenant Clinics Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">Tenant Clinics ({clinics.length})</h2>
        </div>

        {isLoading ? (
          <div className="text-center py-10 text-sm text-slate-400">Loading clinics...</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Clinic</th>
                <th className="px-4 py-3 text-left">Owner</th>
                <th className="px-4 py-3 text-left">Plan</th>
                <th className="px-4 py-3 text-left">Usage</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {clinics.map(c => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</p>
                    <p className="text-xs font-mono text-primary-600">{c.slug}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-xs font-medium">{c.owner_name}</p>
                    <p className="text-xs text-slate-400">{c.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      className="text-xs border border-slate-200 dark:border-slate-700 rounded px-2 py-1 bg-white dark:bg-slate-800"
                      value={c.plan_id}
                      onChange={e => updateClinic.mutate({ id: c.id, payload: { plan_id: e.target.value } })}
                    >
                      <option value="starter">Starter</option>
                      <option value="pro">Pro</option>
                      <option value="enterprise">Enterprise</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    <div>{c.patients_count}/{c.max_patients} patients</div>
                    <div>{c.users_count}/{c.max_users} staff · {(c.storage_bytes / (1024 * 1024)).toFixed(1)} MB</div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        !c.is_active || c.subscription_status === 'suspended' ? 'danger'
                          : c.subscription_status === 'trialing' ? 'warning' : 'success'
                      }
                      size="sm"
                      dot
                    >
                      {!c.is_active ? 'Deactivated' : c.subscription_status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="outline"
                        leftIcon={<PlusCircle size={12} />}
                        onClick={() => updateClinic.mutate({ id: c.id, payload: { extend_days: 30, subscription_status: 'active', is_active: true } })}
                      >
                        +30d
                      </Button>
                      {c.is_active && c.subscription_status !== 'suspended' ? (
                        <Button
                          size="xs"
                          variant="danger"
                          leftIcon={<Ban size={12} />}
                          onClick={() => updateClinic.mutate({ id: c.id, payload: { subscription_status: 'suspended', is_active: false } })}
                        >
                          Suspend
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          variant="success"
                          leftIcon={<CheckCircle size={12} />}
                          onClick={() => updateClinic.mutate({ id: c.id, payload: { subscription_status: 'active', is_active: true } })}
                        >
                          Activate
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Recent Invoices */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">Recent Platform Billing Events</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5 text-left">Date</th>
              <th className="px-4 py-2.5 text-left">Clinic</th>
              <th className="px-4 py-2.5 text-left">Plan</th>
              <th className="px-4 py-2.5 text-left">Amount</th>
              <th className="px-4 py-2.5 text-left">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(overview.recentInvoices || []).map(inv => (
              <tr key={inv.id}>
                <td className="px-4 py-2.5 text-xs text-slate-500">{formatDate(inv.created_at)}</td>
                <td className="px-4 py-2.5 font-medium">{inv.clinic_name}</td>
                <td className="px-4 py-2.5 text-xs">{inv.plan_name || inv.plan_id}</td>
                <td className="px-4 py-2.5">{formatCurrency(inv.amount)}</td>
                <td className="px-4 py-2.5"><Badge variant={inv.status === 'paid' ? 'success' : 'info'} size="sm">{inv.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

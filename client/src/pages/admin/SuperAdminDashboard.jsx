/**
 * @file pages/admin/SuperAdminDashboard.jsx
 * @description SaaS Platform Super Admin Control Center — MRR, tenant clinics, quotas, and suspension controls.
 */

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Building2, DollarSign, Users, Activity, CheckCircle, Ban, PlusCircle, Send, Settings2 } from 'lucide-react';
import { api } from '../../api/index';
import { StatCard } from '../../components/ui/StatCard';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import PlanManager from './PlanManager';
import { CLINIC_CORE_FEATURES } from '../../utils/clinicFeatures';

function clinicFeatureList(clinic) {
  try {
    const value = clinic.enabled_features_json ? JSON.parse(clinic.enabled_features_json) : CLINIC_CORE_FEATURES.map((feature) => feature.id);
    return Array.isArray(value) ? value.filter((id) => CLINIC_CORE_FEATURES.some((feature) => feature.id === id)) : CLINIC_CORE_FEATURES.map((feature) => feature.id);
  } catch {
    return CLINIC_CORE_FEATURES.map((feature) => feature.id);
  }
}

export default function SuperAdminDashboard() {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [updateForm, setUpdateForm] = useState({ title: '', version: '', body: '' });
  const [clinicForm, setClinicForm] = useState({ clinic_name: '', slug: '', owner_name: '', email: '', phone: '', username: '', password: '', plan_id: 'pro' });
  const [featureClinicId, setFeatureClinicId] = useState(null);
  const [featureDrafts, setFeatureDrafts] = useState({});

  const { data: overviewData } = useQuery({
    queryKey: ['super-admin', 'overview'],
    queryFn: api.superAdmin.getOverview,
  });

  const { data: clinicsData, isLoading } = useQuery({
    queryKey: ['super-admin', 'clinics'],
    queryFn: api.superAdmin.getClinics,
  });

  const { data: platformUpdatesData } = useQuery({
    queryKey: ['super-admin', 'updates'],
    queryFn: api.superAdmin.getUpdates,
  });
  const { data: plansData } = useQuery({ queryKey: ['super-admin', 'plans'], queryFn: api.superAdmin.getPlans });

  const updateClinic = useMutation({
    mutationFn: ({ id, payload }) => api.superAdmin.updateClinic(id, payload),
    onSuccess: () => {
      toast.success(t('Clinic updated'));
      qc.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => {
      toast.error(t(err?.response?.data?.message || 'Update failed'));
      qc.invalidateQueries({ queryKey: ['super-admin', 'clinics'] });
    },
  });

  const publishUpdate = useMutation({
    mutationFn: api.superAdmin.publishUpdate,
    onSuccess: () => {
      toast.success(t('Update published to all clinics'));
      setUpdateForm({ title: '', version: '', body: '' });
      qc.invalidateQueries({ queryKey: ['super-admin', 'updates'] });
    },
    onError: (err) => toast.error(t(err?.response?.data?.message || 'Could not publish update')),
  });

  const createClinic = useMutation({
    mutationFn: api.saas.register,
    onSuccess: result => {
      toast.success(`${t('Clinic created. Workspace code:')} ${result?.data?.clinic?.slug || clinicForm.slug}`);
      setClinicForm({ clinic_name: '', slug: '', owner_name: '', email: '', phone: '', username: '', password: '', plan_id: 'pro' });
      qc.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: err => toast.error(t(err?.response?.data?.message || 'Could not create clinic')),
  });

  const overview = overviewData?.data || {};
  const clinics = clinicsData?.data || [];
  const platformUpdates = platformUpdatesData?.data || [];
  const activePlans = (plansData?.data || []).filter((plan) => plan.is_active);
  useEffect(() => {
    if (activePlans.length && !activePlans.some((plan) => plan.id === clinicForm.plan_id)) {
      setClinicForm((form) => ({ ...form, plan_id: activePlans[0].id }));
    }
  }, [plansData]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Platform Overview')}</h1>
        <p className="text-sm text-slate-500">{t('Multi-tenant SaaS metrics and clinic administration')}</p>
      </div>

      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Create Clinic Account')}</h2>
          <p className="text-xs text-slate-500 mt-1">{t('Only platform administrators can provision new clinic workspaces.')}</p>
        </div>
        <p className="text-xs text-slate-500">{t('Clinics are created after offline payment confirmation. The selected plan will be recorded as paid.')}</p>
        <form className="grid grid-cols-1 md:grid-cols-3 items-end gap-3" onSubmit={e => { e.preventDefault(); createClinic.mutate(clinicForm); }}>
          <input aria-label={t('Clinic name')} required minLength={2} value={clinicForm.clinic_name} onChange={e => setClinicForm({ ...clinicForm, clinic_name: e.target.value })} placeholder={t('Clinic name')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Workspace code')} value={clinicForm.slug} onChange={e => setClinicForm({ ...clinicForm, slug: e.target.value })} placeholder={t('Workspace code (optional)')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Lead doctor')} required minLength={2} value={clinicForm.owner_name} onChange={e => setClinicForm({ ...clinicForm, owner_name: e.target.value })} placeholder={t('Lead doctor name')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Clinic email')} required type="email" value={clinicForm.email} onChange={e => setClinicForm({ ...clinicForm, email: e.target.value })} placeholder={t('Clinic email')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Clinic phone')} value={clinicForm.phone} onChange={e => setClinicForm({ ...clinicForm, phone: e.target.value })} placeholder={t('Clinic phone (optional)')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Owner username')} required minLength={3} pattern="[A-Za-z0-9._-]+" value={clinicForm.username} onChange={e => setClinicForm({ ...clinicForm, username: e.target.value })} placeholder={t('Owner username')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Temporary owner password')} required minLength={12} type="password" autoComplete="new-password" value={clinicForm.password} onChange={e => setClinicForm({ ...clinicForm, password: e.target.value })} placeholder={t('Initial password (12+ characters)')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <label className="flex flex-col gap-1 text-xs text-slate-500 min-w-0">
            {t('Paid plan')}
            <select value={clinicForm.plan_id} onChange={e => setClinicForm({ ...clinicForm, plan_id: e.target.value })} className="w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100">
              {activePlans.map((plan) => <option key={plan.id} value={plan.id}>{t(plan.name)} · {formatCurrency(plan.price_monthly)} / {t('month')}</option>)}
            </select>
          </label>
          <Button type="submit" loading={createClinic.isPending} disabled={!activePlans.length} className="md:col-span-2">{t('Create clinic workspace')}</Button>
        </form>
      </section>

      <PlanManager />

      <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Platform Updates')}</h2>
          <p className="text-xs text-slate-500 mt-1">{t('Publish a release note that appears in every clinic workspace.')}</p>
        </div>
        <form className="grid grid-cols-1 md:grid-cols-6 gap-3" onSubmit={e => { e.preventDefault(); publishUpdate.mutate({ ...updateForm, is_published: true }); }}>
          <input aria-label={t('Update title')} required maxLength={160} value={updateForm.title} onChange={e => setUpdateForm({ ...updateForm, title: e.target.value })} placeholder={t('Update title')} className="md:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <input aria-label={t('Version')} maxLength={40} value={updateForm.version} onChange={e => setUpdateForm({ ...updateForm, version: e.target.value })} placeholder={t('Version (optional)')} className="md:col-span-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
          <Button type="submit" loading={publishUpdate.isPending} leftIcon={<Send size={14} />} className="md:col-span-2">{t('Publish update')}</Button>
          <textarea aria-label={t('Update details')} required maxLength={5000} rows={3} value={updateForm.body} onChange={e => setUpdateForm({ ...updateForm, body: e.target.value })} placeholder={t('Describe what changed')} className="md:col-span-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
        </form>
        {platformUpdates.slice(0, 5).map(update => (
          <div key={update.id} className="border-t border-slate-100 dark:border-slate-800 pt-3">
            <p className="text-sm font-semibold">{update.title}{update.version ? ` · ${update.version}` : ''}</p>
            <p className="text-xs text-slate-500 whitespace-pre-wrap mt-1">{update.body}</p>
          </div>
        ))}
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Monthly Recurring Revenue')}
          value={formatCurrency(overview.mrr || 0)}
          icon={<DollarSign size={18} />}
          subtitle={`${t('All-time paid revenue')}: ${formatCurrency(overview.total_billing_revenue || 0)} · ${t('Active paid plans only')}`}
        />
        <StatCard
          title={t('Total Clinics')}
          value={overview.total_clinics || 0}
          icon={<Building2 size={18} />}
          subtitle={`${overview.active_clinics || 0} ${t('active')} · ${overview.trialing_clinics || 0} ${t('trialing')}`}
        />
        <StatCard
          title={t('Platform Patients')}
          value={overview.total_patients || 0}
          icon={<Users size={18} />}
          subtitle={`${overview.total_users || 0} ${t('staff accounts')}`}
        />
        <StatCard
          title={t('Total Visits')}
          value={overview.total_visits || 0}
          icon={<Activity size={18} />}
          subtitle={t('All clinics · excludes cancelled visits')}
        />
      </div>

      {/* Tenant Clinics Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Tenant Clinics')} ({clinics.length})</h2>
        </div>

        {isLoading ? (
          <div className="text-center py-10 text-sm text-slate-400">{t('Loading clinics...')}</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-start">{t('Clinic')}</th>
                <th className="px-4 py-3 text-start">{t('Owner')}</th>
                <th className="px-4 py-3 text-start">{t('Plan')}</th>
                <th className="px-4 py-3 text-start">{t('Usage')}</th>
                <th className="px-4 py-3 text-start">{t('Status')}</th>
                <th className="px-4 py-3 text-start">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {clinics.map(c => (
                <React.Fragment key={c.id}><tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
                      onChange={async e => {
                        const nextPlan = e.target.value;
                        const select = e.currentTarget;
                        if (nextPlan !== c.plan_id) {
                          if (await confirm(t('Changing the plan records its monthly price as paid and activates the clinic for 30 days. Continue?'), { tone: 'primary' })) {
                            updateClinic.mutate({ id: c.id, payload: { plan_id: nextPlan } });
                          } else {
                            select.value = c.plan_id;
                          }
                        }
                      }}
                    >
                      {activePlans.map((plan) => <option key={plan.id} value={plan.id}>{t(plan.name)}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    <div>{c.patients_count}/{c.max_patients} {t('patients')}</div>
                    <div>{c.users_count}/{c.max_users} {t('staff')} · {(c.storage_bytes / (1024 * 1024)).toFixed(1)} {t('MB')}</div>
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
                      {!c.is_active ? t('Deactivated') : t(c.subscription_status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="xs" variant="outline" leftIcon={<Settings2 size={12} />} onClick={() => {
                        setFeatureClinicId(featureClinicId === c.id ? null : c.id);
                        setFeatureDrafts((drafts) => ({ ...drafts, [c.id]: drafts[c.id] || clinicFeatureList(c) }));
                      }}>{t('Clinic features')}</Button>
                      {c.is_active && c.subscription_status === 'active' && (
                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={<PlusCircle size={12} />}
                          onClick={async () => {
                            if (await confirm(t('Extending the subscription records one monthly payment for the current plan. Continue?'), { tone: 'primary' })) {
                              updateClinic.mutate({ id: c.id, payload: { extend_days: 30, mark_paid: true } });
                            }
                          }}
                        >
                          {t('+30 days')}
                        </Button>
                      )}
                      {c.is_active && c.subscription_status === 'active' ? (
                        <Button
                          size="xs"
                          variant="danger"
                          leftIcon={<Ban size={12} />}
                          onClick={async () => {
                            if (await confirm(t('The clinic account will be disabled, but all clinic, patient, visit, and invoice records will be preserved. Continue?'))) {
                              updateClinic.mutate({ id: c.id, payload: { subscription_status: 'suspended', is_active: false } });
                            }
                          }}
                        >
                          {t('Suspend')}
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          variant="success"
                          leftIcon={<CheckCircle size={12} />}
                          onClick={async () => {
                            if (await confirm(t('Activating records the current monthly plan as paid offline and starts a new 30-day period. Continue?'), { tone: 'primary' })) {
                              updateClinic.mutate({ id: c.id, payload: { subscription_status: 'active', is_active: true, mark_paid: true } });
                            }
                          }}
                        >
                          {t('Activate')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>{featureClinicId === c.id && <tr><td colSpan={6} className="bg-slate-50/80 px-5 py-4 dark:bg-slate-800/40"><div className="flex flex-wrap items-center gap-x-5 gap-y-3">{CLINIC_CORE_FEATURES.map((feature) => <label key={feature.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={(featureDrafts[c.id] || clinicFeatureList(c)).includes(feature.id)} onChange={(event) => setFeatureDrafts((drafts) => {
                    const current = drafts[c.id] || clinicFeatureList(c);
                    return { ...drafts, [c.id]: event.target.checked ? [...current, feature.id] : current.filter((id) => id !== feature.id) };
                  })} /><span>{t(feature.label)}</span></label>)}<Button size="xs" loading={updateClinic.isPending} onClick={() => updateClinic.mutate({ id: c.id, payload: { enabled_features: featureDrafts[c.id] || clinicFeatureList(c) } })}>{t('Save features')}</Button></div></td></tr>}</React.Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Recent Invoices */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Recent Platform Billing Events')}</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5 text-start">{t('Date')}</th>
              <th className="px-4 py-2.5 text-start">{t('Clinic')}</th>
              <th className="px-4 py-2.5 text-start">{t('Plan')}</th>
              <th className="px-4 py-2.5 text-start">{t('Amount')}</th>
              <th className="px-4 py-2.5 text-start">{t('Status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(overview.recentInvoices || []).map(inv => (
              <tr key={inv.id}>
                <td className="px-4 py-2.5 text-xs text-slate-500">{formatDate(inv.created_at)}</td>
                <td className="px-4 py-2.5 font-medium">{inv.clinic_name}</td>
                <td className="px-4 py-2.5 text-xs">{t(inv.plan_name || inv.plan_id)}</td>
                <td className="px-4 py-2.5">{formatCurrency(inv.amount)}</td>
                <td className="px-4 py-2.5"><Badge variant={inv.status === 'paid' ? 'success' : 'info'} size="sm">{t(inv.status)}</Badge></td>
              </tr>
            ))}
            {(overview.recentInvoices || []).length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-sm text-slate-400">{t('No paid billing transactions yet.')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

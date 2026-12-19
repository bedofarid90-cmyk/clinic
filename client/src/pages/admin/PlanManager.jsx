import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { api } from '../../api/index';
import { useLanguage } from '../../utils/LanguageContext';
import { formatCurrency } from '../../utils/formatters';
import { CLINIC_FEATURES, CLINIC_FEATURE_DEPENDENCIES } from '../../utils/clinicFeatures';
import { useConfirm } from '../../components/ui/ConfirmProvider';

const ALL_FEATURE_IDS = CLINIC_FEATURES.map((feature) => feature.id);
const REQUIRED_WORKFLOW_FEATURES = ['patients', 'appointments', 'triage', 'consultations'];
const EMPTY = { id: '', name: '', price_monthly: '', currency: 'EGP', max_users: '3', max_patients: '500', max_storage_mb: '500', features_text: '', feature_flags: ALL_FEATURE_IDS };
const fieldClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800';

function toPayload(plan) {
  return {
    ...plan,
    is_active: plan.is_active === undefined ? undefined : Boolean(plan.is_active),
    features: String(plan.features_text || '').split('\n').map((value) => value.trim()).filter(Boolean),
    feature_flags: [...new Set([...(plan.feature_flags || ALL_FEATURE_IDS), ...REQUIRED_WORKFLOW_FEATURES])],
  };
}

function updateFeatureFlags(currentFlags, featureId, checked) {
  const flags = new Set(currentFlags || ALL_FEATURE_IDS);
  const addDependencies = (id) => {
    flags.add(id);
    (CLINIC_FEATURE_DEPENDENCIES[id] || []).forEach(addDependencies);
  };
  const removeDependents = (id) => {
    flags.delete(id);
    Object.entries(CLINIC_FEATURE_DEPENDENCIES).filter(([, dependencies]) => dependencies.includes(id)).forEach(([dependent]) => removeDependents(dependent));
  };
  if (checked) addDependencies(featureId);
  else removeDependents(featureId);
  return [...flags];
}

export default function PlanManager() {
  const { t } = useLanguage();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [createForm, setCreateForm] = useState(EMPTY);
  const [drafts, setDrafts] = useState({});
  const { data, isLoading } = useQuery({ queryKey: ['super-admin', 'plans'], queryFn: api.superAdmin.getPlans, retry: false });
  const plans = data?.data || [];
  useEffect(() => {
    setDrafts(Object.fromEntries(plans.map((plan) => [plan.id, { ...plan, features_text: (plan.features || []).join('\n'), feature_flags: [...new Set([...(plan.feature_flags || ALL_FEATURE_IDS), ...REQUIRED_WORKFLOW_FEATURES])] }])));
  }, [data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['super-admin', 'plans'] });
  const create = useMutation({
    mutationFn: api.superAdmin.createPlan,
    onSuccess: () => { toast.success(t('Plan created')); setCreateForm(EMPTY); refresh(); },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not create plan.')),
  });
  const update = useMutation({
    mutationFn: ({ id, payload }) => api.superAdmin.updatePlan(id, payload),
    onSuccess: () => { toast.success(t('Plan settings saved. Clinic quotas assigned to this plan were updated.')); refresh(); qc.invalidateQueries({ queryKey: ['super-admin', 'clinics'] }); },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save plan settings.')),
  });
  const change = (id, key, value) => setDrafts((current) => ({ ...current, [id]: { ...current[id], [key]: value } }));

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
    <div><h2 className="font-semibold">{t('Subscription plans & limits')}</h2><p className="mt-1 text-xs text-slate-500">{t('Manage monthly pricing, quotas, feature availability, and benefit descriptions. Quota and feature changes apply to clinics assigned to the plan.')}</p></div>
    {isLoading ? <p className="text-sm text-slate-500">{t('Loading plans…')}</p> : <div className="grid gap-4 lg:grid-cols-2">{plans.map((plan) => {
      const draft = drafts[plan.id] || plan;
      return <article key={plan.id} className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="flex items-center justify-between"><h3 className="font-semibold">{plan.id}</h3><Badge variant={plan.is_active ? 'success' : 'danger'} size="sm">{plan.is_active ? t('Available for new subscriptions') : t('Unavailable for new subscriptions')}</Badge></div>
        <div className="grid grid-cols-2 gap-2"><label className="text-xs text-slate-500">{t('Plan name')}<input className={`${fieldClass} mt-1 w-full`} value={draft.name || ''} onChange={(e) => change(plan.id, 'name', e.target.value)} /></label>
          <label className="text-xs text-slate-500">{t('Monthly price')}<input type="number" min="0" step="0.01" className={`${fieldClass} mt-1 w-full`} value={draft.price_monthly ?? ''} onChange={(e) => change(plan.id, 'price_monthly', e.target.value)} /></label>
          <label className="text-xs text-slate-500">{t('Staff accounts')}<input type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={draft.max_users ?? ''} onChange={(e) => change(plan.id, 'max_users', e.target.value)} /></label>
          <label className="text-xs text-slate-500">{t('Patient records')}<input type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={draft.max_patients ?? ''} onChange={(e) => change(plan.id, 'max_patients', e.target.value)} /></label>
          <label className="text-xs text-slate-500">{t('Storage MB')}<input type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={draft.max_storage_mb ?? ''} onChange={(e) => change(plan.id, 'max_storage_mb', e.target.value)} /></label>
          <label className="text-xs text-slate-500">{t('Currency')}<input maxLength="3" className={`${fieldClass} mt-1 w-full uppercase`} value={draft.currency || ''} onChange={(e) => change(plan.id, 'currency', e.target.value.toUpperCase())} /></label>
        </div>
        <label className="block text-xs text-slate-500">{t('Plan features (one per line)')}<textarea rows={4} className={`${fieldClass} mt-1 w-full`} value={draft.features_text ?? (plan.features || []).join('\n')} onChange={(e) => change(plan.id, 'features_text', e.target.value)} /></label>
        <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><legend className="px-1 text-xs font-medium text-slate-600 dark:text-slate-300">{t('Features included in this plan')}</legend><div className="grid gap-2 sm:grid-cols-2">{CLINIC_FEATURES.map((feature) => { const required = REQUIRED_WORKFLOW_FEATURES.includes(feature.id); const flags = [...new Set([...(draft.feature_flags || ALL_FEATURE_IDS), ...REQUIRED_WORKFLOW_FEATURES])]; return <label key={feature.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={flags.includes(feature.id)} disabled={required} onChange={(event) => change(plan.id, 'feature_flags', updateFeatureFlags(flags, feature.id, event.target.checked))} /><span>{t(feature.label)}{required && <span className="ms-1 text-slate-500">({t('Required for the visit workflow')})</span>}</span></label>; })}</div></fieldset>
        <p className="text-xs text-slate-500">{t('Clinics using this plan')}: {plan.clinics_count} · {formatCurrency(plan.price_monthly)}</p>
        <div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" loading={update.isPending} onClick={() => update.mutate({ id: plan.id, payload: { is_active: !Boolean(plan.is_active) } })}>{plan.is_active ? t('Disable new assignments') : t('Enable plan')}</Button>
          <Button size="sm" loading={update.isPending} onClick={async () => {
            const currentFlags = plan.feature_flags || ALL_FEATURE_IDS;
            const nextFlags = draft.feature_flags || ALL_FEATURE_IDS;
            const removesFeatures = currentFlags.some((feature) => !nextFlags.includes(feature));
            if (removesFeatures && !(await confirm(t('This change disables selected features for every clinic on this plan. Continue?')))) return;
            update.mutate({ id: plan.id, payload: toPayload(draft) });
          }}>{t('Save plan')}</Button></div>
      </article>;
    })}</div>}
    <form className="grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => { event.preventDefault(); create.mutate(toPayload(createForm)); }}>
      <h3 className="text-sm font-semibold sm:col-span-2 lg:col-span-4">{t('Add subscription plan')}</h3>
      <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" className={fieldClass} placeholder={t('Plan code (e.g. clinic-plus)')} value={createForm.id} onChange={(e) => setCreateForm({ ...createForm, id: e.target.value.toLowerCase() })} />
      <input required className={fieldClass} placeholder={t('Plan name')} value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} />
      <input required type="number" min="0" step="0.01" className={fieldClass} placeholder={t('Monthly price')} value={createForm.price_monthly} onChange={(e) => setCreateForm({ ...createForm, price_monthly: e.target.value })} />
      <label className="text-xs text-slate-500">{t('Staff accounts')}<input required type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={createForm.max_users} onChange={(e) => setCreateForm({ ...createForm, max_users: e.target.value })} /></label>
      <label className="text-xs text-slate-500">{t('Patient records')}<input required type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={createForm.max_patients} onChange={(e) => setCreateForm({ ...createForm, max_patients: e.target.value })} /></label>
      <label className="text-xs text-slate-500">{t('Storage MB')}<input required type="number" min="1" className={`${fieldClass} mt-1 w-full`} value={createForm.max_storage_mb} onChange={(e) => setCreateForm({ ...createForm, max_storage_mb: e.target.value })} /></label>
      <textarea rows={2} className={`${fieldClass} lg:col-span-2`} placeholder={t('Plan features, one per line')} value={createForm.features_text} onChange={(e) => setCreateForm({ ...createForm, features_text: e.target.value })} />
      <fieldset className="rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:col-span-2 lg:col-span-4"><legend className="px-1 text-xs font-medium text-slate-600 dark:text-slate-300">{t('Features included in this plan')}</legend><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{CLINIC_FEATURES.map((feature) => { const required = REQUIRED_WORKFLOW_FEATURES.includes(feature.id); const flags = [...new Set([...(createForm.feature_flags || ALL_FEATURE_IDS), ...REQUIRED_WORKFLOW_FEATURES])]; return <label key={feature.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={flags.includes(feature.id)} disabled={required} onChange={(event) => setCreateForm({ ...createForm, feature_flags: updateFeatureFlags(flags, feature.id, event.target.checked) })} /><span>{t(feature.label)}{required && <span className="ms-1 text-slate-500">({t('Required for the visit workflow')})</span>}</span></label>; })}</div></fieldset>
      <Button type="submit" loading={create.isPending}>{t('Create plan')}</Button>
    </form>
  </section>;
}

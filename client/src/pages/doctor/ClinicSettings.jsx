/**
 * @file pages/doctor/ClinicSettings.jsx
 * @description SaaS Tenant Clinic Profile, Service Pricing, Prescription Branding, and Team Management.
 */

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Building2, Users, Plus, Save, UserCheck, UserX, Pencil, KeyRound, Trash2 } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import ClinicPrintTemplateField from '../../components/ClinicPrintTemplateField';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { CLINIC_FEATURES } from '../../utils/clinicFeatures';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { DEFAULT_ASSISTANT_LAB_TESTS, STANDARD_ASSISTANT_LAB_TESTS } from '../../utils/assistantLabTests';

const STAFF_ROLES = [
  { value: 'receptionist',     label: 'Receptionist' },
  { value: 'assistant_doctor', label: 'Assistant Doctor' },
  { value: 'main_doctor',      label: 'Main Doctor' },
];

export default function ClinicSettings() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const confirm = useConfirm();
  const { setClinic, user, logout } = useAuthStore();
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [passwordMember, setPasswordMember] = useState(null);
  const [assistantLabs, setAssistantLabs] = useState(DEFAULT_ASSISTANT_LAB_TESTS);
  const [customLab, setCustomLab] = useState('');

  const { data: profileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
  });

  const { data: staffData, isLoading: staffLoading } = useQuery({
    queryKey: ['clinic', 'staff'],
    queryFn: api.clinic.getStaff,
    enabled: Boolean(profileData?.data?.enabled_features?.includes('team_management')),
  });

  const { register, handleSubmit, reset, getValues, watch } = useForm();
  const staffForm = useForm({ defaultValues: { role: 'receptionist' } });
  const editForm = useForm();
  const passwordForm = useForm();

  useEffect(() => {
    if (profileData?.data) {
      reset(profileData.data);
      setAssistantLabs(profileData.data.assistant_lab_tests || DEFAULT_ASSISTANT_LAB_TESTS);
    }
  }, [profileData?.data, reset]);

  useEffect(() => {
    if (editingMember) editForm.reset({ full_name: editingMember.full_name, username: editingMember.username, email: editingMember.email || '', role: editingMember.role });
  }, [editingMember, editForm]);

  const updateProfile = useMutation({
    mutationFn: api.clinic.updateProfile,
    onSuccess: (res) => {
      toast.success(t('Clinic settings saved'));
      if (res?.data) setClinic(res.data);
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Update failed')),
  });

  const saveAssistantLabs = useMutation({
    mutationFn: api.clinic.updateAssistantLabs,
    onSuccess: () => {
      toast.success(t('Assistant lab tests saved'));
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save assistant lab tests')),
  });

  const createStaff = useMutation({
    mutationFn: api.clinic.createStaff,
    onSuccess: () => {
      toast.success(t('Team member added!'));
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
      qc.invalidateQueries({ queryKey: ['clinic', 'usage'] });
      setShowAddStaff(false);
      staffForm.reset({ role: 'receptionist' });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to add staff')),
  });

  const toggleStaffStatus = useMutation({
    mutationFn: ({ id, is_active }) => api.clinic.updateStaff(id, { is_active }),
    onSuccess: () => {
      toast.success(t('Staff status updated'));
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Action failed')),
  });

  const updateStaff = useMutation({
    mutationFn: ({ id, values }) => api.clinic.updateStaff(id, values),
    onSuccess: () => {
      toast.success(t('Team account updated'));
      setEditingMember(null);
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Account update failed')),
  });

  const removeStaff = useMutation({
    mutationFn: api.clinic.removeStaff,
    onSuccess: () => {
      toast.success(t('Account disabled; its clinical records were kept'));
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
      qc.invalidateQueries({ queryKey: ['clinic', 'usage'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not remove account')),
  });

  const resetStaffPassword = useMutation({
    mutationFn: ({ id, password }) => api.clinic.updateStaff(id, { password }),
    onSuccess: (_, variables) => {
      toast.success(t('Password reset. The account must sign in again.'));
      setPasswordMember(null);
      passwordForm.reset();
      if (variables.id === user?.id) logout();
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Password reset failed')),
  });

  const staff = staffData?.data || [];
  const hasProPrintDesign = ['pro', 'enterprise'].includes(profileData?.data?.plan_id);
  const canManagePrintDesigns = hasProPrintDesign && Boolean(user?.is_owner);
  const canManageAssistantLabs = hasProPrintDesign && Boolean(user?.is_owner);
  const enabledFeatures = watch('enabled_features') || profileData?.data?.enabled_features || [];
  const toggleFeature = (feature, checked) => {
    const next = new Set(getValues('enabled_features') || enabledFeatures);
    if (checked) next.add(feature); else next.delete(feature);
    reset({ ...(profileData?.data || {}), enabled_features: [...next] });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Clinic Settings & Team')}</h1>
        <p className="text-sm text-slate-500">
          {t('Workspace Code')}: <code className="font-mono text-primary-600">{profileData?.data?.slug}</code>
        </p>
      </div>

      {/* Clinic Profile Form */}
      <form onSubmit={handleSubmit(d => updateProfile.mutate(d))} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Building2 size={17} className="text-primary-600" /> {t('Clinic Profile & Pricing')}
          </h2>
          <Button type="submit" size="sm" loading={updateProfile.isPending} leftIcon={<Save size={14} />}>
            {t('Save Changes')}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label={t('Clinic Name')} {...register('name')} />
          <Input label={t('Lead Doctor / Owner')} {...register('owner_name')} />
          <Input label={t('Phone')} {...register('phone')} />
          <Input label={t('Address')} {...register('address')} />
          <Input label={t('Specialty')} {...register('specialty')} />
          <Input label={t('Currency')} {...register('currency')} />
          <Input label={t('Default Consultation Fee')} type="number" {...register('default_consultation_fee')} />
          <Input label={t('Default Follow-up Fee')} type="number" {...register('default_followup_fee')} />
          <Input label={t('Default Ultrasound Fee')} type="number" {...register('default_ultrasound_fee')} />
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('Print Preferences')}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label={t('Prescription Paper Size')} options={[{ value: 'A5', label: 'A5' }, { value: 'A4', label: 'A4' }]} {...register('prescription_paper_size')} />
            <Select label={t('Medical Report Paper Size')} options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }]} {...register('report_paper_size')} />
            <Select label={t('Prescription Design')} disabled={!canManagePrintDesigns} options={[{ value: 'system', label: t('System Prescription') }, { value: 'clinic', label: t('Clinic Design') }]} {...register('prescription_print_mode')} />
          </div>
          <p className="text-xs text-slate-500">{t('Clinic Design requires an uploaded prescription design. Otherwise the system prescription is used.')}</p>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('Clinic Print Designs')}</h3>
            <p className="text-xs text-slate-500 mt-1">{t('Upload the finished page artwork created for your clinic. Each design is saved privately for this clinic.')}</p>
          </div>
          {canManagePrintDesigns ? (
            <>
              <ClinicPrintTemplateField kind="logo" title={t('Clinic Logo')} hasTemplate={Boolean(profileData?.data?.has_clinic_logo)} t={t} />
              <ClinicPrintTemplateField kind="prescription" title={t('Prescription Page Design')} hasTemplate={Boolean(profileData?.data?.has_prescription_template)} t={t} />
              <ClinicPrintTemplateField kind="report" title={t('Medical Report Page Design')} hasTemplate={Boolean(profileData?.data?.has_report_template)} t={t} />
            </>
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
              {hasProPrintDesign ? t('Only the clinic owner can manage print designs.') : t('Clinic logo and custom medical print designs are available with the Professional plan.')}
            </p>
          )}
        </div>
      </form>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Assistant Lab Results')}</h2>
            <p className="mt-1 text-xs text-slate-500">{t('Choose the tests that appear on your assistants’ visit forms. Each clinic keeps its own list.')}</p>
          </div>
          {canManageAssistantLabs && <Button size="sm" loading={saveAssistantLabs.isPending} leftIcon={<Save size={14} />} onClick={() => saveAssistantLabs.mutate(assistantLabs)}>{t('Save Lab List')}</Button>}
        </div>
        {canManageAssistantLabs ? <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {STANDARD_ASSISTANT_LAB_TESTS.map((test) => (
              <label key={test} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-sm dark:border-slate-700">
                <input type="checkbox" checked={assistantLabs.includes(test)} onChange={(event) => setAssistantLabs((current) => event.target.checked ? [...current, test] : current.filter((item) => item !== test))} className="h-4 w-4 accent-primary-600" />
                <span dir="ltr" className="text-left">{test}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Input className="max-w-md" label={t('Add a clinic-specific test')} value={customLab} maxLength={60} onChange={(event) => setCustomLab(event.target.value)} placeholder={t('Enter test name in English')} />
            <Button type="button" variant="outline" disabled={!customLab.trim() || assistantLabs.length >= 25 || assistantLabs.some((item) => item.toLocaleLowerCase() === customLab.trim().toLocaleLowerCase())} onClick={() => { setAssistantLabs((current) => [...current, customLab.trim()]); setCustomLab(''); }}>{t('Add Test')}</Button>
          </div>
          {assistantLabs.filter((test) => !STANDARD_ASSISTANT_LAB_TESTS.includes(test)).length > 0 && <div className="flex flex-wrap gap-2">
            {assistantLabs.filter((test) => !STANDARD_ASSISTANT_LAB_TESTS.includes(test)).map((test) => <span key={test} dir="ltr" className="inline-flex items-center gap-2 rounded-full bg-primary-50 px-3 py-1 text-xs text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">{test}<button type="button" aria-label={`${t('Remove')} ${test}`} onClick={() => setAssistantLabs((current) => current.filter((item) => item !== test))}>×</button></span>)}
          </div>}
          <p className="text-xs text-slate-500">{t('The Blood Group field uses fixed blood-type choices. Positive/negative results are shown in English, left to right.')}</p>
        </> : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">{hasProPrintDesign ? t('Only the clinic owner can manage assistant lab tests.') : t('Per-clinic lab settings are available with the Professional and Enterprise plans.')}</p>}
      </section>

      <form onSubmit={handleSubmit(d => updateProfile.mutate(d))} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Clinic Features')}</h2>
            <p className="text-xs text-slate-500 mt-1">{t('Disabled features disappear from menus and are blocked by the API.')}</p>
          </div>
          <Button type="submit" size="sm" loading={updateProfile.isPending} leftIcon={<Save size={14} />}>{t('Save Features')}</Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {CLINIC_FEATURES.map(feature => {
            const checked = enabledFeatures.includes(feature.id);
            const hasDependents = feature.id === 'patients' && enabledFeatures.some(id => ['appointments', 'triage', 'consultations', 'prescriptions', 'uploads'].includes(id));
            return (
              <label key={feature.id} className="flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                <input type="checkbox" checked={checked} disabled={checked && hasDependents}
                  onChange={e => toggleFeature(feature.id, e.target.checked)} className="mt-1 h-4 w-4 accent-primary-600" />
                <span><span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{t(feature.label)}</span><span className="block text-xs text-slate-500 mt-0.5">{t(feature.description)}{hasDependents ? ` · ${t('Turn off dependent features first')}` : ''}</span></span>
              </label>
            );
          })}
        </div>
      </form>

      {/* Staff Management */}
      {enabledFeatures.includes('team_management') && <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users size={17} className="text-primary-600" /> {t('Staff Accounts')} ({staff.length})
            </h2>
            <p className="text-xs text-slate-500">{t('Manage doctors, assistants, and receptionists for your clinic')}</p>
          </div>
          <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowAddStaff(true)}>{t('Add Staff')}</Button>
        </div>

        {staffLoading ? (
          <div className="text-center py-8 text-sm text-slate-400">{t('Loading staff...')}</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {staff.map(member => (
              <div key={member.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{member.full_name}</p>
                  <p className="text-xs text-slate-500 font-mono">@{member.username} {member.email ? `· ${member.email}` : ''}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant="info" size="sm">{t(member.role === 'main_doctor' ? 'Main Doctor' : member.role === 'assistant_doctor' ? 'Assistant Doctor' : 'Receptionist')}</Badge>
                  {member.is_owner ? <Badge variant="warning" size="sm">{t('Clinic Owner')}</Badge> : null}
                  <Badge variant={member.is_active ? 'success' : 'danger'} size="sm" dot>
                    {t(member.is_active ? 'Active' : 'Inactive')}
                  </Badge>
                  <button
                    onClick={() => toggleStaffStatus.mutate({ id: member.id, is_active: !member.is_active })}
                    disabled={member.is_owner || member.id === user?.id}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 disabled:opacity-30"
                    title={t(member.is_active ? 'Deactivate' : 'Activate')}
                  >
                    {member.is_active ? <UserX size={16} /> : <UserCheck size={16} />}
                  </button>
                  <button onClick={() => setEditingMember(member)} className="text-slate-400 hover:text-primary-600 p-1" title={t('Edit account')}><Pencil size={16} /></button>
                  <button onClick={() => setPasswordMember(member)} className="text-slate-400 hover:text-primary-600 p-1" title={t(member.id === user?.id ? 'Change your password' : 'Reset password')}><KeyRound size={16} /></button>
                  {!member.is_owner && <button onClick={async () => { if (await confirm(`${t('Disable access for')} ${member.full_name}? ${t('Their clinic records will remain.')}`)) removeStaff.mutate(member.id); }} className="text-slate-400 hover:text-red-600 p-1" title={t('Remove account')}><Trash2 size={16} /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>}

      {/* Add Staff Modal */}
      <Modal isOpen={showAddStaff} onClose={() => setShowAddStaff(false)} title={t('Add Clinic Team Member')} size="md">
        <form onSubmit={staffForm.handleSubmit(d => createStaff.mutate(d))} className="space-y-3">
          <Input
            label={t('Full Name')}
            required
            error={staffForm.formState.errors.full_name?.message}
            {...staffForm.register('full_name', { required: t('Required') })}
          />
          <Select label={t('Role')} required options={STAFF_ROLES.map(o => ({ ...o, label: t(o.label) }))} {...staffForm.register('role')} />
          <Input
            label="Username"
            required
            placeholder="مثال: nurse_aya"
            error={staffForm.formState.errors.username?.message}
            {...staffForm.register('username', { required: t('Username required') })}
          />
          <Input label={t('Email (Optional)')} type="email" {...staffForm.register('email')} />
          <Input
            label={t('Password')}
            type="password"
            required
            placeholder={t('At least 12 characters')}
            error={staffForm.formState.errors.password?.message}
            {...staffForm.register('password', { required: t('Password required'), minLength: { value: 12, message: t('Min 12 characters') } })}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setShowAddStaff(false)}>{t('Cancel')}</Button>
            <Button type="submit" loading={createStaff.isPending}>{t('Create Account')}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(editingMember)} onClose={() => setEditingMember(null)} title={t('Edit Team Account')} size="md">
        <form onSubmit={editForm.handleSubmit(values => updateStaff.mutate({ id: editingMember.id, values }))} className="space-y-3">
          <Input label={t('Full Name')} required {...editForm.register('full_name', { required: t('Required'), minLength: 2, maxLength: 120 })} />
          <Input label={t('Username')} required {...editForm.register('username', { required: t('Required'), minLength: 3 })} />
          <Input label={t('Email')} type="email" {...editForm.register('email')} />
          <Select label={t('Role')} required options={STAFF_ROLES.map(o => ({ ...o, label: t(o.label) }))} {...editForm.register('role')} />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setEditingMember(null)}>{t('Cancel')}</Button>
            <Button type="submit" loading={updateStaff.isPending}>{t('Save Account')}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(passwordMember)} onClose={() => { setPasswordMember(null); passwordForm.reset(); }} title={`${t('Reset Password')}${passwordMember ? ` · ${passwordMember.full_name}` : ''}`} size="sm">
        <form onSubmit={passwordForm.handleSubmit(values => resetStaffPassword.mutate({ id: passwordMember.id, password: values.password }))} className="space-y-3">
          <Input label={t('New Password')} type="password" autoComplete="new-password" required {...passwordForm.register('password', { required: t('Required'), minLength: { value: 12, message: t('Use at least 12 characters') }, maxLength: { value: 128, message: t('Maximum 128 characters') } })} />
          {passwordForm.formState.errors.password && <p className="text-xs text-red-600">{passwordForm.formState.errors.password.message}</p>}
          <p className="text-xs text-slate-500">{t('The old password cannot be viewed. Resetting it revokes all active sessions for this account.')}</p>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setPasswordMember(null)}>{t('Cancel')}</Button>
            <Button type="submit" loading={resetStaffPassword.isPending}>{t('Reset Password')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

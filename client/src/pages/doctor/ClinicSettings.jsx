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
import { CLINIC_CORE_FEATURES } from '../../utils/clinicFeatures';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { DEFAULT_ASSISTANT_LAB_TESTS, orderAssistantLabTests, STANDARD_ASSISTANT_LAB_TESTS } from '../../utils/assistantLabTests';

const STAFF_ROLES = [
  { value: 'receptionist',     label: 'Receptionist' },
  { value: 'assistant_doctor', label: 'Assistant Doctor' },
  { value: 'main_doctor',      label: 'Main Doctor' },
];

const TRIAGE_FIELD_OPTIONS = [
  ['chief_complaint', 'Chief Complaint'], ['lab_results', 'Lab Results'],
  ['vital_signs', 'Vital Signs'], ['lmp_date', 'LMP Date'],
  ['gravida', 'Pregnancies (G)'], ['para', 'Births (P)'], ['abortions', 'Abortions (A)'],
  ['ectopic_pregnancies', 'Ectopic Pregnancies (E)'],
  ['living_children_male', 'Living Male Children'], ['living_children_female', 'Living Female Children'],
  ['delivery_interval', 'Last Delivery Interval'],
  ['medical_history', 'Medical History & Notes'], ['attachments', 'Attachments'],
];
const REQUIRED_WORKFLOW_FEATURES = new Set(['patients', 'appointments', 'triage', 'consultations']);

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
  const [triageFields, setTriageFields] = useState(TRIAGE_FIELD_OPTIONS.map(([key]) => key));
  const [triageAllowedUsers, setTriageAllowedUsers] = useState(null);
  const [patientDeleteUsers, setPatientDeleteUsers] = useState([]);
  const [legacyReceptionCanPerformInitialExam, setLegacyReceptionCanPerformInitialExam] = useState(false);

  const { data: profileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const { data: staffData, isLoading: staffLoading } = useQuery({
    queryKey: ['clinic', 'staff'],
    queryFn: api.clinic.getStaff,
    enabled: Boolean(profileData?.data?.enabled_features?.includes('team_management')),
  });

  const { register, handleSubmit, reset, watch, setValue } = useForm();
  const staffForm = useForm({ defaultValues: { role: 'receptionist' } });
  const editForm = useForm();
  const passwordForm = useForm();

  useEffect(() => {
    if (profileData?.data) {
      reset(profileData.data);
      setAssistantLabs(orderAssistantLabTests(profileData.data.assistant_lab_tests || DEFAULT_ASSISTANT_LAB_TESTS));
      setTriageFields(profileData.data.triage_settings?.visible_fields || TRIAGE_FIELD_OPTIONS.map(([key]) => key));
      setTriageAllowedUsers(profileData.data.triage_settings?.allowed_user_ids ?? null);
      setPatientDeleteUsers(profileData.data.patient_delete_user_ids || []);
      setLegacyReceptionCanPerformInitialExam(profileData.data.triage_settings?.reception_can_perform === true);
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

  const saveTriageSettings = useMutation({
    mutationFn: api.clinic.updateTriageSettings,
    onSuccess: () => {
      toast.success(t('Initial examination settings saved'));
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save initial examination settings')),
  });

  const savePatientDeleteAccess = useMutation({
    mutationFn: api.clinic.updatePatientDeleteAccess,
    onSuccess: () => {
      toast.success(t('Patient deletion access saved'));
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save patient deletion access')),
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
  const assistantStaff = staff.filter(member => member.role === 'assistant_doctor' && member.is_active);
  const initialExamStaff = staff.filter(member => ['assistant_doctor', 'receptionist'].includes(member.role) && member.is_active);
  const hasProPrintDesign = profileData?.data?.plan_features?.includes('clinic_printing');
  const canManagePrintDesigns = hasProPrintDesign && Boolean(user?.is_owner);
  const hasAssistantLabPlan = profileData?.data?.plan_features?.includes('assistant_lab_customization');
  const canManageAssistantLabs = hasAssistantLabPlan && Boolean(user?.is_owner);
  const configuredFeatures = watch('enabled_features') || profileData?.data?.enabled_features || [];
  const planFeatures = profileData?.data?.plan_features || [];
  const enabledFeatures = [...new Set([...configuredFeatures, ...[...REQUIRED_WORKFLOW_FEATURES].filter(feature => planFeatures.includes(feature))])];
  const planFeaturesLoaded = Array.isArray(profileData?.data?.plan_features);
  const higherPlanFeatures = profileData?.data?.higher_plan_features || [];
  const toggleFeature = (feature, checked) => {
    const next = new Set(enabledFeatures);
    if (checked) next.add(feature); else next.delete(feature);
    setValue('enabled_features', [...next], { shouldDirty: true });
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
          {canManageAssistantLabs && <Button size="sm" loading={saveAssistantLabs.isPending} leftIcon={<Save size={14} />} onClick={() => saveAssistantLabs.mutate(orderAssistantLabTests(assistantLabs))}>{t('Save Lab List')}</Button>}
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
        </> : <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">{hasAssistantLabPlan ? t('Only the clinic owner can manage assistant lab tests.') : t('Per-clinic lab settings are available with the Professional and Enterprise plans.')}</p>}
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Initial Examination Form & Access')}</h2>
            <p className="mt-1 text-xs text-slate-500">{t('Choose which sections appear in the initial examination and who may complete it.')}</p>
          </div>
          {user?.is_owner && <Button size="sm" loading={saveTriageSettings.isPending} leftIcon={<Save size={14} />} onClick={() => {
            const selectedIds = triageAllowedUsers === null
              ? [...assistantStaff.map(member => member.id), ...(legacyReceptionCanPerformInitialExam ? initialExamStaff.filter(member => member.role === 'receptionist').map(member => member.id) : [])]
              : [...new Set([...triageAllowedUsers, ...(legacyReceptionCanPerformInitialExam ? initialExamStaff.filter(member => member.role === 'receptionist').map(member => member.id) : [])])];
            const receptionistSelected = initialExamStaff.some(member => member.role === 'receptionist' && selectedIds.includes(member.id));
            saveTriageSettings.mutate({
              visible_fields: triageFields,
              allowed_user_ids: selectedIds,
              reception_can_perform: receptionistSelected,
            });
          }}>{t('Save Initial Examination Settings')}</Button>}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">{t('Sections shown in the initial examination')}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {TRIAGE_FIELD_OPTIONS.map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-sm dark:border-slate-700">
                <input type="checkbox" checked={triageFields.includes(key)} disabled={!user?.is_owner} onChange={event => setTriageFields(current => event.target.checked ? [...current, key] : current.filter(field => field !== key))} className="h-4 w-4 accent-primary-600" />
                <span>{t(label)}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium text-slate-800 dark:text-slate-200">{t('Accounts allowed to perform the initial examination')}</h3>
          <p className="mb-2 text-xs text-slate-500">{t('Choose assistant doctors and reception accounts. The main doctor can always perform the initial examination.')}</p>
          {initialExamStaff.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {initialExamStaff.map(member => {
              const selected = triageAllowedUsers === null
                ? member.role === 'assistant_doctor' || legacyReceptionCanPerformInitialExam
                : triageAllowedUsers.includes(member.id) || (member.role === 'receptionist' && legacyReceptionCanPerformInitialExam);
              return <label key={member.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-sm dark:border-slate-700">
                <input type="checkbox" checked={selected} disabled={!user?.is_owner} onChange={event => {
                  const current = new Set(triageAllowedUsers === null
                    ? [...assistantStaff.map(account => account.id), ...(legacyReceptionCanPerformInitialExam ? initialExamStaff.filter(account => account.role === 'receptionist').map(account => account.id) : [])]
                    : [...triageAllowedUsers, ...(legacyReceptionCanPerformInitialExam ? initialExamStaff.filter(account => account.role === 'receptionist').map(account => account.id) : [])]);
                  if (event.target.checked) current.add(member.id); else current.delete(member.id);
                  setTriageAllowedUsers([...current]);
                  setLegacyReceptionCanPerformInitialExam(false);
                }} className="h-4 w-4 accent-primary-600" />
                <span>{member.full_name} <span className="text-xs text-slate-500">({t(member.role === 'receptionist' ? 'Receptionist' : 'Assistant Doctor')} · @{member.username})</span></span>
              </label>;
            })}
          </div> : <p className="rounded-lg border border-slate-200 p-3 text-sm text-slate-500 dark:border-slate-700">{t('No active assistant or reception accounts are available. The main doctor can still perform the initial examination.')}</p>}
        </div>
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium text-slate-800 dark:text-slate-200">{t('Accounts allowed to permanently delete patient files')}</h3>
              <p className="mt-1 text-xs text-slate-500">{t('The main doctor can always delete. Select which active assistant or reception accounts may also permanently delete a patient file.')}</p>
            </div>
            {user?.is_owner && <Button size="sm" loading={savePatientDeleteAccess.isPending} leftIcon={<Save size={14} />} onClick={() => savePatientDeleteAccess.mutate(patientDeleteUsers)}>{t('Save deletion permissions')}</Button>}
          </div>
          {initialExamStaff.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {initialExamStaff.map(member => <label key={member.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-sm dark:border-slate-700">
              <input type="checkbox" checked={patientDeleteUsers.includes(member.id)} disabled={!user?.is_owner} onChange={event => setPatientDeleteUsers(current => event.target.checked ? [...new Set([...current, member.id])] : current.filter(id => id !== member.id))} className="h-4 w-4 accent-primary-600" />
              <span>{member.full_name} <span className="text-xs text-slate-500">({t(member.role === 'receptionist' ? 'Receptionist' : 'Assistant Doctor')} · @{member.username})</span></span>
            </label>)}
          </div> : <p className="rounded-lg border border-slate-200 p-3 text-sm text-slate-500 dark:border-slate-700">{t('No active assistant or reception accounts are available. The main doctor can always delete patient files.')}</p>}
        </div>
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
          {CLINIC_CORE_FEATURES.map(feature => {
            const includedInPlan = planFeaturesLoaded && planFeatures.includes(feature.id);
            const includedInHigherPlan = higherPlanFeatures.includes(feature.id);
            const requiredForWorkflow = REQUIRED_WORKFLOW_FEATURES.has(feature.id);
            const checked = includedInPlan && (requiredForWorkflow || enabledFeatures.includes(feature.id));
            const hasDependents = feature.id === 'patients' && enabledFeatures.some(id => ['appointments', 'triage', 'consultations', 'prescriptions', 'uploads'].includes(id));
            return (
              <label key={feature.id} className={`flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-700 p-3 ${includedInPlan ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}>
                <input type="checkbox" checked={checked} disabled={!includedInPlan || requiredForWorkflow || (checked && hasDependents)}
                  onChange={e => toggleFeature(feature.id, e.target.checked)} className="mt-1 h-4 w-4 accent-primary-600" />
                <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-slate-800 dark:text-slate-100">{t(feature.label)}</span>{requiredForWorkflow && includedInPlan && <Badge variant="info" size="sm">{t('Required for the visit workflow')}</Badge>}{planFeaturesLoaded && !includedInPlan && <Badge variant="warning" size="sm">{t(includedInHigherPlan ? 'Available in higher plans' : 'Not included in your current plan')}</Badge>}</span><span className="block text-xs text-slate-500 mt-0.5">{t(feature.description)}{hasDependents ? ` · ${t('Turn off dependent features first')}` : ''}</span></span>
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
            <Button type="button" variant="secondary" onClick={() => { setPasswordMember(null); passwordForm.reset(); }}>{t('Cancel')}</Button>
            <Button type="submit" loading={resetStaffPassword.isPending}>{t('Reset Password')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

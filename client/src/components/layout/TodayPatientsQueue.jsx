import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Pencil, ListChecks, Stethoscope, Search, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { useLanguage } from '../../utils/LanguageContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Modal } from '../ui/Modal';
import { Badge } from '../ui/Badge';
import { useAuthStore } from '../../store/authStore';
import { formatClinicTime } from '../../utils/clinicTime';

const STATUS_LABELS = {
  booked: 'Booked', checked_in: 'Checked In', in_triage: 'Initial Examination',
  ready_for_doctor: 'Ready for Doctor', in_consultation: 'In Consultation', completed: 'Completed',
};
const VISIT_LABELS = {
  new_consultation: 'New Consultation', follow_up: 'Follow-up', pregnancy_check: 'Pregnancy Check',
  ultrasound_only: 'Ultrasound Only', other: 'Other',
};
export default function TodayPatientsQueue({ onOpenVisit, openableStatuses = [], openVisitLabel = 'Open Visit', openVisitVariant = 'ghost', openVisitSize = 'xs', editPatientLabel = 'Edit Patient', onOpenTriage, triageableStatuses = [], triageButtonLabel = 'Perform Initial Examination', triageButtonVariant = 'warning', searchable = false }) {
  const qc = useQueryClient();
  const { t, language } = useLanguage();
  const { clinic } = useAuthStore();
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const { register, handleSubmit, reset, formState: { errors } } = useForm();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['queue', 'today-patients'],
    queryFn: api.visits.getTodayQueue,
    refetchInterval: 10_000,
    refetchOnWindowFocus: 'always',
  });

  const updatePatient = useMutation({
    mutationFn: ({ id, payload }) => api.patients.update(id, payload),
    onSuccess: () => {
      toast.success(t('Patient updated'));
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['queue'] });
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not update patient')),
  });

  const openEdit = (patient) => {
    setEditing(patient);
    reset({
      full_name: patient.full_name || '',
      phone: patient.phone || '',
      secondary_phone: patient.secondary_phone || '',
      address: patient.address || '',
    });
  };

  const patients = data?.data || [];
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredPatients = normalizedSearch ? patients.filter((patient) => [
    patient.full_name, patient.patient_code, patient.phone, patient.secondary_phone,
    patient.address, patient.visit_type,
  ].some((value) => String(value || '').toLocaleLowerCase().includes(normalizedSearch))) : patients;

  return (
    <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ListChecks size={17} className="text-primary-600 shrink-0" />
          <div>
            <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">{t("Today's Patients & Waiting List")}</h2>
            <p className="text-xs text-slate-500">{t('Appointments and patient details for today')}</p>
          </div>
        </div>
        <Button variant="outline" size="xs" onClick={() => refetch()}>{t('Refresh')}</Button>
      </div>

      {searchable && patients.length > 0 && <div className="px-4 pt-3">
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} type="search" placeholder={t('Search today by patient name, phone, or code')} aria-label={t('Search today by patient name, phone, or code')} className="w-full rounded-lg border border-slate-300 bg-white py-2 ps-9 pe-3 text-sm text-slate-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" />
        </label>
      </div>}

      {isLoading ? (
        <p className="p-6 text-center text-sm text-slate-400">{t('Loading...')}</p>
      ) : isError ? (
        <div className="p-6 text-center text-sm text-red-500">{t('Could not load today\'s list')} <Button size="xs" variant="outline" onClick={() => refetch()}>{t('Try Again')}</Button></div>
      ) : patients.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-400">{t('No patients scheduled for today')}</p>
      ) : filteredPatients.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-400">{t('No patients match your search')}</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filteredPatients.map(patient => {
            const status = patient.visit_status || patient.appointment_status;
            const triageLocked = patient.triage_locked === true;
            const triageLockLabel = patient.triage_lock_owned_by_current_user
              ? 'Initial examination open in another tab'
              : 'Initial examination currently being edited';
            const triageLockHint = patient.triage_lock_owned_by_current_user
              ? 'Your initial examination is open in another tab. Return to that tab or close it to release the lock.'
              : 'Initial examination is being edited by another team member. You can open it after they finish.';
            const visitId = patient.visit_id ?? patient.id;
            // Older appointments can be missing their linked visit row. In that
            // case, use the appointment state so the doctor can open it and the
            // open handler can repair the missing link before navigating.
            const canOpen = visitId
              ? openableStatuses.includes(patient.visit_status)
              : Boolean(patient.appointment_id && openableStatuses.includes(patient.appointment_status));
            return (
              <div key={patient.appointment_id} className="px-4 py-3 flex items-center gap-3 flex-wrap sm:flex-nowrap">
                <div className="w-12 shrink-0 text-center font-mono text-xs text-slate-500">{patient.appointment_time || '—'}</div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{patient.full_name}</p>
                  <p className="text-xs text-slate-500 truncate">{t('Age')}: {patient.age ?? '—'} · {patient.phone || '—'} · {t(VISIT_LABELS[patient.visit_type] || 'Appointment')}</p>
                  {patient.checked_in_at && <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500" dir="auto">
                    <Clock size={12} />{t('Arrival')}: <time dateTime={patient.checked_in_at} dir="ltr">{formatClinicTime(patient.checked_in_at, clinic?.timezone, language)}</time>
                  </p>}
                  {patient.address && <p className="text-xs text-slate-400 truncate">{t('Address')}: {patient.address}</p>}
                </div>
                <Badge variant={['ready_for_doctor', 'in_consultation'].includes(status) ? 'success' : status === 'in_triage' ? 'warning' : 'info'} size="sm" dot>
                  {t(STATUS_LABELS[status] || status)}
                </Badge>
                {triageLocked && triageableStatuses.includes(status) && (
                  <span role="status" className="text-xs font-medium text-amber-700 dark:text-amber-300" title={t(triageLockHint)}>{t(triageLockLabel)}{!patient.triage_lock_owned_by_current_user && patient.triage_lock_owner ? ` · ${patient.triage_lock_owner}` : ''}</span>
                )}
                <div className="flex items-center gap-1 ml-auto">
                  <Button type="button" size="xs" variant="outline" leftIcon={<Pencil size={12} />} onClick={() => openEdit(patient)}>
                    {t(editPatientLabel)}
                  </Button>
                  {canOpen && onOpenVisit && !triageLocked && (
                    <Button type="button" size={openVisitSize} variant={openVisitVariant} leftIcon={<Stethoscope size={14} />} onClick={() => onOpenVisit({ ...patient, visit_id: visitId })}>
                      {t(openVisitLabel)}
                    </Button>
                  )}
                  {onOpenTriage && triageableStatuses.includes(status) && (
                    <Button type="button" size="xs" variant={triageLocked ? 'secondary' : triageButtonVariant} disabled={triageLocked} title={triageLocked ? t(triageLockHint) : undefined} onClick={() => onOpenTriage(patient)}>
                      {t(triageLocked ? triageLockLabel : status === 'in_consultation' ? 'Update Initial Examination' : triageButtonLabel)}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} title={t('Edit Patient Details')} size="md">
        {editing && <form onSubmit={handleSubmit(values => updatePatient.mutate({ id: editing.patient_id, payload: values }))} className="space-y-3">
          <Input label={t('Full Name')} required error={errors.full_name?.message} {...register('full_name', { required: t('Name is required'), minLength: { value: 2, message: t('Name must contain at least 2 characters') } })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label={t('Phone (optional)')} error={errors.phone?.message} {...register('phone')} />
            <Input label={t('Secondary Phone')} {...register('secondary_phone')} />
            <div className="sm:col-span-2"><Input label={t('Address')} {...register('address')} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>{t('Cancel')}</Button>
            <Button type="submit" loading={updatePatient.isPending}>{t('Save Changes')}</Button>
          </div>
        </form>}
      </Modal>
    </section>
  );
}

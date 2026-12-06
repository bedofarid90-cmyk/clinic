import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Edit2, ListChecks, Stethoscope } from 'lucide-react';
import { api } from '../../api/index';
import { useLanguage } from '../../utils/LanguageContext';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Modal } from '../ui/Modal';
import { Badge } from '../ui/Badge';

const STATUS_LABELS = {
  booked: 'Booked', checked_in: 'Checked In', in_triage: 'In Triage',
  ready_for_doctor: 'Ready for Doctor', in_consultation: 'In Consultation', completed: 'Completed',
};
const VISIT_LABELS = {
  new_consultation: 'New Consultation', follow_up: 'Follow-up', pregnancy_check: 'Pregnancy Check',
  ultrasound_only: 'Ultrasound Only', other: 'Other',
};
const BLOOD_TYPES = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function TodayPatientsQueue({ onOpenVisit, openableStatuses = [], openVisitLabel = 'Open Visit', onOpenTriage, triageableStatuses = [] }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const [editing, setEditing] = useState(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['queue', 'today-patients'],
    queryFn: api.visits.getTodayQueue,
    refetchInterval: 20_000,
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
      age: patient.age ?? '',
      date_of_birth: patient.date_of_birth || '',
      blood_type: patient.blood_type || '',
      address: patient.address || '',
    });
  };

  const patients = data?.data || [];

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

      {isLoading ? (
        <p className="p-6 text-center text-sm text-slate-400">{t('Loading...')}</p>
      ) : isError ? (
        <div className="p-6 text-center text-sm text-red-500">{t('Could not load today\'s list')} <Button size="xs" variant="outline" onClick={() => refetch()}>{t('Try Again')}</Button></div>
      ) : patients.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-400">{t('No patients scheduled for today')}</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {patients.map(patient => {
            const status = patient.visit_status || patient.appointment_status;
            const canOpen = Boolean(patient.visit_id) && openableStatuses.includes(status);
            return (
              <div key={patient.appointment_id} className="px-4 py-3 flex items-center gap-3 flex-wrap sm:flex-nowrap">
                <div className="w-12 shrink-0 text-center font-mono text-xs text-slate-500">{patient.appointment_time || '—'}</div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{patient.full_name}</p>
                  <p className="text-xs text-slate-500 truncate">{patient.patient_code} · {t('Age')}: {patient.age ?? '—'} · {t('Blood Type')}: {patient.blood_type || '—'} · {patient.phone || '—'} · {t(VISIT_LABELS[patient.visit_type] || 'Appointment')}</p>
                  {patient.address && <p className="text-xs text-slate-400 truncate">{t('Address')}: {patient.address}</p>}
                </div>
                <Badge variant={['ready_for_doctor', 'in_consultation'].includes(status) ? 'success' : status === 'in_triage' ? 'warning' : 'info'} size="sm" dot>
                  {t(STATUS_LABELS[status] || status)}
                </Badge>
                <div className="flex items-center gap-1 ml-auto">
                  <Button type="button" size="xs" variant="outline" leftIcon={<Edit2 size={12} />} onClick={() => openEdit(patient)}>
                    {t('Edit Patient')}
                  </Button>
                  {canOpen && onOpenVisit && (
                    <Button type="button" size="xs" variant="ghost" leftIcon={<Stethoscope size={12} />} onClick={() => onOpenVisit(patient)}>
                      {t(openVisitLabel)}
                    </Button>
                  )}
                  {patient.visit_id && onOpenTriage && triageableStatuses.includes(status) && (
                    <Button type="button" size="xs" variant="warning" onClick={() => onOpenTriage(patient)}>
                      {t('Perform Triage')}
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
            <Input label={t('Phone')} required error={errors.phone?.message} {...register('phone', { required: t('Phone is required') })} />
            <Input label={t('Secondary Phone')} {...register('secondary_phone')} />
            <Input label={t('Age')} type="number" min="0" max="120" {...register('age')} />
            <Input label={t('Date of Birth')} type="date" {...register('date_of_birth')} />
            <Select label={t('Blood Type')} options={BLOOD_TYPES.map(value => ({ value, label: value || t('Unknown') }))} {...register('blood_type')} />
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

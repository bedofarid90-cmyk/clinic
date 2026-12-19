/**
 * @file pages/reception/Appointments.jsx
 * @description Appointment booking, check-in, and cancellation for reception staff.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Plus, Calendar, Search, XCircle, DollarSign, RotateCcw, Stethoscope, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { getStatusColor, getStatusLabel, getVisitTypeLabel } from '../../utils/formatters';
import { clinicDate, formatClinicTime } from '../../utils/clinicTime';
import dayjs from 'dayjs';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { useReceptionInitialExam } from '../../components/layout/ReceptionInitialExamProvider';
import { useDebounce } from '../../hooks/useDebounce';

const VISIT_TYPES = [
  { value: 'new_consultation', label: 'New Consultation' },
  { value: 'follow_up',        label: 'Follow-up' },
  { value: 'pregnancy_check',  label: 'Pregnancy Check' },
  { value: 'ultrasound_only',  label: 'Ultrasound Only' },
];

export default function ReceptionAppointments() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const confirm = useConfirm();
  const openInitialExam = useReceptionInitialExam();
  const { clinic, user } = useAuthStore();
  const { data: clinicProfile } = useQuery({ queryKey: ['clinic', 'profile'], queryFn: api.clinic.getProfile });
  const initialExamSettings = clinicProfile?.data?.triage_settings;
  const canReceptionPerformInitialExam = (Array.isArray(initialExamSettings?.allowed_user_ids)
    && initialExamSettings.allowed_user_ids.includes(Number(user?.id)))
    || initialExamSettings?.reception_can_perform === true;
  const [date, setDate] = useState(clinicDate(clinic?.timezone));
  const [showBook, setShowBook] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [creatingNewPatient, setCreatingNewPatient] = useState(false);
  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientPhone, setNewPatientPhone] = useState('');
  const [paymentAppointment, setPaymentAppointment] = useState(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [refundAppointment, setRefundAppointment] = useState(null);
  const [refundPaymentId, setRefundPaymentId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const { data: apptData, isLoading } = useQuery({
    queryKey: ['appointments', { date }],
    queryFn: () => api.appointments.getAll({ date }),
    refetchInterval: 30_000,
  });

  const debouncedPatientSearch = useDebounce(patientSearch, 300);
  const { data: patientResults } = useQuery({
    queryKey: ['patients', { search: debouncedPatientSearch }],
    queryFn: () => api.patients.getAll({ search: debouncedPatientSearch, limit: 8 }),
    enabled: debouncedPatientSearch.trim().length > 1,
  });

  const { data: refundableData, isLoading: loadingRefundable } = useQuery({
    queryKey: ['financial', 'refundable', refundAppointment?.patient_id],
    queryFn: () => api.financial.getRefundablePayments(refundAppointment.patient_id),
    enabled: Boolean(refundAppointment?.patient_id),
  });
  const refundablePayments = (refundableData?.data || []).filter(p => Number(p.appointment_id) === Number(refundAppointment?.id));

  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm({
    defaultValues: {
      visit_type: 'new_consultation',
      appointment_date: date,
      appointment_time: '',
      service_fee: clinic?.default_consultation_fee ?? 350,
      notes: '',
    },
  });

  const visitType = watch('visit_type');
  const closeBookingModal = () => {
    setShowBook(false);
    setSelectedPatient(null);
    setCreatingNewPatient(false);
    setNewPatientName('');
    setNewPatientPhone('');
    setPatientSearch('');
    reset({ visit_type: 'new_consultation', appointment_date: date, appointment_time: '', service_fee: clinic?.default_consultation_fee ?? 350, notes: '' });
  };

  const startNewPatientRegistration = () => {
    setNewPatientName(patientSearch.trim());
    setNewPatientPhone('');
    setSelectedPatient(null);
    setCreatingNewPatient(true);
  };

  const submitBooking = (values) => {
    if (creatingNewPatient && newPatientName.trim().length < 2) {
      toast.error(t('Patient name must be at least 2 characters.'));
      return;
    }
    bookAppt.mutate(values);
  };

  const showBookingValidationError = (invalidFields) => {
    const firstError = Object.values(invalidFields).find(Boolean);
    toast.error(typeof firstError?.message === 'string'
      ? t(firstError.message)
      : t('Please check the required appointment fields.'));
  };

  useEffect(() => {
    const feeMap = {
      new_consultation: clinic?.default_consultation_fee ?? 350,
      follow_up:        clinic?.default_followup_fee ?? 150,
      pregnancy_check:  clinic?.default_consultation_fee ?? 350,
      ultrasound_only:  clinic?.default_ultrasound_fee ?? 250,
    };
    if (visitType && feeMap[visitType] !== undefined) {
      setValue('service_fee', feeMap[visitType]);
    }
  }, [visitType, clinic, setValue]);

  const bookAppt = useMutation({
    mutationFn: (d) => {
      const payload = {
        ...d,
        appointment_time: typeof d.appointment_time === 'string' && d.appointment_time.trim()
          ? d.appointment_time.trim()
          : null,
      };
      if (creatingNewPatient) {
        payload.new_patient = { full_name: newPatientName.trim(), phone: newPatientPhone.trim() };
      } else {
        payload.patient_id = selectedPatient?.id;
      }
      return api.appointments.create(payload);
    },
    onSuccess: (response) => {
      toast.success(response?.data?.patient_created ? t('Patient and appointment booked') : t('Appointment booked!'));
      qc.invalidateQueries({ queryKey: ['appointments'] });
      if (response?.data?.patient_created) qc.invalidateQueries({ queryKey: ['patients'] });
      closeBookingModal();
    },
    onError: (err) => toast.error(err?.response?.data?.code === 'PLAN_LIMIT_REACHED'
      ? t('Patient limit reached for your current plan. Upgrade your plan to add more patients.')
      : err?.response?.data?.message || err.message || t('Booking failed')),
  });

  const checkIn = useMutation({
    mutationFn: (id) => api.appointments.updateStatus(id, 'checked_in'),
    onSuccess: () => {
      toast.success(t('Patient checked in!'));
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || t('Check-in failed')),
  });

  const cancelAppt = useMutation({
    mutationFn: (id) => api.appointments.cancel(id),
    onSuccess: () => {
      toast.success(t('Appointment cancelled'));
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || t('Cancellation failed')),
  });

  const recordAppointmentPayment = useMutation({
    mutationFn: () => api.financial.record({
      patient_id: paymentAppointment.patient_id,
      appointment_id: paymentAppointment.id,
      service_type: paymentAppointment.visit_type,
      amount: Number(paymentAmount),
      payment_method: paymentMethod,
    }),
    onSuccess: () => {
      toast.success(t('Payment recorded!'));
      setPaymentAppointment(null);
      setPaymentAmount('');
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['financial'] });
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to record payment')),
  });

  const refundAppointmentPayment = useMutation({
    mutationFn: () => api.financial.record({
      patient_id: refundAppointment.patient_id,
      appointment_id: refundAppointment.id,
      is_refund: true,
      refund_of_id: Number(refundPaymentId),
      refund_amount: Number(refundAmount),
      refund_reason: refundReason.trim(),
    }),
    onSuccess: () => {
      toast.success(t('Refund recorded!'));
      setRefundAppointment(null);
      setRefundPaymentId('');
      setRefundAmount('');
      setRefundReason('');
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['financial'] });
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
    onError: err => toast.error(err?.response?.data?.message || t('Failed to record refund')),
  });

  const appointments = apptData?.data || [];
  const searchedPatients = patientResults?.data?.patients || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Appointments')}</h1>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => { reset({ visit_type: 'new_consultation', appointment_date: date, appointment_time: '', service_fee: clinic?.default_consultation_fee ?? 350, notes: '' }); setShowBook(true); }}>{t('Book Appointment')}</Button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-48" />
        <Button variant="outline" size="sm" onClick={() => setDate(clinicDate(clinic?.timezone))}>{t('Today')}</Button>
        <span className="text-sm text-slate-500">{appointments.length} {t('Appointments')}</span>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        {isLoading ? (
          <div className="text-center py-12 text-sm text-slate-400">Loading...</div>
        ) : appointments.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-slate-400">
            <Calendar size={36} className="mb-2 opacity-30" />
            <p className="text-sm">No appointments for {dayjs(date).format('DD MMM YYYY')}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
              <tr>
                {['Time', 'Patient', 'Type', 'Fee', 'Payment', 'Status', 'Action'].map(h => (
                  <th key={h} className="px-4 py-3 text-left">{t(h)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {appointments.map(a => (
                <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{a.appointment_time || '—'}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{a.patient_name}</td>
                  <td className="px-4 py-3">
                    <Badge variant="default" size="sm">{t(getVisitTypeLabel(a.visit_type))}</Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{clinic?.currency || 'EGP'} {a.service_fee || 0}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Badge variant={a.payment_status === 'paid' ? 'success' : a.payment_status === 'partial' ? 'warning' : 'danger'} size="sm" dot>
                        {t(a.payment_status || 'unpaid')}
                      </Badge>
                      {Number(a.remaining_balance) > 0 && (
                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={<DollarSign size={12} />}
                          onClick={() => {
                            setPaymentAppointment(a);
                            setPaymentAmount(String(a.remaining_balance));
                            setPaymentMethod('cash');
                          }}
                        >
                          {t(a.paid_amount > 0 ? 'Collect Remainder' : 'Record Payment')}
                        </Button>
                      )}
                      {Number(a.paid_amount) > 0 && (
                        <Button size="xs" variant="danger" leftIcon={<RotateCcw size={12} />} onClick={() => {
                          setRefundAppointment(a);
                          setRefundPaymentId('');
                          setRefundAmount('');
                          setRefundReason('');
                        }}>
                          {t('Refund')}
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Badge className={getStatusColor(a.status)} size="sm" dot>{t(getStatusLabel(a.status))}</Badge>
                      {a.checked_in_at && <span className="inline-flex items-center gap-1 text-xs text-slate-500" dir="auto">
                        <Clock size={12} />{t('Arrival')}: <time dateTime={a.checked_in_at} dir="ltr">{formatClinicTime(a.checked_in_at, clinic?.timezone, language)}</time>
                      </span>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {canReceptionPerformInitialExam && ['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation'].includes(a.status) && (
                        <Button size="xs" variant="outline" disabled={a.triage_locked} title={a.triage_locked ? t('Initial examination is being edited by another team member. You can open it after they finish.') : undefined} leftIcon={<Stethoscope size={12} />} onClick={() => openInitialExam(a)}>
                          {t(a.triage_locked ? a.triage_lock_owned_by_current_user ? 'Initial examination open in another tab' : 'Initial examination currently being edited' : a.status === 'in_consultation' ? 'Update Initial Examination' : 'Perform Initial Examination')}
                        </Button>
                      )}
                      {a.status === 'booked' && (
                        <Button size="xs" variant="success" loading={checkIn.isPending} onClick={() => checkIn.mutate(a.id)}>
                          Check In
                        </Button>
                      )}
                      {['booked', 'checked_in', 'in_triage', 'ready_for_doctor'].includes(a.status) && (
                        <button
                          disabled={cancelAppt.isPending}
                          onClick={async () => { if (await confirm(t('Cancel this appointment?'))) cancelAppt.mutate(a.id); }}
                          className="text-slate-400 hover:text-red-500 p-1"
                          title={t('Cancel appointment')}
                        >
                          <XCircle size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        isOpen={showBook}
        onClose={closeBookingModal}
        title={t('Book New Appointment')}
        size="md"
      >
        <div className="space-y-4">
          {!selectedPatient && !creatingNewPatient ? (
            <div>
              <Input
                label={t('Search Patient')}
                placeholder={t('Patient name, phone, or code...')}
                leftAddon={<Search size={14} />}
                value={patientSearch}
                onChange={e => setPatientSearch(e.target.value)}
              />
              {searchedPatients.length > 0 && (
                <div className="mt-1 border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                  {searchedPatients.map(p => (
                    <div
                      key={p.id}
                      className="px-3 py-2 cursor-pointer hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
                      onClick={() => { setSelectedPatient(p); setPatientSearch(''); }}
                    >
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{p.full_name}</p>
                      <p className="text-xs text-slate-500">{p.phone}</p>
                    </div>
                  ))}
                </div>
              )}
              {patientSearch.trim().length >= 2 && <div className="mt-3 rounded-lg border border-dashed border-primary-300 p-3 dark:border-primary-800">
                {searchedPatients.some(patient => patient.full_name.trim().toLocaleLowerCase() === patientSearch.trim().toLocaleLowerCase()) && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">{t('A patient with this exact name already exists. Select her if this is the same patient, or create a separate file if she is a different patient.')}</p>}
                <Button type="button" size="sm" variant="outline" onClick={startNewPatientRegistration}>
                  {t('Create a new patient file')}: {patientSearch.trim()}
                </Button>
              </div>}
            </div>
          ) : selectedPatient ? (
            <div className="flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 rounded-lg px-3 py-2">
              <div>
                <p className="text-sm font-semibold text-primary-800 dark:text-primary-200">{selectedPatient.full_name}</p>
                <p className="text-xs text-primary-600 dark:text-primary-400">{selectedPatient.phone}</p>
              </div>
              <button type="button" onClick={() => setSelectedPatient(null)} className="text-xs text-primary-600 hover:text-primary-800">
                {t('Change')}
              </button>
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-primary-200 bg-primary-50/60 p-3 dark:border-primary-900 dark:bg-primary-950/20">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-primary-800 dark:text-primary-200">{t('New patient')}</p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{t('A patient file and unique patient code will be created automatically when you book the appointment.')}</p>
                </div>
                <button type="button" onClick={() => { setCreatingNewPatient(false); setPatientSearch(newPatientName); }} className="text-xs text-primary-700 hover:underline dark:text-primary-300">{t('Search existing patient')}</button>
              </div>
              <Input label={t('Full Name')} required minLength={2} maxLength={200} value={newPatientName} onChange={event => setNewPatientName(event.target.value)} />
              <Input label={t('Phone (optional)')} placeholder="01xxxxxxxxx" maxLength={50} value={newPatientPhone} onChange={event => setNewPatientPhone(event.target.value)} />
            </div>
          )}

          {(selectedPatient || creatingNewPatient) && (
            <form onSubmit={handleSubmit(submitBooking, showBookingValidationError)} className="space-y-3">
              <Select
                label={t('Visit Type')}
                required
                options={VISIT_TYPES.map(option => ({ ...option, label: t(option.label) }))}
                error={errors.visit_type?.message}
                {...register('visit_type', { required: t('Visit type required') })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label={t('Date')}
                  type="date"
                  required
                  error={errors.appointment_date?.message}
                  {...register('appointment_date', { required: t('Appointment date is required.') })}
                />
                <div>
                  <Input label={t('Time')} type="time" {...register('appointment_time')} />
                  <p className="mt-1 text-xs text-slate-500">{t('Leave blank if the appointment has no set time.')}</p>
                </div>
              </div>
              <Input
                label={`${t('Service Fee')} (${clinic?.currency || 'EGP'})`}
                type="number"
                min="0"
                step="10"
                placeholder="e.g. 350"
                {...register('service_fee', { valueAsNumber: true })}
              />
              <Input label={t('Notes')} placeholder={t('Optional notes...')} {...register('notes')} />
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                <Button type="button" variant="secondary" onClick={closeBookingModal}>
                  {t('Cancel')}
                </Button>
                <Button type="submit" loading={bookAppt.isPending}>{t('Book Appointment')}</Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      <Modal isOpen={Boolean(refundAppointment)} onClose={() => setRefundAppointment(null)} title={t('Refund Appointment Payment')} size="sm">
        {refundAppointment && (
          <form onSubmit={e => { e.preventDefault(); refundAppointmentPayment.mutate(); }} className="space-y-4">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-sm">
              <p className="font-semibold">{refundAppointment.patient_name}</p>
              <p className="text-xs text-slate-500">{t('Appointment')}: {refundAppointment.appointment_time || refundAppointment.appointment_date}</p>
            </div>
            {loadingRefundable ? <p className="text-sm text-slate-500">{t('Loading refundable payments...')}</p> : refundablePayments.length === 0 ? (
              <p className="text-sm text-amber-600">{t('No refundable payments for this appointment.')}</p>
            ) : (
              <>
                <Select label={t('Original Payment')} required value={refundPaymentId} onChange={e => {
                  const selected = refundablePayments.find(p => String(p.id) === e.target.value);
                  setRefundPaymentId(e.target.value);
                  setRefundAmount(selected ? String(selected.refundable_amount) : '');
                }} options={[{ value: '', label: t('Select a payment') }, ...refundablePayments.map(p => ({ value: String(p.id), label: `#${p.id} · ${clinic?.currency || 'EGP'} ${p.refundable_amount} ${t('remaining')}` }))]} />
                <Input label={`${t('Refund Amount')} (${clinic?.currency || 'EGP'})`} type="number" min="0.01" max={refundablePayments.find(p => String(p.id) === refundPaymentId)?.refundable_amount || 0} step="0.01" required value={refundAmount} onChange={e => setRefundAmount(e.target.value)} />
                <Input label={t('Refund Reason')} required maxLength={500} value={refundReason} onChange={e => setRefundReason(e.target.value)} />
                <div className="flex justify-end gap-2 border-t pt-3 dark:border-slate-700">
                  <Button type="button" variant="secondary" onClick={() => setRefundAppointment(null)}>{t('Cancel')}</Button>
                  <Button type="submit" variant="danger" loading={refundAppointmentPayment.isPending} disabled={!refundPaymentId || !(Number(refundAmount) > 0)}>{t('Confirm Refund')}</Button>
                </div>
              </>
            )}
          </form>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(paymentAppointment)}
        onClose={() => { setPaymentAppointment(null); setPaymentAmount(''); }}
        title={t('Record Payment')}
        size="sm"
      >
        {paymentAppointment && (
          <form onSubmit={e => { e.preventDefault(); recordAppointmentPayment.mutate(); }} className="space-y-4">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-sm">
              <p className="font-semibold text-slate-900 dark:text-slate-100">{paymentAppointment.patient_name}</p>
              <p className="text-xs text-slate-500">{t('Appointment')}: {paymentAppointment.appointment_time || paymentAppointment.appointment_date}</p>
              <p className="text-xs text-slate-500">{t('Remaining Balance')}: {clinic?.currency || 'EGP'} {paymentAppointment.remaining_balance}</p>
            </div>
            <Input
              label={`${t('Amount')} (${clinic?.currency || 'EGP'})`}
              type="number"
              min="0.01"
              max={paymentAppointment.remaining_balance}
              step="0.01"
              value={paymentAmount}
              onChange={e => setPaymentAmount(e.target.value)}
              required
            />
            <Select
              label={t('Payment Method')}
              value={paymentMethod}
              onChange={e => setPaymentMethod(e.target.value)}
              options={[
                { value: 'cash', label: t('Cash') },
                { value: 'card', label: t('Card') },
                { value: 'insurance', label: t('Insurance') },
              ]}
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <Button type="button" variant="secondary" onClick={() => setPaymentAppointment(null)}>{t('Cancel')}</Button>
              <Button type="submit" loading={recordAppointmentPayment.isPending}>{t('Confirm Payment')}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

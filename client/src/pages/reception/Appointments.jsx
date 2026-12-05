/**
 * @file pages/reception/Appointments.jsx
 * @description Appointment booking, check-in, and cancellation for reception staff.
 */

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Plus, Calendar, Search, XCircle } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { getStatusColor, getStatusLabel, getVisitTypeLabel } from '../../utils/formatters';
import dayjs from 'dayjs';

const VISIT_TYPES = [
  { value: 'new_consultation', label: 'New Consultation' },
  { value: 'follow_up',        label: 'Follow-up' },
  { value: 'pregnancy_check',  label: 'Pregnancy Check' },
  { value: 'ultrasound_only',  label: 'Ultrasound Only' },
];

export default function ReceptionAppointments() {
  const qc = useQueryClient();
  const { clinic } = useAuthStore();
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [showBook, setShowBook] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);

  const { data: apptData, isLoading } = useQuery({
    queryKey: ['appointments', { date }],
    queryFn: () => api.appointments.getAll({ date }),
    refetchInterval: 30_000,
  });

  const { data: patientResults } = useQuery({
    queryKey: ['patients', { search: patientSearch }],
    queryFn: () => api.patients.getAll({ search: patientSearch, limit: 8 }),
    enabled: patientSearch.length > 1,
  });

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
    mutationFn: (d) => api.appointments.create({ ...d, patient_id: selectedPatient.id }),
    onSuccess: () => {
      toast.success('Appointment booked!');
      qc.invalidateQueries({ queryKey: ['appointments'] });
      setShowBook(false);
      setSelectedPatient(null);
      setPatientSearch('');
      reset({ visit_type: 'new_consultation', appointment_date: date, appointment_time: '', service_fee: clinic?.default_consultation_fee ?? 350, notes: '' });
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || 'Booking failed'),
  });

  const checkIn = useMutation({
    mutationFn: (id) => api.appointments.updateStatus(id, 'checked_in'),
    onSuccess: () => {
      toast.success('Patient checked in!');
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['queue'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message),
  });

  const cancelAppt = useMutation({
    mutationFn: (id) => api.appointments.cancel(id),
    onSuccess: () => {
      toast.success('Appointment cancelled');
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message),
  });

  const appointments = apptData?.data || [];
  const searchedPatients = patientResults?.data?.patients || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Appointments</h1>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowBook(true)}>Book Appointment</Button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-48" />
        <Button variant="outline" size="sm" onClick={() => setDate(dayjs().format('YYYY-MM-DD'))}>Today</Button>
        <span className="text-sm text-slate-500">{appointments.length} appointment{appointments.length !== 1 ? 's' : ''}</span>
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
                {['Time', 'Patient', 'Code', 'Type', 'Fee', 'Status', 'Action'].map(h => (
                  <th key={h} className="px-4 py-3 text-left">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {appointments.map(a => (
                <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{a.appointment_time || '—'}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{a.patient_name}</td>
                  <td className="px-4 py-3 text-xs font-mono text-primary-600 dark:text-primary-400">{a.patient_code}</td>
                  <td className="px-4 py-3">
                    <Badge variant="default" size="sm">{getVisitTypeLabel(a.visit_type)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{clinic?.currency || 'EGP'} {a.service_fee || 0}</td>
                  <td className="px-4 py-3">
                    <Badge className={getStatusColor(a.status)} size="sm" dot>{getStatusLabel(a.status)}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {a.status === 'booked' && (
                        <Button size="xs" variant="success" loading={checkIn.isPending} onClick={() => checkIn.mutate(a.id)}>
                          Check In
                        </Button>
                      )}
                      {['booked', 'checked_in'].includes(a.status) && (
                        <button
                          onClick={() => { if (confirm('Cancel this appointment?')) cancelAppt.mutate(a.id); }}
                          className="text-slate-400 hover:text-red-500 p-1"
                          title="Cancel appointment"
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
        onClose={() => { setShowBook(false); setSelectedPatient(null); setPatientSearch(''); reset(); }}
        title="Book New Appointment"
        size="md"
      >
        <div className="space-y-4">
          {!selectedPatient ? (
            <div>
              <Input
                label="Search Patient"
                required
                placeholder="Name, phone, or patient code..."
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
                      <p className="text-xs text-slate-500">{p.patient_code} · {p.phone}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between bg-primary-50 dark:bg-primary-900/20 rounded-lg px-3 py-2">
              <div>
                <p className="text-sm font-semibold text-primary-800 dark:text-primary-200">{selectedPatient.full_name}</p>
                <p className="text-xs text-primary-600 dark:text-primary-400">{selectedPatient.patient_code} · {selectedPatient.phone}</p>
              </div>
              <button type="button" onClick={() => setSelectedPatient(null)} className="text-xs text-primary-600 hover:text-primary-800">
                Change
              </button>
            </div>
          )}

          {selectedPatient && (
            <form onSubmit={handleSubmit(d => bookAppt.mutate(d))} className="space-y-3">
              <Select
                label="Visit Type"
                required
                options={VISIT_TYPES}
                error={errors.visit_type?.message}
                {...register('visit_type', { required: 'Visit type required' })}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Date" type="date" required {...register('appointment_date', { required: true })} />
                <Input label="Time" type="time" {...register('appointment_time')} />
              </div>
              <Input
                label={`Service Fee (${clinic?.currency || 'EGP'})`}
                type="number"
                min="0"
                step="10"
                placeholder="e.g. 350"
                {...register('service_fee', { valueAsNumber: true })}
              />
              <Input label="Notes" placeholder="Optional notes..." {...register('notes')} />
              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                <Button type="button" variant="secondary" onClick={() => { setShowBook(false); setSelectedPatient(null); reset(); }}>
                  Cancel
                </Button>
                <Button type="submit" loading={bookAppt.isPending}>Book Appointment</Button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}

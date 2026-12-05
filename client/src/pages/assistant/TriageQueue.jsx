/**
 * @file pages/assistant/TriageQueue.jsx
 * @description Assistant Doctor triage queue — lists checked-in patients and saves vitals/GPLA.
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Activity, ChevronRight, Thermometer, Weight, Heart, User } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Textarea } from '../../components/ui/Textarea';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { usePregnancy } from '../../hooks/usePregnancy';
import { getStatusLabel } from '../../utils/formatters';
import dayjs from 'dayjs';

export default function TriageQueue() {
  const qc = useQueryClient();
  const { calculateGestationalAge, calculateEDD } = usePregnancy();
  const [selectedVisit, setSelectedVisit] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['queue', 'triage'],
    queryFn: api.visits.getTriageQueue,
    refetchInterval: 20_000,
  });

  const queue = data?.data || [];

  const { register, handleSubmit, watch, reset, formState: { errors } } = useForm();
  const lmpValue = watch('lmp_date');
  const gestAge = lmpValue ? calculateGestationalAge(lmpValue) : null;
  const edd = lmpValue ? calculateEDD(lmpValue) : null;

  const saveTriage = useMutation({
    mutationFn: ({ visitId, data: payload, markReady }) =>
      api.visits.saveTriage(visitId, { ...payload, mark_ready: markReady }),
    onSuccess: (_, vars) => {
      toast.success(vars.markReady ? 'Patient sent to Doctor!' : 'Triage data saved.');
      qc.invalidateQueries({ queryKey: ['queue'] });
      setSelectedVisit(null);
      reset();
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || 'Failed to save triage data'),
  });

  const openTriage = (visit) => {
    setSelectedVisit(visit);
    reset({
      chief_complaint: visit.chief_complaint || '',
      bp_systolic: visit.bp_systolic || '',
      bp_diastolic: visit.bp_diastolic || '',
      weight_kg: visit.weight_kg || '',
      pulse_bpm: visit.pulse_bpm || '',
      temperature_celsius: visit.temperature_celsius || '',
      lmp_date: visit.lmp_date || '',
      gravida: visit.gravida ?? 0,
      para: visit.para ?? 0,
      abortions: visit.abortions ?? 0,
      living_children: visit.living_children ?? 0,
      past_surgeries: visit.past_surgeries || '',
      chronic_conditions: visit.chronic_conditions || '',
      allergies: visit.allergies || '',
      current_medications: visit.current_medications || '',
      triage_notes: visit.triage_notes || '',
    });
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Triage Queue</h1>
          <p className="text-sm text-slate-500">{queue.length} patient{queue.length !== 1 ? 's' : ''} waiting · {dayjs().format('HH:mm')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => qc.invalidateQueries({ queryKey: ['queue', 'triage'] })}>
          ↻ Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-40 text-slate-400 text-sm">Loading queue...</div>
      ) : queue.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
          <Activity size={36} className="mb-2 opacity-30" />
          <p className="text-sm font-medium">No patients in triage queue</p>
          <p className="text-xs mt-1">Patients will appear here after check-in</p>
        </div>
      ) : (
        <div className="space-y-2">
          {queue.map((v, i) => (
            <div
              key={v.id}
              className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 flex items-center gap-4 hover:border-primary-300 dark:hover:border-primary-700 transition-colors cursor-pointer"
              onClick={() => openTriage(v)}
            >
              <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 font-bold text-sm flex items-center justify-center shrink-0">
                {i + 1}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{v.full_name}</p>
                  <Badge variant="info" size="sm">{v.visit_type?.replace(/_/g, ' ')}</Badge>
                </div>
                <p className="text-xs text-slate-500">
                  {v.patient_code} · Age: {v.age ?? '?'} · Checked in: {v.checked_in_at ? dayjs(v.checked_in_at).format('HH:mm') : '—'}
                </p>
              </div>

              <div className="text-right shrink-0">
                <Badge variant={v.status === 'in_triage' ? 'warning' : 'info'} dot size="sm">
                  {getStatusLabel(v.status)}
                </Badge>
                {v.bp_systolic && (
                  <p className="text-xs text-slate-500 mt-0.5">{v.bp_systolic}/{v.bp_diastolic} mmHg</p>
                )}
              </div>

              <ChevronRight size={16} className="text-slate-400 shrink-0" />
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={!!selectedVisit}
        onClose={() => { setSelectedVisit(null); reset(); }}
        title={`Triage: ${selectedVisit?.full_name || ''}`}
        size="xl"
      >
        {selectedVisit && (
          <form className="space-y-5">
            <div className="bg-slate-50 dark:bg-slate-800 rounded-lg p-3 flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span><User size={12} className="inline mr-1" />{selectedVisit.patient_code}</span>
              <span>Age: <strong>{selectedVisit.age ?? '?'}</strong></span>
              <span>Blood Type: <strong>{selectedVisit.blood_type || '?'}</strong></span>
              <span>Visit: <strong>{selectedVisit.visit_type?.replace(/_/g, ' ')}</strong></span>
            </div>

            <Textarea
              label="Chief Complaint"
              placeholder="Patient's primary complaint..."
              rows={2}
              error={errors.chief_complaint?.message}
              {...register('chief_complaint')}
            />

            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-2">
                <Activity size={15} /> Vital Signs
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="flex gap-1.5 items-end">
                  <Input label="BP Systolic" type="number" placeholder="120" leftAddon={<Heart size={13} />} {...register('bp_systolic')} />
                  <span className="pb-2 text-slate-400">/</span>
                  <Input label="Diastolic" type="number" placeholder="80" {...register('bp_diastolic')} />
                </div>
                <Input label="Weight (kg)" type="number" step="0.1" placeholder="65.0" leftAddon={<Weight size={13} />} {...register('weight_kg')} />
                <Input label="Pulse (bpm)" type="number" placeholder="80" {...register('pulse_bpm')} />
                <Input label="Temp (°C)" type="number" step="0.1" placeholder="37.0" leftAddon={<Thermometer size={13} />} {...register('temperature_celsius')} />
                <div>
                  <Input label="LMP Date" type="date" {...register('lmp_date')} />
                  {gestAge && (
                    <p className="mt-1 text-xs text-primary-600 font-medium">
                      GA: {gestAge.formatted} · EDD: {edd?.eddFormatted}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">Obstetric History (GPLA)</h3>
              <div className="grid grid-cols-4 gap-3">
                <Input label="Gravida" type="number" min="0" placeholder="0" {...register('gravida')} />
                <Input label="Para" type="number" min="0" placeholder="0" {...register('para')} />
                <Input label="Abortions" type="number" min="0" placeholder="0" {...register('abortions')} />
                <Input label="Living" type="number" min="0" placeholder="0" {...register('living_children')} />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Textarea label="Past Surgeries" placeholder="Previous surgeries..." rows={2} {...register('past_surgeries')} />
              <Textarea label="Chronic Conditions" placeholder="Diabetes, hypertension..." rows={2} {...register('chronic_conditions')} />
              <Textarea label="Allergies" placeholder="Drug allergies..." rows={2} {...register('allergies')} />
              <Textarea label="Triage Notes" placeholder="Additional notes..." rows={2} {...register('triage_notes')} />
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
              <Button type="button" variant="secondary" onClick={() => { setSelectedVisit(null); reset(); }}>Cancel</Button>
              <Button
                type="button" variant="outline"
                loading={saveTriage.isPending}
                onClick={handleSubmit((d) => saveTriage.mutate({ visitId: selectedVisit.id ?? selectedVisit.visit_id, data: d, markReady: false }))}
              >
                Save Draft
              </Button>
              <Button
                type="button" variant="success"
                loading={saveTriage.isPending}
                onClick={handleSubmit((d) => saveTriage.mutate({ visitId: selectedVisit.id ?? selectedVisit.visit_id, data: d, markReady: true }))}
              >
                ✓ Ready for Doctor
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

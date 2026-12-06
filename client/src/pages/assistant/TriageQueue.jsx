/**
 * @file pages/assistant/TriageQueue.jsx
 * @description Assistant Doctor triage queue — lists checked-in patients and saves vitals/GPLA.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Thermometer, Weight, Heart, User, Activity, Upload, Paperclip } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Textarea } from '../../components/ui/Textarea';
import { Modal } from '../../components/ui/Modal';
import TodayPatientsQueue from '../../components/layout/TodayPatientsQueue';
import { usePregnancy } from '../../hooks/usePregnancy';
import { useLanguage } from '../../utils/LanguageContext';
import dayjs from 'dayjs';
import { BLOOD_GROUP_OPTIONS, DEFAULT_ASSISTANT_LAB_TESTS, formatLabResult, QUALITATIVE_ASSISTANT_LAB_TESTS } from '../../utils/assistantLabTests';
import { Select } from '../../components/ui/Select';
import { clinicDate } from '../../utils/clinicTime';

export default function TriageQueue() {
  const qc = useQueryClient();
  const { visitId } = useParams();
  const { t } = useLanguage();
  const { calculateGestationalAge, calculateEDD } = usePregnancy();
  const [selectedVisit, setSelectedVisit] = useState(null);
  const [attachmentFile, setAttachmentFile] = useState(null);
  const autoOpenedVisitId = useRef(null);
  const requestedVisit = useQuery({
    queryKey: ['visits', visitId],
    queryFn: () => api.visits.getById(visitId),
    enabled: Boolean(visitId),
  });
  const { data: clinicProfileData } = useQuery({ queryKey: ['clinic', 'profile'], queryFn: api.clinic.getProfile });
  const assistantLabTests = clinicProfileData?.data?.assistant_lab_tests || DEFAULT_ASSISTANT_LAB_TESTS;
  const activeVisitId = selectedVisit?.id ?? selectedVisit?.visit_id;
  const visitDetails = useQuery({
    queryKey: ['assistant-visit-detail', activeVisitId],
    queryFn: () => api.visits.getById(activeVisitId),
    enabled: Boolean(activeVisitId),
  });

  const { register, handleSubmit, watch, reset, formState: { errors } } = useForm();
  const lmpValue = watch('lmp_date');
  const gestAge = lmpValue ? calculateGestationalAge(lmpValue) : null;
  const edd = lmpValue ? calculateEDD(lmpValue) : null;
  const buildTriagePayload = (values) => {
    const numeric = (value) => value === '' || value === null || value === undefined ? null : Number(value);
    const firstPara = numeric(values.para_first);
    const secondPara = numeric(values.para_second);
    const maleChildren = numeric(values.living_children_male);
    const femaleChildren = numeric(values.living_children_female);
    const hasNewChildCounts = maleChildren !== null || femaleChildren !== null;
    return {
      ...values,
      para_first: firstPara,
      para_second: secondPara,
      para: firstPara !== null || secondPara !== null ? (firstPara || 0) + (secondPara || 0) : selectedVisit?.para,
      living_children_male: maleChildren,
      living_children_female: femaleChildren,
      living_children: hasNewChildCounts ? (maleChildren || 0) + (femaleChildren || 0) : selectedVisit?.living_children,
      lab_results: { ...(selectedVisit?.lab_results || {}), ...(values.lab_results || {}) },
    };
  };

  const saveTriage = useMutation({
    mutationFn: ({ visitId, data: payload, markReady }) =>
      api.visits.saveTriage(visitId, { ...payload, mark_ready: markReady }),
    onSuccess: (_, vars) => {
      toast.success(t(vars.markReady ? 'Patient sent to Doctor!' : 'Triage data saved.'));
      qc.invalidateQueries({ queryKey: ['queue'] });
      setSelectedVisit(null);
      reset();
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Unable to save patient information. Review the entered values and try again.')),
  });

  const uploadAttachment = useMutation({
    mutationFn: (formData) => api.uploads.uploadUltrasound(formData),
    onSuccess: () => {
      toast.success(t('Attachment uploaded'));
      setAttachmentFile(null);
      qc.invalidateQueries({ queryKey: ['assistant-visit-detail', activeVisitId] });
      qc.invalidateQueries({ queryKey: ['visit', activeVisitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Upload failed')),
  });

  const openTriage = (visit) => {
    setSelectedVisit(visit);
    const legacyMonthsSinceDelivery = visit.last_delivery_date ? Math.max(0, dayjs().diff(dayjs(visit.last_delivery_date), 'month')) : '';
    reset({
      chief_complaint: visit.chief_complaint || '',
      bp_systolic: visit.bp_systolic || '',
      bp_diastolic: visit.bp_diastolic || '',
      weight_kg: visit.weight_kg || '',
      pulse_bpm: visit.pulse_bpm || '',
      temperature_celsius: visit.temperature_celsius || '',
      lmp_date: visit.lmp_date || '',
      last_delivery_interval: visit.last_delivery_interval ?? (legacyMonthsSinceDelivery === '' ? '' : legacyMonthsSinceDelivery >= 12 ? Math.round(legacyMonthsSinceDelivery / 12 * 10) / 10 : legacyMonthsSinceDelivery),
      last_delivery_unit: visit.last_delivery_unit || (legacyMonthsSinceDelivery !== '' && legacyMonthsSinceDelivery >= 12 ? 'Y' : 'M'),
      lab_results: Object.fromEntries(Object.entries(visit.lab_results || {}).map(([name, result]) => [name, formatLabResult(result)])),
      other_lab_results: visit.other_lab_results || '',
      gravida: visit.gravida && Number(visit.gravida) !== 0 ? visit.gravida : '',
      para_first: visit.para_first && Number(visit.para_first) !== 0 ? visit.para_first : (visit.para && Number(visit.para) !== 0 ? visit.para : ''),
      para_second: visit.para_second && Number(visit.para_second) !== 0 ? visit.para_second : '',
      abortions: visit.abortions && Number(visit.abortions) !== 0 ? visit.abortions : '',
      ectopic_pregnancies: visit.ectopic_pregnancies && Number(visit.ectopic_pregnancies) !== 0 ? visit.ectopic_pregnancies : '',
      living_children_male: visit.living_children_male && Number(visit.living_children_male) !== 0 ? visit.living_children_male : '',
      living_children_female: visit.living_children_female && Number(visit.living_children_female) !== 0 ? visit.living_children_female : '',
      past_surgeries: visit.past_surgeries || '',
      chronic_conditions: visit.chronic_conditions || '',
      allergies: visit.allergies || '',
      current_medications: visit.current_medications || '',
      triage_notes: visit.triage_notes || '',
    });
  };

  useEffect(() => {
    const visit = requestedVisit.data?.data;
    if (visit && !selectedVisit && autoOpenedVisitId.current !== String(visitId)) {
      autoOpenedVisitId.current = String(visitId);
      openTriage({ ...visit, visit_id: visit.visit_id || visit.id });
    }
  }, [requestedVisit.data, selectedVisit, visitId]);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Triage Queue')}</h1>
          <p className="text-sm text-slate-500">{t('Edit patient information and continue to triage')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => qc.invalidateQueries({ queryKey: ['queue', 'today-patients'] })}>{t('Refresh')}</Button>
      </div>

      <TodayPatientsQueue openableStatuses={['checked_in', 'in_triage', 'ready_for_doctor']} openVisitLabel="Perform Triage" onOpenVisit={openTriage} />

      <Modal
        isOpen={!!selectedVisit}
        onClose={() => { setSelectedVisit(null); reset(); }}
        title={`${t('Triage')}: ${selectedVisit?.full_name || ''}`}
        size="xl"
      >
        {selectedVisit && (
          <form className="space-y-5">
            <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:grid-cols-2">
              <span><User size={12} className="me-1 inline" />{t('Patient')}: <strong>{selectedVisit.full_name || '—'}</strong></span>
              <span>{t('Patient Code')}: <strong dir="ltr">{selectedVisit.patient_code || '—'}</strong></span>
              <span>{t('Age')}: <strong>{selectedVisit.age ?? '—'}</strong> · {t('Date of Birth')}: <strong dir="ltr">{selectedVisit.date_of_birth || '—'}</strong></span>
              <span>{t('Blood Type')}: <strong dir="ltr">{selectedVisit.blood_type || '—'}</strong></span>
              <span>{t('Phone')}: <strong dir="ltr">{selectedVisit.phone || '—'}</strong></span>
              <span className="sm:col-span-2">{t('Address')}: <strong>{selectedVisit.address || '—'}</strong></span>
              <span>{t('Visit Type')}: <strong>{t(selectedVisit.visit_type?.replace(/_/g, ' ') || 'Appointment')}</strong></span>
            </div>

            <Textarea
              label={t('Chief Complaint')}
              placeholder={t("Patient's primary complaint...")}
              rows={2}
              error={errors.chief_complaint?.message}
              {...register('chief_complaint')}
            />

            <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">{t('Lab Results')}</h3>
              <p className="mb-3 text-xs text-slate-500">{t('Enter available test results directly; leave tests without a result blank.')}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {assistantLabTests.map((lab) => (
                  QUALITATIVE_ASSISTANT_LAB_TESTS.has(lab) ? (
                    <Select key={lab} label={lab} placeholder={t('Select result')} options={['Positive', 'Negative'].map((value) => ({ value, label: value }))} dir="ltr" className="text-left" {...register(`lab_results.${lab}`)} />
                  ) : lab === 'Blood Group' ? (
                    <Select key={lab} label={lab} placeholder={t('Select blood group')} options={BLOOD_GROUP_OPTIONS.map((value) => ({ value, label: value }))} dir="ltr" className="text-left" {...register(`lab_results.${lab}`)} />
                  ) : (
                    <Input key={lab} label={lab} placeholder={t('Result')} maxLength={500} dir="ltr" className="text-left" {...register(`lab_results.${lab}`)} />
                  )
                ))}
              </div>
              <Textarea className="mt-3" label={t('Other Lab Results')} placeholder={t('Write each other test with its result...')} rows={3} maxLength={5000} {...register('other_lab_results')} />
            </section>

            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-2">
                <Activity size={15} /> {t('Vital Signs')}
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="flex gap-1.5 items-end">
                <Input label={t('BP Systolic')} type="number" placeholder="120" leftAddon={<Heart size={13} />} {...register('bp_systolic')} />
                  <span className="pb-2 text-slate-400">/</span>
                  <Input label={t('Diastolic')} type="number" placeholder="80" {...register('bp_diastolic')} />
                </div>
                <Input label={t('Weight (kg)')} type="number" step="0.1" placeholder="65.0" leftAddon={<Weight size={13} />} {...register('weight_kg')} />
                <Input label={t('Pulse (bpm)')} type="number" placeholder="80" {...register('pulse_bpm')} />
                <Input label={t('Temp (°C)')} type="number" step="0.1" placeholder="37.0" leftAddon={<Thermometer size={13} />} {...register('temperature_celsius')} />
                <div>
                  <Input label={t('LMP Date')} type="date" max={clinicDate(clinicProfileData?.data?.timezone)} hint={t('LMP date cannot be in the future.')} {...register('lmp_date')} />
                  {gestAge && (
                    <p className="mt-1 text-xs text-primary-600 font-medium">
                      GA: {gestAge.formatted} · EDD: {edd?.eddFormatted}
                    </p>
                  )}
                </div>
                <div>
                  <Input label={t('LD')} type="number" min="0" max="120" step="0.1" placeholder="—" dir="ltr" {...register('last_delivery_interval')} />
                  <div className="mt-1 flex gap-3 text-xs text-slate-600 dark:text-slate-300">
                    {['M', 'Y'].map((unit) => <label key={unit} className="inline-flex items-center gap-1"><input type="radio" value={unit} {...register('last_delivery_unit')} />{unit}</label>)}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">{t('Obstetric History (GPLA)')}</h3>
              <div className="mb-3 max-w-xs"><Input label="G" type="number" min="0" max="30" {...register('gravida')} /></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <span className="mb-2 block text-sm font-medium">{t('Births')} · P</span>
                  <div className="flex items-end gap-2"><Input aria-label={t('First birth count')} type="number" min="0" max="30" {...register('para_first')} /><span className="pb-2 font-semibold">+</span><Input aria-label={t('Second birth count')} type="number" min="0" max="30" {...register('para_second')} /></div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><Input label={`${t('Abortions')} · A`} type="number" min="0" max="30" {...register('abortions')} /></div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><Input label={`${t('Ectopic Pregnancies')} · E`} type="number" min="0" max="30" {...register('ectopic_pregnancies')} /></div>
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <span className="mb-2 block text-sm font-medium">{t('Living Children')} · L</span>
                  <div className="grid grid-cols-2 gap-2"><Input label="♂" type="number" min="0" max="30" {...register('living_children_male')} /><Input label="♀" type="number" min="0" max="30" {...register('living_children_female')} /></div>
                </div>
              </div>
            </div>

            <section className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Paperclip size={15} /> {t('Attachments')}</h3>
              <p className="text-xs text-slate-500">{t('Attach previous prescriptions, ultrasound scans, or scanned documents (PDF or image).')}</p>
              <div className="flex flex-wrap items-end gap-3">
                <input type="file" accept="image/jpeg,image/png,image/webp,image/tiff,image/bmp,application/pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.bmp,.pdf" onChange={(event) => setAttachmentFile(event.target.files?.[0] || null)} className="max-w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-2 file:text-primary-700 dark:file:bg-primary-900/30 dark:file:text-primary-300" />
                <Button type="button" size="sm" variant="outline" leftIcon={<Upload size={14} />} disabled={!attachmentFile || uploadAttachment.isPending} loading={uploadAttachment.isPending} onClick={() => {
                  if (!attachmentFile || !activeVisitId || !selectedVisit.patient_id) return;
                  if (attachmentFile.size > 20 * 1024 * 1024) { toast.error(t('Attachment must be 20 MB or smaller.')); return; }
                  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp', 'application/pdf'].includes(attachmentFile.type)) { toast.error(t('Only JPG, PNG, WEBP, TIFF, BMP, or PDF files are supported.')); return; }
                  const formData = new FormData();
                  formData.append('file', attachmentFile);
                  formData.append('visit_id', String(activeVisitId));
                  formData.append('patient_id', String(selectedVisit.patient_id));
                  uploadAttachment.mutate(formData);
                }}>{t('Upload Attachment')}</Button>
              </div>
              {(visitDetails.data?.data?.attachments || []).length > 0 && <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-700">
                {visitDetails.data.data.attachments.map((attachment) => <li key={attachment.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{attachment.original_filename}</span><span className="text-slate-500">{attachment.notes || attachment.mime_type || ''}</span></li>)}
              </ul>}
            </section>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Textarea label={t('Past Surgeries')} placeholder={t('Previous surgeries...')} rows={2} {...register('past_surgeries')} />
              <Textarea label={t('Chronic Conditions')} placeholder={t('Diabetes, hypertension...')} rows={2} {...register('chronic_conditions')} />
              <Textarea label={t('Allergies')} placeholder={t('Drug allergies...')} rows={2} {...register('allergies')} />
              <Textarea label={t('Triage Notes')} placeholder={t('Additional notes...')} rows={2} {...register('triage_notes')} />
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
              <Button type="button" variant="secondary" onClick={() => { setSelectedVisit(null); reset(); }}>{t('Cancel')}</Button>
              <Button
                type="button" variant="outline"
                loading={saveTriage.isPending}
                onClick={handleSubmit((d) => saveTriage.mutate({ visitId: selectedVisit.id ?? selectedVisit.visit_id, data: buildTriagePayload(d), markReady: false }))}
              >
                {t('Save Draft')}
              </Button>
              <Button
                type="button" variant="success"
                loading={saveTriage.isPending}
                onClick={handleSubmit((d) => saveTriage.mutate({ visitId: selectedVisit.id ?? selectedVisit.visit_id, data: buildTriagePayload(d), markReady: true }))}
              >
                ✓ {t('Ready for Doctor')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

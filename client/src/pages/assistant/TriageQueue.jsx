/**
 * @file pages/assistant/TriageQueue.jsx
 * @description Initial examination queue for checked-in patients.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Thermometer, Weight, Heart, User, Activity, Upload, Paperclip, Trash2 } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Textarea } from '../../components/ui/Textarea';
import { Modal } from '../../components/ui/Modal';
import TodayPatientsQueue from '../../components/layout/TodayPatientsQueue';
import { usePregnancy } from '../../hooks/usePregnancy';
import { useLanguage } from '../../utils/LanguageContext';
import dayjs from 'dayjs';
import { BLOOD_GROUP_OPTIONS, DEFAULT_ASSISTANT_LAB_TESTS, formatLabResult, formatSemenResult, orderAssistantLabTests, parseSemenResult, QUALITATIVE_ASSISTANT_LAB_TESTS } from '../../utils/assistantLabTests';
import { Select } from '../../components/ui/Select';
import { clinicDate } from '../../utils/clinicTime';
import DatePartsPicker from '../../components/DatePartsPicker';
import { formatPrescriptionDate } from '../../utils/obgynPrescriptionHeader';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { displayAttachmentFilename } from '../../utils/attachmentFilename';
import { calculateAgeOnDate, getPatientAge } from '../../utils/patientAge';

export default function TriageQueue({ mode = 'assistant', controllerOnly = false, externalVisitId = null, onControllerClose }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { visitId: routeVisitId } = useParams();
  const visitId = externalVisitId || routeVisitId;
  const { t } = useLanguage();
  const confirm = useConfirm();
  const { user } = useAuthStore();
  const isDoctorWorkspace = mode === 'doctor';
  const isReceptionWorkspace = mode === 'reception';
  const { calculateGestationalAge, calculateEDD } = usePregnancy();
  const [selectedVisit, setSelectedVisit] = useState(null);
  const [triageLock, setTriageLock] = useState(null);
  const [attachmentFile, setAttachmentFile] = useState(null);
  const attachmentInputRef = useRef(null);
  const [ageSource, setAgeSource] = useState('age');
  const autoOpenedVisitId = useRef(null);
  const { data: clinicProfileData } = useQuery({ queryKey: ['clinic', 'profile'], queryFn: api.clinic.getProfile });
  const assistantLabTests = useMemo(
    () => orderAssistantLabTests(clinicProfileData?.data?.assistant_lab_tests || DEFAULT_ASSISTANT_LAB_TESTS),
    [clinicProfileData?.data?.assistant_lab_tests],
  );
  const triageSettings = clinicProfileData?.data?.triage_settings;
  const todayInClinic = clinicDate(clinicProfileData?.data?.timezone);
  const visibleTriageFields = new Set(triageSettings?.visible_fields || ['chief_complaint', 'lab_results', 'vital_signs', 'lmp_date', 'gravida', 'para', 'abortions', 'ectopic_pregnancies', 'living_children_male', 'living_children_female', 'delivery_interval', 'medical_history', 'attachments']);
  const canPerformTriage = user?.role === 'main_doctor'
    || (user?.role === 'assistant_doctor' && Boolean(clinicProfileData?.data)
      && (triageSettings?.allowed_user_ids == null || triageSettings.allowed_user_ids.includes(Number(user.id))))
    || (user?.role === 'receptionist' && ((Array.isArray(triageSettings?.allowed_user_ids)
      && triageSettings.allowed_user_ids.includes(Number(user.id)))
      || triageSettings?.reception_can_perform === true));
  const receptionAccessRevoked = user?.role === 'receptionist'
    && Boolean(clinicProfileData?.data)
    && !canPerformTriage;
  const requestedVisit = useQuery({
    queryKey: ['visits', visitId],
    queryFn: () => api.visits.getById(visitId),
    enabled: Boolean(visitId) && (user?.role !== 'receptionist' || (Boolean(clinicProfileData?.data) && canPerformTriage)),
  });
  const activeVisitId = selectedVisit?.id ?? selectedVisit?.visit_id;
  const visitDetails = useQuery({
    queryKey: ['assistant-visit-detail', activeVisitId],
    queryFn: () => api.visits.getById(activeVisitId),
    enabled: Boolean(activeVisitId) && (user?.role !== 'receptionist' || canPerformTriage),
  });

  const { register, control, handleSubmit, watch, reset, setValue, getValues, formState: { errors, dirtyFields } } = useForm();
  const lmpValue = watch('lmp_date');
  const lastDeliveryType = watch('last_delivery_type');
  const labResultDates = watch('lab_result_dates') || {};
  const gestAge = lmpValue ? calculateGestationalAge(lmpValue) : null;
  const edd = lmpValue ? calculateEDD(lmpValue) : null;

  const releaseTriageLock = (lock = triageLock) => {
    if (!lock) return Promise.resolve();
    setTriageLock(current => current?.token === lock.token ? null : current);
    return api.visits.releaseTriageLock(lock.visitId, lock.token).catch(() => {});
  };
  const closeTriage = () => {
    const releaseRequest = releaseTriageLock();
    setSelectedVisit(null);
    reset();
    if (controllerOnly) onControllerClose?.();
    else if (isReceptionWorkspace) navigate('/reception/queue', { replace: true });
    Promise.resolve(releaseRequest).finally(() => qc.invalidateQueries({ queryKey: ['queue'] }));
  };

  // Release the lease when this queue is left or the browser tab is closed.
  // The server expiry remains the fallback when the browser cannot send cleanup.
  useEffect(() => {
    if (!triageLock?.visitId || !triageLock?.token) return undefined;
    const { visitId: lockedVisitId, token } = triageLock;
    return () => {
      api.visits.releaseTriageLock(lockedVisitId, token).catch(() => {});
    };
  }, [triageLock?.visitId, triageLock?.token]);

  useEffect(() => {
    if (!triageLock) return undefined;
    let active = true;
    const timer = window.setInterval(() => {
      api.visits.acquireTriageLock(triageLock.visitId, triageLock.token).catch((error) => {
        if (!active || error?.response?.data?.code !== 'TRIAGE_LOCKED') return;
        toast.error(t('This visit is currently being edited by another team member. Please try again after they finish.'), { duration: 8000 });
        setSelectedVisit(null);
        setTriageLock(current => current?.token === triageLock.token ? null : current);
        reset();
      });
    }, 45_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [triageLock, reset, t]);

  useEffect(() => {
    if (!receptionAccessRevoked) return;
    closeTriage();
    if (!controllerOnly) navigate('/reception/queue', { replace: true });
  }, [receptionAccessRevoked, controllerOnly, navigate]);
  const buildTriagePayload = (values) => {
    const payload = { ...values };
    if (canPerformTriage) {
      payload.age_source = ageSource;
    } else {
      delete payload.patient_age;
      delete payload.patient_date_of_birth;
      delete payload.age_source;
    }
    const preserveFields = (section, fields) => {
      // Keep existing values only when the section is hidden. When visible, the
      // form values are the source of truth and must never be overwritten by
      // the stale queue snapshot held in selectedVisit.
      if (visibleTriageFields.has(section) || !selectedVisit) return;
      for (const field of fields) payload[field] = selectedVisit[field] ?? (field === 'lab_results' ? {} : null);
    };
    preserveFields('chief_complaint', ['chief_complaint']);
    preserveFields('lab_results', ['lab_results', 'lab_result_dates', 'other_lab_results']);
    preserveFields('vital_signs', ['bp_systolic', 'bp_diastolic', 'weight_kg', 'pulse_bpm', 'temperature_celsius']);
    preserveFields('lmp_date', ['lmp_date']);
    if (!visibleTriageFields.has('delivery_interval')) {
      delete payload.last_delivery_interval;
      delete payload.last_delivery_unit;
      delete payload.last_delivery_type;
      delete payload.last_delivery_cs_count;
      delete payload.last_delivery_date;
    }
    preserveFields('gravida', ['gravida']);
    preserveFields('para', ['para', 'para_first', 'para_second']);
    preserveFields('abortions', ['abortions']);
    preserveFields('ectopic_pregnancies', ['ectopic_pregnancies']);
    preserveFields('living_children_male', ['living_children_male', 'living_children']);
    preserveFields('living_children_female', ['living_children_female', 'living_children']);
    preserveFields('medical_history', ['past_surgeries', 'chronic_conditions', 'allergies', 'current_medications', 'hsg_notes', 'lap_notes']);
    const numeric = (value) => value === '' || value === null || value === undefined ? null : Number(value);
    const numericField = (field, value, previousValue) => {
      if (!dirtyFields[field] && (value === '' || value === null || value === undefined)) return previousValue ?? null;
      return numeric(value);
    };
    const previousPara = selectedVisit?.para_first != null || selectedVisit?.para_second != null
      ? (Number(selectedVisit.para_first) || 0) + (Number(selectedVisit.para_second) || 0)
      : selectedVisit?.para;
    const gravida = numericField('gravida', payload.gravida, selectedVisit?.gravida);
    const para = numericField('para', payload.para, previousPara);
    const abortions = numericField('abortions', payload.abortions, selectedVisit?.abortions);
    const ectopicPregnancies = numericField('ectopic_pregnancies', payload.ectopic_pregnancies, selectedVisit?.ectopic_pregnancies);
    const maleChildren = numericField('living_children_male', payload.living_children_male, selectedVisit?.living_children_male);
    const femaleChildren = numericField('living_children_female', payload.living_children_female, selectedVisit?.living_children_female);
    const hasNewChildCounts = maleChildren !== null || femaleChildren !== null;
    const childSexCountsChanged = Boolean(dirtyFields.living_children_male || dirtyFields.living_children_female);
    const mergedLabResults = { ...(selectedVisit?.lab_results || {}), ...(values.lab_results || {}) };
    if (visibleTriageFields.has('lab_results')) {
      const semenResult = formatSemenResult(values.semen_main, values.semen_first, values.semen_second);
      if (semenResult) mergedLabResults.Semen = semenResult;
      else delete mergedLabResults.Semen;
    }
    return {
      ...payload,
      gravida,
      para,
      abortions,
      ectopic_pregnancies: ectopicPregnancies,
      living_children_male: !dirtyFields.living_children_male && maleChildren === null ? undefined : maleChildren,
      living_children_female: !dirtyFields.living_children_female && femaleChildren === null ? undefined : femaleChildren,
      living_children: hasNewChildCounts
        ? (maleChildren || 0) + (femaleChildren || 0)
        : (childSexCountsChanged ? 0 : selectedVisit?.living_children),
      lab_results: mergedLabResults,
      lab_result_dates: { ...(selectedVisit?.lab_result_dates || {}), ...(values.lab_result_dates || {}) },
    };
  };

  const saveTriage = useMutation({
    mutationFn: ({ visitId, data: payload, markReady, lockToken }) =>
      api.visits.saveTriage(visitId, { ...payload, mark_ready: markReady, triage_lock_token: lockToken }),
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: ['queue'] });
      qc.invalidateQueries({ queryKey: ['visit', vars.visitId] });
      qc.invalidateQueries({ queryKey: ['visits', vars.visitId] });
      qc.invalidateQueries({ queryKey: ['assistant-visit-detail', vars.visitId] });
      if (!vars.markReady) {
        setSelectedVisit(current => current ? { ...current, ...(result?.data || {}) } : current);
        reset(getValues());
        toast.success(t('Initial examination draft saved. You can continue editing.'));
        return;
      }
      const successMessage = vars.wasInConsultation
        ? 'Initial examination updated.'
        : (user?.role === 'main_doctor' ? 'Initial examination saved. The visit is ready to open.' : 'Patient sent to Doctor!');
      toast.success(t(successMessage));
      closeTriage();
    },
    onError: (err) => {
      if (err?.response?.data?.code === 'TRIAGE_LOCKED') {
        toast.error(t('This visit is currently being edited by another team member. Please try again after they finish.'), { duration: 8000 });
        closeTriage();
        return;
      }
      const errorMessage = err?.response?.data?.message;
      toast.error(errorMessage ? t(errorMessage) : t('Unable to save patient information. Review the entered values and try again.'));
    },
  });

  const updateVisitType = useMutation({
    mutationFn: ({ appointmentId, visitType }) => api.appointments.updateVisitType(appointmentId, visitType),
    onMutate: ({ visitType }) => {
      const previousVisitType = selectedVisit?.visit_type;
      setSelectedVisit(current => current ? { ...current, visit_type: visitType } : current);
      return { previousVisitType };
    },
    onSuccess: (result) => {
      setSelectedVisit(current => current ? { ...current, visit_type: result?.data?.visit_type || current.visit_type } : current);
      qc.invalidateQueries({ queryKey: ['queue'] });
      toast.success(t('Visit type updated.'));
    },
    onError: (error, _variables, context) => {
      setSelectedVisit(current => current ? { ...current, visit_type: context?.previousVisitType || current.visit_type } : current);
      qc.invalidateQueries({ queryKey: ['queue'] });
      toast.error(error?.response?.data?.message || t('Could not update visit type.'));
    },
  });

  const uploadAttachment = useMutation({
    mutationFn: (formData) => api.uploads.uploadUltrasound(formData),
    onSuccess: () => {
      toast.success(t('Attachment uploaded'));
      setAttachmentFile(null);
      if (attachmentInputRef.current) attachmentInputRef.current.value = '';
      qc.invalidateQueries({ queryKey: ['assistant-visit-detail', activeVisitId] });
      qc.invalidateQueries({ queryKey: ['visit', activeVisitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Upload failed')),
  });
  const removeAttachment = useMutation({
    mutationFn: (attachmentId) => api.uploads.delete(attachmentId),
    onSuccess: () => {
      toast.success(t('Attachment removed'));
      qc.invalidateQueries({ queryKey: ['assistant-visit-detail', activeVisitId] });
      qc.invalidateQueries({ queryKey: ['visit', activeVisitId] });
    },
    onError: (error) => toast.error(t(error?.response?.data?.message || 'Could not remove attachment.')),
  });
  const handleRemoveAttachment = async (attachment) => {
    const accepted = await confirm(t('Are you sure you want to remove this attachment?'), {
      confirmLabel: t('Remove'),
    });
    if (accepted) removeAttachment.mutate(attachment.id);
  };

  const openTriage = async (visit) => {
    if (!canPerformTriage) return;
    if (!visit.visit_id && !visit.id && visit.appointment_id) {
      try {
        const ensured = await api.appointments.ensureVisit(visit.appointment_id);
        visit = { ...visit, id: ensured.data.visit_id, visit_id: ensured.data.visit_id };
      } catch (error) {
        if (!error?.response || [404, 422].includes(error.response.status)) {
          toast.error(error?.response?.data?.message || t('Could not open the initial examination. Refresh the queue and try again.'));
        }
        return;
      }
    }

    // Refresh the joined patient + visit record before editing so receptionist
    // demographic updates and the latest clinical values are immediately
    // reflected in the triage form.
    const visitIdToOpen = visit.visit_id || visit.id;
    if (!visitIdToOpen) return;
    const lockToken = globalThis.crypto?.randomUUID?.()
      || `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
    try {
      await api.visits.acquireTriageLock(visitIdToOpen, lockToken);
      setTriageLock({ visitId: String(visitIdToOpen), token: lockToken });
    } catch (error) {
      if (error?.response?.data?.code === 'TRIAGE_LOCKED') {
        toast.error(t('This visit is currently being edited by another team member. Please try again after they finish.'), { duration: 8000 });
      } else {
        toast.error(error?.response?.data?.message || t('Could not open the initial examination. Refresh the queue and try again.'));
      }
      return;
    }
    if (visitIdToOpen) {
      try {
        const latest = await api.visits.getById(visitIdToOpen);
        visit = { ...visit, ...(latest?.data || {}) };
      } catch (error) {
        api.visits.releaseTriageLock(visitIdToOpen, lockToken).catch(() => {});
        setTriageLock(current => current?.token === lockToken ? null : current);
        toast.error(error?.response?.data?.message || t('Could not load the latest patient information. Please refresh and try again.'));
        return;
      }
    }
    setSelectedVisit(visit);
    setAgeSource(visit.date_of_birth ? 'date_of_birth' : 'age');
    const legacyMonthsSinceDelivery = visit.last_delivery_date ? Math.max(0, dayjs().diff(dayjs(visit.last_delivery_date), 'month')) : '';
    reset({
      ...(canPerformTriage ? {
        patient_age: String(getPatientAge(visit, todayInClinic) ?? ''),
        patient_date_of_birth: visit.date_of_birth || '',
      } : {}),
      chief_complaint: visit.chief_complaint || '',
      bp_systolic: visit.bp_systolic || '',
      bp_diastolic: visit.bp_diastolic || '',
      weight_kg: visit.weight_kg || '',
      pulse_bpm: visit.pulse_bpm || '',
      temperature_celsius: visit.temperature_celsius || '',
      lmp_date: visit.lmp_date || '',
      last_delivery_interval: visit.last_delivery_interval ?? (legacyMonthsSinceDelivery === '' ? '' : legacyMonthsSinceDelivery >= 12 ? Math.round(legacyMonthsSinceDelivery / 12 * 10) / 10 : legacyMonthsSinceDelivery),
      last_delivery_unit: visit.last_delivery_unit || (legacyMonthsSinceDelivery !== '' && legacyMonthsSinceDelivery >= 12 ? 'Y' : 'M'),
      last_delivery_type: visit.last_delivery_type || '',
      last_delivery_cs_count: visit.last_delivery_cs_count ?? '',
      lab_results: Object.fromEntries(Object.entries(visit.lab_results || {}).map(([name, result]) => [name, formatLabResult(result)])),
      ...(() => {
        const semen = parseSemenResult(visit.lab_results?.Semen);
        return { semen_main: semen.main, semen_first: semen.first, semen_second: semen.second };
      })(),
      lab_result_dates: visit.lab_result_dates || {},
      other_lab_results: visit.other_lab_results || '',
      hsg_notes: visit.hsg_notes || '',
      lap_notes: visit.lap_notes || '',
      gravida: visit.gravida && Number(visit.gravida) !== 0 ? visit.gravida : '',
      para: (visit.para_first != null || visit.para_second != null)
        ? (Number(visit.para_first) || 0) + (Number(visit.para_second) || 0)
        : (visit.para && Number(visit.para) !== 0 ? visit.para : ''),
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

  const openDoctorVisit = async (visit) => {
    let id = visit.visit_id ?? visit.id;
    if (!id && visit.appointment_id) {
      try {
        const ensured = await api.appointments.ensureVisit(visit.appointment_id);
        id = ensured?.data?.visit_id;
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['queue'] }),
          qc.invalidateQueries({ queryKey: ['appointments'] }),
        ]);
      } catch (error) {
        toast.error(error?.response?.data?.message || t('Could not open the visit. Refresh the queue and try again.'));
        return;
      }
    }
    if (id) navigate(`/doctor/consultation/${id}`);
  };

  const submitTriage = (markReady) => handleSubmit((values) => {
    if (values.last_delivery_type === 'CS') {
      const cesareanCount = Number(values.last_delivery_cs_count);
      if (!Number.isInteger(cesareanCount) || cesareanCount < 1 || cesareanCount > 30) {
        toast.error(t('Enter the number of previous cesarean deliveries (1-30).'));
        return;
      }
    }
    if (!triageLock?.token) {
      toast.error(t('The editing session expired. Reopen the initial examination before saving.'));
      return;
    }
    saveTriage.mutate({
      visitId: selectedVisit.id ?? selectedVisit.visit_id,
      data: buildTriagePayload(values),
      markReady,
      lockToken: triageLock.token,
      wasInConsultation: selectedVisit.status === 'in_consultation',
    });
  });

  useEffect(() => {
    const visit = requestedVisit.data?.data;
    if (canPerformTriage && visit && !selectedVisit && autoOpenedVisitId.current !== String(visitId)) {
      autoOpenedVisitId.current = String(visitId);
      openTriage({ ...visit, visit_id: visit.visit_id || visit.id });
    }
  }, [canPerformTriage, requestedVisit.data, selectedVisit, visitId]);

  return (
    <div className={controllerOnly ? '' : 'space-y-5 animate-fade-in'}>
      {!controllerOnly && <>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t(isDoctorWorkspace ? 'My Patient Queue' : isReceptionWorkspace ? 'Reception Initial Examination' : 'Initial Examination Queue')}</h1>
          <p className="text-sm text-slate-500">{t(isDoctorWorkspace ? 'Today, waiting patients, and their current visit status' : isReceptionWorkspace ? 'Manage reception patients and complete the initial examination' : 'Review basic information and record the initial examination')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => qc.invalidateQueries({ queryKey: ['queue', 'today-patients'] })}>{t('Refresh')}</Button>
      </div>

      {user?.role !== 'receptionist' && clinicProfileData?.data && !canPerformTriage && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          {t('Your clinic administrator has not assigned initial-examination access to your account.')}
        </p>
      )}

      {!receptionAccessRevoked && <TodayPatientsQueue
        openableStatuses={user?.role === 'main_doctor' ? ['ready_for_doctor', 'in_consultation'] : []}
        openVisitVariant="primary"
        openVisitSize="sm"
        onOpenVisit={user?.role === 'main_doctor' ? openDoctorVisit : undefined}
        editPatientLabel={user?.role === 'assistant_doctor' || isDoctorWorkspace ? 'Basic Information' : 'Edit Patient'}
        triageableStatuses={['checked_in', 'in_triage', 'ready_for_doctor', 'in_consultation']}
        triageButtonLabel="Perform Initial Examination"
        onOpenTriage={canPerformTriage ? openTriage : undefined}
        searchable
      />}
      </>}

      <Modal
        isOpen={!!selectedVisit}
        onClose={closeTriage}
        title={`${t('Initial Examination')}: ${selectedVisit?.full_name || ''}`}
        size="xl"
      >
        {selectedVisit && (
          <form className="space-y-5">
            <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:grid-cols-2">
              <span><User size={12} className="me-1 inline" />{t('Patient')}: <strong>{selectedVisit.full_name || '—'}</strong></span>
              {canPerformTriage ? (
                <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label={t('Age')}
                    type="number"
                    min="0"
                    max="120"
                    step="1"
                    inputMode="numeric"
                    {...register('patient_age', { onChange: () => {
                      setAgeSource('age');
                      setValue('patient_date_of_birth', '', { shouldDirty: true });
                    } })}
                  />
                  <Input
                    label={t('Date of Birth')}
                    type="date"
                    max={todayInClinic}
                    {...register('patient_date_of_birth', { onChange: (event) => {
                      setAgeSource('date_of_birth');
                      const calculatedAge = calculateAgeOnDate(event.target.value, todayInClinic);
                      setValue('patient_age', calculatedAge === null ? '' : String(calculatedAge), { shouldDirty: true });
                    } })}
                  />
                  <p className="sm:col-span-2 -mt-2 text-xs text-slate-500">{t('The latest age or birth-date entry is the one saved.')}</p>
                </div>
              ) : (
                <span>{t('Age')}: <strong>{getPatientAge(selectedVisit, todayInClinic) ?? '—'}</strong> · {t('Date of Birth')}: <strong dir="ltr">{selectedVisit.date_of_birth || '—'}</strong></span>
              )}
              <span>{t('Phone')}: <strong dir="ltr">{selectedVisit.phone || '—'}</strong></span>
              <span className="sm:col-span-2">{t('Address')}: <strong>{selectedVisit.address || '—'}</strong></span>
              <div className="sm:col-span-2 max-w-sm">
                <Select
                  label={t('Visit Type')}
                  value={selectedVisit.visit_type || 'new_consultation'}
                  disabled={!selectedVisit.appointment_id || updateVisitType.isPending}
                  options={[
                    { value: 'new_consultation', label: t('New Consultation') },
                    { value: 'follow_up', label: t('Follow-up') },
                    { value: 'pregnancy_check', label: t('Pregnancy Check') },
                    { value: 'ultrasound_only', label: t('Ultrasound Only') },
                  ]}
                  onChange={event => {
                    const visitType = event.target.value;
                    updateVisitType.mutate({ appointmentId: selectedVisit.appointment_id, visitType });
                  }}
                />
              </div>
            </div>

            {visibleTriageFields.has('chief_complaint') && <Textarea
              label={t('Chief Complaint')}
              placeholder={t("Patient's primary complaint...")}
              rows={2}
              error={errors.chief_complaint?.message}
              {...register('chief_complaint')}
            />}

            {visibleTriageFields.has('lab_results') && <section className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">{t('Lab Results')}</h3>
              <p className="mb-3 text-xs text-slate-500">{t('Enter available test results directly; leave tests without a result blank.')}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {assistantLabTests.map((lab) => <div key={`${activeVisitId}-${lab}`} className="min-w-0 space-y-1 rounded-md border border-slate-200 p-2 dark:border-slate-700">
                  {lab === 'Semen' ? (
                    <div>
                      <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{lab}</label>
                      <div dir="ltr" className="flex min-w-0 items-center gap-1">
                        <input aria-label={t('Semen primary value')} placeholder={t('Result')} maxLength={120} inputMode="decimal" dir="ltr" className="h-9 w-20 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-left text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" {...register('semen_main')} />
                        <span aria-hidden="true">(</span>
                        <input aria-label={t('Semen first component')} placeholder="—" maxLength={120} inputMode="decimal" dir="ltr" className="h-9 w-14 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-left text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" {...register('semen_first')} />
                        <span aria-hidden="true">+</span>
                        <input aria-label={t('Semen second component')} placeholder="—" maxLength={120} inputMode="decimal" dir="ltr" className="h-9 w-14 min-w-0 rounded-md border border-slate-300 bg-white px-2 text-left text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" {...register('semen_second')} />
                        <span aria-hidden="true">)</span>
                      </div>
                    </div>
                  ) : QUALITATIVE_ASSISTANT_LAB_TESTS.has(lab) ? (
                    <Select label={lab} placeholder={t('Select result')} options={['Positive', 'Negative'].map((value) => ({ value, label: value }))} dir="ltr" className="text-left py-1.5" {...register(`lab_results.${lab}`)} />
                  ) : lab === 'Blood Group' ? (
                    <Select label={lab} placeholder={t('Select blood group')} options={BLOOD_GROUP_OPTIONS.map((value) => ({ value, label: value }))} dir="ltr" className="text-left py-1.5" {...register(`lab_results.${lab}`)} />
                  ) : (
                    <Input label={lab} placeholder={t('Result')} maxLength={500} dir="ltr" className="text-left py-1.5" {...register(`lab_results.${lab}`)} />
                  )}
                  <details className="group min-w-0 text-xs">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded px-1 py-1 text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800">
                      <span>{labResultDates[lab] ? formatPrescriptionDate(labResultDates[lab]) : t('Set test date')}</span>
                      <span aria-hidden="true" className="text-primary-700 dark:text-primary-300">{labResultDates[lab] ? '✎' : '+'}</span>
                    </summary>
                    <div className="pt-1">
                      <DatePartsPicker
                        label={t('Test Date')}
                        value={labResultDates[lab] || ''}
                        today={clinicDate(clinicProfileData?.data?.timezone)}
                        onChange={(nextDate) => setValue('lab_result_dates', {
                          ...(getValues('lab_result_dates') || {}), [lab]: nextDate,
                        }, { shouldDirty: true })}
                      />
                    </div>
                  </details>
                </div>)}
              </div>
              <Textarea className="mt-2" label={t('Other Lab Results')} placeholder={t('Write each other test with its result...')} rows={2} maxLength={5000} {...register('other_lab_results')} />
            </section>}

            {visibleTriageFields.has('vital_signs') && <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-2">
                <Activity size={15} /> {t('Vital Signs (VS)')}
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="flex gap-1.5 items-end">
                <Input label={t('Systolic Blood Pressure (SBP)')} type="number" placeholder="120" leftAddon={<Heart size={13} />} {...register('bp_systolic')} />
                  <span className="pb-2 text-slate-400">/</span>
                  <Input label={t('Diastolic Blood Pressure (DBP)')} type="number" placeholder="80" {...register('bp_diastolic')} />
                </div>
                <Input label={t('Weight (kg) (Wt)')} type="number" step="0.1" placeholder="65.0" leftAddon={<Weight size={13} />} {...register('weight_kg')} />
                <Input label={t('Pulse (bpm) (HR)')} type="number" placeholder="80" {...register('pulse_bpm')} />
                <Input label={t('Temperature (°C) (Temp)')} type="number" step="0.1" placeholder="37.0" leftAddon={<Thermometer size={13} />} {...register('temperature_celsius')} />
              </div>
            </div>}

            {(visibleTriageFields.has('lmp_date') || visibleTriageFields.has('delivery_interval')) && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {visibleTriageFields.has('lmp_date') && <div>
                <Controller
                  control={control}
                  name="lmp_date"
                  render={({ field }) => <DatePartsPicker
                    key={activeVisitId}
                    label={t('Last Menstrual Period (LMP)')}
                    value={field.value || ''}
                    onChange={field.onChange}
                    today={clinicDate(clinicProfileData?.data?.timezone)}
                    hint={t('Choose the day, month and year. Future dates are not allowed.')}
                  />}
                />
                {gestAge && <p className="mt-1 text-xs font-medium text-primary-600">GA: {gestAge.formatted} · EDD: {edd?.eddFormatted}</p>}
              </div>}
              {visibleTriageFields.has('delivery_interval') && <div>
                <Input label={t('Last Delivery Interval (LD)')} type="number" min="0" max="120" step="0.1" placeholder="—" dir="ltr" {...register('last_delivery_interval')} />
                <div className={`mt-2 grid grid-cols-1 gap-2 ${lastDeliveryType === 'CS' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                  <Select label={t('Delivery Type')} placeholder={t('Choose delivery type')} options={[
                    { value: 'N', label: `N · ${t('Normal delivery')}` },
                    { value: 'CS', label: `C.S. · ${t('Cesarean section')}` },
                    { value: 'VBAC', label: `VBAC · ${t('Vaginal birth after cesarean')}` },
                  ]} {...register('last_delivery_type', { onChange: (event) => {
                    if (event.target.value !== 'CS') setValue('last_delivery_cs_count', '', { shouldDirty: true });
                  } })} />
                  {lastDeliveryType === 'CS' && <Input
                    label={t('Number of Previous Cesarean Sections (C.S.)')}
                    type="number" min="1" max="30" step="1" inputMode="numeric"
                    required aria-required="true" placeholder="1"
                    {...register('last_delivery_cs_count')}
                  />}
                  <div>
                    <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{t('Interval unit')}</span>
                    <div className="flex h-10 items-center gap-4 rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-600">
                      {['M', 'Y'].map((unit) => <label key={unit} className="inline-flex items-center gap-1"><input type="radio" value={unit} {...register('last_delivery_unit')} />{unit}</label>)}
                    </div>
                  </div>
                </div>
              </div>}
            </div>}

            {['gravida', 'para', 'abortions', 'ectopic_pregnancies', 'living_children_male', 'living_children_female'].some((field) => visibleTriageFields.has(field)) && <div>
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">{t('Obstetric History (GPLA)')}</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {visibleTriageFields.has('gravida') && <Input label={t('Pregnancies (G)')} type="number" min="0" max="30" step="1" {...register('gravida')} />}
                {visibleTriageFields.has('para') && <Input label={t('Births (P)')} type="number" min="0" max="30" step="1" {...register('para')} />}
                {visibleTriageFields.has('abortions') && <Input label={t('Abortions (A)')} type="number" min="0" max="30" step="1" {...register('abortions')} />}
                {visibleTriageFields.has('ectopic_pregnancies') && <Input label={t('Ectopic Pregnancies (E)')} type="number" min="0" max="30" step="1" {...register('ectopic_pregnancies')} />}
                {visibleTriageFields.has('living_children_male') && <Input label={t('Living Male Children')} type="number" min="0" max="30" step="1" {...register('living_children_male')} />}
                {visibleTriageFields.has('living_children_female') && <Input label={t('Living Female Children')} type="number" min="0" max="30" step="1" {...register('living_children_female')} />}
              </div>
            </div>}

            {visibleTriageFields.has('attachments') && user?.role !== 'receptionist' && <section className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Paperclip size={15} /> {t('Attachments')}</h3>
              <p className="text-xs text-slate-500">{t('Attach previous prescriptions, ultrasound scans, or scanned documents (PDF or image).')}</p>
              <div className="flex flex-wrap items-end gap-3">
                <input ref={attachmentInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/tiff,image/bmp,application/pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.bmp,.pdf" onChange={(event) => setAttachmentFile(event.target.files?.[0] || null)} className="max-w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-2 file:text-primary-700 dark:file:bg-primary-900/30 dark:file:text-primary-300" />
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
                {visitDetails.data.data.attachments.map((attachment) => {
                  const canRemove = user?.role === 'main_doctor' || Number(attachment.uploaded_by) === Number(user?.id);
                  return <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <span className="block break-all" dir="auto">{displayAttachmentFilename(attachment.original_filename)}</span>
                      <span className="text-slate-500">{attachment.notes || attachment.mime_type || ''}</span>
                    </div>
                    {canRemove && <button
                      type="button"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-red-600 hover:bg-red-50 disabled:cursor-wait disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      aria-label={t('Remove attachment')}
                      disabled={removeAttachment.isPending}
                      onClick={() => handleRemoveAttachment(attachment)}
                    ><Trash2 size={13} />{t('Remove')}</button>}
                  </li>;
                })}
              </ul>}
            </section>}

            {visibleTriageFields.has('medical_history') && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Textarea label={t('Past Surgeries')} placeholder={t('Previous surgeries...')} rows={2} {...register('past_surgeries')} />
              <Textarea label={t('Chronic Conditions')} placeholder={t('Diabetes, hypertension...')} rows={2} {...register('chronic_conditions')} />
              <Textarea label={t('Allergies')} placeholder={t('Drug allergies...')} rows={2} {...register('allergies')} />
              <Textarea label={t('Current Medications')} placeholder={t('Current medications...')} rows={2} {...register('current_medications')} />
              <Textarea label={t('HSG Notes')} placeholder={t('Add HSG comments...')} rows={2} maxLength={4000} {...register('hsg_notes')} />
              <Textarea label={t('Lap Notes')} placeholder={t('Add Lap comments...')} rows={2} maxLength={4000} {...register('lap_notes')} />
            </div>}

            <div className="pt-1">
              <Textarea
                label={t('Initial Examination Notes / Other Comments')}
                placeholder={t('Add any notes or other comments...')}
                rows={3}
                maxLength={4000}
                {...register('triage_notes')}
              />
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
              <Button type="button" variant="secondary" onClick={closeTriage}>{t('Cancel')}</Button>
              <Button
                type="button" variant="outline"
                loading={saveTriage.isPending}
                disabled={!triageLock?.token}
                onClick={submitTriage(false)}
              >
                {t('Save Draft')}
              </Button>
              <Button
                type="button" variant="success"
                loading={saveTriage.isPending}
                disabled={!triageLock?.token}
                onClick={submitTriage(true)}
              >
                ✓ {t(selectedVisit.status === 'in_consultation' ? 'Update Initial Examination' : 'Ready for Doctor')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

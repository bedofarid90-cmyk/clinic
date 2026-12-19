/**
 * @file pages/doctor/History.jsx
 * @description Patient search and full EMR timeline viewer for doctors.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import dayjs from 'dayjs';
import { Search, User, Clock, Printer, Eye, Paperclip, FileText, ExternalLink, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../../api/index';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import PrescriptionPrint from '../../components/PrescriptionPrint';
import PatientReportPrint from '../../components/PatientReportPrint';
import ObGynPrescriptionPrint from '../../components/ObGynPrescriptionPrint';
import { useAuthStore } from '../../store/authStore';
import { formatDate, formatGestAge, getVisitTypeLabel } from '../../utils/formatters';
import { useLanguage } from '../../utils/LanguageContext';
import { getLabResultsWithDates, formatLabResult } from '../../utils/assistantLabTests';
import { getMedicalHistoryEntries } from '../../utils/medicalHistory';
import { useDebounce } from '../../hooks/useDebounce';
import { formatGynFindings } from '../../utils/gynFindings';
import { displayAttachmentFilename } from '../../utils/attachmentFilename';
import { getLatestPreviousObgynData } from '../../utils/obgynFollowUp';

function ReadOnlyAttachment({ attachment, t }) {
  const [fileUrl, setFileUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl;
    api.uploads.getFile(attachment.id).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setFileUrl(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id]);

  if (failed) return <span className="text-sm text-slate-500">{displayAttachmentFilename(attachment.original_filename)} · {t('Unable to load attachment')}</span>;
  return <a href={fileUrl || undefined} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-primary-700 hover:bg-slate-50 dark:border-slate-700 dark:text-primary-300 dark:hover:bg-slate-800 ${!fileUrl ? 'pointer-events-none opacity-60' : ''}`}>
    {attachment.mime_type === 'application/pdf' ? <FileText size={15} /> : <Paperclip size={15} />}
    <span dir="auto" className="max-w-64 truncate">{displayAttachmentFilename(attachment.original_filename)}</span>
    {fileUrl && <ExternalLink size={13} />}
    {!fileUrl && <span className="text-xs">{t('Loading...')}</span>}
  </a>;
}

function ReadOnlySection({ title, fields = [], children }) {
  const visibleFields = fields.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '');
  if (!visibleFields.length && !children) return null;
  return <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
    <h3 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    {visibleFields.length > 0 && <div className="grid gap-3 sm:grid-cols-2">
      {visibleFields.map(([label, value]) => <div key={label} className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">{String(value)}</p>
      </div>)}
    </div>}
    {children}
  </section>;
}

function VisitDetails({ visit, t }) {
  const labs = getLabResultsWithDates(visit);
  const medicalHistory = getMedicalHistoryEntries(visit, t);
  const consultations = visit.consultations || [];
  const prescriptions = visit.prescriptions || [];

  return <div className="space-y-4">
    <ReadOnlySection title={t('Visit Details')} fields={[
      [t('Visit Date'), formatDate(visit.visit_date)],
      [t('Visit Type'), t(getVisitTypeLabel(visit.visit_type))],
      [t('Status'), t(visit.is_completed ? 'Completed' : 'Active')],
      [t('Doctor'), visit.doctor_name],
      [t('Age'), visit.age],
      [t('Date of Birth'), visit.date_of_birth],
      [t('Phone'), visit.phone],
      [t('Address'), visit.address],
    ]} />
    <ReadOnlySection title={t('Initial Examination')} fields={[
      [t('Chief Complaint'), visit.chief_complaint],
      [t('Blood Pressure (BP)'), visit.bp_systolic != null && visit.bp_diastolic != null ? `${visit.bp_systolic}/${visit.bp_diastolic}` : ''],
      [t('Weight (kg)'), visit.weight_kg],
      [t('Pulse (bpm)'), visit.pulse_bpm],
      [t('Temperature (°C)'), visit.temperature_celsius],
      [t('Gestational Age'), visit.gestational_age_weeks != null ? formatGestAge(visit.gestational_age_weeks, visit.gestational_age_days) : ''],
      [t('Last Menstrual Period (LMP)'), visit.lmp_date],
      [t('Initial Examination Notes'), visit.triage_notes],
      [t('HSG Notes'), visit.hsg_notes],
      [t('Lap Notes'), visit.lap_notes],
    ]} />
    <ReadOnlySection title={t('Obstetric History (GPLA)')} fields={[
      [t('Pregnancies (G)'), visit.gravida],
      [t('Births (P)'), visit.para_first != null || visit.para_second != null ? (Number(visit.para_first) || 0) + (Number(visit.para_second) || 0) : visit.para],
      [t('Abortions (A)'), visit.abortions],
      [t('Ectopic Pregnancies (E)'), visit.ectopic_pregnancies],
      [t('Living Male Children'), visit.living_children_male ?? visit.living_children],
      [t('Living Female Children'), visit.living_children_female],
      [t('Last Delivery Interval (LD)'), [visit.last_delivery_interval, visit.last_delivery_unit].filter(Boolean).join(' ')],
      [t('Delivery Type'), visit.last_delivery_type === 'CS' && visit.last_delivery_cs_count ? `${t('Cesarean section')} (${visit.last_delivery_cs_count})` : visit.last_delivery_type ? t(visit.last_delivery_type === 'N' ? 'Normal delivery' : 'Vaginal birth after cesarean') : ''],
    ]} />
    {medicalHistory.length > 0 && <ReadOnlySection title={t('Patient Medical History')} fields={medicalHistory.map(({ label, value }) => [label, value])} />}
    {(labs.length > 0 || visit.other_lab_results) && <ReadOnlySection title={t('Lab Results')} fields={[
      ...labs.map(([name, result, date]) => [name, `${formatLabResult(result) || '—'}${date ? ` · ${formatDate(date)}` : ''}`]),
      [t('Other'), visit.other_lab_results],
    ]} />}
    {consultations.map((consultation, index) => {
      const obgyn = consultation.obgyn_data || {};
      const measurements = Object.entries(obgyn.measurements || {})
        .filter(([key, value]) => !key.endsWith('_week') && value !== '' && value != null)
        .map(([key, value]) => {
          const week = obgyn.measurements?.[`${key}_week`];
          return `${key.toUpperCase()}: ${value}${week ? ` / ${week} ${t('Wk')}` : ` ${t('Wk')}`}`;
        });
      const findings = formatGynFindings(obgyn, t);
      const ultrasoundOptions = Object.entries(obgyn.ultrasound_options || {}).filter(([, option]) => option?.selected).map(([key, option]) => `${key.toUpperCase()}${key === 'wt' && option.value ? `: ${option.value}` : ''}`);
      return <ReadOnlySection key={consultation.id || index} title={`${t('Consultation')}${consultations.length > 1 ? ` ${index + 1}` : ''}`} fields={[
        [t('Diagnosis'), consultation.diagnosis],
        [t('Clinical Notes'), consultation.clinical_notes],
        [t('Ultrasound Report'), consultation.ultrasound_report],
        [t('Operative Notes'), consultation.operative_notes],
        [t('Doctor'), consultation.doctor_name],
        [t('Ultrasound Type'), obgyn.type ? t(obgyn.type === 'gyn' ? 'Gynecology' : 'Obstetrics') : ''],
        [t('Fetus Sex'), obgyn.fetus_sex === 'male' ? `♂ ${t('Male')}` : obgyn.fetus_sex === 'female' ? `♀ ${t('Female')}` : ''],
        [t('Measurements'), measurements.join(' · ')],
        [t('Ultrasound Findings'), [...ultrasoundOptions, findings, obgyn.gyn_notes, obgyn.ultrasound_notes, obgyn.report_text].filter(Boolean).join('\n')],
        [t('Report Date'), obgyn.report_date],
      ]} />;
    })}
    {prescriptions.flatMap((prescription) => prescription.items || []).length > 0 && <ReadOnlySection title={t('Prescription')}>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {prescriptions.flatMap((prescription) => prescription.items || []).map((item, index) => <div key={item.id || `${item.drug_name}-${index}`} className="py-2 text-sm">
          <p className="font-medium">{index + 1}. {item.drug_name}</p>
          <p className="text-slate-600 dark:text-slate-400">{[item.dosage, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ')}</p>
        </div>)}
      </div>
    </ReadOnlySection>}
    {(visit.attachments || []).length > 0 && <ReadOnlySection title={t('Attachments')}>
      <div className="flex flex-wrap gap-2">{visit.attachments.map((attachment) => <ReadOnlyAttachment key={attachment.id} attachment={attachment} t={t} />)}</div>
    </ReadOnlySection>}
  </div>;
}

export default function DoctorHistory() {
  const { t, language } = useLanguage();
  const { clinic, user } = useAuthStore();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [selectedVisitDetails, setSelectedVisitDetails] = useState(null);
  const [printItems, setPrintItems] = useState([]);
  const [printVisit, setPrintVisit] = useState(null);
  const [printDate, setPrintDate] = useState('');
  const [printDoctor, setPrintDoctor] = useState('');
  const [printObgynData, setPrintObgynData] = useState(null);
  const [printPreviousObgynData, setPrintPreviousObgynData] = useState(null);
  const [prescriptionTemplateUrl, setPrescriptionTemplateUrl] = useState('');
  const [reportTemplateUrl, setReportTemplateUrl] = useState('');
  const [clinicLogoUrl, setClinicLogoUrl] = useState('');
  const [obgynPrintVisit, setObgynPrintVisit] = useState(null);
  const [obgynPrintData, setObgynPrintData] = useState({});
  const [obgynPrintItems, setObgynPrintItems] = useState([]);
  const [obgynPreviousData, setObgynPreviousData] = useState(null);
  const prescriptionRef = useRef(null);
  const reportRef = useRef(null);
  const obgynPrintRef = useRef(null);

  const printPrescription = useReactToPrint({ content: () => prescriptionRef.current });
  const printReport = useReactToPrint({ content: () => reportRef.current });
  const printObgynSheet = useReactToPrint({ content: () => obgynPrintRef.current });

  const deletePatient = useMutation({
    mutationFn: api.patients.delete,
    onSuccess: (response) => {
      if (response?.attachment_cleanup_pending) toast.error(t('Patient deleted but an attachment could not be removed'));
      else toast.success(t('Patient record permanently deleted'));
      setSelectedPatient(null);
      setSelectedVisitDetails(null);
      queryClient.invalidateQueries({ queryKey: ['patients'] });
      queryClient.invalidateQueries({ queryKey: ['patient'] });
      queryClient.invalidateQueries({ queryKey: ['queue'] });
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
      queryClient.invalidateQueries({ queryKey: ['financial'] });
    },
    onError: (error) => {
      // The shared API client displays a single generic toast for server
      // failures; avoid stacking a second page-level toast for the same 5xx.
      if (Number(error?.response?.status) >= 500) return;
      toast.error(error?.response?.data?.message || t('Could not delete patient record'));
    },
  });

  const requestPatientDeletion = async () => {
    if (!selectedPatient || !canDeletePatient) return;
    const accepted = await confirm(t('Permanent patient deletion warning'), {
      title: t('Delete Patient Record'),
      confirmLabel: t('Delete permanently'),
      tone: 'danger',
    });
    if (accepted) deletePatient.mutate(selectedPatient.id);
  };

  const queuePrescriptionPrint = (rx, visit) => {
    const savedConsultation = visit.consultations?.find((entry) => entry.obgyn_data);
    setPrintItems(rx.items || []);
    setPrintVisit(visit);
    setPrintObgynData(savedConsultation?.obgyn_data || null);
    setPrintPreviousObgynData(getLatestPreviousObgynData(visits, visit));
    setPrintDate(dayjs().format('DD/MM/YYYY'));
    setPrintDoctor(visit.doctor_name || user?.full_name || clinicProfile?.owner_name || '');
    setTimeout(() => printPrescription(), 100);
  };

  const queueReportPrint = () => {
    setPrintDate(dayjs().format('DD/MM/YYYY'));
    setPrintDoctor(user?.full_name || clinicProfile?.owner_name || '');
    setTimeout(() => printReport(), 100);
  };

  const debouncedSearch = useDebounce(search, 300);
  const { data: searchResults } = useQuery({
    queryKey: ['patients', { search: debouncedSearch }],
    queryFn: () => api.patients.getAll({ search: debouncedSearch, limit: 12 }),
    enabled: debouncedSearch.trim().length > 0,
  });

  const { data: clinicProfileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
  });
  const clinicProfile = clinicProfileData?.data || clinic;
  const canDeletePatient = user?.role === 'main_doctor' || clinicProfile?.patient_delete_user_ids?.map(Number).includes(Number(user?.id));
  const hasClinicPrintDesign = clinicProfile?.plan_features?.includes('clinic_printing');
  const hasStructuredPrescription = clinicProfile?.plan_features?.includes('structured_obgyn_prescription');
  const parseLayout = (value) => { try { return value ? JSON.parse(value) : null; } catch { return null; } };
  const prescriptionTemplateLayout = parseLayout(clinicProfile?.prescription_template_layout_json);
  const reportTemplateLayout = parseLayout(clinicProfile?.report_template_layout_json);
  const { data: prescriptionTemplateBlob } = useQuery({
    queryKey: ['clinic', 'template', 'prescription'],
    queryFn: () => api.clinic.getPrintTemplate('prescription'),
    enabled: hasClinicPrintDesign && Boolean(clinicProfile?.has_prescription_template),
    staleTime: Infinity,
    retry: false,
  });
  const { data: reportTemplateBlob } = useQuery({
    queryKey: ['clinic', 'template', 'report'],
    queryFn: () => api.clinic.getPrintTemplate('report'),
    enabled: hasClinicPrintDesign && Boolean(clinicProfile?.has_report_template),
    staleTime: Infinity,
    retry: false,
  });
  const { data: clinicLogoBlob } = useQuery({
    queryKey: ['clinic', 'template', 'logo'],
    queryFn: () => api.clinic.getPrintTemplate('logo'),
    enabled: hasClinicPrintDesign && Boolean(clinicProfile?.has_clinic_logo),
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    if (!prescriptionTemplateBlob) { setPrescriptionTemplateUrl(''); return undefined; }
    const url = URL.createObjectURL(prescriptionTemplateBlob);
    setPrescriptionTemplateUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [prescriptionTemplateBlob]);

  useEffect(() => {
    if (!reportTemplateBlob) { setReportTemplateUrl(''); return undefined; }
    const url = URL.createObjectURL(reportTemplateBlob);
    setReportTemplateUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [reportTemplateBlob]);

  useEffect(() => {
    if (!clinicLogoBlob) { setClinicLogoUrl(''); return undefined; }
    const url = URL.createObjectURL(clinicLogoBlob);
    setClinicLogoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [clinicLogoBlob]);

  const { data: historyData, isLoading: histLoading } = useQuery({
    queryKey: ['patient', selectedPatient?.id, 'visits'],
    queryFn: () => api.patients.getVisitHistory(selectedPatient.id),
    enabled: !!selectedPatient,
  });

  const patients = searchResults?.data?.patients || [];
  const visits = historyData?.data?.emr || historyData?.data?.visits || [];
  const queueObgynSheetPrint = (visit) => {
    const savedConsultation = visit.consultations?.find((entry) => entry.obgyn_data);
    setObgynPrintVisit(visit);
    setObgynPrintData(savedConsultation?.obgyn_data || {});
    setObgynPrintItems(visit.prescriptions?.flatMap((rx) => rx.items || []) || []);
    setObgynPreviousData(getLatestPreviousObgynData(visits, visit));
    setPrintDoctor(visit.doctor_name || user?.full_name || clinicProfile?.owner_name || '');
    setPrintDate(dayjs().format('DD/MM/YYYY'));
    setTimeout(() => printObgynSheet(), 120);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Patient Records')}</h1>

      <Input
        placeholder={t('Search patient by name, phone, or code...')}
        leftAddon={<Search size={14} />}
        value={search}
        onChange={e => { setSearch(e.target.value); setSelectedPatient(null); setSelectedVisitDetails(null); }}
      />

      {!selectedPatient && patients.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
          {patients.map(p => (
            <div
              key={p.id}
              className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              onClick={() => { setSelectedPatient(p); setSelectedVisitDetails(null); setSearch(''); }}
            >
              <div className="w-9 h-9 rounded-full bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center">
                <User size={16} className="text-primary-600 dark:text-primary-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{p.full_name}</p>
                <p className="text-xs text-slate-500">{t('Patient Code')}: <bdi dir="ltr" className="font-mono">{p.patient_code}</bdi> · {t('Age')} {p.age ?? '—'} · {p.phone || '—'}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedPatient && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedPatient.full_name}</h2>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                <span>{t('Age')}: {selectedPatient.age ?? '—'}</span>
                <span>{selectedPatient.phone}</span>
                <span>{t('Patient Code')}: <bdi dir="ltr" className="font-mono">{selectedPatient.patient_code}</bdi></span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              {canDeletePatient && <Button size="xs" variant="danger" leftIcon={<Trash2 size={13} />} loading={deletePatient.isPending} onClick={requestPatientDeletion}>{t('Delete Patient Record')}</Button>}
              <Button size="xs" variant="outline" leftIcon={<Printer size={13} />} onClick={queueReportPrint}>{t('Print Medical Report')}</Button>
              <button onClick={() => setSelectedPatient(null)} className="text-xs text-primary-600 hover:text-primary-800">← {t('Back')}</button>
            </div>
          </div>

          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <Clock size={14} /> {t('Visit Timeline')} ({visits.length} {t('visits')})
          </h3>

          {histLoading ? (
            <div className="text-center py-8 text-sm text-slate-400">{t('Loading history...')}</div>
          ) : visits.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              {t('No visit history found.')}
            </div>
          ) : (
            <div className="relative">
              <div className="absolute start-[15px] top-4 bottom-4 w-0.5 bg-slate-200 dark:bg-slate-700" />
              <div className="space-y-3 ps-10">
                {visits.map(v => (
                  <div key={v.id} onClick={() => setSelectedVisitDetails(v)} className="relative cursor-pointer bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 transition-colors hover:border-primary-300 hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                    <div className={`absolute -start-[30px] top-4 w-3 h-3 rounded-full border-2 border-white dark:border-slate-950 ${v.is_completed ? 'bg-green-500' : 'bg-primary-500'}`} />
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{formatDate(v.visit_date)}</p>
                        <p className="text-xs text-slate-500">{t(getVisitTypeLabel(v.visit_type))} · {v.doctor_name || t('N/A')}</p>
                      </div>
                      <div className="flex items-center gap-2 no-print">
                        <Button size="xs" variant="outline" leftIcon={<Eye size={12} />} onClick={(event) => { event.stopPropagation(); setSelectedVisitDetails(v); }}>{t('View details')}</Button>
                        {hasStructuredPrescription && <Button size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={(event) => { event.stopPropagation(); queueObgynSheetPrint(v); }}>{t('Print OB/GYN Sheet')}</Button>}
                        <Badge variant={v.is_completed ? 'success' : 'warning'} size="sm">
                          {t(v.is_completed ? 'Completed' : 'Active')}
                        </Badge>
                      </div>
                    </div>
                    {v.chief_complaint && <p className="text-xs text-slate-600 dark:text-slate-400"><strong>{t('Chief Complaint')}:</strong> {v.chief_complaint}</p>}
                    {v.diagnosis && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1"><strong>{t('Diagnosis')}:</strong> {v.diagnosis}</p>}
                    {v.clinical_notes && <p className="text-xs text-slate-500 mt-1 line-clamp-3">{v.clinical_notes}</p>}
                    {(v.gestational_age_weeks !== null && v.gestational_age_weeks !== undefined) && (
                      <p className="text-xs text-pink-600 dark:text-pink-400 mt-1">
                        {t('GA')}: {formatGestAge(v.gestational_age_weeks, v.gestational_age_days)}
                      </p>
                    )}
                    {v.prescriptions?.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-slate-500">
                            {t('Prescription')}: {v.prescriptions.flatMap(rx => rx.items || []).map(i => i.drug_name).join(', ')}
                          </p>
                          <div className="flex flex-wrap gap-2 no-print">
                            {v.prescriptions.map((rx) => <Button key={rx.id} size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={(event) => { event.stopPropagation(); queuePrescriptionPrint(rx, v); }}>{t('Print Prescription')}</Button>)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <Modal isOpen={Boolean(selectedVisitDetails)} onClose={() => setSelectedVisitDetails(null)} title={t('Visit Details')} size="xl">
            {selectedVisitDetails && <VisitDetails visit={selectedVisitDetails} t={t} />}
          </Modal>

          <div className="hidden" aria-hidden="true">
            <PrescriptionPrint ref={prescriptionRef} patient={historyData?.data?.patient || selectedPatient} visit={printVisit} obgynData={printObgynData} previousObgynData={printPreviousObgynData} items={printItems} doctor={printDoctor} clinic={clinicProfile} date={printDate} templateUrl={clinicProfile?.prescription_print_mode === 'clinic' ? prescriptionTemplateUrl : ''} templateLayout={prescriptionTemplateLayout} logoUrl={clinicLogoUrl} pageSize={clinicProfile?.prescription_paper_size || 'A5'} t={t} rtl={language === 'ar'} />
            <PatientReportPrint ref={reportRef} patient={historyData?.data?.patient || selectedPatient} visits={visits} clinic={clinicProfile} doctor={printDoctor} date={printDate} templateUrl={reportTemplateUrl} templateLayout={reportTemplateLayout} logoUrl={clinicLogoUrl} pageSize={clinicProfile?.report_paper_size || 'A4'} t={t} rtl={language === 'ar'} />
            {hasStructuredPrescription && <ObGynPrescriptionPrint ref={obgynPrintRef} patient={historyData?.data?.patient || selectedPatient} visit={obgynPrintVisit} data={obgynPrintData} previousData={obgynPreviousData} items={obgynPrintItems} clinic={clinicProfile} logoUrl={clinicLogoUrl} doctor={printDoctor} date={printDate} pageSize={clinicProfile?.prescription_paper_size || 'A5'} t={t} rtl={language === 'ar'} />}
          </div>
        </div>
      )}
    </div>
  );
}

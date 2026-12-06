/**
 * @file pages/doctor/History.jsx
 * @description Patient search and full EMR timeline viewer for doctors.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useReactToPrint } from 'react-to-print';
import dayjs from 'dayjs';
import { Search, User, Clock, Printer } from 'lucide-react';
import { api } from '../../api/index';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import PrescriptionPrint from '../../components/PrescriptionPrint';
import PatientReportPrint from '../../components/PatientReportPrint';
import ObGynPrescriptionPrint from '../../components/ObGynPrescriptionPrint';
import { useAuthStore } from '../../store/authStore';
import { formatDate, formatGestAge, getVisitTypeLabel } from '../../utils/formatters';
import { useLanguage } from '../../utils/LanguageContext';

export default function DoctorHistory() {
  const { t, language } = useLanguage();
  const { clinic, user } = useAuthStore();
  const [search, setSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [printItems, setPrintItems] = useState([]);
  const [printVisit, setPrintVisit] = useState(null);
  const [printDate, setPrintDate] = useState('');
  const [printDoctor, setPrintDoctor] = useState('');
  const [prescriptionTemplateUrl, setPrescriptionTemplateUrl] = useState('');
  const [reportTemplateUrl, setReportTemplateUrl] = useState('');
  const [clinicLogoUrl, setClinicLogoUrl] = useState('');
  const [obgynPrintVisit, setObgynPrintVisit] = useState(null);
  const [obgynPrintData, setObgynPrintData] = useState({});
  const [obgynPrintItems, setObgynPrintItems] = useState([]);
  const [obgynPreviousReport, setObgynPreviousReport] = useState(null);
  const prescriptionRef = useRef(null);
  const reportRef = useRef(null);
  const obgynPrintRef = useRef(null);

  const printPrescription = useReactToPrint({ content: () => prescriptionRef.current });
  const printReport = useReactToPrint({ content: () => reportRef.current });
  const printObgynSheet = useReactToPrint({ content: () => obgynPrintRef.current });

  const queuePrescriptionPrint = (rx, visit) => {
    setPrintItems(rx.items || []);
    setPrintVisit(visit);
    setPrintDate(dayjs().format('DD/MM/YYYY'));
    setPrintDoctor(visit.doctor_name || user?.full_name || clinicProfile?.owner_name || '');
    setTimeout(() => printPrescription(), 100);
  };

  const queueReportPrint = () => {
    setPrintDate(dayjs().format('DD/MM/YYYY'));
    setPrintDoctor(user?.full_name || clinicProfile?.owner_name || '');
    setTimeout(() => printReport(), 100);
  };

  const { data: searchResults } = useQuery({
    queryKey: ['patients', { search }],
    queryFn: () => api.patients.getAll({ search, limit: 12 }),
    enabled: search.length > 0,
  });

  const { data: clinicProfileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
  });
  const clinicProfile = clinicProfileData?.data || clinic;
  const hasProPrintDesign = ['pro', 'enterprise'].includes(clinicProfile?.plan_id);
  const parseLayout = (value) => { try { return value ? JSON.parse(value) : null; } catch { return null; } };
  const prescriptionTemplateLayout = parseLayout(clinicProfile?.prescription_template_layout_json);
  const reportTemplateLayout = parseLayout(clinicProfile?.report_template_layout_json);
  const { data: prescriptionTemplateBlob } = useQuery({
    queryKey: ['clinic', 'template', 'prescription'],
    queryFn: () => api.clinic.getPrintTemplate('prescription'),
    enabled: hasProPrintDesign && Boolean(clinicProfile?.has_prescription_template),
    staleTime: Infinity,
    retry: false,
  });
  const { data: reportTemplateBlob } = useQuery({
    queryKey: ['clinic', 'template', 'report'],
    queryFn: () => api.clinic.getPrintTemplate('report'),
    enabled: hasProPrintDesign && Boolean(clinicProfile?.has_report_template),
    staleTime: Infinity,
    retry: false,
  });
  const { data: clinicLogoBlob } = useQuery({
    queryKey: ['clinic', 'template', 'logo'],
    queryFn: () => api.clinic.getPrintTemplate('logo'),
    enabled: hasProPrintDesign && Boolean(clinicProfile?.has_clinic_logo),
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
    const previous = visits.find((entry) => entry.id !== visit.id && dayjs(entry.visit_date).isBefore(dayjs(visit.visit_date)) && entry.consultations?.some((entryConsultation) => entryConsultation.obgyn_data)) || null;
    setObgynPrintVisit(visit);
    setObgynPrintData(savedConsultation?.obgyn_data || {});
    setObgynPrintItems(visit.prescriptions?.flatMap((rx) => rx.items || []) || []);
    setObgynPreviousReport(previous);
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
        onChange={e => { setSearch(e.target.value); setSelectedPatient(null); }}
      />

      {!selectedPatient && patients.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
          {patients.map(p => (
            <div
              key={p.id}
              className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              onClick={() => { setSelectedPatient(p); setSearch(''); }}
            >
              <div className="w-9 h-9 rounded-full bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center">
                <User size={16} className="text-primary-600 dark:text-primary-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{p.full_name}</p>
                <p className="text-xs text-slate-500">{p.patient_code} · {t('Age')} {p.age ?? '?'} · {p.phone}</p>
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
                <span>{selectedPatient.patient_code}</span>
                <span>{t('Age')}: {selectedPatient.age ?? '?'}</span>
                <span>{t('Blood Type')}: {selectedPatient.blood_type || '?'}</span>
                <span>{selectedPatient.phone}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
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
              <div className="absolute left-4 top-4 bottom-4 w-0.5 bg-slate-200 dark:bg-slate-700" />
              <div className="space-y-3 pl-10">
                {visits.map(v => (
                  <div key={v.id} className="relative bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                    <div className={`absolute -left-6 top-4 w-3 h-3 rounded-full border-2 border-white dark:border-slate-950 ${v.is_completed ? 'bg-green-500' : 'bg-primary-500'}`} />
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{formatDate(v.visit_date)}</p>
                        <p className="text-xs text-slate-500">{t(getVisitTypeLabel(v.visit_type))} · {v.doctor_name || t('N/A')}</p>
                      </div>
                      <div className="flex items-center gap-2 no-print">
                        {hasProPrintDesign && <Button size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={() => queueObgynSheetPrint(v)}>{t('Print OB/GYN Sheet')}</Button>}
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
                            {v.prescriptions.map((rx) => <Button key={rx.id} size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={() => queuePrescriptionPrint(rx, v)}>{t('Print Prescription')}</Button>)}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="hidden" aria-hidden="true">
            <PrescriptionPrint ref={prescriptionRef} patient={historyData?.data?.patient || selectedPatient} visit={printVisit} items={printItems} doctor={printDoctor} clinic={clinicProfile} date={printDate} templateUrl={clinicProfile?.prescription_print_mode === 'clinic' ? prescriptionTemplateUrl : ''} templateLayout={prescriptionTemplateLayout} logoUrl={clinicLogoUrl} pageSize={clinicProfile?.prescription_paper_size || 'A5'} t={t} rtl={language === 'ar'} />
            <PatientReportPrint ref={reportRef} patient={historyData?.data?.patient || selectedPatient} visits={visits} clinic={clinicProfile} doctor={printDoctor} date={printDate} templateUrl={reportTemplateUrl} templateLayout={reportTemplateLayout} logoUrl={clinicLogoUrl} pageSize={clinicProfile?.report_paper_size || 'A4'} t={t} rtl={language === 'ar'} />
            {hasProPrintDesign && <ObGynPrescriptionPrint ref={obgynPrintRef} patient={historyData?.data?.patient || selectedPatient} visit={obgynPrintVisit} data={obgynPrintData} previousReport={obgynPreviousReport} items={obgynPrintItems} clinic={clinicProfile} logoUrl={clinicLogoUrl} doctor={printDoctor} date={printDate} pageSize={clinicProfile?.prescription_paper_size || 'A5'} t={t} rtl={language === 'ar'} />}
          </div>
        </div>
      )}
    </div>
  );
}

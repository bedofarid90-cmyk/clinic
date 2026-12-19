/**
 * @file pages/doctor/ConsultationPage.jsx
 * @description Full EMR consultation page — diagnosis, clinical notes, ultrasound report,
 * templates, operative notes, pregnancy calculator, e-prescription, and ultrasound attachments.
 */

import React, { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useDropzone } from 'react-dropzone';
import toast from 'react-hot-toast';
import { useReactToPrint } from 'react-to-print';
import {
  Save, CheckCircle, Printer, Upload, Baby,
  FileText, Pill, History, Paperclip, Plus, Trash2, Sparkles, ExternalLink,
} from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Textarea } from '../../components/ui/Textarea';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { usePregnancy } from '../../hooks/usePregnancy';
import { formatDate } from '../../utils/formatters';
import { clinicDate } from '../../utils/clinicTime';
import dayjs from 'dayjs';
import PrescriptionPrint from '../../components/PrescriptionPrint';
import ObGynSheetFields from '../../components/ObGynSheetFields';
import ObGynPrescriptionPrint from '../../components/ObGynPrescriptionPrint';
import MedicalReportPrint from '../../components/MedicalReportPrint';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { getMedicalHistoryEntries } from '../../utils/medicalHistory';
import { formatLastDelivery } from '../../utils/obgynPrescriptionHeader';
import { displayAttachmentFilename } from '../../utils/attachmentFilename';
import { getLatestPreviousObgynData } from '../../utils/obgynFollowUp';
import { getPatientAge } from '../../utils/patientAge';
import { getArabicDrugRegimen } from '../../utils/arabicDrugRegimen';

export default function ConsultationPage() {
  const { visitId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { t, language } = useLanguage();
  const confirm = useConfirm();
  const { clinic, user } = useAuthStore();
  const printRef = useRef();
  const obGynPrintRef = useRef();
  const reportPrintRef = useRef();
  const startedVisitRef = useRef(null);
  const completedObGynPrintRequest = useRef(0);

  const { calculateGestationalAge, calculateEDD, calculateEDDFromUltrasound } = usePregnancy();

  const [activeTab, setActiveTab] = useState('consultation');
  const [showDrugSearch, setShowDrugSearch] = useState(false);
  const [selectedDrug, setSelectedDrug] = useState(null);
  const [editingRxItemIndex, setEditingRxItemIndex] = useState(null);
  const [drugRegimenDraft, setDrugRegimenDraft] = useState({ default_dosage_ar: '', default_frequency_ar: '', default_duration_ar: '', default_instructions_ar: '' });
  const [showRxTemplateManager, setShowRxTemplateManager] = useState(false);
  const [showRxTemplateSave, setShowRxTemplateSave] = useState(false);
  const [rxTemplateName, setRxTemplateName] = useState('');
  const [editingRxTemplateId, setEditingRxTemplateId] = useState(null);
  const [templateTarget, setTemplateTarget] = useState(null); // 'ultrasound_report' | 'operative_notes'
  const [rxItems, setRxItems] = useState([]);
  const [printableItems, setPrintableItems] = useState([]);
  const [obgynPrintItems, setObgynPrintItems] = useState([]);
  const [obGynPrintRequest, setObGynPrintRequest] = useState(0);
  const [obgynData, setObgynData] = useState({ type: 'obs', labs: [], measurements: {}, gyn_findings: [], hsg_notes: '', lap_notes: '' });
  const [drugSearch, setDrugSearch] = useState('');
  const [usWeeks, setUsWeeks] = useState('');
  const [usDays, setUsDays] = useState('');
  const [attachmentNote, setAttachmentNote] = useState('');
  const [showReportModal, setShowReportModal] = useState(false);
  const [completionInProgress, setCompletionInProgress] = useState(false);
  const [reportTemplateId, setReportTemplateId] = useState('');
  const [reportFormValues, setReportFormValues] = useState({});
  const [reportToPrint, setReportToPrint] = useState(null);

  const { data: visitData, isLoading } = useQuery({
    queryKey: ['visit', visitId],
    queryFn: () => api.visits.getById(visitId),
  });

  const { data: clinicProfileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
  });
  const clinicProfile = clinicProfileData?.data || clinic;
  const hasClinicPrintDesign = clinicProfile?.plan_features?.includes('clinic_printing');
  const hasStructuredPrescription = clinicProfile?.plan_features?.includes('structured_obgyn_prescription');
  const hasDrugCatalogue = Boolean(clinicProfile?.plan_features?.includes('drugs') && clinicProfile?.enabled_features?.includes('drugs'));
  const hasClinicalTemplates = Boolean(clinicProfile?.plan_features?.includes('templates') && clinicProfile?.enabled_features?.includes('templates'));
  const parseLayout = (value) => { try { return value ? JSON.parse(value) : null; } catch { return null; } };
  const { data: logoBlob } = useQuery({
    queryKey: ['clinic', 'template', 'logo'],
    queryFn: () => api.clinic.getPrintTemplate('logo'),
    enabled: hasClinicPrintDesign && Boolean(clinicProfile?.has_clinic_logo),
    staleTime: Infinity,
    retry: false,
  });
  const [clinicLogoUrl, setClinicLogoUrl] = useState('');
  const { data: prescriptionTemplateBlob } = useQuery({
    queryKey: ['clinic', 'template', 'prescription'],
    queryFn: () => api.clinic.getPrintTemplate('prescription'),
    enabled: hasClinicPrintDesign && Boolean(clinicProfile?.has_prescription_template),
    staleTime: Infinity,
    retry: false,
  });
  const [prescriptionTemplateUrl, setPrescriptionTemplateUrl] = useState('');
  useEffect(() => {
    if (!logoBlob) { setClinicLogoUrl(''); return undefined; }
    const url = URL.createObjectURL(logoBlob);
    setClinicLogoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoBlob]);
  useEffect(() => {
    if (!prescriptionTemplateBlob) { setPrescriptionTemplateUrl(''); return undefined; }
    const url = URL.createObjectURL(prescriptionTemplateBlob);
    setPrescriptionTemplateUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [prescriptionTemplateBlob]);

  const visit = visitData?.data;
  const medicalHistoryEntries = getMedicalHistoryEntries(visit, t);
  const visitParaCount = visit?.para_first != null || visit?.para_second != null
    ? (Number(visit?.para_first) || 0) + (Number(visit?.para_second) || 0)
    : (visit?.para ?? 0);
  const consultation = visit?.consultation;
  const consultationVisit = visit ? {
    ...visit,
    hsg_notes: obgynData.hsg_notes ?? visit.hsg_notes,
    lap_notes: obgynData.lap_notes ?? visit.lap_notes,
  } : visit;

  const { data: patientHistoryData } = useQuery({
    queryKey: ['patient', visit?.patient_id, 'visits'],
    queryFn: () => api.patients.getVisitHistory(visit.patient_id),
    enabled: Boolean(visit?.patient_id && (hasStructuredPrescription || hasClinicPrintDesign)),
  });
  const previousObgynData = getLatestPreviousObgynData(patientHistoryData?.data?.emr, visit);

  useEffect(() => {
    if (!consultation) return;
    const saved = consultation.obgyn_data || {};
    setObgynData({
      type: 'obs', labs: [], other_lab: '', male_fetuses: '', female_fetuses: '', report_date: clinicDate(clinic?.timezone),
      measurements: {}, gyn_findings: [], gyn_notes: '', ultrasound_notes: '', ...saved,
      hsg_notes: visit?.hsg_notes || '', lap_notes: visit?.lap_notes || '',
    });
  }, [consultation?.id, consultation?.obgyn_data_json, clinic?.timezone, visit?.id]);

  const startConsult = useMutation({
    mutationFn: api.consultations.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['visit', visitId] }),
    onError: (error) => {
      if (error?.response?.data?.code === 'TRIAGE_LOCKED') {
        toast.error(t('This visit is currently being edited by another team member. Please try again after they finish.'), { duration: 8000 });
        navigate('/doctor/queue', { replace: true });
        return;
      }
      toast.error(error?.response?.data?.message || t('Could not start the consultation. Please try again.'));
    },
  });

  // React Query v5 compatible auto-start consultation
  useEffect(() => {
    if (visit && !visit.consultation && startedVisitRef.current !== visit.id && !startConsult.isPending) {
      startedVisitRef.current = visit.id;
      startConsult.mutate({ visit_id: visit.id });
    }
  }, [visit, startConsult]);

  const { register, handleSubmit, setValue, getValues, reset } = useForm({
    defaultValues: {
      diagnosis: '',
      clinical_notes: '',
      ultrasound_report: '',
      operative_notes: '',
      follow_up_date: '',
      follow_up_instructions: '',
    },
  });

  const handleObGynPrint = useReactToPrint({ content: () => obGynPrintRef.current });
  const handleMedicalReportPrint = useReactToPrint({ content: () => reportPrintRef.current });
  const triggerObGynPrint = () => {
    const itemsToPrint = rxItems.length ? rxItems : consultation?.prescriptions?.[0]?.items || [];
    if (clinicProfile?.prescription_print_mode === 'clinic' && prescriptionTemplateUrl) {
      triggerPrintWithItems(itemsToPrint);
      return;
    }
    setObgynPrintItems(itemsToPrint);
    setObGynPrintRequest((current) => current + 1);
  };
  useEffect(() => {
    if (obGynPrintRequest > 0 && completedObGynPrintRequest.current !== obGynPrintRequest) {
      completedObGynPrintRequest.current = obGynPrintRequest;
      handleObGynPrint();
    }
  }, [obGynPrintRequest, handleObGynPrint]);

  // Populate form when consultation loads
  useEffect(() => {
    if (consultation) {
      reset({
        diagnosis: consultation.diagnosis || '',
        clinical_notes: consultation.clinical_notes || '',
        ultrasound_report: consultation.ultrasound_report || '',
        operative_notes: consultation.operative_notes || '',
        follow_up_date: consultation.follow_up_date || '',
        follow_up_instructions: consultation.follow_up_instructions || '',
      });
    }
  }, [consultation?.id, reset]);

  const { data: templatesData } = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.templates.getAll(),
    enabled: hasClinicalTemplates,
  });

  const { data: drugsData } = useQuery({
    queryKey: ['drugs', 'search', drugSearch],
    queryFn: () => api.drugs.search(drugSearch, { limit: 100 }),
    enabled: hasDrugCatalogue && showDrugSearch && drugSearch.length > 0,
  });

  const { data: favData } = useQuery({
    queryKey: ['drugs', 'favorites'],
    queryFn: api.drugs.getFavorites,
    enabled: hasDrugCatalogue,
  });

  const { data: prescriptionTemplatesData } = useQuery({
    queryKey: ['prescription-templates'],
    queryFn: api.prescriptions.getTemplates,
  });

  const { data: drugAlternativesData, isLoading: alternativesLoading } = useQuery({
    queryKey: ['drug-alternatives', selectedDrug?.id],
    queryFn: () => api.drugs.getAlternatives(selectedDrug.id),
    enabled: Boolean(selectedDrug?.id),
  });

  const prescriptionTemplates = prescriptionTemplatesData?.data || [];

  const saveRxTemplate = useMutation({
    mutationFn: (payload) => editingRxTemplateId
      ? api.prescriptions.updateTemplate(editingRxTemplateId, payload)
      : api.prescriptions.createTemplate(payload),
    onSuccess: () => {
      toast.success(t(editingRxTemplateId ? 'Prescription template updated.' : 'Prescription template saved.'));
      qc.invalidateQueries({ queryKey: ['prescription-templates'] });
      setShowRxTemplateSave(false);
      setShowRxTemplateManager(false);
      setEditingRxTemplateId(null);
      setRxTemplateName('');
    },
    onError: (err) => toast.error(t(err?.response?.data?.message || 'Could not save prescription template.')),
  });

  const deleteRxTemplate = useMutation({
    mutationFn: api.prescriptions.deleteTemplate,
    onSuccess: () => {
      toast.success(t('Prescription template deleted.'));
      qc.invalidateQueries({ queryKey: ['prescription-templates'] });
    },
    onError: (err) => toast.error(t(err?.response?.data?.message || 'Could not delete prescription template.')),
  });

  const saveDrugRegimen = (drugId, payload) => api.drugs.saveRegimen(drugId, payload)
    .then(() => {
      qc.invalidateQueries({ queryKey: ['drugs'] });
      qc.invalidateQueries({ queryKey: ['drugs', 'favorites'] });
    });

  const openReusablePrescription = async (template) => {
    if (rxItems.length && !(await confirm(t('Replace the current draft with this saved prescription?')))) return;
    setRxItems((template.items || []).map((item) => ({ ...item })));
    setShowRxTemplateManager(false);
    toast.success(t('Prescription template loaded into the current draft.'));
  };

  const openTemplateForEditing = (template) => {
    setRxItems((template.items || []).map((item) => ({ ...item })));
    setEditingRxTemplateId(template.id);
    setRxTemplateName(template.name);
    setShowRxTemplateManager(false);
    setShowRxTemplateSave(true);
  };

  const submitReusablePrescription = () => {
    if (!rxItems.length) {
      toast.error(t('Add at least one medicine before saving a prescription template.'));
      return;
    }
    saveRxTemplate.mutate({ name: rxTemplateName.trim(), items: rxItems });
  };

  const addDrugToDraft = (drug) => {
    const nextItem = {
      drug_id: drug.id,
      drug_name: drug.trade_name_ar || drug.trade_name,
      generic_name: drug.generic_name || '',
      dosage: drug.default_dosage_ar || '',
      frequency: drug.default_frequency_ar || '',
      duration: drug.default_duration_ar || '',
      instructions: drug.default_instructions_ar || '',
    };
    setRxItems((prev) => editingRxItemIndex == null
      ? [...prev, nextItem]
      : prev.map((item, index) => index === editingRxItemIndex ? nextItem : item));
    setEditingRxItemIndex(null);
    setShowDrugSearch(false);
    setDrugSearch('');
    setSelectedDrug(null);
  };

  const openDrugSearch = () => {
    setEditingRxItemIndex(null);
    setSelectedDrug(null);
    setDrugSearch('');
    setShowDrugSearch(true);
  };

  const closeDrugSearch = () => {
    setShowDrugSearch(false);
    setDrugSearch('');
    setSelectedDrug(null);
    setEditingRxItemIndex(null);
  };

  const openDrugReplacement = (item, index) => {
    setEditingRxItemIndex(index);
    setSelectedDrug(null);
    setDrugRegimenDraft({ default_dosage_ar: '', default_frequency_ar: '', default_duration_ar: '', default_instructions_ar: '' });
    setDrugSearch(item.generic_name || item.drug_name || '');
    setShowDrugSearch(true);
  };

  const openFavoriteDrug = (drug) => {
    setEditingRxItemIndex(null);
    setDrugSearch(drug.generic_name || drug.trade_name || drug.trade_name_ar || '');
    setSelectedDrug(drug);
    setDrugRegimenDraft(getArabicDrugRegimen(drug));
    setShowDrugSearch(true);
  };

  const selectDrugForPrescription = (drug) => {
    setSelectedDrug(drug);
    setDrugRegimenDraft(getArabicDrugRegimen(drug));
  };

  const saveRegimenAndAddDrug = async () => {
    if (!selectedDrug) return;
    if (!Object.values(drugRegimenDraft).some((value) => String(value || '').trim())) {
      toast.error(t('Enter at least one Arabic regimen field before saving it for the clinic.'));
      return;
    }
    try {
      await saveDrugRegimen(selectedDrug.id, drugRegimenDraft);
      addDrugToDraft({ ...selectedDrug, ...drugRegimenDraft });
      toast.success(t('Arabic regimen saved for this clinic and added to the prescription.'));
    } catch (error) {
      toast.error(error?.response?.data?.message || t('Could not save Arabic regimen.'));
    }
  };

  const saveConsult = useMutation({
    mutationFn: (d) => api.consultations.update(consultation?.id, d),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to save')),
  });

  const consultationPayload = (values) => ({
    ...values,
    hsg_notes: obgynData.hsg_notes ?? visit?.hsg_notes ?? '',
    lap_notes: obgynData.lap_notes ?? visit?.lap_notes ?? '',
    ...(hasStructuredPrescription ? { obgyn_data: obgynData } : {}),
  });

  const savePrescription = useMutation({
    mutationFn: () => api.prescriptions.create({ consultation_id: consultation?.id, items: rxItems }),
    onSuccess: () => {
      toast.success(t('Patient prescription saved.'));
      setRxItems([]);
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to save prescription')),
  });

  const completeConsult = useMutation({
    mutationFn: () => api.consultations.complete(consultation?.id),
    onSuccess: () => {
      toast.success(t('Consultation completed!'));
      qc.invalidateQueries({ queryKey: ['queue'] });
      navigate('/doctor/queue');
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to complete')),
  });

  const finishConsultation = async () => {
    if (!consultation?.id || completionInProgress) return;
    if (rxItems.some((item) => !String(item.drug_name || '').trim())) {
      toast.error(t('Complete each medicine name before finishing the consultation.'));
      return;
    }
    if (!(await confirm(t('Save & complete this consultation?'), { tone: 'primary' }))) return;

    setCompletionInProgress(true);
    try {
      // Persist all consultation fields, including the current ultrasound follow-up,
      // before any transition to the completed state.
      await saveConsult.mutateAsync(consultationPayload(getValues()));

      // Prescription items that are still in the editor are unsaved drafts.
      // Store them before completing, then remove them from local draft state.
      if (rxItems.length > 0) {
        try {
          await api.prescriptions.create({ consultation_id: consultation.id, items: rxItems });
          setRxItems([]);
          qc.invalidateQueries({ queryKey: ['visit', visitId] });
        } catch (error) {
          toast.error(error?.response?.data?.message || t('Failed to save prescription'));
          return;
        }
      }

      await completeConsult.mutateAsync();
    } catch {
      // saveConsult and completeConsult show their own localized error messages.
    } finally {
      setCompletionInProgress(false);
    }
  };

  const uploadMutation = useMutation({
    mutationFn: api.uploads.uploadUltrasound,
    onSuccess: () => {
      toast.success(t('Ultrasound file uploaded!'));
      setAttachmentNote('');
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Upload failed')),
  });

  const deleteUploadMutation = useMutation({
    mutationFn: api.uploads.delete,
    onSuccess: () => {
      toast.success(t('Attachment deleted'));
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Delete failed')),
  });

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'], 'image/bmp': ['.bmp'], 'image/tiff': ['.tif', '.tiff'], 'application/pdf': ['.pdf'] },
    maxSize: 20 * 1024 * 1024,
    onDrop: (acceptedFiles) => {
      acceptedFiles.forEach((file) => {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('visit_id', visit.id);
        fd.append('patient_id', visit.patient_id);
        if (consultation?.id) fd.append('consultation_id', consultation.id);
        if (attachmentNote) fd.append('notes', attachmentNote);
        uploadMutation.mutate(fd);
      });
    },
  });

  const handlePrint = useReactToPrint({ content: () => printRef.current });

  const triggerPrintWithItems = (itemsToPrint) => {
    setPrintableItems(itemsToPrint);
    setTimeout(() => handlePrint(), 100);
  };

  const lmpDate = visit?.lmp_date;
  const todayInClinic = clinicDate(clinic?.timezone);
  const patientAge = getPatientAge(visit, todayInClinic);
  const gestAge = lmpDate ? calculateGestationalAge(lmpDate, todayInClinic) : null;
  const edd = lmpDate ? calculateEDD(lmpDate) : null;
  const usEDD = (usWeeks && visit) ? calculateEDDFromUltrasound(todayInClinic, parseInt(usWeeks, 10), parseInt(usDays || '0', 10)) : null;

  if (isLoading) return <div className="flex items-center justify-center h-64 text-slate-400 text-sm">{t('Loading consultation...')}</div>;
  if (!visit) return <div className="text-center py-12 text-slate-400">{t('Visit not found.')}</div>;

  const TABS = [
    { id: 'consultation', label: hasStructuredPrescription ? t('Prescription') : t('Consultation'), icon: FileText },
    ...(!hasStructuredPrescription ? [{ id: 'prescription', label: t('Prescription'), icon: Pill }] : []),
    { id: 'pregnancy',    label: t('Pregnancy'),    icon: Baby },
    { id: 'history',      label: t('EMR History'),  icon: History },
    { id: 'attachments',  label: `${t('Attachments')} (${visit.attachments?.length || 0})`, icon: Paperclip },
  ];

  const allTemplates = templatesData?.data || [];
  const printableReportTemplates = allTemplates.filter((item) => Number(item.is_report_template) === 1);
  const selectedReportTemplate = printableReportTemplates.find((item) => String(item.id) === String(reportTemplateId));
  const reportTokens = [...new Map(Array.from(selectedReportTemplate?.content?.matchAll(/\{\{([a-zA-Z0-9_]+)(?:\|([^{}]+))?\}\}/g) || [], (match) => [match[1], { key: match[1], label: match[2]?.trim() || match[1].replace(/_/g, ' ') }])).values()];
  const automaticReportFields = ['patient_name', 'patient_code', 'age', 'clinic_name', 'doctor_name', 'date', 'gestational_age', 'edd'];
  const selectReportTemplate = (id) => {
    const selected = printableReportTemplates.find((item) => String(item.id) === String(id));
    setReportTemplateId(String(id));
    const isLeaveTemplate = /\{\{leave_duration(?:\||\}\})/.test(selected?.content || '') || /\{\{leave_unit(?:\||\}\})/.test(selected?.content || '');
    setReportFormValues(isLeaveTemplate ? { leave_duration: '', leave_unit: 'يوم', recommendation: '' } : {});
  };
  const printSelectedMedicalReport = () => {
    if (!selectedReportTemplate) return;
    const autoValues = {
      patient_name: visit?.full_name || '—', patient_code: '', age: patientAge ?? '—',
      clinic_name: clinicProfile?.name || 'العيادة', doctor_name: visit?.doctor_name || user?.full_name || clinicProfile?.owner_name || 'الطبيب',
      date: dayjs(todayInClinic).locale('ar').format('DD/MM/YYYY'),
      gestational_age: gestAge ? `${gestAge.weeks} أسبوعًا و${gestAge.days} يومًا` : 'غير مسجل',
      edd: edd?.edd ? dayjs(edd.edd).locale('ar').format('DD/MM/YYYY') : 'غير مسجل',
    };
    if (reportTokens.some(({ key }) => key === 'leave_unit') && reportTokens.some(({ key }) => key === 'leave_duration')) {
      const duration = Number(reportFormValues.leave_duration);
      const isMonth = reportFormValues.leave_unit === 'شهر';
      autoValues.leave_unit = duration === 1 ? (isMonth ? 'شهر واحد' : 'يوم واحد')
        : duration === 2 ? (isMonth ? 'شهران' : 'يومان')
          : `${duration} ${isMonth ? 'أشهر' : 'أيام'}`;
    }
    if (reportTokens.some(({ key }) => key === 'leave_duration') && (!Number.isInteger(Number(reportFormValues.leave_duration)) || Number(reportFormValues.leave_duration) < 1)) {
      toast.error(t('Enter a valid leave duration.'));
      return;
    }
    const missingField = reportTokens.find(({ key }) => !automaticReportFields.includes(key) && key !== 'recommendation' && !String(reportFormValues[key] || '').trim());
    if (missingField) {
      toast.error(t('Fill all report fields before printing.'));
      return;
    }
    const content = selectedReportTemplate.content.replace(/\{\{([a-zA-Z0-9_]+)(?:\|[^{}]+)?\}\}/g, (_match, key) => {
      if (key === 'patient_code') return '';
      const value = autoValues[key] ?? reportFormValues[key];
      return String(value ?? '').trim() || '—';
    });
    setReportToPrint({ title: selectedReportTemplate.title, content, date: autoValues.date });
    setShowReportModal(false);
    setTimeout(() => handleMedicalReportPrint(), 150);
  };
  const filteredTemplates = templateTarget
    ? allTemplates.filter(t => t.category === templateTarget || t.category === 'general')
    : [];
  const printableRxItems = rxItems.length ? rxItems : consultation?.prescriptions?.[0]?.items || [];
  const drugSearchResults = (drugsData?.data || []).filter((drug) => {
    if (editingRxItemIndex == null) return true;
    const original = rxItems[editingRxItemIndex];
    const originalGeneric = String(original?.generic_name || '').trim().toLocaleLowerCase();
    const candidateGeneric = String(drug.generic_name || '').trim().toLocaleLowerCase();
    if (!originalGeneric || !candidateGeneric || originalGeneric !== candidateGeneric) return false;
    return original?.drug_id != null ? drug.id !== original.drug_id
      : String(drug.trade_name_ar || drug.trade_name).toLowerCase() !== String(original?.drug_name || '').toLowerCase();
  });

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Patient Header */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{visit.full_name}</h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
              <span>{t('Age')}: {patientAge ?? '—'}</span>
              <span>{t('Date of Birth')}: {visit.date_of_birth || '—'}</span>
              <span>{t('Phone')}: {visit.phone || '—'}</span>
              <span>{t('Address')}: {visit.address || '—'}</span>
              {visit.bp_systolic != null && visit.bp_diastolic != null && <span>{t('BP')}: {visit.bp_systolic}/{visit.bp_diastolic}</span>}
              {visit.weight_kg != null && <span>{t('Weight (kg)')}: {visit.weight_kg}</span>}
              {visit.pulse_bpm != null && <span>{t('Pulse (bpm)')}: {visit.pulse_bpm}</span>}
              {visit.temperature_celsius != null && <span>{t('Temperature (°C)')}: {visit.temperature_celsius}</span>}
              {visit.gravida !== null && visit.gravida !== undefined && (
                <span>{t('Pregnancies (G)')}: {visit.gravida} · {t('Births (P)')}: {visitParaCount} · {t('Abortions (A)')}: {visit.abortions ?? 0} · {t('Ectopic Pregnancies (E)')}: {visit.ectopic_pregnancies ?? 0} · {t('Living Children (L)')}: {visit.living_children_male != null || visit.living_children_female != null ? `M${visit.living_children_male ?? 0}/F${visit.living_children_female ?? 0}` : visit.living_children ?? 0}</span>
              )}
              <span>{t('Last Delivery Interval (LD)')}: {formatLastDelivery(visit)}</span>
              <span>{t('Last Menstrual Period (LMP)')}: {visit.lmp_date || '—'}</span>
              {visit.chief_complaint && <span>{t('Chief Complaint')}: {visit.chief_complaint}</span>}
              {visit.triage_notes && <span>{t('Initial Examination Notes / Other Comments')}: {visit.triage_notes}</span>}
            </div>
            {gestAge && (
              <Badge variant="purple" className="mt-1.5" dot>
                {t('Pregnant')}: {gestAge.formatted} · {t('EDD')}: {edd?.eddFormatted}
              </Badge>
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" variant="outline" leftIcon={<Printer size={14} />} onClick={() => {
              const firstReport = printableReportTemplates[0];
              if (firstReport) selectReportTemplate(firstReport.id);
              setShowReportModal(true);
            }}>{t('Print Medical Report')}</Button>
            <Button
              size="sm" variant="outline" leftIcon={<Save size={14} />}
              loading={saveConsult.isPending}
              disabled={!consultation?.id}
              onClick={handleSubmit(d => saveConsult.mutate(consultationPayload(d), { onSuccess: () => toast.success(t('Notes saved.')) }))}
            >
              {t('Save Notes')}
            </Button>
            {hasStructuredPrescription && (
              <Button
                size="sm" variant="secondary" leftIcon={<Printer size={14} />}
                onClick={triggerObGynPrint}
              >
                {t('Print Prescription')}
              </Button>
            )}
            {consultation && !consultation.is_completed && (
              <Button
                size="sm" variant="success" leftIcon={<CheckCircle size={14} />}
                loading={completionInProgress || completeConsult.isPending}
                disabled={completionInProgress || saveConsult.isPending || savePrescription.isPending}
                onClick={finishConsultation}
              >
                {t('Complete')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:grid-cols-2">
        <Textarea
          label={t('HSG Notes')}
          rows={2}
          maxLength={4000}
          value={obgynData.hsg_notes ?? visit.hsg_notes ?? ''}
          onChange={(event) => setObgynData((current) => ({ ...current, hsg_notes: event.target.value }))}
        />
        <Textarea
          label={t('Lap Notes')}
          rows={2}
          maxLength={4000}
          value={obgynData.lap_notes ?? visit.lap_notes ?? ''}
          onChange={(event) => setObgynData((current) => ({ ...current, lap_notes: event.target.value }))}
        />
        <p className="text-xs text-slate-500 sm:col-span-2">{t('Changes to HSG and Lap notes are saved with consultation notes or when the consultation is completed.')}</p>
      </section>

      {medicalHistoryEntries.length > 0 && !hasStructuredPrescription && <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
        <h2 className="mb-3 text-sm font-bold text-slate-800 dark:text-slate-100">{t('Patient Medical History')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {medicalHistoryEntries.map(({ field, label, value }) => <div key={field} className="min-w-0 rounded-lg bg-white/80 p-3 text-sm dark:bg-slate-900/70">
            <strong className="mb-1 block text-slate-700 dark:text-slate-300">{label}</strong>
            <p className="whitespace-pre-wrap break-words text-slate-600 dark:text-slate-400">{value}</p>
          </div>)}
        </div>
      </section>}

      {/* Tab Navigation */}
      <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl overflow-x-auto">
        {TABS.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-primary-600 dark:text-primary-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Icon size={13} />{tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab: Consultation Notes */}
      {activeTab === 'consultation' && (
        hasStructuredPrescription ? (
          <div className="space-y-4 animate-fade-in">
            <ObGynSheetFields
              value={obgynData}
              onChange={setObgynData}
              t={t}
              visit={consultationVisit}
              patient={patientHistoryData?.data?.patient || visit}
              clinic={clinicProfile}
              logoUrl={clinicLogoUrl}
              previousData={previousObgynData}
              printItems={printableRxItems}
              draftItems={rxItems}
              prescriptionActions={<>
                <Button size="xs" variant="outline" leftIcon={<Save size={12} />} disabled={!rxItems.length} onClick={() => { setEditingRxTemplateId(null); setRxTemplateName(''); setShowRxTemplateSave(true); }}>{t('Save prescription template')}</Button>
                <Button size="xs" variant="secondary" onClick={() => setShowRxTemplateManager(true)}>{t('Manage prescription templates')} ({prescriptionTemplates.length})</Button>
              </>}
              onEditPrescription={openDrugSearch}
              onChangePrescriptionDrugItem={openDrugReplacement}
              onUpdatePrescriptionItem={(index, field, value) => setRxItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item))}
              onRemovePrescriptionItem={(index) => setRxItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}
              onSavePrescription={() => savePrescription.mutate()}
              onPrintPrescription={triggerObGynPrint}
              isSavingPrescription={savePrescription.isPending}
              canSavePrescription={Boolean(consultation?.id)}
            />
            <details className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <summary className="cursor-pointer text-sm font-semibold">{t('Additional Clinical Notes')}</summary>
              <div className="mt-4 space-y-3">
                <Textarea label={t('Diagnosis')} autoResize rows={2} placeholder={t('Primary diagnosis...')} {...register('diagnosis')} />
                <Textarea label={t('Clinical Notes')} autoResize rows={3} placeholder={t('Clinical findings, examination...')} {...register('clinical_notes')} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{t('Ultrasound Report')}</span>
                  {hasClinicalTemplates && <button type="button" onClick={() => setTemplateTarget('ultrasound_report')} className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1"><Sparkles size={12} /> {t('Insert Template')}</button>}
                </div>
                <Textarea autoResize rows={3} placeholder={t('Ultrasound findings...')} {...register('ultrasound_report')} />
                <Textarea label={t('Operative Notes')} autoResize rows={3} placeholder={t('Procedure notes...')} {...register('operative_notes')} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input label={t('Follow-up Date')} type="date" {...register('follow_up_date')} />
                  <Textarea label={t('Follow-up Instructions')} rows={2} {...register('follow_up_instructions')} />
                </div>
              </div>
            </details>
          </div>
        ) : (
          <div className="space-y-4 animate-fade-in bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
            <Textarea label={t('Diagnosis')} autoResize rows={2} placeholder={t('Primary diagnosis...')} {...register('diagnosis')} />
            <Textarea label={t('Clinical Notes')} autoResize rows={4} placeholder={t('Clinical findings, examination...')} {...register('clinical_notes')} />
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('Ultrasound Report')}</span>
                {hasClinicalTemplates && <button type="button" onClick={() => setTemplateTarget('ultrasound_report')} className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1"><Sparkles size={12} /> {t('Insert Template')}</button>}
              </div>
              <Textarea autoResize rows={5} placeholder={t('Ultrasound findings...')} {...register('ultrasound_report')} />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('Operative Notes')}</span>
                {hasClinicalTemplates && <button type="button" onClick={() => setTemplateTarget('operative_notes')} className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1"><Sparkles size={12} /> {t('Insert Template')}</button>}
              </div>
              <Textarea autoResize rows={4} placeholder={t('Procedure notes...')} {...register('operative_notes')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label={t('Follow-up Date')} type="date" {...register('follow_up_date')} />
              <Textarea label={t('Follow-up Instructions')} rows={2} {...register('follow_up_instructions')} />
            </div>
          </div>
        )
      )}

      {/* Tab: e-Prescription */}
      {activeTab === 'prescription' && !hasStructuredPrescription && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Prescription Builder')}</h2>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="outline" leftIcon={<Plus size={13} />} onClick={() => hasDrugCatalogue
                ? openDrugSearch()
                : setRxItems((current) => [...current, { drug_name: '', generic_name: '', dosage: '', frequency: '', duration: '', instructions: '', is_custom: true }])}>
                {t(hasDrugCatalogue ? 'Add Drug' : 'Add Custom Medication')}
              </Button>
              <Button
                size="sm"
                leftIcon={<Save size={13} />}
                loading={savePrescription.isPending}
                disabled={rxItems.length === 0 || rxItems.some((item) => !String(item.drug_name || '').trim()) || !consultation?.id}
                onClick={() => savePrescription.mutate()}
              >
                {t('Save Patient Rx')}
              </Button>
              <Button size="sm" variant="outline" leftIcon={<Save size={13} />} disabled={!rxItems.length} onClick={() => { setEditingRxTemplateId(null); setRxTemplateName(''); setShowRxTemplateSave(true); }}>{t('Save prescription template')}</Button>
              <Button size="sm" variant="secondary" onClick={() => setShowRxTemplateManager(true)}>{t('Manage prescription templates')} ({prescriptionTemplates.length})</Button>
              {rxItems.length > 0 && (
                <Button size="sm" variant="secondary" leftIcon={<Printer size={13} />} onClick={() => triggerPrintWithItems(rxItems)}>
                  {t('Print Draft')}
                </Button>
              )}
              {hasStructuredPrescription && <Button size="sm" variant="outline" leftIcon={<Printer size={13} />} onClick={triggerObGynPrint}>{t('Print Prescription')}</Button>}
            </div>
          </div>

          {favData?.data && favData.data.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">{t('Clinic Favorites (One-Click Add)')}</p>
              <div className="flex flex-wrap gap-1.5">
                {favData.data.map(drug => (
                  <button
                    key={drug.id}
                    type="button"
                    onClick={() => openFavoriteDrug(drug)}
                    className="text-xs px-2.5 py-1 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 rounded-full hover:bg-primary-100 border border-primary-200 dark:border-primary-800 transition-colors"
                  >
                    + {drug.trade_name_ar || drug.trade_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {rxItems.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
              {t('Add a medication to begin the prescription.')}
            </div>
          ) : (
            <div className="space-y-2">
              {rxItems.map((item, idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-3 flex gap-3 items-center">
                  <div className="flex-1 grid grid-cols-1 md:grid-cols-5 gap-2">
                    <div>
                      {item.is_custom ? <input className="w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800" value={item.drug_name || ''} placeholder={t('Medication name')} onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, drug_name: e.target.value } : it))} /> : <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{item.drug_name}</p>}
                      {item.generic_name && <p className="text-xs text-slate-400">{item.generic_name}</p>}
                      {item.drug_id && <button type="button" className="mt-1 text-[10px] text-primary-700 underline dark:text-primary-300" onClick={() => openDrugReplacement(item, idx)}>{t('Show alternatives / change medicine')}</button>}
                      {!item.dosage && !item.frequency && !item.duration && <p className="mt-1 text-[10px] text-amber-700 dark:text-amber-300">{t('Enter the patient-specific regimen in Arabic.')}</p>}
                    </div>
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.dosage || ''}
                      dir="auto"
                      placeholder={t('Dosage')}
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, dosage: e.target.value } : it))}
                    />
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.frequency || ''}
                      dir="auto"
                      placeholder={t('Frequency')}
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, frequency: e.target.value } : it))}
                    />
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.duration || ''}
                      dir="auto"
                      placeholder={t('Duration')}
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, duration: e.target.value } : it))}
                    />
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.instructions || ''}
                      dir="auto"
                      placeholder={t('Use Instructions')}
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, instructions: e.target.value } : it))}
                    />
                  </div>
                  <button type="button" onClick={() => setRxItems(prev => prev.filter((_, i) => i !== idx))} className="text-red-400 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Saved Prescriptions for this Consultation */}
          {consultation?.prescriptions?.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-700">
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{t('Prescription history')}</h3>
              {consultation.prescriptions.map((rx) => (
                <div key={rx.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-slate-500">Rx #{rx.id} · {dayjs(rx.prescribed_at).format('DD MMM YYYY HH:mm')}</span>
                    <Button size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={() => triggerPrintWithItems(rx.items || [])}>
                      {t('Print A5')}
                    </Button>
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {(rx.items || []).map((it, idx) => (
                      <li key={idx}>• <strong>{it.drug_name}</strong> — {[it.dosage, it.frequency, it.duration].filter(Boolean).join(' · ')}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

        </div>
      )}

      <Modal isOpen={showReportModal} onClose={() => setShowReportModal(false)} title={t('Print Medical Report')} size="md">
        <div className="space-y-4">
          {printableReportTemplates.length === 0 ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-200">{t('No printable report templates are available. Ask the lead doctor to add one in Medical Reports.')}</p>
          ) : <>
            <Select
              label={t('Report Type')}
              value={reportTemplateId}
              options={printableReportTemplates.map((item) => ({ value: String(item.id), label: item.title }))}
              onChange={(event) => selectReportTemplate(event.target.value)}
            />
            {reportTokens.filter(({ key }) => !automaticReportFields.includes(key)).map(({ key, label }) => key === 'leave_unit' ? (
              <Select key={key} label={t(label)} value={reportFormValues[key] || 'يوم'} options={[{ value: 'يوم', label: t('Days') }, { value: 'شهر', label: t('Months') }]} onChange={(event) => setReportFormValues((current) => ({ ...current, [key]: event.target.value }))} />
            ) : (
              <Input key={key} label={t(label)} dir="rtl" type={key === 'leave_duration' ? 'number' : 'text'} min={key === 'leave_duration' ? 1 : undefined} required={key !== 'recommendation'} value={reportFormValues[key] || ''} onChange={(event) => setReportFormValues((current) => ({ ...current, [key]: event.target.value }))} />
            ))}
            <p className="text-xs text-slate-500">{t('Patient name, clinic, doctor and date are filled from the current visit. Review the report before signing it.')}</p>
          </>}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setShowReportModal(false)}>{t('Cancel')}</Button>
            <Button type="button" leftIcon={<Printer size={14} />} disabled={!selectedReportTemplate} onClick={printSelectedMedicalReport}>{t('Print Report')}</Button>
          </div>
        </div>
      </Modal>

      <div className="hidden" aria-hidden="true">
        <MedicalReportPrint ref={reportPrintRef} patient={visit} clinic={clinicProfile} doctor={visit.doctor_name || user?.full_name} date={reportToPrint?.date} title={reportToPrint?.title} content={reportToPrint?.content} logoUrl={clinicLogoUrl} pageSize={clinicProfile?.report_paper_size || 'A4'} />
        <PrescriptionPrint
          ref={printRef}
          patient={visit}
          items={printableItems}
          doctor={visit.doctor_name || user?.full_name}
          clinic={clinicProfile}
          templateUrl={clinicProfile?.prescription_print_mode === 'clinic' ? prescriptionTemplateUrl : ''}
          templateLayout={parseLayout(clinicProfile?.prescription_template_layout_json)}
          date={dayjs(todayInClinic).format('DD MMM YYYY')}
          logoUrl={clinicLogoUrl}
          visit={consultationVisit}
          obgynData={obgynData}
          previousObgynData={previousObgynData}
          pageSize={clinicProfile?.prescription_paper_size || 'A5'}
          t={t}
          rtl={language === 'ar'}
        />
        {hasStructuredPrescription && <ObGynPrescriptionPrint
          ref={obGynPrintRef}
          patient={visit}
          visit={consultationVisit}
          data={obgynData}
          previousData={previousObgynData}
          items={obgynPrintItems}
          clinic={clinicProfile}
          logoUrl={clinicLogoUrl}
          doctor={visit.doctor_name || user?.full_name}
          date={dayjs(todayInClinic).format('DD/MM/YYYY')}
          pageSize={clinicProfile?.prescription_paper_size || 'A5'}
          t={t}
          rtl={language === 'ar'}
        />}
      </div>

      {/* Tab: Pregnancy Calculator */}
      {activeTab === 'pregnancy' && (
        <div className="space-y-4 animate-fade-in">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('Pregnancy Calculator')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">{t('By LMP')}</h3>
              <p className="text-xs text-slate-500 mb-1">{t('LMP Date')}: <strong>{lmpDate ? formatDate(lmpDate) : t('Not recorded')}</strong></p>
              {gestAge ? (
                <div className="space-y-2 mt-3">
                  <div className="bg-primary-50 dark:bg-primary-900/20 rounded-lg p-3">
                    <p className="text-2xl font-bold text-primary-700 dark:text-primary-300">{gestAge.formatted}</p>
                    <p className="text-xs text-primary-600 dark:text-primary-400 mt-0.5">{t('Gestational Age')}</p>
                  </div>
                  <div className="bg-pink-50 dark:bg-pink-900/20 rounded-lg p-3">
                    <p className="text-lg font-bold text-pink-700 dark:text-pink-300">{edd?.eddFormatted}</p>
                    <p className="text-xs text-pink-600 dark:text-pink-400">{t('Estimated Due Date (EDD)')}</p>
                  </div>
                </div>
              ) : <p className="text-sm text-slate-400 mt-4">{t('Enter LMP date in triage to calculate.')}</p>}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">{t('By Ultrasound Dating')}</h3>
              <div className="flex gap-2 items-end">
                <Input label={t('GA Weeks')} type="number" min="0" max="42" value={usWeeks} onChange={e => setUsWeeks(e.target.value)} placeholder="12" />
                <Input label={t('GA Days')} type="number" min="0" max="6" value={usDays} onChange={e => setUsDays(e.target.value)} placeholder="3" />
              </div>
              {usEDD && (
                <div className="mt-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg p-3">
                  <p className="text-lg font-bold text-purple-700 dark:text-purple-300">{usEDD.eddFormatted}</p>
                  <p className="text-xs text-purple-600 dark:text-purple-400">{t('EDD by US')} · {t('Conceptual LMP')}: {formatDate(usEDD.conceptualLmp)}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab: EMR History */}
      {activeTab === 'history' && <EMRHistory patientId={visit.patient_id} />}

      {/* Tab: Ultrasound Attachments */}
      {activeTab === 'attachments' && (
        <div className="space-y-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
            <Input
              label={t('Scan Note (Optional)')}
              placeholder={t('e.g. 12-week NT ultrasound scan...')}
              value={attachmentNote}
              onChange={e => setAttachmentNote(e.target.value)}
            />
            <div
              {...getRootProps()}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                isDragActive
                  ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                  : 'border-slate-300 dark:border-slate-700 hover:border-primary-400'
              }`}
            >
              <input {...getInputProps()} />
              <Upload size={28} className="mx-auto mb-2 text-slate-400" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {uploadMutation.isPending ? t('Uploading...') : t('Drag & drop ultrasound images or PDFs, or click to select')}
              </p>
              <p className="text-xs text-slate-400 mt-1">{t('JPEG, PNG, WEBP, TIFF, PDF up to 20 MB')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(visit.attachments || []).map((att) => {
              const isPdf = att.mime_type === 'application/pdf' || att.original_filename?.toLowerCase().endsWith('.pdf');
              return (
                <div key={att.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
                  <AuthenticatedAttachment attachment={att} isPdf={isPdf} />
                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate" dir="auto">{displayAttachmentFilename(att.original_filename)}</p>
                      {att.notes && <p className="text-xs text-slate-400 truncate">{att.notes}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={async () => { if (await confirm(t('Delete this attachment?'))) deleteUploadMutation.mutate(att.id); }}
                      className="text-red-400 hover:text-red-600 p-1 shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Drug Search Modal */}
      <Modal isOpen={showDrugSearch && hasDrugCatalogue} onClose={closeDrugSearch} title={t(editingRxItemIndex == null ? 'Add Drug' : 'Choose replacement medicine')} size="lg">
        <div className="space-y-3">
          <Input placeholder={t('Search trade or generic name...')} value={drugSearch} onChange={e => setDrugSearch(e.target.value)} autoFocus />
          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {drugSearchResults.map(drug => (
              <div
                key={drug.id}
                className={`flex items-center justify-between p-3 rounded-lg cursor-pointer border ${selectedDrug?.id === drug.id ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20' : 'border-transparent bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'}`}
                onClick={() => selectDrugForPrescription(drug)}
              >
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{drug.trade_name_ar || drug.trade_name}</p>
                  <p className="text-xs text-slate-400">{[drug.trade_name_ar ? drug.trade_name : '', drug.generic_name, drug.strength, drug.form, drug.search_alias_ar ? `${t('Arabic search alias')}: ${drug.search_alias_ar}` : ''].filter(Boolean).join(' · ')}</p>
                  {Object.values(getArabicDrugRegimen(drug)).some(Boolean) && <p dir="rtl" className="mt-1 text-xs text-teal-700 dark:text-teal-300">{Object.values(getArabicDrugRegimen(drug)).filter(Boolean).join(' · ')}</p>}
                </div>
                <Badge variant="default" size="sm">{drug.category}</Badge>
              </div>
            ))}
            {drugSearch.length > 0 && drugSearchResults.length === 0 && (
              <p className="text-center text-sm text-slate-400 py-4">{t(editingRxItemIndex == null ? 'No drugs found for' : (rxItems[editingRxItemIndex]?.generic_name ? 'No other catalog medicine matches this active ingredient.' : 'This medicine has no recorded active ingredient, so verified alternatives cannot be listed.'))}{editingRxItemIndex == null ? ` "${drugSearch}"` : ''}</p>
            )}
          </div>
          {selectedDrug && <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900 dark:bg-teal-950/20">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-slate-100">{selectedDrug.trade_name_ar || selectedDrug.trade_name}</h3>
                <p className="text-xs text-slate-500">{selectedDrug.generic_name || t('Generic name not entered')} · {selectedDrug.strength || '—'} · {selectedDrug.form || '—'}</p>
              </div>
              <Button size="sm" onClick={() => addDrugToDraft({ ...selectedDrug, ...drugRegimenDraft })}>{t('Add medicine')}</Button>
            </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('Medicine defaults are filled from the catalog in Arabic. Review and adjust them for this patient before prescribing.')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['default_dosage_ar', 'Dosage'], ['default_frequency_ar', 'Frequency'],
                ['default_duration_ar', 'Duration'], ['default_instructions_ar', 'Use Instructions'],
              ].map(([field, label]) => <Input key={field} label={t(label)} dir="rtl" value={drugRegimenDraft[field]} onChange={(event) => setDrugRegimenDraft((current) => ({ ...current, [field]: event.target.value }))} />)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold">{t('Alternative medicines')}</p>
                <p className="text-[11px] text-slate-500">{t('Alternatives use the same active ingredient. Strength and form can differ; verify them before selecting.')}</p>
              </div>
              <Button size="xs" variant="outline" onClick={saveRegimenAndAddDrug}>{t('Save Arabic regimen for this clinic')}</Button>
            </div>
            {alternativesLoading ? <p className="text-xs text-slate-500">{t('Loading alternatives...')}</p> : drugAlternativesData?.data?.length ? (
              <div className="flex flex-wrap gap-2">
                {drugAlternativesData.data.map((alternative) => <button key={alternative.id} type="button" onClick={() => selectDrugForPrescription(alternative)} className={`rounded-lg border px-2.5 py-1.5 text-xs ${selectedDrug.id === alternative.id ? 'border-primary-400 bg-white text-primary-700' : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>
                  {alternative.trade_name_ar || alternative.trade_name} · {alternative.strength || '—'} · {alternative.form || '—'}{alternative.search_alias_ar ? ` · ${t('Arabic search alias')}: ${alternative.search_alias_ar}` : ''}{Object.values(getArabicDrugRegimen(alternative)).some(Boolean) && <span dir="rtl" className="ms-1 text-slate-500">· {Object.values(getArabicDrugRegimen(alternative)).filter(Boolean).join('، ')}</span>}
                </button>)}
              </div>
            ) : <p className="text-xs text-slate-500">{t('No other medicine with this active ingredient is registered in the clinic catalog yet. Add its trade name to the medicine database with the same generic name to list it here.')}</p>}
          </div>}
        </div>
      </Modal>

      <Modal isOpen={showRxTemplateSave} onClose={() => { setShowRxTemplateSave(false); setEditingRxTemplateId(null); }} title={t(editingRxTemplateId ? 'Edit prescription template' : 'Save prescription template')} size="md">
        <div className="space-y-4">
          <Input label={t('Prescription name')} dir="auto" required maxLength={120} value={rxTemplateName} onChange={(event) => setRxTemplateName(event.target.value)} placeholder={t('Example: Follow-up visit')} />
          <p className="text-xs text-slate-500">{t('This saves the medicines and Arabic instructions for this clinic. Patient-specific fields can still be adjusted before saving the visit prescription.')}</p>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button variant="secondary" onClick={() => { setShowRxTemplateSave(false); setEditingRxTemplateId(null); }}>{t('Cancel')}</Button>
            <Button loading={saveRxTemplate.isPending} disabled={!rxTemplateName.trim() || !rxItems.length} onClick={submitReusablePrescription}>{t(editingRxTemplateId ? 'Update prescription template' : 'Save prescription template')}</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={showRxTemplateManager} onClose={() => setShowRxTemplateManager(false)} title={t('Prescription templates')} size="lg">
        <div className="space-y-3">
          {!prescriptionTemplates.length ? <p className="py-8 text-center text-sm text-slate-500">{t('No prescription templates saved for this clinic yet.')}</p> : prescriptionTemplates.map((template) => <div key={template.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-semibold">{template.name}</h3><p className="text-xs text-slate-500">{(template.items || []).map((item) => item.drug_name).join(' · ')}</p></div>
              <div className="flex flex-wrap gap-2">
                <Button size="xs" onClick={() => openReusablePrescription(template)}>{t('Use')}</Button>
                <Button size="xs" variant="outline" onClick={() => openTemplateForEditing(template)}>{t('Edit')}</Button>
                <Button size="xs" variant="danger" loading={deleteRxTemplate.isPending} onClick={async () => { if (await confirm(t('Delete this prescription template?'))) deleteRxTemplate.mutate(template.id); }}>{t('Delete')}</Button>
              </div>
            </div>
          </div>)}
        </div>
      </Modal>

      {/* Template Picker Modal */}
      <Modal isOpen={!!templateTarget} onClose={() => setTemplateTarget(null)} title={t('Insert Clinical Template')} size="md">
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {filteredTemplates.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">{t('No templates found for this section.')}</p>
          ) : (
            filteredTemplates.map(template => (
              <div
                key={template.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-primary-400 cursor-pointer transition-colors"
                onClick={() => {
                  const current = getValues(templateTarget) || '';
                  setValue(templateTarget, current ? `${current}\n\n${template.content}` : template.content);
                  setTemplateTarget(null);
                  toast.success(`${t('Inserted')} "${template.title}"`);
                }}
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{template.title}</p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 whitespace-pre-line">{template.content}</p>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}

function AuthenticatedAttachment({ attachment, isPdf }) {
  const { t, language } = useLanguage();
  const [fileUrl, setFileUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl;
    api.uploads.getFile(attachment.id)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setFileUrl(objectUrl);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id]);

  if (failed) return <div className="h-40 flex items-center justify-center text-xs text-red-500">{t('Unable to load attachment')}</div>;
  if (isPdf) {
    return (
      <a href={fileUrl || undefined} target="_blank" rel="noreferrer" className="h-40 flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-800 text-primary-600">
        <FileText size={32} />
        <span className="text-xs mt-2 flex items-center gap-1">{fileUrl ? t('Open PDF') : t('Loading PDF…')} {fileUrl && <ExternalLink size={12} />}</span>
      </a>
    );
  }
  return fileUrl
    ? <a href={fileUrl} target="_blank" rel="noreferrer" className="block h-40 bg-slate-100 dark:bg-slate-800 overflow-hidden"><img src={fileUrl} alt={displayAttachmentFilename(attachment.original_filename)} className="w-full h-full object-cover" /></a>
    : <div className="h-40 flex items-center justify-center text-xs text-slate-400">{t('Loading image…')}</div>;
}

function EMRHistory({ patientId }) {
  const { t, language } = useLanguage();
  const { data, isLoading } = useQuery({
    queryKey: ['patient', patientId, 'visits'],
    queryFn: () => api.patients.getVisitHistory(patientId),
  });
  const visits = data?.data?.emr || data?.data?.visits || [];
  if (isLoading) return <div className="text-center py-8 text-sm text-slate-400">{t('Loading history...')}</div>;
  if (visits.length === 0) return <div className="text-center py-8 text-sm text-slate-400">{t('No previous visit history.')}</div>;

  return (
    <div className="space-y-3 animate-fade-in">
      <h2 className="font-semibold text-slate-900 dark:text-slate-100">{t('EMR Timeline')}</h2>
      {visits.map(v => (
        <div key={v.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center justify-between gap-4 mb-2">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{formatDate(v.visit_date)}</p>
              <p className="text-xs text-slate-500">{t(v.visit_type?.replace(/_/g, ' ') || 'Visit')} · {v.doctor_name || t('Doctor')}</p>
            </div>
            {v.is_completed ? <Badge variant="success" size="sm" dot>{t('Completed')}</Badge> : <Badge variant="warning" size="sm">{t('Active')}</Badge>}
          </div>
          {v.chief_complaint && <p className="text-xs text-slate-600 dark:text-slate-400"><strong>{t('Chief Complaint')}:</strong> {v.chief_complaint}</p>}
          {v.diagnosis && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1"><strong>{t('Diagnosis')}:</strong> {v.diagnosis}</p>}
          {v.clinical_notes && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{v.clinical_notes}</p>}
          {v.prescriptions?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              {v.prescriptions.map(rx => (
                <div key={rx.id}>
                  <strong>{t('Prescription')}:</strong> {(rx.items || []).map(i => i.drug_name).join(', ')}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

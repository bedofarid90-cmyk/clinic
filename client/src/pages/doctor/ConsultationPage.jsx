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
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { usePregnancy } from '../../hooks/usePregnancy';
import { formatDate } from '../../utils/formatters';
import dayjs from 'dayjs';
import PrescriptionPrint from '../../components/PrescriptionPrint';

export default function ConsultationPage() {
  const { visitId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { clinic, user } = useAuthStore();
  const printRef = useRef();
  const startedVisitRef = useRef(null);

  const { calculateGestationalAge, calculateEDD, calculateEDDFromUltrasound } = usePregnancy();

  const [activeTab, setActiveTab] = useState('consultation');
  const [showDrugSearch, setShowDrugSearch] = useState(false);
  const [templateTarget, setTemplateTarget] = useState(null); // 'ultrasound_report' | 'operative_notes'
  const [rxItems, setRxItems] = useState([]);
  const [printableItems, setPrintableItems] = useState([]);
  const [drugSearch, setDrugSearch] = useState('');
  const [usWeeks, setUsWeeks] = useState('');
  const [usDays, setUsDays] = useState('');
  const [attachmentNote, setAttachmentNote] = useState('');

  const { data: visitData, isLoading } = useQuery({
    queryKey: ['visit', visitId],
    queryFn: () => api.visits.getById(visitId),
  });

  const visit = visitData?.data;
  const consultation = visit?.consultation;

  const startConsult = useMutation({
    mutationFn: api.consultations.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['visit', visitId] }),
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
  });

  const { data: drugsData } = useQuery({
    queryKey: ['drugs', 'search', drugSearch],
    queryFn: () => api.drugs.search(drugSearch),
    enabled: showDrugSearch && drugSearch.length > 0,
  });

  const { data: favData } = useQuery({
    queryKey: ['drugs', 'favorites'],
    queryFn: api.drugs.getFavorites,
  });

  const saveConsult = useMutation({
    mutationFn: (d) => api.consultations.update(consultation?.id, d),
    onSuccess: () => {
      toast.success('Notes saved.');
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to save'),
  });

  const savePrescription = useMutation({
    mutationFn: () => api.prescriptions.create({ consultation_id: consultation?.id, items: rxItems }),
    onSuccess: () => {
      toast.success('Prescription saved.');
      setRxItems([]);
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to save prescription'),
  });

  const completeConsult = useMutation({
    mutationFn: () => api.consultations.complete(consultation?.id),
    onSuccess: () => {
      toast.success('Consultation completed!');
      qc.invalidateQueries({ queryKey: ['queue'] });
      navigate('/doctor/queue');
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to complete'),
  });

  const uploadMutation = useMutation({
    mutationFn: api.uploads.uploadUltrasound,
    onSuccess: () => {
      toast.success('Ultrasound file uploaded!');
      setAttachmentNote('');
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Upload failed'),
  });

  const deleteUploadMutation = useMutation({
    mutationFn: api.uploads.delete,
    onSuccess: () => {
      toast.success('Attachment deleted');
      qc.invalidateQueries({ queryKey: ['visit', visitId] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Delete failed'),
  });

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff'], 'application/pdf': ['.pdf'] },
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
  const gestAge = lmpDate ? calculateGestationalAge(lmpDate) : null;
  const edd = lmpDate ? calculateEDD(lmpDate) : null;
  const usEDD = (usWeeks && visit) ? calculateEDDFromUltrasound(dayjs().format('YYYY-MM-DD'), parseInt(usWeeks, 10), parseInt(usDays || '0', 10)) : null;

  if (isLoading) return <div className="flex items-center justify-center h-64 text-slate-400 text-sm">Loading consultation...</div>;
  if (!visit) return <div className="text-center py-12 text-slate-400">Visit not found.</div>;

  const TABS = [
    { id: 'consultation', label: 'Consultation', icon: FileText },
    { id: 'prescription', label: 'Prescription', icon: Pill },
    { id: 'pregnancy',    label: 'Pregnancy',    icon: Baby },
    { id: 'history',      label: 'EMR History',  icon: History },
    { id: 'attachments',  label: `Attachments (${visit.attachments?.length || 0})`, icon: Paperclip },
  ];

  const allTemplates = templatesData?.data || [];
  const filteredTemplates = templateTarget
    ? allTemplates.filter(t => t.category === templateTarget || t.category === 'general')
    : [];

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Patient Header */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">{visit.full_name}</h1>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
              <span>{visit.patient_code}</span>
              <span>Age: {visit.age ?? '?'}</span>
              <span>Blood: {visit.blood_type || '?'}</span>
              {visit.bp_systolic && <span>BP: {visit.bp_systolic}/{visit.bp_diastolic}</span>}
              {visit.weight_kg && <span>Wt: {visit.weight_kg} kg</span>}
              {visit.gravida !== null && visit.gravida !== undefined && (
                <span>G{visit.gravida} P{visit.para ?? 0} A{visit.abortions ?? 0}</span>
              )}
              {visit.chief_complaint && <span>CC: {visit.chief_complaint}</span>}
            </div>
            {gestAge && (
              <Badge variant="purple" className="mt-1.5" dot>
                Pregnant: {gestAge.formatted} · EDD: {edd?.eddFormatted}
              </Badge>
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button
              size="sm" variant="outline" leftIcon={<Save size={14} />}
              loading={saveConsult.isPending}
              disabled={!consultation?.id}
              onClick={handleSubmit(d => saveConsult.mutate(d))}
            >
              Save Notes
            </Button>
            {consultation && !consultation.is_completed && (
              <Button
                size="sm" variant="success" leftIcon={<CheckCircle size={14} />}
                loading={completeConsult.isPending}
                onClick={() => {
                  if (confirm('Save & complete this consultation?')) {
                    saveConsult.mutate(getValues(), {
                      onSuccess: () => completeConsult.mutate(),
                    });
                  }
                }}
              >
                Complete
              </Button>
            )}
          </div>
        </div>
      </div>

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
        <div className="space-y-4 animate-fade-in bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
          <Textarea label="Diagnosis" autoResize rows={2} placeholder="Primary diagnosis..." {...register('diagnosis')} />
          <Textarea label="Clinical Notes" autoResize rows={4} placeholder="Clinical findings, examination..." {...register('clinical_notes')} />

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Ultrasound Report</span>
              <button
                type="button"
                onClick={() => setTemplateTarget('ultrasound_report')}
                className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1"
              >
                <Sparkles size={12} /> Insert Template
              </button>
            </div>
            <Textarea autoResize rows={5} placeholder="Ultrasound findings..." {...register('ultrasound_report')} />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Operative Notes</span>
              <button
                type="button"
                onClick={() => setTemplateTarget('operative_notes')}
                className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1"
              >
                <Sparkles size={12} /> Insert Template
              </button>
            </div>
            <Textarea autoResize rows={4} placeholder="Procedure notes..." {...register('operative_notes')} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Follow-up Date" type="date" {...register('follow_up_date')} />
            <Textarea label="Follow-up Instructions" rows={2} {...register('follow_up_instructions')} />
          </div>
        </div>
      )}

      {/* Tab: e-Prescription */}
      {activeTab === 'prescription' && (
        <div className="space-y-4 animate-fade-in">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">Prescription Builder</h2>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" leftIcon={<Plus size={13} />} onClick={() => setShowDrugSearch(true)}>
                Add Drug
              </Button>
              <Button
                size="sm"
                leftIcon={<Save size={13} />}
                loading={savePrescription.isPending}
                disabled={rxItems.length === 0 || !consultation?.id}
                onClick={() => savePrescription.mutate()}
              >
                Save Rx
              </Button>
              {rxItems.length > 0 && (
                <Button size="sm" variant="secondary" leftIcon={<Printer size={13} />} onClick={() => triggerPrintWithItems(rxItems)}>
                  Print Draft
                </Button>
              )}
            </div>
          </div>

          {favData?.data && favData.data.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-500 mb-2">Clinic Favorites (One-Click Add)</p>
              <div className="flex flex-wrap gap-1.5">
                {favData.data.map(drug => (
                  <button
                    key={drug.id}
                    type="button"
                    onClick={() => setRxItems(prev => [...prev, {
                      drug_name: drug.trade_name,
                      generic_name: drug.generic_name,
                      dosage: drug.default_dosage || '',
                      frequency: drug.default_frequency || '',
                      duration: drug.default_duration || '',
                      instructions: '',
                    }])}
                    className="text-xs px-2.5 py-1 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 rounded-full hover:bg-primary-100 border border-primary-200 dark:border-primary-800 transition-colors"
                  >
                    + {drug.trade_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {rxItems.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
              No items in draft. Click "Add Drug" or a favorite above.
            </div>
          ) : (
            <div className="space-y-2">
              {rxItems.map((item, idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-3 flex gap-3 items-center">
                  <div className="flex-1 grid grid-cols-1 md:grid-cols-4 gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{item.drug_name}</p>
                      {item.generic_name && <p className="text-xs text-slate-400">{item.generic_name}</p>}
                    </div>
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.dosage || ''}
                      placeholder="Dosage"
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, dosage: e.target.value } : it))}
                    />
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.frequency || ''}
                      placeholder="Frequency"
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, frequency: e.target.value } : it))}
                    />
                    <input
                      className="text-xs border border-slate-200 dark:border-slate-600 rounded px-2 py-1.5 bg-white dark:bg-slate-800"
                      value={item.duration || ''}
                      placeholder="Duration"
                      onChange={e => setRxItems(prev => prev.map((it, i) => i === idx ? { ...it, duration: e.target.value } : it))}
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
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Saved Prescriptions</h3>
              {consultation.prescriptions.map((rx) => (
                <div key={rx.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-slate-500">Rx #{rx.id} · {dayjs(rx.prescribed_at).format('DD MMM YYYY HH:mm')}</span>
                    <Button size="xs" variant="outline" leftIcon={<Printer size={12} />} onClick={() => triggerPrintWithItems(rx.items || [])}>
                      Print A5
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

          <div className="hidden">
            <PrescriptionPrint
              ref={printRef}
              patient={visit}
              items={printableItems}
              doctor={visit.doctor_name || user?.full_name}
              clinic={clinic}
              date={dayjs().format('DD MMM YYYY')}
            />
          </div>
        </div>
      )}

      {/* Tab: Pregnancy Calculator */}
      {activeTab === 'pregnancy' && (
        <div className="space-y-4 animate-fade-in">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100">Pregnancy Calculator</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">By LMP</h3>
              <p className="text-xs text-slate-500 mb-1">LMP Date: <strong>{lmpDate ? formatDate(lmpDate) : 'Not recorded'}</strong></p>
              {gestAge ? (
                <div className="space-y-2 mt-3">
                  <div className="bg-primary-50 dark:bg-primary-900/20 rounded-lg p-3">
                    <p className="text-2xl font-bold text-primary-700 dark:text-primary-300">{gestAge.formatted}</p>
                    <p className="text-xs text-primary-600 dark:text-primary-400 mt-0.5">Gestational Age</p>
                  </div>
                  <div className="bg-pink-50 dark:bg-pink-900/20 rounded-lg p-3">
                    <p className="text-lg font-bold text-pink-700 dark:text-pink-300">{edd?.eddFormatted}</p>
                    <p className="text-xs text-pink-600 dark:text-pink-400">Estimated Due Date (EDD)</p>
                  </div>
                </div>
              ) : <p className="text-sm text-slate-400 mt-4">Enter LMP date in triage to calculate.</p>}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-3">By Ultrasound Dating</h3>
              <div className="flex gap-2 items-end">
                <Input label="GA Weeks" type="number" min="0" max="42" value={usWeeks} onChange={e => setUsWeeks(e.target.value)} placeholder="12" />
                <Input label="GA Days" type="number" min="0" max="6" value={usDays} onChange={e => setUsDays(e.target.value)} placeholder="3" />
              </div>
              {usEDD && (
                <div className="mt-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg p-3">
                  <p className="text-lg font-bold text-purple-700 dark:text-purple-300">{usEDD.eddFormatted}</p>
                  <p className="text-xs text-purple-600 dark:text-purple-400">EDD by US · Conceptual LMP: {formatDate(usEDD.conceptualLmp)}</p>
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
              label="Scan Note (Optional)"
              placeholder="e.g. 12-week NT ultrasound scan..."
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
                {uploadMutation.isPending ? 'Uploading...' : 'Drag & drop ultrasound images or PDFs, or click to select'}
              </p>
              <p className="text-xs text-slate-400 mt-1">JPEG, PNG, WEBP, TIFF, PDF up to 20 MB</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(visit.attachments || []).map((att) => {
              const fileUrl = api.uploads.getFileUrl(att.id);
              const isPdf = att.mime_type === 'application/pdf' || att.original_filename?.toLowerCase().endsWith('.pdf');
              return (
                <div key={att.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col">
                  {isPdf ? (
                    <a href={fileUrl} target="_blank" rel="noreferrer" className="h-40 flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-800 text-primary-600">
                      <FileText size={32} />
                      <span className="text-xs mt-2 flex items-center gap-1">Open PDF <ExternalLink size={12} /></span>
                    </a>
                  ) : (
                    <a href={fileUrl} target="_blank" rel="noreferrer" className="block h-40 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <img src={fileUrl} alt={att.original_filename} className="w-full h-full object-cover" />
                    </a>
                  )}
                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{att.original_filename}</p>
                      {att.notes && <p className="text-xs text-slate-400 truncate">{att.notes}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => { if (confirm('Delete this attachment?')) deleteUploadMutation.mutate(att.id); }}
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
      <Modal isOpen={showDrugSearch} onClose={() => { setShowDrugSearch(false); setDrugSearch(''); }} title="Add Drug" size="lg">
        <div className="space-y-3">
          <Input placeholder="Search trade or generic name..." value={drugSearch} onChange={e => setDrugSearch(e.target.value)} autoFocus />
          <div className="max-h-80 overflow-y-auto space-y-1.5">
            {(drugsData?.data || []).map(drug => (
              <div
                key={drug.id}
                className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                onClick={() => {
                  setRxItems(prev => [...prev, {
                    drug_name: drug.trade_name,
                    generic_name: drug.generic_name,
                    dosage: drug.default_dosage || '',
                    frequency: drug.default_frequency || '',
                    duration: drug.default_duration || '',
                    instructions: '',
                  }]);
                  setShowDrugSearch(false);
                  setDrugSearch('');
                }}
              >
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{drug.trade_name}</p>
                  <p className="text-xs text-slate-400">{drug.generic_name} · {drug.strength} · {drug.form}</p>
                </div>
                <Badge variant="default" size="sm">{drug.category}</Badge>
              </div>
            ))}
            {drugSearch.length > 0 && (!drugsData?.data || drugsData.data.length === 0) && (
              <p className="text-center text-sm text-slate-400 py-4">No drugs found for "{drugSearch}"</p>
            )}
          </div>
        </div>
      </Modal>

      {/* Template Picker Modal */}
      <Modal isOpen={!!templateTarget} onClose={() => setTemplateTarget(null)} title="Insert Clinical Template" size="md">
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {filteredTemplates.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">No templates found for this section.</p>
          ) : (
            filteredTemplates.map(t => (
              <div
                key={t.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-primary-400 cursor-pointer transition-colors"
                onClick={() => {
                  const current = getValues(templateTarget) || '';
                  setValue(templateTarget, current ? `${current}\n\n${t.content}` : t.content);
                  setTemplateTarget(null);
                  toast.success(`Inserted "${t.title}"`);
                }}
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.title}</p>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 whitespace-pre-line">{t.content}</p>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}

function EMRHistory({ patientId }) {
  const { data, isLoading } = useQuery({
    queryKey: ['patient', patientId, 'visits'],
    queryFn: () => api.patients.getVisitHistory(patientId),
  });
  const visits = data?.data?.emr || data?.data?.visits || [];
  if (isLoading) return <div className="text-center py-8 text-sm text-slate-400">Loading history...</div>;
  if (visits.length === 0) return <div className="text-center py-8 text-sm text-slate-400">No previous visit history.</div>;

  return (
    <div className="space-y-3 animate-fade-in">
      <h2 className="font-semibold text-slate-900 dark:text-slate-100">EMR Timeline</h2>
      {visits.map(v => (
        <div key={v.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center justify-between gap-4 mb-2">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{formatDate(v.visit_date)}</p>
              <p className="text-xs text-slate-500">{v.visit_type?.replace(/_/g, ' ') || 'Visit'} · {v.doctor_name || 'Doctor'}</p>
            </div>
            {v.is_completed ? <Badge variant="success" size="sm" dot>Completed</Badge> : <Badge variant="warning" size="sm">Active</Badge>}
          </div>
          {v.chief_complaint && <p className="text-xs text-slate-600 dark:text-slate-400"><strong>CC:</strong> {v.chief_complaint}</p>}
          {v.diagnosis && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1"><strong>Dx:</strong> {v.diagnosis}</p>}
          {v.clinical_notes && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{v.clinical_notes}</p>}
          {v.prescriptions?.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              {v.prescriptions.map(rx => (
                <div key={rx.id}>
                  <strong>Rx:</strong> {(rx.items || []).map(i => i.drug_name).join(', ')}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

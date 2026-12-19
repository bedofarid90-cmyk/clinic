/**
 * @file pages/doctor/Templates.jsx
 * @description Clinic-managed clinical text and printable medical report templates.
 */

import React, { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Plus, FileText, Trash2, Edit2 } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { useLanguage } from '../../utils/LanguageContext';
import { useConfirm } from '../../components/ui/ConfirmProvider';
import { useAuthStore } from '../../store/authStore';

const TEMPLATE_CATEGORIES = [
  { value: 'ultrasound_report', label: 'Ultrasound Report' },
  { value: 'operative_notes',   label: 'Operative Notes' },
  { value: 'prescription',      label: 'Prescription' },
  { value: 'general',           label: 'General' },
];

const AUTOMATIC_FIELDS = [
  { key: 'patient_name', label: 'Patient name', ar: 'اسم المريضة' },
  { key: 'clinic_name', label: 'Clinic name', ar: 'اسم العيادة' },
  { key: 'doctor_name', label: 'Doctor name', ar: 'الطبيب المعالج' },
  { key: 'date', label: 'Report date', ar: 'تاريخ التقرير' },
  { key: 'age', label: 'Patient age', ar: 'عمر المريضة' },
  { key: 'gestational_age', label: 'Gestational age', ar: 'عمر الحمل' },
  { key: 'edd', label: 'Expected delivery date', ar: 'موعد الولادة المتوقع' },
];

const FIELD_MARKERS = Object.fromEntries(AUTOMATIC_FIELDS.flatMap(({ key, label, ar }) => [[label, key], [ar, key]]));

function toFriendlyContent(content = '', language = 'en') {
  return content.replace(/\{\{([a-zA-Z0-9_]+)(?:\|([^{}]+))?\}\}/g, (_match, key, customLabel) => {
    const field = AUTOMATIC_FIELDS.find((item) => item.key === key);
    if (field) return `【${language === 'ar' ? field.ar : field.label}】`;
    if (customLabel) return `【${language === 'ar' ? 'حقل يملؤه الطبيب' : 'Doctor field'}: ${customLabel.trim()}】`;
    if (key === 'patient_code') return `【${language === 'ar' ? 'رقم ملف المريضة' : 'Patient file number'}】`;
    return `【${language === 'ar' ? 'تفصيل تلقائي' : 'Other detail'}: ${key.replace(/_/g, ' ')}】`;
  });
}

function toPreviewContent(content = '', language = 'en') {
  return content.replace(/\{\{([a-zA-Z0-9_]+)(?:\|([^{}]+))?\}\}/g, (_match, key, customLabel) => {
    const field = AUTOMATIC_FIELDS.find((item) => item.key === key);
    if (field) return language === 'ar' ? `${field.ar} (يُدرج تلقائيًا)` : `${field.label} (filled automatically)`;
    if (customLabel) return language === 'ar' ? `${customLabel.trim()} (يملؤها الطبيب)` : `${customLabel.trim()} (entered by the doctor)`;
    if (key === 'patient_code') return '';
    return language === 'ar' ? `بيانات ${key.replace(/_/g, ' ')}` : key.replace(/_/g, ' ');
  });
}

function toStoredContent(content = '') {
  let customIndex = 0;
  return content
    .replace(/【(?:Doctor field|حقل يملؤه الطبيب):\s*([^】]+)】/g, (_match, label) => `{{doctor_field_${++customIndex}|${label.trim()}}}`)
    .replace(/【(?:Other detail|تفصيل تلقائي):\s*([^】]+)】/g, (_match, key) => `{{${key.trim().replace(/\s+/g, '_')}}}`)
    .replace(/【([^】]+)】/g, (match, label) => {
      const key = FIELD_MARKERS[label.trim()];
      if (key) return `{{${key}}}`;
      if (['Patient file number', 'رقم ملف المريضة'].includes(label.trim())) return '';
      return match;
    });
}

export default function DoctorTemplates() {
  const qc = useQueryClient();
  const { t, language } = useLanguage();
  const { user } = useAuthStore();
  const confirm = useConfirm();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const contentRef = useRef(null);

  const { data, isLoading } = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.templates.getAll(),
  });
  const { data: hiddenData } = useQuery({
    queryKey: ['templates', 'hidden'],
    queryFn: api.templates.getHidden,
    enabled: showHidden,
  });

  const { register, handleSubmit, reset, getValues, setValue, formState: { errors } } = useForm({
    defaultValues: { category: 'ultrasound_report', is_report_template: false },
  });
  const contentRegistration = register('content', { required: t('Content required') });

  const close = () => {
    setShowModal(false);
    setEditing(null);
    setNewFieldLabel('');
    reset({ title: '', category: 'ultrasound_report', content: '', is_report_template: false });
  };

  const saveMutation = useMutation({
    mutationFn: (payload) => editing ? api.templates.update(editing.id, payload) : api.templates.create(payload),
    onSuccess: () => {
      toast.success(t(editing ? 'Template updated' : 'Template created'));
      qc.invalidateQueries({ queryKey: ['templates'] });
      close();
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Save failed')),
  });

  const deleteMutation = useMutation({
    mutationFn: api.templates.delete,
    onSuccess: (response) => {
      toast.success(t(response.hidden ? 'Template hidden for this clinic' : 'Template deleted'));
      qc.invalidateQueries({ queryKey: ['templates'] });
      qc.invalidateQueries({ queryKey: ['templates', 'hidden'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Delete failed')),
  });

  const hideMutation = useMutation({
    mutationFn: api.templates.hide,
    onSuccess: () => {
      toast.success(t('Template hidden for this clinic'));
      qc.invalidateQueries({ queryKey: ['templates'] });
      qc.invalidateQueries({ queryKey: ['templates', 'hidden'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Action failed')),
  });

  const restoreMutation = useMutation({
    mutationFn: api.templates.restore,
    onSuccess: () => {
      toast.success(t('Template restored'));
      qc.invalidateQueries({ queryKey: ['templates'] });
      qc.invalidateQueries({ queryKey: ['templates', 'hidden'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Action failed')),
  });

  const copyMutation = useMutation({
    mutationFn: api.templates.copy,
    onSuccess: (response) => {
      const copy = response.data;
      setEditing(copy);
      reset({ ...copy, content: toFriendlyContent(copy.content, language), is_report_template: Boolean(copy.is_report_template) });
      setShowModal(true);
      qc.invalidateQueries({ queryKey: ['templates'] });
      toast.success(t('Starter template copied. You can now edit it for this clinic.'));
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not customize template')),
  });

  const insertMarker = (marker) => {
    const content = getValues('content') || '';
    const input = contentRef.current;
    const start = input?.selectionStart ?? content.length;
    const end = input?.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${marker}${content.slice(end)}`;
    setValue('content', next, { shouldDirty: true, shouldValidate: true });
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + marker.length, start + marker.length);
    });
  };

  const templates = data?.data || [];
  const hiddenTemplates = (hiddenData?.data || []).filter((item) => !item.is_report_template || user?.role === 'main_doctor');

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Medical Reports')}</h1>
          <p className="text-sm text-slate-500">{t('Manage clinic medical report templates')}</p>
        </div>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => { setEditing(null); setNewFieldLabel(''); reset({ title: '', category: 'ultrasound_report', content: '', is_report_template: false }); setShowModal(true); }}>
          {t('New Template')}
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-sm text-slate-400">{t('Loading templates...')}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map(template => {
            const isSystem = !template.clinic_id;
            return (
              <div key={template.id} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <FileText size={16} className="text-primary-600 shrink-0" />
                      <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">{template.title}</h3>
                    </div>
                    <Badge variant={isSystem ? 'default' : 'primary'} size="sm">
                      {t(isSystem ? 'Starter' : (template.source_template_id ? 'Clinic copy' : 'Custom'))}
                    </Badge>
                    {template.is_report_template === 1 && <Badge variant="success" size="sm">{t('Printable Report')}</Badge>}
                  </div>
                  <p className="text-xs text-slate-500 mb-2 capitalize">{t(template.category.replace(/_/g, ' '))}</p>
                  <p dir="auto" className="text-sm leading-6 text-slate-600 dark:text-slate-300 whitespace-pre-wrap bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3 max-h-40 overflow-y-auto">
                    {toPreviewContent(template.content, language)}
                  </p>
                </div>

                {isSystem ? (!template.is_report_template || user?.role === 'main_doctor') && (
                  <>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <Button size="sm" variant="outline" loading={copyMutation.isPending} onClick={() => copyMutation.mutate(template.id)}>{t('Customize for this clinic')}</Button>
                      <button type="button" disabled={hideMutation.isPending} onClick={async () => { if (await confirm(t('Hide this starter template from this clinic only?'))) hideMutation.mutate(template.id); }} className="text-xs text-red-500 hover:text-red-700 disabled:opacity-50">{t('Hide template')}</button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">{t('A private copy will be created for this clinic. You can edit or delete it without changing other clinics.')}</p>
                  </>
                ) : (!template.is_report_template || user?.role === 'main_doctor') && (
                  <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => { setEditing(template); setNewFieldLabel(''); reset({ ...template, content: toFriendlyContent(template.content, language), is_report_template: Boolean(template.is_report_template) }); setShowModal(true); }}
                      className="text-xs text-slate-500 hover:text-primary-600 flex items-center gap-1"
                    >
                      <Edit2 size={13} /> {t('Edit')}
                    </button>
                    <button
                      onClick={async () => { const question = template.source_template_id ? t('Hide this clinic template? You can restore it later.') : t('Delete this template?'); if (await confirm(question)) deleteMutation.mutate(template.id); }}
                      disabled={deleteMutation.isPending}
                      className="text-xs text-red-400 hover:text-red-600 flex items-center gap-1"
                    >
                      <Trash2 size={13} /> {t('Delete')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <button type="button" className="flex w-full items-center justify-between text-sm font-semibold" onClick={() => setShowHidden((value) => !value)}>
          <span>{t('Hidden templates')}</span><span className="text-xs text-slate-500">{showHidden ? t('Hide list') : t('Show list')}</span>
        </button>
        {showHidden && <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {hiddenTemplates.length === 0 ? <p className="py-3 text-sm text-slate-500">{t('No hidden templates')}</p> : hiddenTemplates.map((template) => <div key={template.id} className="flex items-center justify-between gap-3 py-3">
            <div><p className="text-sm font-medium">{template.title}</p><p className="text-xs text-slate-500">{t(template.category.replace(/_/g, ' '))}</p></div>
            <Button size="sm" variant="outline" loading={restoreMutation.isPending} onClick={() => restoreMutation.mutate(template.id)}>{t('Restore')}</Button>
          </div>)}
        </div>}
      </section>

      <Modal isOpen={showModal} onClose={close} title={t(editing ? 'Edit Template' : 'Create Template')} size="lg">
        <form onSubmit={handleSubmit(d => saveMutation.mutate({ ...d, content: toStoredContent(d.content) }))} className="space-y-4">
          <Input label={t('Template Title')} required error={errors.title?.message} {...register('title', { required: t('Title required') })} />
          <Select label={t('Category')} required options={TEMPLATE_CATEGORIES.map(o => ({ ...o, label: t(o.label) }))} {...register('category')} />
          {user?.role === 'main_doctor' && <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <input type="checkbox" className="mt-1" {...register('is_report_template')} />
            <span><span className="font-medium">{t('Use as a printable medical report')}</span><span className="mt-1 block text-xs text-slate-500">{t('Patient details are filled automatically. Use the field buttons below to add details.')}</span></span>
          </label>}
          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 dark:border-teal-900 dark:bg-teal-950/20">
            <p className="text-sm font-semibold text-teal-900 dark:text-teal-200">{t('Automatic report details')}</p>
            <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{t('Choose a detail to add it where the cursor is. It will be filled automatically when the report is prepared.')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {AUTOMATIC_FIELDS.map((field) => <button key={field.key} type="button" onClick={() => insertMarker(`【${language === 'ar' ? field.ar : field.label}】`)} className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-xs text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-200">{t(field.label)}</button>)}
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Input label={t('Add a field for the doctor to fill')} value={newFieldLabel} onChange={(event) => setNewFieldLabel(event.target.value)} placeholder={t('Example: Examination result')} />
              <Button type="button" size="sm" variant="outline" disabled={!newFieldLabel.trim()} onClick={() => { insertMarker(`【${language === 'ar' ? 'حقل يملؤه الطبيب' : 'Doctor field'}: ${newFieldLabel.trim()}】`); setNewFieldLabel(''); }}>{t('Add field')}</Button>
            </div>
          </div>
          <Textarea label={t('Template Content')} required rows={9} error={errors.content?.message} {...contentRegistration} ref={(element) => { contentRegistration.ref(element); contentRef.current = element; }} />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={close}>{t('Cancel')}</Button>
            <Button type="submit" loading={saveMutation.isPending}>{t('Save Template')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

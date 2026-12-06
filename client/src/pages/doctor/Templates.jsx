/**
 * @file pages/doctor/Templates.jsx
 * @description Clinic-managed clinical text and printable medical report templates.
 */

import React, { useState } from 'react';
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

export default function DoctorTemplates() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const { user } = useAuthStore();
  const confirm = useConfirm();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['templates'],
    queryFn: () => api.templates.getAll(),
  });

  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    defaultValues: { category: 'ultrasound_report', is_report_template: false },
  });

  const close = () => {
    setShowModal(false);
    setEditing(null);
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
    onSuccess: () => {
      toast.success(t('Template deleted'));
      qc.invalidateQueries({ queryKey: ['templates'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Delete failed')),
  });

  const templates = data?.data || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Clinical Templates')}</h1>
          <p className="text-sm text-slate-500">{t('Manage clinical notes and printable medical report templates')}</p>
        </div>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => { setEditing(null); reset({ title: '', category: 'ultrasound_report', content: '', is_report_template: false }); setShowModal(true); }}>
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
                      {t(isSystem ? 'Starter' : 'Custom')}
                    </Badge>
                    {template.is_report_template === 1 && <Badge variant="success" size="sm">{t('Printable Report')}</Badge>}
                  </div>
                  <p className="text-xs text-slate-500 mb-2 capitalize">{t(template.category.replace(/_/g, ' '))}</p>
                  <pre className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-sans bg-slate-50 dark:bg-slate-800/60 rounded-lg p-3 max-h-40 overflow-y-auto">
                    {template.content}
                  </pre>
                </div>

                {!isSystem && (!template.is_report_template || user?.role === 'main_doctor') && (
                  <div className="flex justify-end gap-2 mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => { setEditing(template); reset({ ...template, is_report_template: Boolean(template.is_report_template) }); setShowModal(true); }}
                      className="text-xs text-slate-500 hover:text-primary-600 flex items-center gap-1"
                    >
                      <Edit2 size={13} /> {t('Edit')}
                    </button>
                    <button
                      onClick={async () => { if (await confirm(t('Delete this template?'))) deleteMutation.mutate(template.id); }}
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

      <Modal isOpen={showModal} onClose={close} title={t(editing ? 'Edit Template' : 'Create Template')} size="lg">
        <form onSubmit={handleSubmit(d => saveMutation.mutate(d))} className="space-y-4">
          <Input label={t('Template Title')} required error={errors.title?.message} {...register('title', { required: t('Title required') })} />
          <Select label={t('Category')} required options={TEMPLATE_CATEGORIES.map(o => ({ ...o, label: t(o.label) }))} {...register('category')} />
          {user?.role === 'main_doctor' && <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <input type="checkbox" className="mt-1" {...register('is_report_template')} />
            <span><span className="font-medium">{t('Use as a printable medical report')}</span><span className="mt-1 block text-xs text-slate-500">{t('Use automatic patient and clinic tokens, or add {{field_key|Arabic field label}} placeholders that the doctor fills before printing.')}</span></span>
          </label>}
          <Textarea label={t('Template Content')} required rows={8} error={errors.content?.message} {...register('content', { required: t('Content required') })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={close}>{t('Cancel')}</Button>
            <Button type="submit" loading={saveMutation.isPending}>{t('Save Template')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

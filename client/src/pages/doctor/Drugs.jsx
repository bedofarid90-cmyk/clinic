/**
 * @file pages/doctor/Drugs.jsx
 * @description Dual-database Egyptian Ob/Gyn Drug Catalog + per-clinic Favorites & Custom Drugs.
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Search, Star, Plus, Pill, Pencil } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { useLanguage } from '../../utils/LanguageContext';

const CATEGORIES = [
  { value: '', label: 'All Categories' },
  { value: 'obstetric',   label: 'Obstetric' },
  { value: 'gynecologic', label: 'Gynecologic' },
  { value: 'supplement',  label: 'Supplements' },
  { value: 'analgesic',   label: 'Analgesics' },
  { value: 'antibiotic',  label: 'Antibiotics' },
  { value: 'other',       label: 'Other' },
];

export default function DoctorDrugs() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingDrug, setEditingDrug] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['drugs', { search, category }],
    queryFn: () => api.drugs.getAll({ search: search || undefined, category: category || undefined }),
  });

  const toggleFav = useMutation({
    mutationFn: api.drugs.toggleFavorite,
    onSuccess: (res) => {
      toast.success(t(res.message));
      qc.invalidateQueries({ queryKey: ['drugs'] });
    },
  });

  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    defaultValues: { category: 'obstetric', is_favorite: true },
  });

  const createDrug = useMutation({
    mutationFn: api.drugs.create,
    onSuccess: () => {
      toast.success(t('Custom drug added to your clinic catalog'));
      qc.invalidateQueries({ queryKey: ['drugs'] });
      setShowAdd(false);
      reset({ category: 'obstetric', is_favorite: true });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to add drug')),
  });

  const updateDrug = useMutation({
    mutationFn: (payload) => api.drugs.update(editingDrug.id, payload),
    onSuccess: () => {
      toast.success(t('Drug updated'));
      qc.invalidateQueries({ queryKey: ['drugs'] });
      setShowAdd(false);
      setEditingDrug(null);
      reset({ category: 'obstetric', is_favorite: true });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Failed to update drug')),
  });

  const drugs = data?.data || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Drug Database')}</h1>
          <p className="text-sm text-slate-500">{t('Egyptian Ob/Gyn catalog & clinic favorites')} ({drugs.length} {t('items')})</p>
        </div>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowAdd(true)}>{t('Add Custom Drug')}</Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <Input
            placeholder={t('Search by trade or generic name...')}
            leftAddon={<Search size={14} />}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <Select options={CATEGORIES.map(o => ({ ...o, label: t(o.label) }))} value={category} onChange={e => setCategory(e.target.value)} />
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        {isLoading ? (
          <div className="text-center py-12 text-sm text-slate-400">{t('Loading drugs...')}</div>
        ) : drugs.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-slate-400">
            <Pill size={34} className="mb-2 opacity-30" />
            <p className="text-sm">{t('No drugs found')}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">
              <tr>
                <th className="px-4 py-3 text-left">{t('Fav')}</th>
                <th className="px-4 py-3 text-left">{t('Trade Name')}</th>
                <th className="px-4 py-3 text-left">{t('Generic')}</th>
                <th className="px-4 py-3 text-left">{t('Category')}</th>
                <th className="px-4 py-3 text-left">{t('Default Regimen')}</th>
                <th className="px-4 py-3 text-left">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {drugs.map(d => (
                <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <button
                      onClick={() => toggleFav.mutate(d.id)}
                      className={`p-1 rounded transition-colors ${d.is_favorite ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'}`}
                      title={t(d.is_favorite ? 'Remove from clinic favorites' : 'Add to clinic favorites')}
                    >
                      <Star size={16} fill={d.is_favorite ? 'currentColor' : 'none'} />
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{d.trade_name_ar || d.trade_name}</p>
                    {d.trade_name_ar && <p className="text-xs text-slate-500">{d.trade_name}</p>}
                    <p className="text-xs text-slate-400">{[d.strength, d.form, d.manufacturer].filter(Boolean).join(' · ')}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{d.generic_name || '—'}</td>
                  <td className="px-4 py-3">
                    <Badge variant={d.is_custom ? 'primary' : 'default'} size="sm">{t(d.category)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {[d.default_dosage_ar, d.default_frequency_ar, d.default_duration_ar].filter(Boolean).join(' · ') || t('Arabic regimen not entered')}
                  </td>
                  <td className="px-4 py-3">
                    {d.is_custom && <Button type="button" size="xs" variant="outline" leftIcon={<Pencil size={12} />} onClick={() => {
                      setEditingDrug(d);
                      reset({ ...d, is_favorite: Boolean(d.is_favorite) });
                      setShowAdd(true);
                    }}>{t('Edit')}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal isOpen={showAdd} onClose={() => { setShowAdd(false); setEditingDrug(null); reset({ category: 'obstetric', is_favorite: true }); }} title={t(editingDrug ? 'Edit Custom Drug' : 'Add Custom Drug')} size="md">
        <form onSubmit={handleSubmit(d => editingDrug ? updateDrug.mutate(d) : createDrug.mutate(d))} className="space-y-3">
          <Input label={t('Trade Name')} required error={errors.trade_name?.message} {...register('trade_name', { required: t('Required') })} />
          <Input label={t('Arabic Medicine Name')} dir="rtl" placeholder="اسم الدواء بالعربية" {...register('trade_name_ar')} />
          <Input label={t('Generic Name')} {...register('generic_name')} />
          <div className="grid grid-cols-2 gap-3">
            <Select label={t('Category')} required options={CATEGORIES.filter(c => c.value !== '').map(o => ({ ...o, label: t(o.label) }))} {...register('category')} />
            <Input label={t('Strength')} placeholder="مثال: 200 mg" {...register('strength')} />
            <Input label={t('Form')} placeholder={t('e.g. Tablet')} {...register('form')} />
            <Input label={t('Manufacturer')} {...register('manufacturer')} />
          </div>
          <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 space-y-3 dark:border-teal-900 dark:bg-teal-950/20">
            <p className="text-sm font-semibold text-teal-800 dark:text-teal-200">{t('Arabic prescription instructions')}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('Arabic instructions are clinic-entered defaults. Review and confirm each regimen for the patient before prescribing.')}</p>
            <Input label={t('Arabic Dose')} dir="rtl" placeholder="مثال: قرص واحد" {...register('default_dosage_ar')} />
            <Input label={t('Arabic Frequency')} dir="rtl" placeholder="مثال: مرة يوميًا" {...register('default_frequency_ar')} />
            <Input label={t('Arabic Duration')} dir="rtl" placeholder="مثال: لمدة أسبوع" {...register('default_duration_ar')} />
            <Input label={t('Arabic Use Instructions')} dir="rtl" placeholder="مثال: بعد الأكل" {...register('default_instructions_ar')} />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input type="checkbox" id="fav_new" {...register('is_favorite')} className="w-4 h-4 rounded" />
            <label htmlFor="fav_new" className="text-sm text-slate-700 dark:text-slate-300">{t('Pin to clinic quick favorites')}</label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setShowAdd(false)}>{t('Cancel')}</Button>
            <Button type="submit" loading={createDrug.isPending || updateDrug.isPending}>{t(editingDrug ? 'Save Changes' : 'Save Drug')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

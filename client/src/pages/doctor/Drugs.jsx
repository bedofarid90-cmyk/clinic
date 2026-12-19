/**
 * @file pages/doctor/Drugs.jsx
 * @description Dual-database Egyptian Ob/Gyn Drug Catalog + per-clinic Favorites & Custom Drugs.
 */

import React, { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Search, Star, Plus, Pill, Pencil, Upload, Download, Languages } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';
import { useLanguage } from '../../utils/LanguageContext';
import { useDebounce } from '../../hooks/useDebounce';

const CATEGORIES = [
  { value: '', label: 'All Categories' },
  { value: 'obstetric',   label: 'Obstetric' },
  { value: 'gynecologic', label: 'Gynecologic' },
  { value: 'supplement',  label: 'Supplements' },
  { value: 'analgesic',   label: 'Analgesics' },
  { value: 'antibiotic',  label: 'Antibiotics' },
  { value: 'other',       label: 'Other' },
];

const CSV_COLUMNS = ['trade_name', 'generic_name', 'category', 'strength', 'form', 'manufacturer', 'trade_name_ar', 'default_dosage_ar', 'default_frequency_ar', 'default_duration_ar', 'default_instructions_ar'];

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const input = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted && char === '"' && input[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(cell.trim()); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; cell = '';
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) throw new Error('CSV must contain a header and at least one medicine.');
  const header = rows.shift().map((value) => value.toLowerCase());
  if (!header.includes('trade_name')) throw new Error('CSV header must include trade_name.');
  return rows.map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] || ''])))
    .map((drug) => Object.fromEntries(Object.entries(drug).filter(([key]) => CSV_COLUMNS.includes(key))))
    .filter((drug) => drug.trade_name)
    .map((drug) => ({ ...drug, category: CATEGORIES.some((item) => item.value === drug.category) ? drug.category : 'other' }));
}

export default function DoctorDrugs() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [editingDrug, setEditingDrug] = useState(null);
  const [regimenDrug, setRegimenDrug] = useState(null);
  const csvInputRef = useRef(null);

  const { data, isLoading } = useQuery({
    queryKey: ['drugs', { search: debouncedSearch, category, page }],
    queryFn: () => api.drugs.getAll({ search: debouncedSearch || undefined, category: category || undefined, page, limit: 100 }),
  });

  const toggleFav = useMutation({
    mutationFn: api.drugs.toggleFavorite,
    onSuccess: (res) => {
      toast.success(t(res.message));
      qc.invalidateQueries({ queryKey: ['drugs'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not update favorite status.')),
  });

  const { register, handleSubmit, reset, formState: { errors } } = useForm({
    defaultValues: { category: 'obstetric', is_favorite: true },
  });
  const { register: registerRegimen, handleSubmit: handleRegimenSubmit, reset: resetRegimen } = useForm();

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

  const saveRegimen = useMutation({
    mutationFn: (payload) => api.drugs.saveRegimen(regimenDrug.id, payload),
    onSuccess: () => {
      toast.success(t('Arabic regimen saved for this clinic.'));
      qc.invalidateQueries({ queryKey: ['drugs'] });
      qc.invalidateQueries({ queryKey: ['drugs', 'favorites'] });
      setRegimenDrug(null);
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save Arabic regimen.')),
  });

  const importCatalog = useMutation({
    mutationFn: api.drugs.importBulk,
    onSuccess: (response) => {
      toast.success(`${t('Catalog import complete.')}: ${response?.data?.added || 0} ${t('added')}, ${response?.data?.skipped || 0} ${t('duplicates skipped')}`);
      qc.invalidateQueries({ queryKey: ['drugs'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not import medicine catalog.')),
  });

  const downloadCsvTemplate = () => {
    const header = CSV_COLUMNS.join(',');
    const sample = ['Replace with medicine name', 'Active ingredient', 'other', ...Array(CSV_COLUMNS.length - 3).fill('')].join(',');
    const blob = new Blob([`${header}\r\n${sample}\r\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = 'clinic-medicine-catalog-template.csv'; link.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFile = async (file) => {
    if (!file) return;
    try {
      const rows = parseCsv(await file.text());
      if (rows.length > 500) throw new Error(t('Import up to 500 medicines per file.'));
      importCatalog.mutate(rows);
    } catch (error) { toast.error(error.message || t('Could not read CSV file.')); }
    finally { if (csvInputRef.current) csvInputRef.current.value = ''; }
  };

  const drugs = data?.data || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Drug Database')}</h1>
          <p className="text-sm text-slate-500">{t('Egyptian medicine catalog & clinic favorites')} ({data?.pagination?.total ?? drugs.length} {t('items')})</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" leftIcon={<Download size={14} />} onClick={downloadCsvTemplate}>{t('Download CSV template')}</Button>
          <Button size="sm" variant="secondary" leftIcon={<Upload size={14} />} loading={importCatalog.isPending} onClick={() => csvInputRef.current?.click()}>{t('Import medicine catalog')}</Button>
          <input ref={csvInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => handleCsvFile(event.target.files?.[0])} />
          <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowAdd(true)}>{t('Add Custom Drug')}</Button>
        </div>
      </div>
      <p className="text-xs text-slate-500">{t('Import up to 500 medicines per file. Arabic regimens are saved by each clinic and should be reviewed by its doctor before use.')}</p>
      <p className="text-xs text-amber-700 dark:text-amber-300">{t('Catalog snapshot (June 2026): verify current registration, composition and product details with the EDA. Arabic spellings are search aliases; no regimen is supplied by this import.')}</p>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">{t('CSV import format')}</summary>
        <p className="mt-2 rounded-lg bg-slate-100 p-3 dark:bg-slate-800">{t('The CSV template contains all supported columns. trade_name and category are required; allowed categories are obstetric, gynecologic, supplement, analgesic, antibiotic, and other. Fill Arabic regimen columns only with clinic-approved instructions.')}</p>
      </details>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <Input
            placeholder={t('Search by trade or generic name...')}
            leftAddon={<Search size={14} />}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <Select options={CATEGORIES.map(o => ({ ...o, label: t(o.label) }))} value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} />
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
                <th className="px-4 py-3 text-left">{t('Arabic Regimen')}</th>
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
                    {d.search_alias_ar && <p dir="rtl" className="text-xs text-slate-500">{t('Arabic search alias')}: {d.search_alias_ar}</p>}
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
                    <div className="flex flex-wrap gap-1.5">
                    {!d.is_custom && <Button type="button" size="xs" variant="outline" leftIcon={<Languages size={12} />} onClick={() => {
                      setRegimenDrug(d);
                      resetRegimen({ default_dosage_ar: d.default_dosage_ar || '', default_frequency_ar: d.default_frequency_ar || '', default_duration_ar: d.default_duration_ar || '', default_instructions_ar: d.default_instructions_ar || '' });
                    }}>{t('Arabic Regimen')}</Button>}
                    {d.is_custom && <Button type="button" size="xs" variant="outline" leftIcon={<Pencil size={12} />} onClick={() => {
                      setEditingDrug(d);
                      reset({ ...d, is_favorite: Boolean(d.is_favorite) });
                      setShowAdd(true);
                    }}>{t('Edit')}</Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {(data?.pagination?.totalPages || 0) > 1 && <div className="flex items-center justify-between gap-3 text-sm text-slate-500">
        <span>{t('Page')} {data.pagination.page} {t('of')} {data.pagination.totalPages}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{t('Previous')}</Button>
          <Button size="sm" variant="outline" disabled={page >= data.pagination.totalPages} onClick={() => setPage((current) => Math.min(data.pagination.totalPages, current + 1))}>{t('Next')}</Button>
        </div>
      </div>}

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
            <Input label={t('Dosage')} dir="rtl" placeholder="مثال: قرص واحد" {...register('default_dosage_ar')} />
            <Input label={t('Frequency')} dir="rtl" placeholder="مثال: مرة يوميًا" {...register('default_frequency_ar')} />
            <Input label={t('Duration')} dir="rtl" placeholder="مثال: لمدة أسبوع" {...register('default_duration_ar')} />
            <Input label={t('Use Instructions')} dir="rtl" placeholder="مثال: بعد الأكل" {...register('default_instructions_ar')} />
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input type="checkbox" id="fav_new" {...register('is_favorite')} className="w-4 h-4 rounded" />
            <label htmlFor="fav_new" className="text-sm text-slate-700 dark:text-slate-300">{t('Pin to clinic quick favorites')}</label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => { setShowAdd(false); setEditingDrug(null); reset({ category: 'obstetric', is_favorite: true }); }}>{t('Cancel')}</Button>
            <Button type="submit" loading={createDrug.isPending || updateDrug.isPending}>{t(editingDrug ? 'Save Changes' : 'Save Drug')}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(regimenDrug)} onClose={() => setRegimenDrug(null)} title={`${t('Arabic Regimen')}: ${regimenDrug?.trade_name_ar || regimenDrug?.trade_name || ''}`} size="md">
        <form onSubmit={handleRegimenSubmit((values) => saveRegimen.mutate(values))} className="space-y-3">
          <p className="text-xs text-slate-500">{t('These Arabic defaults are clinic-specific. They fill the prescription editor automatically and must be reviewed for each patient.')}</p>
          <Input label={t('Dosage')} dir="rtl" {...registerRegimen('default_dosage_ar')} />
          <Input label={t('Frequency')} dir="rtl" {...registerRegimen('default_frequency_ar')} />
          <Input label={t('Duration')} dir="rtl" {...registerRegimen('default_duration_ar')} />
          <Input label={t('Use Instructions')} dir="rtl" {...registerRegimen('default_instructions_ar')} />
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setRegimenDrug(null)}>{t('Cancel')}</Button>
            <Button type="submit" loading={saveRegimen.isPending}>{t('Save Arabic Regimen')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

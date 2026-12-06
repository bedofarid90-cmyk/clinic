import React from 'react';
import { Printer, Plus, Save, Trash2 } from 'lucide-react';
import { Input } from './ui/Input';
import { Textarea } from './ui/Textarea';
import { Button } from './ui/Button';
import dayjs from 'dayjs';
import { formatLabResult } from '../utils/assistantLabTests';

const GYN_FINDINGS = [
  ['PCO', 'PCO'], ['left_ovary', 'Left ovary'], ['right_ovary', 'Right ovary'], ['myoma', 'Myoma'], ['other', 'Other'],
];

function PreviousFollowUp({ data, t }) {
  if (!data) return <section className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-950">{t('No previous scan recorded')}</section>;
  const measurement = data.measurements || {};
  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
      <div className="mb-2 flex justify-between gap-2 border-b border-slate-200 pb-2 text-sm font-semibold dark:border-slate-700">
        <span>{t('Previous Follow-up')} · {data.type === 'gyn' ? t('GYN') : t('OBS')}</span>
        <span>{data.report_date || '—'}</span>
      </div>
      {data.type === 'obs' ? <div className="grid grid-cols-2 gap-2 text-xs">
        <span>♂ {data.male_fetuses || '—'} · ♀ {data.female_fetuses || '—'}</span>
        <span>BPD: {measurement.bpd || '—'} / {measurement.bpd_week || '—'} {t('Wk')}</span>
        <span>AC: {measurement.ac || '—'} / {measurement.ac_week || '—'} {t('Wk')}</span>
        <span>FL: {measurement.fl || '—'} / {measurement.fl_week || '—'} {t('Wk')}</span>
        <span>{t('Estimated Weight')}: {measurement.weight || '—'}</span>
      </div> : <div className="space-y-1 text-xs">
        <p>{(data.gyn_findings || []).map((finding) => t({ left_ovary: 'Left ovary', right_ovary: 'Right ovary' }[finding] || finding)).join(' · ') || '—'}</p>
        <p className="whitespace-pre-wrap">{data.gyn_notes || '—'}</p>
      </div>}
      {(data.ultrasound_notes || data.gyn_notes) && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400">{data.ultrasound_notes || data.gyn_notes}</p>}
    </section>
  );
}

export default function ObGynSheetFields({ value = {}, onChange, t, visit, patient, clinic, logoUrl, previousData, printItems = [], draftItems = [], onEditPrescription, onUpdatePrescriptionItem, onRemovePrescriptionItem, onSavePrescription, onPrintPrescription, isSavingPrescription = false, canSavePrescription = false }) {
  const data = {
    type: 'obs', report_date: '', male_fetuses: '', female_fetuses: '',
    measurements: {}, gyn_findings: [], gyn_notes: '', ultrasound_notes: '', ...(value || {}),
  };
  const update = (key, next) => onChange((current) => ({ ...current, [key]: next }));
  const updateMeasurement = (key, next) => onChange((current) => ({ ...current, measurements: { ...(current?.measurements || {}), [key]: next } }));
  const toggleFinding = (item) => {
    const current = data.gyn_findings || [];
    update('gyn_findings', current.includes(item) ? current.filter((entry) => entry !== item) : [...current, item]);
  };
  const labResults = Object.entries(visit?.lab_results || {}).filter(([, result]) => String(result || '').trim());
  const visitDate = visit?.visit_date ? dayjs(visit.visit_date).format('DD/MM/YYYY') : '—';
  const paraValue = visit?.para_first !== null && visit?.para_first !== undefined || visit?.para_second !== null && visit?.para_second !== undefined
    ? `${visit?.para_first ?? 0}+${visit?.para_second ?? 0}` : (visit?.para ?? '—');
  const childrenValue = visit?.living_children_male !== null && visit?.living_children_male !== undefined || visit?.living_children_female !== null && visit?.living_children_female !== undefined
    ? `M${visit?.living_children_male ?? 0}/F${visit?.living_children_female ?? 0}` : (visit?.living_children ?? '—');
  const lastDeliveryValue = visit?.last_delivery_interval !== null && visit?.last_delivery_interval !== undefined
    ? `${visit.last_delivery_interval} ${visit.last_delivery_unit || 'M'}`
    : (visit?.last_delivery_date ? dayjs(visit.last_delivery_date).format('DD/MM/YYYY') : '—');
  const lmpDate = visit?.lmp_date ? dayjs(visit.lmp_date).format('DD/MM/YYYY') : '—';

  return (
    <div className="print-sheet mx-auto max-w-5xl space-y-4 rounded-xl border border-slate-300 bg-white p-4 text-slate-800 shadow-sm md:min-h-[1050px] md:p-6">
      <div className="grid grid-cols-1 gap-4 border-b-2 border-primary-800 pb-4 md:grid-cols-[1fr_0.8fr_1fr]" dir="ltr">
        <section className="space-y-1 text-right" dir="rtl">
          <p className="text-base font-bold">{patient?.full_name || visit?.full_name || '—'}</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('Address')}: {patient?.address || visit?.address || '—'}</p>
          <p className="text-xs text-slate-600">{t('Date')}: {visitDate}</p>
          <p className="text-xs" dir="ltr" style={{ textAlign: 'right' }}>G {visit?.gravida ?? '—'} · P {paraValue} · A {visit?.abortions ?? '—'} · E {visit?.ectopic_pregnancies ?? '—'} · {childrenValue}</p>
          <p className="text-xs" dir="ltr" style={{ textAlign: 'right' }}>LD {lastDeliveryValue} · LMP {lmpDate}</p>
        </section>
        <div className="flex min-h-24 items-center justify-center border-x border-slate-200 px-3 dark:border-slate-700">
          {logoUrl ? <img src={logoUrl} alt={clinic?.name || t('Clinic Logo')} className="max-h-24 max-w-full object-contain" /> : <span className="text-center text-base font-bold text-primary-800 dark:text-primary-300">{clinic?.name || t('Clinic')}</span>}
        </div>
        <section className="text-right" dir="rtl">
          <h3 className="mb-1 text-sm font-semibold">{t('Lab Results')}</h3>
          <div className="space-y-1 text-xs">
            {labResults.length ? labResults.map(([lab, result]) => <p key={lab} dir="ltr" className="text-left" style={{ unicodeBidi: 'isolate' }}><strong>{lab}:</strong> <span dir="ltr">{formatLabResult(result)}</span></p>) : <span className="text-slate-400">{t('No lab results recorded')}</span>}
            {visit?.other_lab_results && <p className="whitespace-pre-wrap" dir="auto">{visit.other_lab_results}</p>}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 md:grid-cols-2">
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>BP:</strong> {visit?.bp_systolic && visit?.bp_diastolic ? `${visit.bp_systolic}/${visit.bp_diastolic}` : '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Notes')}:</strong> {visit?.triage_notes || '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm md:col-span-2 dark:bg-slate-800"><strong>{t('Chief Complaint')}:</strong> {visit?.chief_complaint || '—'}</p>
      </div>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-primary-800 dark:text-primary-300">U/S · {data.type === 'gyn' ? t('GYN') : t('OBS')}</h2>
          <Input label={t('Print Date')} type="date" className="max-w-52" value={data.report_date || ''} onChange={(event) => update('report_date', event.target.value)} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-lg border-2 border-primary-200 p-3 dark:border-primary-900">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{t('Current Follow-up')}</h3>
              <div className="flex gap-1">
                {['obs', 'gyn'].map((type) => <button key={type} type="button" onClick={() => update('type', type)} className={`rounded-md border px-2.5 py-1 text-xs ${data.type === type ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>{t(type === 'obs' ? 'OBS' : 'GYN')}</button>)}
              </div>
            </div>
            {data.type === 'obs' ? <>
              <div>
                <span className="mb-1 block text-sm font-medium">{t('Fetus Sex')}</span>
                <div className="flex gap-2">
                  {[
                    ['male', '♂', 'Male'], ['female', '♀', 'Female'],
                  ].map(([sex, icon, label]) => <button key={sex} type="button" aria-pressed={(data.fetus_sex || (Number(data.male_fetuses) > 0 ? 'male' : Number(data.female_fetuses) > 0 ? 'female' : '')) === sex} onClick={() => update('fetus_sex', sex)} className={`rounded-md border px-4 py-2 text-sm ${(data.fetus_sex || (Number(data.male_fetuses) > 0 ? 'male' : Number(data.female_fetuses) > 0 ? 'female' : '')) === sex ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>{icon} {t(label)}</button>)}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {['bpd', 'ac', 'fl'].map((key) => <Input key={key} label={key.toUpperCase()} type="number" min="0" max="45" step="0.1" inputMode="decimal" rightAddon="wk" value={data.measurements?.[key] ?? ''} onChange={(event) => updateMeasurement(key, event.target.value)} />)}
              </div>
              <Textarea label={t('Ultrasound Notes')} rows={2} value={data.ultrasound_notes || ''} onChange={(event) => update('ultrasound_notes', event.target.value)} maxLength={4000} />
            </> : <>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {GYN_FINDINGS.map(([key, label]) => <label key={key} className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" checked={(data.gyn_findings || []).includes(key)} onChange={() => toggleFinding(key)} className="accent-primary-600" />{t(label)}</label>)}
              </div>
              <Textarea label={t('GYN Findings and Notes')} rows={5} value={data.gyn_notes || ''} onChange={(event) => update('gyn_notes', event.target.value)} maxLength={4000} />
            </>}
          </section>
          <div>
            <PreviousFollowUp data={previousData} t={t} />
          </div>
        </div>
      </section>

      <section className="border-t border-slate-200 pt-3 dark:border-slate-700">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-primary-800 dark:text-primary-300">℞ · {t('Prescription')}</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="xs" variant="outline" leftIcon={<Plus size={12} />} onClick={onEditPrescription}>{t('Add Drug')}</Button>
            <Button type="button" size="xs" leftIcon={<Save size={12} />} loading={isSavingPrescription} disabled={!draftItems.length || !canSavePrescription} onClick={onSavePrescription}>{t('Save Rx')}</Button>
            <Button type="button" size="xs" variant="secondary" leftIcon={<Printer size={12} />} onClick={onPrintPrescription}>{t('Print Prescription')}</Button>
          </div>
        </div>
        {draftItems.length ? <ol className="space-y-2">
          {draftItems.map((item, index) => <li key={`${item.id || item.drug_name}-${index}`} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 md:grid-cols-[1.2fr_repeat(4,minmax(0,1fr))_auto]">
            <div className="self-center text-xs"><strong>{item.drug_name}</strong>{item.generic_name && <span className="block text-slate-500">{item.generic_name}</span>}</div>
            {['dosage', 'frequency', 'duration', 'instructions'].map((field) => <input key={field} className="min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" aria-label={t(field === 'dosage' ? 'Dosage' : field === 'frequency' ? 'Frequency' : field === 'duration' ? 'Duration' : 'Instructions')} placeholder={t(field === 'dosage' ? 'Dosage' : field === 'frequency' ? 'Frequency' : field === 'duration' ? 'Duration' : 'Instructions')} value={item[field] || ''} onChange={(event) => onUpdatePrescriptionItem(index, field, event.target.value)} />)}
            <button type="button" className="justify-self-end rounded p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30" aria-label={t('Remove')} onClick={() => onRemovePrescriptionItem(index)}><Trash2 size={14} /></button>
          </li>)}
        </ol> : printItems.length ? <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {printItems.map((item, index) => <li key={`${item.id || item.drug_name}-${index}`} className="rounded-md border border-slate-200 p-2 text-xs dark:border-slate-700"><strong>{item.drug_name}</strong><span className="block text-slate-500">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}</span></li>)}
        </ol> : <p className="text-sm text-slate-400">{t('No prescription medicines added yet.')}</p>}
      </section>
    </div>
  );
}

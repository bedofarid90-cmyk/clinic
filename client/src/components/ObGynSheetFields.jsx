import React from 'react';
import { Printer, Plus, Save, Trash2 } from 'lucide-react';
import { Input } from './ui/Input';
import { Textarea } from './ui/Textarea';
import { Button } from './ui/Button';
import dayjs from 'dayjs';
import { formatLabResult, getLabResultsWithDates } from '../utils/assistantLabTests';
import { formatPrescriptionDate, getObgynPrescriptionHeader } from '../utils/obgynPrescriptionHeader';
import { getMedicalHistoryEntries } from '../utils/medicalHistory';
import { formatGynFindings } from '../utils/gynFindings';
import { hasObgynFollowUpData } from '../utils/obgynFollowUp';

const GYN_FINDINGS = [
  ['PCO', 'PCO'], ['left_ovary', 'Left Ovary (L.O.)'], ['right_ovary', 'Right Ovary (R.O.)'], ['myoma', 'Myoma'], ['other', 'Other'],
];
const OVARIAN_FINDINGS = new Set(['left_ovary', 'right_ovary']);
const FETAL_MEASUREMENTS = ['bpd', 'ac', 'fl', 'tcd', 'hc', 'crl'];
const ULTRASOUND_OPTIONS = [['iugr', 'IUGR'], ['macrosomic', 'Macrosomic'], ['wt', 'Wt']];

function formatMeasurement(measurements, key, t) {
  const value = measurements?.[key];
  const legacyWeek = measurements?.[`${key}_week`];
  if (value === undefined || value === null || value === '') return legacyWeek ? `${legacyWeek} ${t('Wk')}` : '—';
  return legacyWeek !== undefined && legacyWeek !== null && legacyWeek !== ''
    ? `${value} / ${legacyWeek} ${t('Wk')}`
    : `${value} ${t('Wk')}`;
}

function selectedUltrasoundOptions(options = {}) {
  return ULTRASOUND_OPTIONS
    .filter(([key]) => options?.[key]?.selected)
    .map(([key, label]) => ({ key, label, value: key === 'wt' ? String(options[key]?.value ?? '').trim() : '' }));
}

function PreviousFollowUp({ data, t }) {
  if (!data || !hasObgynFollowUpData(data)) return null;
  const measurement = data.measurements || {};
  const fetusSex = data.fetus_sex === '' ? null : data.fetus_sex || (Number(data.male_fetuses) > 0 ? 'male' : Number(data.female_fetuses) > 0 ? 'female' : null);
  return (
    <section className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950">
      <div className="mb-2 flex justify-between gap-2 border-b border-slate-200 pb-2 text-sm font-semibold dark:border-slate-700">
        <span>{t('Previous Follow-up')} · {data.type === 'gyn' ? t('Gynecology') : t('Obstetrics')}</span>
        <span>{data.report_date || '—'}</span>
      </div>
      {data.type === 'obs' ? <div className="grid grid-cols-2 gap-2 text-xs">
        <span>{fetusSex === 'male' ? '♂' : fetusSex === 'female' ? '♀' : '—'}</span>
        {FETAL_MEASUREMENTS.map((key) => (measurement[key] || measurement[`${key}_week`]) && <span key={key}>{key.toUpperCase()}: {formatMeasurement(measurement, key, t)}</span>)}
        {measurement.weight && <span>{t('Estimated Weight')}: {measurement.weight}</span>}
      </div> : <div className="space-y-1 text-xs">
        <p>{formatGynFindings(data, t) || '—'}</p>
        <p className="whitespace-pre-wrap">{data.gyn_notes || '—'}</p>
      </div>}
      {data.type === 'obs' && selectedUltrasoundOptions(data.ultrasound_options).map(({ key, label, value }) => <p key={key} className="mt-1 text-xs">{label}{value ? `: ${value}` : ''}</p>)}
      {(data.ultrasound_notes || data.gyn_notes) && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400"><strong>{data.type === 'obs' ? t('Other') : t('Ultrasound Notes')}:</strong> {data.ultrasound_notes || data.gyn_notes}</p>}
    </section>
  );
}

export default function ObGynSheetFields({ value = {}, onChange, t, visit, patient, clinic, logoUrl, previousData, printItems = [], draftItems = [], prescriptionActions = null, onEditPrescription, onChangePrescriptionDrugItem, onUpdatePrescriptionItem, onRemovePrescriptionItem, onSavePrescription, onPrintPrescription, isSavingPrescription = false, canSavePrescription = false }) {
  const data = {
    type: 'obs', report_date: '', male_fetuses: '', female_fetuses: '',
    measurements: {}, gyn_findings: [], gyn_values: {}, gyn_notes: '', ultrasound_notes: '', ultrasound_options: {}, ...(value || {}),
  };
  const update = (key, next) => onChange((current) => ({ ...current, [key]: next }));
  const updateMeasurement = (key, next) => onChange((current) => ({ ...current, measurements: { ...(current?.measurements || {}), [key]: next, [`${key}_week`]: '' } }));
  const updateUltrasoundOption = (key, property, next) => onChange((current) => ({
    ...current,
    ultrasound_options: {
      ...(current?.ultrasound_options || {}),
      [key]: { ...(current?.ultrasound_options?.[key] || { selected: false, value: '' }), [property]: next },
    },
  }));
  const toggleFinding = (item) => {
    onChange((currentData) => {
      const findings = currentData?.gyn_findings || [];
      const selected = findings.includes(item);
      const next = {
        ...currentData,
        gyn_findings: selected ? findings.filter((entry) => entry !== item) : [...findings, item],
      };
      if (selected && OVARIAN_FINDINGS.has(item)) {
        next.gyn_values = { ...(currentData?.gyn_values || {}), [item]: '' };
      }
      return next;
    });
  };
  const updateGynValue = (key, next) => onChange((currentData) => ({
    ...currentData,
    gyn_values: { ...(currentData?.gyn_values || {}), [key]: next },
  }));
  const labResults = getLabResultsWithDates(visit);
  const header = getObgynPrescriptionHeader(patient, visit, visit?.visit_date);
  const medicalHistory = getMedicalHistoryEntries(visit, t);

  return (
    <div className="print-sheet mx-auto max-w-5xl space-y-4 rounded-xl border border-slate-300 bg-white p-4 text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:min-h-[1050px] md:p-6" style={{ fontFamily: 'var(--font-rx-body)' }}>
      <div className="grid grid-cols-1 gap-4 border-b-2 border-primary-800 pb-4 md:grid-cols-[1fr_0.8fr_1fr]" dir="ltr">
        <section className="space-y-2 text-xs">
          <div className="space-y-1" dir="rtl" lang="ar" style={{ direction: 'rtl', textAlign: 'right', unicodeBidi: 'isolate' }}>
            <p className="text-base font-bold"><strong>{t('Name')}:</strong> {header.patientName}</p>
            <p className="text-slate-600 dark:text-slate-300">{t('Address')}: {header.address}</p>
            <p className="text-slate-600 dark:text-slate-300">{t('Date')}: <span dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{header.date}</span></p>
          </div>
          <div className="space-y-1.5 border-t border-dotted border-slate-300 pt-2.5 text-sm font-medium leading-6 md:text-base dark:border-slate-600" dir="ltr" lang="en" style={{ direction: 'ltr', textAlign: 'left', unicodeBidi: 'isolate' }}>
            <p><strong>P:</strong> {header.pregnancySummary}</p>
            <p dir="ltr" style={{ unicodeBidi: 'isolate' }}>♂ {header.maleChildren}　♀ {header.femaleChildren}</p>
            <p dir="ltr"><strong>LD:</strong> {header.lastDelivery}</p>
            <p dir="ltr"><strong>LMP:</strong> {header.lmp}</p>
          </div>
        </section>
        <div className="flex min-h-24 items-center justify-center border-x border-slate-200 px-3 dark:border-slate-700">
          {logoUrl ? <img src={logoUrl} alt={clinic?.name || t('Clinic Logo')} className="max-h-24 max-w-full object-contain" /> : <span className="text-center text-base font-bold text-primary-800 dark:text-primary-300">{clinic?.name || t('Clinic')}</span>}
        </div>
        <section className="text-right" dir="rtl">
          <h3 className="mb-1 text-sm font-semibold">{t('Lab Results')}</h3>
          <div className="space-y-1 text-xs">
            {labResults.length ? labResults.map(([lab, result, testDate]) => <p key={lab} dir="ltr" style={{ direction: 'ltr', textAlign: 'left', display: 'grid', gridTemplateColumns: '116px 72px max-content', alignItems: 'baseline', columnGap: 6, width: 'max-content', maxWidth: '100%', marginRight: 'auto', marginLeft: 0 }}><strong>{lab}:</strong><span>{formatLabResult(result) || '—'}</span>{testDate ? <small>{formatPrescriptionDate(testDate)}</small> : <span />}</p>) : <span className="text-slate-400">{t('No lab results recorded')}</span>}
            {visit?.other_lab_results && <p className="whitespace-pre-wrap" dir="auto">{visit.other_lab_results}</p>}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 md:grid-cols-2">
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Blood Pressure (BP)')}:</strong> {visit?.bp_systolic != null && visit?.bp_diastolic != null ? `${visit.bp_systolic}/${visit.bp_diastolic}` : '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Weight (kg)')}:</strong> {visit?.weight_kg ?? '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Pulse (bpm)')}:</strong> {visit?.pulse_bpm ?? '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Temperature (°C)')}:</strong> {visit?.temperature_celsius ?? '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm dark:bg-slate-800"><strong>{t('Notes')}:</strong> {visit?.triage_notes || '—'}</p>
        <p className="rounded-md bg-slate-50 p-2 text-sm md:col-span-2 dark:bg-slate-800"><strong>{t('Chief Complaint')}:</strong> {visit?.chief_complaint || '—'}</p>
      </div>
      {medicalHistory.length > 0 && <section className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
        <h3 className="mb-2 text-sm font-semibold">{t('Patient Medical History')}</h3>
        <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          {medicalHistory.map(({ field, label, value }) => <p key={field} className="whitespace-pre-wrap break-words"><strong>{label}:</strong> {value}</p>)}
        </div>
      </section>}

      <section>
        <div dir="ltr" className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-primary-800 dark:text-primary-300">U/S</h2>
          <Input label={t('Print Date')} type="date" className="max-w-52" value={data.report_date || ''} onChange={(event) => update('report_date', event.target.value)} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="space-y-3 rounded-lg border-2 border-primary-200 p-3 dark:border-primary-900">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{t('Current Follow-up')}</h3>
              <div className="flex gap-1">
                {['obs', 'gyn'].map((type) => <button key={type} type="button" onClick={() => update('type', type)} className={`rounded-md border px-2.5 py-1 text-xs ${data.type === type ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>{t(type === 'obs' ? 'Obstetrics' : 'Gynecology')}</button>)}
              </div>
            </div>
            {data.type === 'obs' ? <>
              <div>
                <span className="mb-1 block text-sm font-medium">{t('Fetus Sex')}</span>
                <div className="flex gap-2">
                  {(() => {
                    const selectedSex = data.fetus_sex === '' ? '' : data.fetus_sex || (Number(data.male_fetuses) > 0 ? 'male' : Number(data.female_fetuses) > 0 ? 'female' : '');
                    return [
                      ['male', '♂', 'Male'], ['female', '♀', 'Female'],
                    ].map(([sex, icon, label]) => <button key={sex} type="button" aria-pressed={selectedSex === sex} onClick={() => update('fetus_sex', selectedSex === sex ? '' : sex)} className={`rounded-md border px-4 py-2 text-sm ${selectedSex === sex ? 'border-primary-700 bg-primary-700 text-white' : 'border-slate-300 dark:border-slate-600'}`}>{icon} {t(label)}</button>);
                  })()}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {FETAL_MEASUREMENTS.map((key) => <Input key={key} label={key.toUpperCase()} type="number" min="0" max="45" step="0.1" inputMode="decimal" rightAddon="wk" value={data.measurements?.[key] ?? ''} onChange={(event) => updateMeasurement(key, event.target.value)} />)}
              </div>
              <div className="space-y-2">
                <span className="block text-sm font-medium">{t('Ultrasound Findings')}</span>
                {ULTRASOUND_OPTIONS.map(([key, label]) => {
                  const option = data.ultrasound_options?.[key] || { selected: false, value: '' };
                  return <div key={key} className="grid grid-cols-[auto_1fr] items-center gap-2">
                    <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(option.selected)} onChange={(event) => {
                      const selected = event.target.checked;
                      updateUltrasoundOption(key, 'selected', selected);
                      if (key === 'wt' && !selected) updateUltrasoundOption(key, 'value', '');
                    }} className="accent-primary-600" />{label}</label>
                    {key === 'wt' && option.selected && <Input aria-label={`${label} ${t('Value')}`} placeholder={t('Value')} type="number" min="0" max="10000" step="0.1" inputMode="decimal" required maxLength={100} value={option.value || ''} onChange={(event) => updateUltrasoundOption(key, 'value', event.target.value)} />}
                  </div>;
                })}
                <Textarea label={t('Other')} rows={2} value={data.ultrasound_notes || ''} onChange={(event) => update('ultrasound_notes', event.target.value)} maxLength={4000} />
              </div>
            </> : <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {GYN_FINDINGS.map(([key, label]) => {
                  const selected = (data.gyn_findings || []).includes(key);
                  return <div key={key} className="flex min-w-0 items-center gap-2">
                    <label className="inline-flex shrink-0 items-center gap-1.5 text-sm"><input type="checkbox" checked={selected} onChange={() => toggleFinding(key)} className="accent-primary-600" />{t(label)}</label>
                    {OVARIAN_FINDINGS.has(key) && selected && <Input aria-label={`${t(label)} ${t('Value')}`} placeholder={t('Value')} maxLength={100} value={data.gyn_values?.[key] || ''} onChange={(event) => updateGynValue(key, event.target.value)} />}
                  </div>;
                })}
              </div>
              <Textarea label={t('GYN Findings and Notes')} rows={5} value={data.gyn_notes || ''} onChange={(event) => update('gyn_notes', event.target.value)} maxLength={4000} />
            </>}
          </section>
          {previousData && hasObgynFollowUpData(previousData) && <div>
            <PreviousFollowUp data={previousData} t={t} />
          </div>}
        </div>
      </section>

      <section className="border-t border-slate-200 pt-3 dark:border-slate-700">
        {prescriptionActions && <div className="mb-3 flex flex-wrap justify-end gap-2">{prescriptionActions}</div>}
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-primary-800 dark:text-primary-300">℞ · {t('Prescription')}</h2>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="xs" variant="outline" leftIcon={<Plus size={12} />} onClick={onEditPrescription}>{t('Add Drug')}</Button>
            <Button type="button" size="xs" leftIcon={<Save size={12} />} loading={isSavingPrescription} disabled={!draftItems.length || !canSavePrescription} onClick={onSavePrescription}>{t('Save Patient Rx')}</Button>
            <Button type="button" size="xs" variant="secondary" leftIcon={<Printer size={12} />} onClick={onPrintPrescription}>{t('Print Prescription')}</Button>
          </div>
        </div>
        {draftItems.length ? <ol className="space-y-2">
          {draftItems.map((item, index) => <li key={`${item.id || item.drug_name}-${index}`} dir="ltr" className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 text-left dark:border-slate-700 md:grid-cols-[1.2fr_repeat(4,minmax(0,1fr))_auto]">
            <div dir="ltr" className="self-center text-left text-xs"><strong>{item.drug_name}</strong>{item.generic_name && <span className="block text-slate-500">{item.generic_name}</span>}{item.drug_id && <button type="button" className="mt-1 block text-[10px] text-primary-700 underline dark:text-primary-300" onClick={() => onChangePrescriptionDrugItem?.(item, index)}>{t('Show alternatives / change medicine')}</button>}</div>
            {['dosage', 'frequency', 'duration', 'instructions'].map((field) => <input key={field} dir="auto" className="min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-start text-xs dark:border-slate-600 dark:bg-slate-900" aria-label={t(field === 'dosage' ? 'Dosage' : field === 'frequency' ? 'Frequency' : field === 'duration' ? 'Duration' : 'Instructions')} placeholder={t(field === 'dosage' ? 'Dosage' : field === 'frequency' ? 'Frequency' : field === 'duration' ? 'Duration' : 'Instructions')} value={item[field] || ''} onChange={(event) => onUpdatePrescriptionItem(index, field, event.target.value)} />)}
            <button type="button" className="justify-self-end rounded p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30" aria-label={t('Remove')} onClick={() => onRemovePrescriptionItem(index)}><Trash2 size={14} /></button>
          </li>)}
        </ol> : printItems.length ? <ol className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {printItems.map((item, index) => <li key={`${item.id || item.drug_name}-${index}`} dir="ltr" className="rounded-md border border-slate-200 p-2 text-left text-xs dark:border-slate-700"><strong>{item.drug_name}</strong><span className="block text-slate-500">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}</span></li>)}
        </ol> : <p className="text-sm text-slate-400">{t('No prescription medicines added yet.')}</p>}
      </section>
    </div>
  );
}

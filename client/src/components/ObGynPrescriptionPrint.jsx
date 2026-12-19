import React, { forwardRef } from 'react';
import dayjs from 'dayjs';
import { formatLabResult, getLabResultsWithDates } from '../utils/assistantLabTests';
import { formatPrescriptionDate, getObgynPrescriptionHeader } from '../utils/obgynPrescriptionHeader';
import { getMedicalHistoryEntries } from '../utils/medicalHistory';
import { formatGynFindings } from '../utils/gynFindings';
import { hasObgynFollowUpData, resolveFetusSexSymbol } from '../utils/obgynFollowUp';

const FETAL_MEASUREMENTS = ['bpd', 'ac', 'fl', 'tcd', 'hc', 'crl'];
const ULTRASOUND_OPTIONS = [['iugr', 'IUGR'], ['macrosomic', 'Macrosomic'], ['wt', 'Wt']];

function formatMeasurement(measurements, key, t) {
  const value = measurements?.[key];
  const legacyWeek = measurements?.[`${key}_week`];
  if (value === undefined || value === null || value === '') return legacyWeek ? `${legacyWeek} ${t('Wk')}` : '';
  return legacyWeek !== undefined && legacyWeek !== null && legacyWeek !== ''
    ? `${value} / ${legacyWeek} ${t('Wk')}`
    : `${value} ${t('Wk')}`;
}

function DisplayField({ label, value, compact = false }) {
  if (value === undefined || value === null || value === '') return null;
  return <div style={{ padding: compact ? '1px 0' : '2px 0', borderBottom: '1px dotted #94a3b8', whiteSpace: 'pre-wrap', lineHeight: compact ? 1.15 : undefined }}><strong>{label}: </strong>{value}</div>;
}

function UltrasoundSummary({ title, data, t }) {
  if (!data) return null;
  const measurements = data.measurements || {};
  const fetusSexSymbol = resolveFetusSexSymbol(data);
  return (
    <section style={{ flex: 1, minHeight: 75, border: '1px solid #cbd5e1', borderRadius: 6, padding: 8, pageBreakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 4, marginBottom: 5 }}>
        <strong>{title} · {data.type === 'gyn' ? t('Gynecology') : t('Obstetrics')}</strong>
        <span>{data.report_date ? dayjs(data.report_date).format('DD/MM/YYYY') : '—'}</span>
      </div>
      {data.type === 'obs' ? <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px' }}>
        <DisplayField label={t('Fetus Sex')} value={fetusSexSymbol ? <span style={{ fontSize: '12pt', fontWeight: 700, lineHeight: 1 }}>{fetusSexSymbol}</span> : ''} />
        {FETAL_MEASUREMENTS.map((key) => <DisplayField key={key} label={key.toUpperCase()} value={formatMeasurement(measurements, key, t)} />)}
        <DisplayField label={t('Estimated Weight')} value={measurements.weight ? `${measurements.weight} g` : ''} />
      </div> : <div>
        <p>{formatGynFindings(data, t) || '—'}</p>
        {data.gyn_notes && <p style={{ whiteSpace: 'pre-wrap' }}>{data.gyn_notes}</p>}
      </div>}
      {data.type === 'obs' && ULTRASOUND_OPTIONS.filter(([key]) => data.ultrasound_options?.[key]?.selected).map(([key, label]) => {
        const value = key === 'wt' ? String(data.ultrasound_options[key]?.value ?? '').trim() : '';
        return <p key={key} style={{ margin: '3px 0 0' }}><strong>{label}:</strong>{value ? ` ${value}` : ''}</p>;
      })}
      {data.ultrasound_notes && <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}><strong>{t('Other')}:</strong> {data.ultrasound_notes}</p>}
    </section>
  );
}

const ObGynPrescriptionPrint = forwardRef(function ObGynPrescriptionPrint(
  { patient, visit, data = {}, previousData, items = [], clinic, logoUrl, doctor, date, pageSize = clinic?.prescription_paper_size || 'A5', t = (value) => value, rtl = false },
  ref
) {
  const labResults = getLabResultsWithDates(visit);
  const reportDate = data.report_date || date || dayjs().format('DD/MM/YYYY');
  const header = getObgynPrescriptionHeader(patient, visit, date);
  const medicalHistory = getMedicalHistoryEntries(visit, t);

  return (
    <div ref={ref} style={{ width: pageSize === 'A4' ? '188mm' : '126mm', minHeight: pageSize === 'A4' ? '275mm' : '188mm', margin: '0 auto', padding: '3mm', boxSizing: 'border-box', background: '#fff', color: '#172554', fontFamily: 'var(--font-rx-body)', direction: rtl ? 'rtl' : 'ltr', fontSize: '9.5pt', lineHeight: 1.42 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.8fr 1fr', gap: 12, minHeight: 70, direction: 'ltr', borderBottom: '2px solid #173d80', paddingBottom: 8 }}>
        <section style={{ display: 'grid', gap: 5, alignItems: 'start' }}>
          <div dir="rtl" lang="ar" style={{ direction: 'rtl', textAlign: 'right', unicodeBidi: 'isolate' }}>
            <div style={{ fontSize: '12pt', fontWeight: 700, marginBottom: 3 }}><strong>{t('Name')}:</strong> {header.patientName}</div>
            {(patient?.patient_code || visit?.patient_code) && <div style={{ padding: '2px 0' }}><strong>{t('Patient Code')}:</strong> <bdi dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'isolate', fontFamily: 'monospace' }}>{patient?.patient_code || visit?.patient_code}</bdi></div>}
            <div style={{ padding: '2px 0' }}><strong>{t('Age')}:</strong> {patient?.age ?? visit?.age ?? '—'}</div>
            <div style={{ padding: '2px 0' }}><strong>{t('Address')}:</strong> {header.address}</div>
            <div style={{ padding: '2px 0' }}><strong>{t('Date')}:</strong> <span dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{header.date}</span></div>
          </div>
          <div dir="ltr" lang="en" style={{ direction: 'ltr', textAlign: 'left', unicodeBidi: 'isolate', borderTop: '1px dotted #94a3b8', paddingTop: 3 }}>
            <div style={{ padding: '2px 0' }}><strong>P:</strong> {header.pregnancySummary}</div>
            <div dir="ltr" style={{ padding: '2px 0', unicodeBidi: 'isolate' }}>♂ {header.maleChildren}　♀ {header.femaleChildren}</div>
            <div dir="ltr" style={{ padding: '2px 0' }}><strong>LD:</strong> {header.lastDelivery}</div>
            <div dir="ltr" style={{ padding: '2px 0' }}><strong>LMP:</strong> {header.lmp}</div>
          </div>
        </section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderInline: '1px solid #cbd5e1', padding: 6 }}>
          {logoUrl ? <img src={logoUrl} alt={clinic?.name || t('Clinic Logo')} style={{ maxWidth: '100%', maxHeight: 78, objectFit: 'contain' }} /> : <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '13pt', fontFamily: 'var(--font-rx-heading)' }}>{clinic?.name || t('Clinic')}</div>}
        </div>
        <section style={{ direction: 'ltr', textAlign: 'left', fontSize: '8.3pt', lineHeight: 1.25 }} dir="ltr" lang="en">
          <h2 style={{ margin: '0 0 3px', fontSize: '9pt', lineHeight: 1.2 }}>{t('Lab Results')}</h2>
          {labResults.length || visit?.other_lab_results ? <>
            {labResults.map(([lab, result, testDate]) => <div key={lab} dir="ltr" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) max-content', alignItems: 'start', columnGap: 6, direction: 'ltr', textAlign: 'left', unicodeBidi: 'isolate', borderBottom: '1px dotted #cbd5e1', padding: '1px 0' }}><span dir="ltr" style={{ minWidth: 0, overflowWrap: 'anywhere', unicodeBidi: 'isolate' }}><strong>{lab}:</strong> {formatLabResult(result) || '—'}</span>{testDate && <small style={{ whiteSpace: 'nowrap', textAlign: 'right', unicodeBidi: 'isolate' }} dir="ltr">{formatPrescriptionDate(testDate)}</small>}</div>)}
            {visit?.other_lab_results && <div dir="auto" style={{ whiteSpace: 'pre-wrap', borderBottom: '1px dotted #cbd5e1', padding: '1px 0' }}>{visit.other_lab_results}</div>}
          </> : <div style={{ color: '#94a3b8' }}>—</div>}
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 7px', padding: '4px 0', borderBottom: '1px solid #cbd5e1', fontSize: '8.3pt' }}>
        <DisplayField compact label={t('Blood Pressure (BP)')} value={visit?.bp_systolic != null && visit?.bp_diastolic != null ? `${visit.bp_systolic}/${visit.bp_diastolic}` : ''} />
        <DisplayField compact label={t('Weight (kg)')} value={visit?.weight_kg} />
        <DisplayField compact label={t('Pulse (bpm)')} value={visit?.pulse_bpm} />
        <DisplayField compact label={t('Temperature (°C)')} value={visit?.temperature_celsius} />
        <DisplayField compact label={t('Notes')} value={visit?.triage_notes} />
        <DisplayField compact label={t('HSG Notes')} value={visit?.hsg_notes} />
        <DisplayField compact label={t('Lap Notes')} value={visit?.lap_notes} />
        <div style={{ gridColumn: '1 / -1' }}><DisplayField compact label={t('Chief Complaint')} value={visit?.chief_complaint} /></div>
      </div>
      {medicalHistory.length > 0 && <section style={{ margin: '6px 0', padding: 7, border: '1px solid #fde68a', borderRadius: 5, background: '#fffbeb', pageBreakInside: 'avoid' }}>
        <strong style={{ display: 'block', marginBottom: 4 }}>{t('Patient Medical History')}</strong>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 10px', fontSize: '8pt' }}>
          {medicalHistory.map(({ field, label, value }) => <DisplayField key={field} label={label} value={value} />)}
        </div>
      </section>}

      <section style={{ padding: '8px 0' }}>
        <div dir="ltr" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', direction: 'ltr', marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: '13.5pt', color: '#173d80', fontFamily: 'var(--font-rx-heading)', letterSpacing: '0.02em' }}>U/S</h2>
          <strong style={{ fontSize: '10pt' }}>{reportDate}</strong>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <UltrasoundSummary title={t('Current Follow-up')} data={data} t={t} />
          {previousData && hasObgynFollowUpData(previousData) && <UltrasoundSummary title={t('Previous Follow-up')} data={previousData} t={t} />}
        </div>
      </section>

      <section style={{ marginTop: 4, borderTop: '1px solid #94a3b8', paddingTop: 7 }}>
        <h2 style={{ margin: '0 0 5px', fontSize: '14pt', color: '#173d80', fontFamily: 'var(--font-rx-heading)' }}>℞</h2>
        {items.length ? items.map((item, index) => <div key={`${item.id || item.drug_name}-${index}`} dir="ltr" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, padding: '3px 0', borderBottom: '1px dotted #cbd5e1', pageBreakInside: 'avoid', direction: 'ltr', textAlign: 'left', unicodeBidi: 'plaintext' }}>
          <strong>{index + 1}. {item.drug_name}</strong>
          <span>{[item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}</span>
          {item.instructions && <span style={{ gridColumn: '1 / -1' }}>{item.instructions}</span>}
        </div>) : <div style={{ minHeight: 24 }} />}
      </section>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, paddingTop: 5, borderTop: '1px solid #cbd5e1' }}>
        <span>{clinic?.address || ''}</span>
        <span style={{ textAlign: 'center', minWidth: 100 }}>{doctor || clinic?.owner_name || ''}<br />{t('Signature & Stamp')}</span>
      </div>
      <style>{`@media print { @page { size: ${pageSize} portrait; margin: 8mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
    </div>
  );
});

export default ObGynPrescriptionPrint;

import React, { forwardRef } from 'react';
import dayjs from 'dayjs';
import { formatLabResult } from '../utils/assistantLabTests';

function DisplayField({ label, value }) {
  if (value === undefined || value === null || value === '') return null;
  return <div style={{ padding: '2px 0', borderBottom: '1px dotted #94a3b8' }}><strong>{label}: </strong>{value}</div>;
}

function UltrasoundSummary({ title, data, t }) {
  if (!data) return <section style={{ flex: 1, minHeight: 75, border: '1px solid #cbd5e1', borderRadius: 6, padding: 8 }}><strong>{title}</strong><p style={{ color: '#64748b', marginTop: 8 }}>{t('No previous scan recorded')}</p></section>;
  const measurements = data.measurements || {};
  const fetusSex = data.fetus_sex || (Number(data.male_fetuses) > 0 ? 'male' : Number(data.female_fetuses) > 0 ? 'female' : null);
  return (
    <section style={{ flex: 1, minHeight: 75, border: '1px solid #cbd5e1', borderRadius: 6, padding: 8, pageBreakInside: 'avoid' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid #e2e8f0', paddingBottom: 4, marginBottom: 5 }}>
        <strong>{title} · {data.type === 'gyn' ? t('GYN') : t('OBS')}</strong>
        <span>{data.report_date ? dayjs(data.report_date).format('DD/MM/YYYY') : '—'}</span>
      </div>
      {data.type === 'obs' ? <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px' }}>
        <DisplayField label="Sex" value={fetusSex === 'male' ? '♂ Male' : fetusSex === 'female' ? '♀ Female' : ''} />
        <DisplayField label="BPD" value={measurements.bpd ? `${measurements.bpd} wk` : ''} />
        <DisplayField label="AC" value={measurements.ac ? `${measurements.ac} wk` : ''} />
        <DisplayField label="FL" value={measurements.fl ? `${measurements.fl} wk` : ''} />
      </div> : <div>
        <p>{(data.gyn_findings || []).map((finding) => t({ left_ovary: 'Left ovary', right_ovary: 'Right ovary' }[finding] || finding)).join(' · ')}</p>
        {data.gyn_notes && <p style={{ whiteSpace: 'pre-wrap' }}>{data.gyn_notes}</p>}
      </div>}
      {data.ultrasound_notes && <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{data.ultrasound_notes}</p>}
    </section>
  );
}

const ObGynPrescriptionPrint = forwardRef(function ObGynPrescriptionPrint(
  { patient, visit, data = {}, previousReport, items = [], clinic, logoUrl, doctor, date, pageSize = clinic?.prescription_paper_size || 'A5', t = (value) => value, rtl = false },
  ref
) {
  const labResults = Object.entries(visit?.lab_results || {}).filter(([, result]) => String(result || '').trim());
  const previousData = previousReport?.consultations?.find((entry) => entry.obgyn_data)?.obgyn_data;
  const reportDate = data.report_date || date || dayjs().format('DD/MM/YYYY');
  const paraValue = visit?.para_first !== null && visit?.para_first !== undefined || visit?.para_second !== null && visit?.para_second !== undefined
    ? `${visit?.para_first ?? 0}+${visit?.para_second ?? 0}` : (visit?.para ?? '—');
  const childrenValue = visit?.living_children_male !== null && visit?.living_children_male !== undefined || visit?.living_children_female !== null && visit?.living_children_female !== undefined
    ? `M${visit?.living_children_male ?? 0}/F${visit?.living_children_female ?? 0}` : (visit?.living_children ?? '—');
  const lastDeliveryValue = visit?.last_delivery_interval !== null && visit?.last_delivery_interval !== undefined
    ? `${visit.last_delivery_interval} ${visit.last_delivery_unit || 'M'}`
    : (visit?.last_delivery_date ? dayjs(visit.last_delivery_date).format('DD/MM/YYYY') : '');

  return (
    <div ref={ref} style={{ width: pageSize === 'A4' ? '188mm' : '126mm', minHeight: pageSize === 'A4' ? '275mm' : '188mm', margin: '0 auto', padding: '3mm', boxSizing: 'border-box', background: '#fff', color: '#172554', fontFamily: 'var(--font-sans), Arial, sans-serif', direction: rtl ? 'rtl' : 'ltr', fontSize: '9pt', lineHeight: 1.35 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.8fr 1fr', gap: 12, minHeight: 70, direction: 'ltr', borderBottom: '2px solid #173d80', paddingBottom: 8 }}>
        <section style={{ direction: rtl ? 'rtl' : 'ltr' }}>
          <div style={{ fontSize: '12pt', fontWeight: 700, marginBottom: 3 }}>{patient?.full_name || '—'}</div>
          <DisplayField label={t('Address')} value={patient?.address} />
          <DisplayField label={t('Date')} value={date || dayjs().format('DD/MM/YYYY')} />
          <DisplayField label="G" value={visit?.gravida} />
          <DisplayField label="P" value={paraValue} />
          <DisplayField label="A" value={visit?.abortions} />
          <DisplayField label="E" value={visit?.ectopic_pregnancies} />
          <DisplayField label="M/F" value={childrenValue} />
          <DisplayField label="LD" value={lastDeliveryValue} />
          <DisplayField label="LMP" value={visit?.lmp_date ? dayjs(visit.lmp_date).format('DD/MM/YYYY') : ''} />
        </section>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', borderInline: '1px solid #cbd5e1', padding: 6 }}>
          {logoUrl ? <img src={logoUrl} alt={clinic?.name || t('Clinic Logo')} style={{ maxWidth: '100%', maxHeight: 78, objectFit: 'contain' }} /> : <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '12pt' }}>{clinic?.name || t('Clinic')}</div>}
        </div>
        <section style={{ direction: 'ltr', textAlign: 'left' }} dir="ltr">
          <h2 style={{ margin: '0 0 4px', fontSize: '10pt' }}>{t('Lab Results')}</h2>
          {labResults.length || visit?.other_lab_results ? <>
            {labResults.map(([lab, result]) => <div key={lab} dir="ltr" style={{ direction: 'ltr', textAlign: 'left', unicodeBidi: 'isolate', borderBottom: '1px dotted #94a3b8', padding: '2px 0' }}><strong>{lab}:</strong> <span dir="ltr">{formatLabResult(result)}</span></div>)}
            {visit?.other_lab_results && <div dir="auto" style={{ whiteSpace: 'pre-wrap', borderBottom: '1px dotted #94a3b8', padding: '2px 0' }}>{visit.other_lab_results}</div>}
          </> : <div style={{ color: '#94a3b8' }}>—</div>}
        </section>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, padding: '7px 0', borderBottom: '1px solid #cbd5e1' }}>
        <DisplayField label="BP" value={visit?.bp_systolic && visit?.bp_diastolic ? `${visit.bp_systolic}/${visit.bp_diastolic}` : ''} />
        <DisplayField label={t('Notes')} value={visit?.triage_notes} />
        <div style={{ gridColumn: '1 / -1' }}><DisplayField label={t('Chief Complaint')} value={visit?.chief_complaint} /></div>
      </div>

      <section style={{ padding: '8px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
          <h2 style={{ margin: 0, fontSize: '13pt', color: '#173d80' }}>U/S · {data.type === 'gyn' ? t('GYN') : t('OBS')}</h2>
          <strong style={{ fontSize: '10pt' }}>{reportDate}</strong>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <UltrasoundSummary title={t('Current Follow-up')} data={data} t={t} />
          <UltrasoundSummary title={t('Previous Follow-up')} data={previousData} t={t} />
        </div>
      </section>

      <section style={{ marginTop: 4, borderTop: '1px solid #94a3b8', paddingTop: 7 }}>
        <h2 style={{ margin: '0 0 5px', fontSize: '13pt', color: '#173d80' }}>℞</h2>
        {items.length ? items.map((item, index) => <div key={`${item.id || item.drug_name}-${index}`} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, padding: '3px 0', borderBottom: '1px dotted #cbd5e1', pageBreakInside: 'avoid' }}>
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

/**
 * @file components/PrescriptionPrint.jsx
 * @description Printable A5/A4 prescription layout with dynamic SaaS tenant clinic header/footer.
 */

import React, { forwardRef } from 'react';
import dayjs from 'dayjs';
import { formatLabResult, getLabResultsWithDates } from '../utils/assistantLabTests';
import { formatPrescriptionDate, getObgynPrescriptionHeader } from '../utils/obgynPrescriptionHeader';
import { formatMedicalHistory, getMedicalHistoryEntries } from '../utils/medicalHistory';
import { formatGynFindings } from '../utils/gynFindings';
import { hasObgynFollowUpData, resolveFetusSexSymbol } from '../utils/obgynFollowUp';

function formatUltrasoundSummaryText(data, t, { extraNotes = '', includeDate = false } = {}) {
  if (!data && !extraNotes) return '';
  const dateHeader = includeDate && data?.report_date ? dayjs(data.report_date).format('DD/MM/YYYY') : '';
  const usMeasurements = data?.type !== 'gyn'
    ? ['bpd', 'ac', 'fl', 'tcd', 'hc', 'crl']
        .map((key) => {
          const value = data?.measurements?.[key];
          if (value === undefined || value === null || value === '') return '';
          const legacyWeek = data?.measurements?.[`${key}_week`];
          return `${key.toUpperCase()}: ${value}${legacyWeek ? ` / ${legacyWeek}` : ''} wk`;
        })
        .filter(Boolean)
        .join(' · ')
    : '';
  const estWeight = data?.type !== 'gyn' && data?.measurements?.weight
    ? `${t('Estimated Weight')}: ${data.measurements.weight} g`
    : '';
  const fetusSexSymbol = data?.type !== 'gyn' ? resolveFetusSexSymbol(data) : '';
  const usOptions = [['iugr', 'IUGR'], ['macrosomic', 'Macrosomic'], ['wt', 'Wt']]
    .filter(([key]) => data?.type !== 'gyn' && data?.ultrasound_options?.[key]?.selected)
    .map(([key, label]) => {
      const value = key === 'wt' ? String(data.ultrasound_options[key]?.value ?? '').trim() : '';
      return `${label}${value ? `: ${value}` : ''}`;
    })
    .join('\n');
  return [
    dateHeader,
    fetusSexSymbol,
    usMeasurements,
    estWeight,
    usOptions,
    data?.type === 'gyn' ? formatGynFindings(data, t) : '',
    data?.gyn_notes,
    data?.ultrasound_notes ? `${t('Other')}: ${data.ultrasound_notes}` : '',
    data?.report_text,
    extraNotes,
  ].filter(Boolean).join('\n');
}

const PrescriptionPrint = forwardRef(function PrescriptionPrint(
  { patient, items = [], doctor, date, clinic, templateUrl, templateLayout, logoUrl, visit, obgynData, previousObgynData, pageSize = clinic?.prescription_paper_size || 'A5', t = (value) => value, rtl = false },
  ref
) {
  const clinicName = clinic?.name || 'Ob/Gyn Clinic';
  const clinicSub  = clinic?.prescription_header || clinic?.specialty || 'Obstetrics & Gynecology Specialist';
  const clinicFooter = clinic?.prescription_footer || '';
  const contactLine = [clinic?.address, clinic?.phone].filter(Boolean).join(' · ');
  const header = getObgynPrescriptionHeader(patient, visit, date);
  const medicalHistoryEntries = getMedicalHistoryEntries(visit, t);
  const medicalHistory = formatMedicalHistory(visit, t);
  const clinicalSummaryEntries = [
    [t('Blood Pressure (BP)'), visit?.bp_systolic != null && visit?.bp_diastolic != null ? `${visit.bp_systolic}/${visit.bp_diastolic}` : ''],
    [t('Weight (kg)'), visit?.weight_kg],
    [t('Pulse (bpm)'), visit?.pulse_bpm],
    [t('Temperature (°C)'), visit?.temperature_celsius],
    [t('Chief Complaint'), visit?.chief_complaint],
    [t('Notes'), visit?.triage_notes],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '');
  const labRows = getLabResultsWithDates(visit);
  const labs = [labRows.map(([name, value, testDate]) => `${name}: ${formatLabResult(value) || '—'}${testDate ? ` · ${formatPrescriptionDate(testDate)}` : ''}`).join('\n'), visit?.other_lab_results].filter(Boolean).join('\n');
  const ultrasound = formatUltrasoundSummaryText(obgynData, t, { extraNotes: visit?.ultrasound_report });
  const previousUltrasound = previousObgynData && hasObgynFollowUpData(previousObgynData)
    ? formatUltrasoundSummaryText(previousObgynData, t, { includeDate: true })
    : '';
  const fieldValues = {
    patient_name: header.patientName,
    patient_code: patient?.patient_code || visit?.patient_code || '',
    date: header.date,
    address: patient?.address || visit?.address || '',
    p: String(header.para),
    a: String(header.abortions),
    e: String(header.ectopicPregnancies),
    male_children: String(header.maleChildren),
    female_children: String(header.femaleChildren),
    ld: String(header.lastDelivery),
    lmp: String(header.lmp),
    labs,
    medical_history: medicalHistory,
    ultrasound,
    previous_ultrasound: previousUltrasound,
    medications: items.map((item, index) => `${index + 1}. ${item.drug_name}${[item.dosage, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ') ? ` — ${[item.dosage, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ')}` : ''}`).join('\n'),
  };
  const printLabels = {
    patient_name: `${t('Patient Name')}: `,
    patient_code: `${t('Patient Code')}: `,
    date: `${t('Date')}: `,
    address: `${t('Address')}: `,
    p: 'P: ', a: 'A: ', e: 'E: ', male_children: '♂ ', female_children: '♀ ',
    ld: 'LD: ', lmp: 'LMP: ',
    labs: `${t('Lab Results')}: `,
    medical_history: `${t('Patient Medical History')}: `,
    ultrasound: 'U/S: ',
    previous_ultrasound: `${t('Previous Ultrasound Report')}: `,
    medications: `${t('Medications')}: `,
  };
  const legacyLabelFields = new Set(['p', 'a', 'e', 'male_children', 'female_children', 'ld', 'lmp']);
  const defaultPositions = {
    patient_code: { x: 8, y: 32, width: 28 },
    p: { x: 8, y: 35, width: 18 }, a: { x: 29, y: 35, width: 18 }, e: { x: 50, y: 35, width: 18 },
    male_children: { x: 8, y: 40, width: 20 }, female_children: { x: 32, y: 40, width: 20 },
    ld: { x: 8, y: 45, width: 30 }, lmp: { x: 8, y: 50, width: 35 }, labs: { x: 70, y: 31, width: 24 },
    medical_history: { x: 8, y: 57, width: 84 }, ultrasound: { x: 8, y: 67, width: 40 },
    previous_ultrasound: { x: 52, y: 67, width: 40 }, medications: { x: 8, y: 81, width: 84 },
  };
  const namePosition = templateLayout?.patient_name || { x: rtl ? 55 : 5, y: 38, width: rtl ? 37 : 52 };
  const datePosition = templateLayout?.date || { x: rtl ? 14 : 67, y: 38, width: rtl ? 28 : 28 };

  if (templateUrl) {
    return (
      <div ref={ref} style={{ position: 'relative', width: pageSize === 'A4' ? '210mm' : '148mm', height: pageSize === 'A4' ? '297mm' : '210mm', margin: 0, overflow: 'hidden', color: '#142b66', background: '#fff', fontFamily: 'var(--font-rx-body)', direction: rtl ? 'rtl' : 'ltr' }}>
        <img src={templateUrl} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill' }} />
        {logoUrl && templateLayout?.logo?.visible !== false && (() => {
          const logoPosition = templateLayout?.logo || { x: 40, y: 9, width: 20 };
          return <img src={logoUrl} alt={clinic?.name || ''} style={{ position: 'absolute', top: `${logoPosition.y}%`, left: `${logoPosition.x}%`, transform: 'translateY(-50%)', width: `${logoPosition.width}%`, height: '14%', objectFit: 'contain' }} />;
        })()}
        {Object.entries(fieldValues).map(([key, value]) => {
          if (value === undefined || value === null || value === '') return null;
          // Do not unexpectedly stamp Previous Ultrasound over an older saved layout until positioned.
          if (key === 'previous_ultrasound' && templateLayout && !templateLayout.previous_ultrasound) return null;
          const legacyPosition = key === 'male_children' ? templateLayout?.children : null;
          const position = templateLayout?.[key] || legacyPosition || defaultPositions[key] || (key === 'patient_name' ? namePosition : key === 'date' ? datePosition : null);
          if (!position || position.visible === false) return null;
          const showLabel = position.show_label_customized === true
            ? position.show_label === true
            : legacyLabelFields.has(key) && position.show_label !== false;
          if (key === 'labs') {
            return <div key={key} dir="ltr" style={{ position: 'absolute', top: `${position.y}%`, left: `${position.x}%`, transform: 'translateY(-50%)', width: `${position.width}%`, maxHeight: '30%', overflow: 'hidden', direction: 'ltr', textAlign: 'left', unicodeBidi: 'isolate', fontSize: '8.2pt', fontWeight: 600, lineHeight: 1.3 }}>
              {showLabel && <div style={{ marginBottom: '1mm', fontWeight: 700 }}>{printLabels.labs}</div>}
              {labRows.map(([name, result, testDate]) => <div key={name} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) max-content', alignItems: 'start', columnGap: '1mm', borderBottom: '1px dotted #cbd5e1', padding: '0.35mm 0' }}>
                <span dir="ltr" style={{ minWidth: 0, overflowWrap: 'anywhere', direction: 'ltr', unicodeBidi: 'isolate' }}><strong>{name}:</strong> {formatLabResult(result) || '—'}</span>
                {testDate && <span dir="ltr" style={{ whiteSpace: 'nowrap', direction: 'ltr', unicodeBidi: 'isolate', textAlign: 'right' }}>{formatPrescriptionDate(testDate)}</span>}
              </div>)}
              {visit?.other_lab_results && <div dir="auto" style={{ paddingTop: '0.5mm', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{visit.other_lab_results}</div>}
            </div>;
          }
          const outputValue = printLabels[key] && showLabel ? `${printLabels[key]}${value}` : value;
          const leftToRight = key === 'labs' || key === 'medications';
          return <div key={key} dir={leftToRight ? 'ltr' : 'auto'} style={{ position: 'absolute', top: `${position.y}%`, left: `${position.x}%`, transform: 'translateY(-50%)', width: `${position.width}%`, maxHeight: ['medications', 'labs', 'ultrasound', 'previous_ultrasound', 'medical_history'].includes(key) ? '30%' : undefined, overflow: 'hidden', whiteSpace: 'pre-wrap', fontSize: key === 'patient_name' ? '13pt' : '9.5pt', fontWeight: key === 'patient_name' ? 700 : 600, direction: leftToRight ? 'ltr' : undefined, unicodeBidi: leftToRight ? 'plaintext' : 'plaintext', textAlign: leftToRight ? 'left' : rtl ? 'right' : 'left', lineHeight: 1.42 }}>{outputValue}</div>;
        })}
        <style>{`@media print { @page { size: ${pageSize} portrait; margin: 0; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      style={{
        fontFamily: 'var(--font-rx-body)',
        width: pageSize === 'A4' ? '190mm' : '128mm',
        boxSizing: 'border-box',
        maxWidth: '100%',
        margin: '0 auto',
        padding: '10mm',
        fontSize: '10.8pt',
        color: '#1a1a1a',
        lineHeight: '1.55',
        backgroundColor: '#ffffff',
        direction: rtl ? 'rtl' : 'ltr',
      }}
    >
      {/* ── Clinic Header ──────────────────────────────────────── */}
      <div style={{ textAlign: 'center', borderBottom: '2px solid #0d9488', paddingBottom: '8px', marginBottom: '12px' }}>
        {logoUrl && <img src={logoUrl} alt={clinicName} style={{ display: 'block', maxWidth: 130, maxHeight: 70, objectFit: 'contain', margin: '0 auto 6px' }} />}
        <h1 style={{ margin: 0, fontSize: '17pt', fontWeight: 'bold', color: '#0d9488', fontFamily: 'var(--font-rx-heading)', letterSpacing: '0.01em' }}>
          {clinicName}
        </h1>
        <p style={{ margin: '2px 0', fontSize: '9pt', color: '#555' }}>
          {clinicSub}
        </p>
        <p style={{ margin: '2px 0', fontSize: '9pt', color: '#555' }}>
          {doctor || clinic?.owner_name || 'Dr. ___________'}
        </p>
        {contactLine && (
          <p style={{ margin: '2px 0', fontSize: '8pt', color: '#777' }}>{contactLine}</p>
        )}
      </div>

      {/* ── Patient Info ───────────────────────────────────────── */}
      <div style={{ marginBottom: '12px', padding: '6px 8px', backgroundColor: '#f8f9fa', borderRadius: '4px', fontSize: '10pt' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span><strong>{t('Patient Name')}:</strong> {patient?.full_name || '___________'}</span>
          <span><strong>{t('Age')}:</strong> {patient?.age ?? visit?.age ?? '___'}</span>
        </div>
          {(patient?.patient_code || visit?.patient_code) && <div style={{ marginTop: '3px' }}><strong>{t('Patient Code')}:</strong> <bdi dir="ltr" style={{ unicodeBidi: 'isolate', fontFamily: 'monospace' }}>{patient?.patient_code || visit?.patient_code}</bdi></div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
          <span><strong>{t('Date')}:</strong> {date || dayjs().format('DD MMM YYYY')}</span>
        </div>
      </div>

      {clinicalSummaryEntries.length > 0 && <section style={{ marginBottom: 10, padding: '6px 8px', backgroundColor: '#f8f9fa', borderRadius: 4, fontSize: '9pt', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 12px' }}>
        {clinicalSummaryEntries.map(([label, value]) => <div key={label} style={{ whiteSpace: 'pre-wrap' }}><strong>{label}:</strong> {value}</div>)}
      </section>}

      {medicalHistoryEntries.length > 0 && <section style={{ marginBottom: 12, padding: '6px 8px', border: '1px solid #fde68a', borderRadius: 4, background: '#fffbeb', fontSize: '9pt', whiteSpace: 'pre-wrap' }}>
        <strong style={{ display: 'block', marginBottom: 4 }}>{t('Patient Medical History')}</strong>
        {medicalHistoryEntries.map(({ field, label, value }) => <div key={field}><strong>{label}:</strong> {value}</div>)}
      </section>}

      {(ultrasound || previousUltrasound) && <section style={{ marginBottom: 12, padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '9pt', display: 'flex', gap: 10 }}>
        {ultrasound && <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}><strong style={{ display: 'block', marginBottom: 2 }}>U/S</strong>{ultrasound}</div>}
        {previousUltrasound && <div style={{ flex: 1, whiteSpace: 'pre-wrap', borderInlineStart: ultrasound ? '1px solid #e2e8f0' : 'none', paddingInlineStart: ultrasound ? 10 : 0 }}><strong style={{ display: 'block', marginBottom: 2 }}>{t('Previous Ultrasound Report')}</strong>{previousUltrasound}</div>}
      </section>}

      {/* ── Rx Symbol ─────────────────────────────────────────── */}
      <div style={{ fontSize: '19pt', fontWeight: 'bold', marginBottom: '8px', color: '#0d9488', fontFamily: 'var(--font-rx-heading)' }}>℞</div>

      {/* ── Prescription Items ─────────────────────────────────── */}
      <ol style={{ margin: 0, paddingLeft: '18px', listStyle: 'decimal' }}>
        {items.map((item, idx) => (
          <li key={idx} dir="ltr" style={{ marginBottom: '12px', pageBreakInside: 'avoid', direction: 'ltr', textAlign: 'left' }}>
            <div dir="ltr" style={{ fontWeight: 'bold', fontSize: '12pt', direction: 'ltr', textAlign: 'left' }}>{item.drug_name}</div>
            {item.generic_name && (
              <div dir="ltr" style={{ fontSize: '9pt', color: '#666', fontStyle: 'italic', direction: 'ltr', textAlign: 'left' }}>({item.generic_name})</div>
            )}
            <div dir="ltr" style={{ marginTop: '2px', fontSize: '10pt', direction: 'ltr', textAlign: 'left', unicodeBidi: 'plaintext' }}>
              {[item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}
            </div>
            {item.instructions && (
              <div dir="auto" style={{ fontSize: '9pt', color: '#444', marginTop: '2px' }}>
                {t('Instructions')}: {item.instructions}
              </div>
            )}
          </li>
        ))}
      </ol>

      {/* ── Doctor Signature ───────────────────────────────────── */}
      <div style={{ marginTop: '28px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div style={{ fontSize: '8pt', color: '#666', maxWidth: '60%' }}>
          {clinicFooter}
        </div>
        <div style={{ textAlign: 'center', width: '130px' }}>
          <div style={{ borderTop: '1px solid #333', paddingTop: '4px' }}>
            <div style={{ fontSize: '10pt', fontWeight: 'bold' }}>{doctor || clinic?.owner_name || 'Dr. ___________'}</div>
            <div style={{ fontSize: '8pt', color: '#555' }}>{t('Signature & Stamp')}</div>
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          @page { size: ${pageSize} portrait; margin: 10mm; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </div>
  );
});

export default PrescriptionPrint;

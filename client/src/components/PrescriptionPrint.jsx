/**
 * @file components/PrescriptionPrint.jsx
 * @description Printable A5/A4 prescription layout with dynamic SaaS tenant clinic header/footer.
 */

import React, { forwardRef } from 'react';
import dayjs from 'dayjs';

const PrescriptionPrint = forwardRef(function PrescriptionPrint(
  { patient, items = [], doctor, date, clinic, templateUrl, templateLayout, logoUrl, visit, obgynData, pageSize = clinic?.prescription_paper_size || 'A5', t = (value) => value, rtl = false },
  ref
) {
  const clinicName = clinic?.name || 'Ob/Gyn Clinic';
  const clinicSub  = clinic?.prescription_header || clinic?.specialty || 'Obstetrics & Gynecology Specialist';
  const clinicFooter = clinic?.prescription_footer || '';
  const contactLine = [clinic?.address, clinic?.phone].filter(Boolean).join(' · ');
  const para = visit?.para_first != null || visit?.para_second != null ? `${visit?.para_first ?? 0} + ${visit?.para_second ?? 0}` : (visit?.para || '');
  const ld = visit?.last_delivery_interval != null ? `${visit.last_delivery_interval} ${visit.last_delivery_unit || ''}`.trim() : (visit?.last_delivery_date || '');
  const labs = [Object.entries(visit?.lab_results || {}).filter(([, value]) => String(value ?? '').trim()).map(([name, value]) => `${name}: ${value}`).join('\n'), visit?.other_lab_results].filter(Boolean).join('\n');
  const usMeasurements = Object.entries(obgynData?.measurements || {}).filter(([, value]) => String(value ?? '').trim()).map(([key, value]) => `${key.toUpperCase()}: ${value} wk`).join(' · ');
  const ultrasound = [obgynData?.type ? (obgynData.type === 'gyn' ? 'GYN' : 'OBS') : '', usMeasurements, obgynData?.gyn_notes, obgynData?.ultrasound_notes, obgynData?.report_text, visit?.ultrasound_report].filter(Boolean).join('\n');
  const lmp = visit?.lmp_date ? dayjs(visit.lmp_date).format('DD/MM/YYYY') : '';
  const fieldValues = { patient_name: patient?.full_name || '', date: date || dayjs().format('DD/MM/YYYY'), address: patient?.address || clinic?.address || '', p: para, ld, lmp, labs, ultrasound, medications: items.map((item, index) => `${index + 1}. ${item.drug_name}${[item.dosage, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ') ? ` — ${[item.dosage, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ')}` : ''}`).join('\n') };
  const namePosition = templateLayout?.patient_name || { x: rtl ? 55 : 5, y: 38, width: rtl ? 37 : 52 };
  const datePosition = templateLayout?.date || { x: rtl ? 14 : 67, y: 38, width: rtl ? 28 : 28 };

  if (templateUrl) {
    return (
      <div ref={ref} style={{ position: 'relative', width: pageSize === 'A4' ? '210mm' : '148mm', height: pageSize === 'A4' ? '297mm' : '210mm', margin: 0, overflow: 'hidden', color: '#142b66', background: '#fff', fontFamily: 'var(--font-sans), Arial, sans-serif', direction: rtl ? 'rtl' : 'ltr' }}>
        <img src={templateUrl} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill' }} />
        {logoUrl && <img src={logoUrl} alt={clinic?.name || ''} style={{ position: 'absolute', top: '3%', left: '40%', width: '20%', height: '14%', objectFit: 'contain' }} />}
        {Object.entries(fieldValues).map(([key, value]) => {
          if (!value) return null;
          const position = templateLayout?.[key] || (key === 'patient_name' ? namePosition : key === 'date' ? datePosition : null);
          if (!position) return null;
          return <div key={key} dir="auto" style={{ position: 'absolute', top: `${position.y}%`, left: `${position.x}%`, transform: 'translateY(-50%)', width: `${position.width}%`, maxHeight: key === 'medications' || key === 'labs' || key === 'ultrasound' ? '30%' : undefined, overflow: 'hidden', whiteSpace: 'pre-wrap', fontSize: key === 'patient_name' ? '12pt' : '9pt', fontWeight: key === 'patient_name' ? 700 : 500, textAlign: rtl ? 'right' : 'left', lineHeight: 1.3 }}>{value}</div>;
        })}
        <style>{`@media print { @page { size: ${pageSize} portrait; margin: 0; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      style={{
        fontFamily: 'var(--font-sans), Arial, sans-serif',
        width: pageSize === 'A4' ? '190mm' : '128mm',
        boxSizing: 'border-box',
        maxWidth: '100%',
        margin: '0 auto',
        padding: '10mm',
        fontSize: '11pt',
        color: '#1a1a1a',
        lineHeight: '1.5',
        backgroundColor: '#ffffff',
        direction: rtl ? 'rtl' : 'ltr',
      }}
    >
      {/* ── Clinic Header ──────────────────────────────────────── */}
      <div style={{ textAlign: 'center', borderBottom: '2px solid #0d9488', paddingBottom: '8px', marginBottom: '12px' }}>
        {logoUrl && <img src={logoUrl} alt={clinicName} style={{ display: 'block', maxWidth: 130, maxHeight: 70, objectFit: 'contain', margin: '0 auto 6px' }} />}
        <h1 style={{ margin: 0, fontSize: '16pt', fontWeight: 'bold', color: '#0d9488' }}>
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
          <span><strong>{t('Age')}:</strong> {patient?.age || '___'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
          <span><strong>{t('Date')}:</strong> {date || dayjs().format('DD MMM YYYY')}</span>
          <span><strong>{t('Patient Code')}:</strong> {patient?.patient_code || '___________'}</span>
        </div>
      </div>

      {/* ── Rx Symbol ─────────────────────────────────────────── */}
      <div style={{ fontSize: '18pt', fontWeight: 'bold', marginBottom: '8px', color: '#0d9488' }}>℞</div>

      {/* ── Prescription Items ─────────────────────────────────── */}
      <ol style={{ margin: 0, paddingLeft: '18px', listStyle: 'decimal' }}>
        {items.map((item, idx) => (
          <li key={idx} style={{ marginBottom: '12px', pageBreakInside: 'avoid' }}>
            <div style={{ fontWeight: 'bold', fontSize: '12pt' }}>{item.drug_name}</div>
            {item.generic_name && (
              <div style={{ fontSize: '9pt', color: '#666', fontStyle: 'italic' }}>({item.generic_name})</div>
            )}
            <div dir="auto" style={{ marginTop: '2px', fontSize: '10pt' }}>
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

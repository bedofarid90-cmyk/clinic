/**
 * @file components/PrescriptionPrint.jsx
 * @description Printable A5/A4 prescription layout with dynamic SaaS tenant clinic header/footer.
 */

import React, { forwardRef } from 'react';
import dayjs from 'dayjs';

const PrescriptionPrint = forwardRef(function PrescriptionPrint(
  { patient, items = [], doctor, date, clinic },
  ref
) {
  const clinicName = clinic?.name || 'Ob/Gyn Clinic';
  const clinicSub  = clinic?.prescription_header || clinic?.specialty || 'Obstetrics & Gynecology Specialist';
  const clinicFooter = clinic?.prescription_footer || '';
  const contactLine = [clinic?.address, clinic?.phone].filter(Boolean).join(' · ');

  return (
    <div
      ref={ref}
      style={{
        fontFamily: 'Arial, sans-serif',
        maxWidth: '148mm',
        margin: '0 auto',
        padding: '10mm',
        fontSize: '11pt',
        color: '#1a1a1a',
        lineHeight: '1.5',
        backgroundColor: '#ffffff',
      }}
    >
      {/* ── Clinic Header ──────────────────────────────────────── */}
      <div style={{ textAlign: 'center', borderBottom: '2px solid #0d9488', paddingBottom: '8px', marginBottom: '12px' }}>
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
          <span><strong>Name:</strong> {patient?.full_name || '___________'}</span>
          <span><strong>Age:</strong> {patient?.age || '___'}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
          <span><strong>Date:</strong> {date || dayjs().format('DD MMM YYYY')}</span>
          <span><strong>Code:</strong> {patient?.patient_code || '___________'}</span>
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
            <div style={{ marginTop: '2px', fontSize: '10pt' }}>
              {[item.dosage, item.frequency, item.duration].filter(Boolean).join(' · ')}
            </div>
            {item.instructions && (
              <div style={{ fontSize: '9pt', color: '#444', marginTop: '2px' }}>
                Note: {item.instructions}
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
            <div style={{ fontSize: '8pt', color: '#555' }}>Signature & Stamp</div>
          </div>
        </div>
      </div>

      <style>{`
        @media print {
          @page { size: A5; margin: 10mm; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
    </div>
  );
});

export default PrescriptionPrint;

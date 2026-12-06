import React, { forwardRef } from 'react';

const MedicalReportPrint = forwardRef(function MedicalReportPrint(
  { patient, clinic, doctor, date, title, content, logoUrl, pageSize = 'A4' },
  ref,
) {
  return (
    <article
      ref={ref}
      dir="rtl"
      lang="ar"
      style={{
        width: pageSize === 'A4' ? '190mm' : '128mm',
        minHeight: pageSize === 'A4' ? '275mm' : '188mm',
        boxSizing: 'border-box',
        margin: '0 auto',
        padding: '12mm',
        color: '#172033',
        background: '#fff',
        fontFamily: 'var(--font-sans), Arial, sans-serif',
        fontSize: '12pt',
        lineHeight: 1.9,
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingBottom: 12, borderBottom: '2px solid #0f766e' }}>
        <div>
          <h1 style={{ margin: 0, color: '#0f766e', fontSize: '18pt' }}>{clinic?.name || 'العيادة'}</h1>
          {clinic?.address && <p style={{ margin: '3px 0 0', fontSize: '9pt' }}>{clinic.address}</p>}
          {clinic?.phone && <p style={{ margin: '2px 0 0', fontSize: '9pt', direction: 'ltr', textAlign: 'right' }}>{clinic.phone}</p>}
        </div>
        {logoUrl && <img src={logoUrl} alt="شعار العيادة" style={{ maxWidth: 115, maxHeight: 72, objectFit: 'contain' }} />}
      </header>

      <h2 style={{ margin: '26px 0 18px', textAlign: 'center', fontSize: '17pt' }}>{title}</h2>
      <section style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 18px', padding: '10px 12px', border: '1px solid #d7e1e5', borderRadius: 5, fontSize: '10pt' }}>
        <span><strong>اسم المريضة:</strong> {patient?.full_name || '—'}</span>
        <span><strong>رقم الملف:</strong> {patient?.patient_code || '—'}</span>
        <span><strong>العمر:</strong> {patient?.age ?? '—'}</span>
        <span><strong>تاريخ التقرير:</strong> {date || '—'}</span>
      </section>

      <main style={{ minHeight: pageSize === 'A4' ? 360 : 190, padding: '24px 4px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {content}
      </main>

      <footer style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 20, marginTop: 24, paddingTop: 12, borderTop: '1px solid #94a3b8', fontSize: '10pt' }}>
        <span>توقيع وختم الطبيب</span>
        <span style={{ minWidth: 145, textAlign: 'center' }}>{doctor || clinic?.owner_name || 'الطبيب'}<br /><span style={{ color: '#64748b' }}>الطبيب المعالج</span></span>
      </footer>

      <style>{`@media print { @page { size: ${pageSize} portrait; margin: 10mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
    </article>
  );
});

export default MedicalReportPrint;

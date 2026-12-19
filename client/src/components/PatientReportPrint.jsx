import React, { forwardRef } from 'react';
import dayjs from 'dayjs';

const PatientReportPrint = forwardRef(function PatientReportPrint(
  { patient, visits = [], clinic, doctor, date, templateUrl, templateLayout, logoUrl, pageSize = clinic?.report_paper_size || 'A4', t = (value) => value, rtl = false },
  ref
) {
  const today = date || dayjs().locale('ar').format('DD/MM/YYYY');
  const contact = [clinic?.address, clinic?.phone].filter(Boolean).join(' · ');
  const namePosition = templateLayout?.patient_name || { x: rtl ? 55 : 5, y: 38, width: rtl ? 37 : 52 };
  const datePosition = templateLayout?.date || { x: rtl ? 14 : 67, y: 38, width: rtl ? 28 : 28 };

  if (templateUrl) {
    return (
      <div ref={ref} style={{ position: 'relative', width: pageSize === 'A4' ? '210mm' : '148mm', height: pageSize === 'A4' ? '297mm' : '210mm', margin: 0, overflow: 'hidden', color: '#142b66', background: '#fff', fontFamily: 'var(--font-sans), Arial, sans-serif', direction: rtl ? 'rtl' : 'ltr' }}>
        <img src={templateUrl} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill' }} />
        {logoUrl && <img src={logoUrl} alt={clinic?.name || ''} style={{ position: 'absolute', top: '3%', left: '40%', width: '20%', height: '14%', objectFit: 'contain' }} />}
        {templateLayout?.patient_name?.visible !== false && <span style={{ position: 'absolute', top: `${namePosition.y}%`, left: `${namePosition.x}%`, transform: 'translateY(-50%)', width: `${namePosition.width}%`, overflow: 'hidden', whiteSpace: 'nowrap', fontSize: '13pt', fontWeight: 700, textAlign: rtl ? 'right' : 'left' }}>{patient?.full_name || ''}</span>}
        {templateLayout?.date?.visible !== false && <span style={{ position: 'absolute', top: `${datePosition.y}%`, left: `${datePosition.x}%`, transform: 'translateY(-50%)', width: `${datePosition.width}%`, overflow: 'hidden', whiteSpace: 'nowrap', fontSize: '13pt', fontWeight: 700, textAlign: rtl ? 'left' : 'right' }}>{today}</span>}
        <style>{`@media print { @page { size: ${pageSize} portrait; margin: 0; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      </div>
    );
  }

  return (
    <div ref={ref} dir="rtl" lang="ar" style={{ width: pageSize === 'A4' ? '190mm' : '128mm', maxWidth: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '10mm', color: '#172033', background: '#fff', fontFamily: 'var(--font-sans), Arial, sans-serif', direction: 'rtl', lineHeight: 1.7, fontSize: '10pt' }}>
      <div style={{ textAlign: 'center', borderBottom: '2px solid #0d9488', paddingBottom: 10, marginBottom: 16 }}>
        {logoUrl && <img src={logoUrl} alt={clinic?.name || ''} style={{ display: 'block', maxWidth: 150, maxHeight: 75, objectFit: 'contain', margin: '0 auto 6px' }} />}
        <h1 style={{ margin: 0, color: '#0d9488', fontSize: '18pt' }}>{clinic?.name || t('Clinic')}</h1>
        {clinic?.report_header && <p style={{ margin: '4px 0' }}>{clinic.report_header}</p>}
        {contact && <p style={{ margin: '4px 0', color: '#536174', fontSize: '9pt' }}>{contact}</p>}
      </div>

        <h2 style={{ margin: '0 0 12px', fontSize: '15pt' }}>تقرير طبي للمريضة</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px 18px', padding: 10, marginBottom: 16, background: '#f4f7f8', borderRadius: 5 }}>
        <div><strong>اسم المريضة:</strong> {patient?.full_name || '—'}</div>
        <div><strong>التاريخ:</strong> {today}</div>
        <div><strong>العمر:</strong> {patient?.age ?? '—'}</div>
        <div><strong>الهاتف:</strong> {patient?.phone || '—'}</div>
      </div>

      <h3 style={{ fontSize: '12pt', borderBottom: '1px solid #d8e0e5', paddingBottom: 5 }}>سجل الزيارات</h3>
      {visits.length === 0 ? <p>لا يوجد سجل زيارات للمريضة.</p> : visits.map((visit) => (
        <section key={visit.id} style={{ padding: '9px 0', borderBottom: '1px solid #e6ebef', pageBreakInside: 'avoid' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontWeight: 700 }}>
            <span>التاريخ: {dayjs(visit.visit_date).locale('ar').format('DD/MM/YYYY')}</span>
            <span>{visit.doctor_name || doctor || 'غير مسجل'}</span>
          </div>
          {visit.chief_complaint && <p style={{ margin: '5px 0 0' }}><strong>الشكوى الرئيسية:</strong> {visit.chief_complaint}</p>}
          {visit.lab_results?.['Blood Group'] && <p style={{ margin: '5px 0 0' }}><strong>فصيلة الدم:</strong> {visit.lab_results['Blood Group']}</p>}
          {visit.diagnosis && <p style={{ margin: '5px 0 0' }}><strong>التشخيص:</strong> {visit.diagnosis}</p>}
          {visit.clinical_notes && <p style={{ margin: '5px 0 0', whiteSpace: 'pre-wrap' }}><strong>ملاحظات الطبيب:</strong> {visit.clinical_notes}</p>}
          {visit.prescriptions?.length > 0 && <div style={{ marginTop: 5 }}><strong>الأدوية الموصوفة:</strong> {visit.prescriptions.flatMap((rx) => rx.items || []).map((item) => item.drug_name).filter(Boolean).join('، ')}</div>}
        </section>
      ))}

      <div style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between', gap: 20, alignItems: 'end' }}>
        <div style={{ color: '#536174', whiteSpace: 'pre-wrap' }}>{clinic?.report_footer || ''}</div>
        <div style={{ textAlign: 'center', minWidth: 130, borderTop: '1px solid #57616b', paddingTop: 5 }}>
          {doctor || clinic?.owner_name || t('Doctor')}
          <div style={{ fontSize: '8pt', color: '#536174' }}>توقيع وختم الطبيب</div>
        </div>
      </div>
      <style>{`@media print { @page { size: ${pageSize} portrait; margin: 10mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
    </div>
  );
});

export default PatientReportPrint;

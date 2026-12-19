import dayjs from 'dayjs';

export function formatPrescriptionDate(value) {
  if (!value) return '—';
  if (value instanceof Date) return dayjs(value).format('DD/MM/YYYY');
  const text = String(value);
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return text;
  const parsed = dayjs(text);
  return parsed.isValid() ? parsed.format('DD/MM/YYYY') : text;
}

export function formatLastDelivery(visit) {
  const deliveryType = visit?.last_delivery_type === 'CS'
    ? `C.S.${visit?.last_delivery_cs_count != null && visit.last_delivery_cs_count !== '' ? ` ${visit.last_delivery_cs_count}` : ''}`
    : visit?.last_delivery_type || '';
  const interval = visit?.last_delivery_interval != null
    ? `${visit.last_delivery_interval} ${visit.last_delivery_unit || 'M'}`
    : formatPrescriptionDate(visit?.last_delivery_date);
  if (!deliveryType) return interval;
  return `${deliveryType}${interval && interval !== '—' ? ` · ${interval}` : ''}`;
}

export function formatLastDeliveryForPrescription(visit) {
  const interval = visit?.last_delivery_interval != null
    ? `${visit.last_delivery_interval} ${visit.last_delivery_unit || 'M'}`
    : formatPrescriptionDate(visit?.last_delivery_date);
  const deliveryType = visit?.last_delivery_type === 'CS'
    ? `${visit?.last_delivery_cs_count != null && visit.last_delivery_cs_count !== '' ? `${visit.last_delivery_cs_count} ` : ''}C.S.`
    : visit?.last_delivery_type || '';
  const parts = [interval !== '—' ? interval : '', deliveryType].filter(Boolean);
  return parts.join(' · ');
}

export function getObgynPrescriptionHeader(patient, visit, date) {
  const hasParaParts = visit?.para_first != null || visit?.para_second != null;
  const legacyParaTotal = (Number(visit?.para_first) || 0) + (Number(visit?.para_second) || 0);
  const para = visit?.para != null
    ? visit.para
    : (hasParaParts ? legacyParaTotal : '—');

  return {
    patientName: patient?.full_name || visit?.full_name || '—',
    address: patient?.address || visit?.address || '—',
    date: formatPrescriptionDate(date || visit?.visit_date || new Date()),
    para,
    abortions: visit?.abortions ?? '—',
    ectopicPregnancies: visit?.ectopic_pregnancies ?? '—',
    pregnancySummary: `${para} + ${visit?.abortions ?? '—'} + ${visit?.ectopic_pregnancies ?? '—'}`,
    maleChildren: visit?.living_children_male ?? '—',
    femaleChildren: visit?.living_children_female ?? '—',
    lastDelivery: formatLastDeliveryForPrescription(visit),
    lmp: formatPrescriptionDate(visit?.lmp_date),
  };
}

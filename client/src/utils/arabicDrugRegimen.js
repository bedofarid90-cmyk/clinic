const DOSE_TEXT = {
  '1 tab': 'قرص واحد',
  '1-2 tabs': 'قرص إلى قرصين',
  '2 tabs': 'قرصان',
  '1 cap': 'كبسولة واحدة',
  '2 caps': 'كبسولتان',
  '15 ml': '١٥ مل',
  'apply thin layer': 'توضع طبقة رقيقة على المكان',
};

const FREQUENCY_TEXT = {
  'once daily': 'مرة واحدة يوميًا',
  'twice daily': 'مرتين يوميًا',
  'three times daily': 'ثلاث مرات يوميًا',
  'single dose': 'جرعة واحدة',
  'as directed': 'حسب تعليمات الطبيب',
  'every 6 hours prn': 'كل ٦ ساعات عند الحاجة',
  'every 8 hours prn': 'كل ٨ ساعات عند الحاجة',
  'once nightly': 'مرة واحدة مساءً',
  'after meals': 'بعد الوجبات',
};

function arabicUnit(value) {
  const normalized = String(value || '').trim();
  const exact = DOSE_TEXT[normalized.toLowerCase()];
  if (exact) return exact;
  const match = normalized.match(/^(\d[\d,]*(?:\.\d+)?)\s*(mg|mcg|µg|iu|g|ml|%)(?:\s+(fa|fe))?$/i);
  if (!match) return normalized;
  const units = { mg: 'مجم', mcg: 'ميكروجرام', 'µg': 'ميكروجرام', iu: 'وحدة دولية', g: 'جم', ml: 'مل', '%': '%' };
  const suffix = match[3]?.toLowerCase() === 'fa' ? ' حمض الفوليك' : match[3]?.toLowerCase() === 'fe' ? ' حديد' : '';
  return `${match[1]} ${units[match[2].toLowerCase()] || match[2]}${suffix}`;
}

function arabicFrequency(value) {
  const normalized = String(value || '').trim();
  return FREQUENCY_TEXT[normalized.toLowerCase()] || normalized;
}

function arabicDuration(value) {
  const normalized = String(value || '').trim();
  const key = normalized.toLowerCase();
  const special = {
    cyclic: 'دوريًا حسب خطة الطبيب',
    'as needed': 'عند الحاجة حسب تعليمات الطبيب',
    labour: 'أثناء المخاض حسب إشراف الطبيب',
    'throughout pregnancy': 'طوال فترة الحمل حسب متابعة الطبيب',
    'first trimester': 'خلال الثلث الأول من الحمل',
  };
  if (special[key]) return special[key];
  const match = normalized.match(/^(\d+(?:\.\d+)?)\s*(days?|weeks?|months?)$/i);
  if (!match) return normalized;
  const unit = match[2].toLowerCase().replace(/s$/, '');
  const count = Number(match[1]);
  const forms = {
    day: count === 1 ? 'يوم واحد' : count === 2 ? 'يومين' : count >= 3 && count <= 10 ? 'أيام' : 'يومًا',
    week: count === 1 ? 'أسبوع واحد' : count === 2 ? 'أسبوعين' : count >= 3 && count <= 10 ? 'أسابيع' : 'أسبوعًا',
    month: count === 1 ? 'شهر واحد' : count === 2 ? 'شهرين' : count >= 3 && count <= 10 ? 'أشهر' : 'شهرًا',
  };
  return `لمدة ${match[1]} ${forms[unit] || match[2]}`;
}

/**
 * Use clinic-authored Arabic defaults when present. For legacy catalog entries,
 * render the existing English defaults in Arabic without changing their dose values.
 */
export function getArabicDrugRegimen(drug = {}) {
  return {
    default_dosage_ar: String(drug.default_dosage_ar || '').trim() || arabicUnit(drug.default_dosage || ''),
    default_frequency_ar: String(drug.default_frequency_ar || '').trim() || arabicFrequency(drug.default_frequency || ''),
    default_duration_ar: String(drug.default_duration_ar || '').trim() || arabicDuration(drug.default_duration || ''),
    default_instructions_ar: String(drug.default_instructions_ar || '').trim(),
  };
}

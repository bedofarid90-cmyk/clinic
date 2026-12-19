import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../utils/LanguageContext';

function dateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  return match ? { year: match[1], month: String(Number(match[2])), day: String(Number(match[3])) } : { year: '', month: '', day: '' };
}

function daysInMonth(year, month) {
  return year && month ? new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate() : 31;
}

function validDateValue(parts, today) {
  if (!/^\d{4}$/.test(parts.year) || !/^\d{1,2}$/.test(parts.month) || !/^\d{1,2}$/.test(parts.day)) return '';
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return '';
  const iso = `${parts.year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return today && iso <= today ? iso : '';
}

export default function DatePartsPicker({ value = '', onChange, today = '', label, hint }) {
  const { language, t } = useLanguage();
  const listId = useId().replaceAll(':', '');
  const now = new Date();
  const todayValue = today || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [parts, setParts] = useState(() => dateParts(value));
  const lastEmittedValue = useRef(value);
  const current = dateParts(todayValue);

  useEffect(() => {
    if (value !== lastEmittedValue.current) {
      setParts(dateParts(value));
      lastEmittedValue.current = value;
    }
  }, [value]);

  const currentYear = Number(current.year) || new Date().getFullYear();
  const years = useMemo(() => {
    const earliestYear = Math.min(currentYear - 130, Number(parts.year) || currentYear - 130);
    const options = Array.from({ length: currentYear - earliestYear + 1 }, (_, index) => String(earliestYear + index));
    if (parts.year && !options.includes(parts.year)) options.push(parts.year);
    return options;
  }, [currentYear, parts.year]);
  const months = Array.from({ length: 12 }, (_, index) => String(index + 1));
  const days = Array.from({ length: daysInMonth(parts.year, parts.month) }, (_, index) => String(index + 1));
  const isoValue = validDateValue(parts, todayValue);
  const hasInput = Boolean(parts.day || parts.month || parts.year);
  const invalid = hasInput && (!parts.day || !parts.month || !parts.year || !isoValue);

  const update = (key, rawValue) => {
    const maxLength = key === 'year' ? 4 : 2;
    const nextValue = String(rawValue || '')
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
      .replace(/\D/g, '')
      .slice(0, maxLength);
    const next = { ...parts, [key]: nextValue };
    if (key === 'year' && next.year === current.year && Number(next.month) > Number(current.month)) {
      next.month = '';
      next.day = '';
    }
    if (next.day && Number(next.day) > daysInMonth(next.year, next.month)) next.day = '';
    setParts(next);
    const nextIso = validDateValue(next, todayValue);
    // Keep a saved date intact while the user is still entering one of its parts.
    // Clearing is explicit via the Clear button below.
    if (nextIso) {
      lastEmittedValue.current = nextIso;
      onChange(nextIso);
    }
  };

  const inputClass = 'min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 transition-colors focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
  const fields = [
    { key: 'day', maxLength: 2, options: days },
    { key: 'month', maxLength: 2, options: months },
    { key: 'year', maxLength: 4, options: years },
  ];

  return (
    <div className="w-full">
      {label && <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>}
      <div className="grid grid-cols-3 gap-2" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        {fields.map(({ key, maxLength, options }) => (
          <div key={key} className="min-w-0">
            <input
              aria-label={t(key === 'day' ? 'Day' : key === 'month' ? 'Month' : 'Year')}
              aria-invalid={invalid || undefined}
              className={`${inputClass}${invalid ? ' border-amber-400 dark:border-amber-500' : ''}`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={maxLength}
              placeholder={t(key === 'day' ? 'Day' : key === 'month' ? 'Month' : 'Year')}
              value={parts[key]}
              list={`${listId}-${key}`}
              onChange={(event) => update(key, event.target.value)}
              dir="ltr"
            />
            <datalist id={`${listId}-${key}`}>
              {options.map((option) => <option key={option} value={option} />)}
            </datalist>
          </div>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {invalid && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('Enter a valid date no later than today.')}</p>}
      {hasInput && <button
        type="button"
        className="mt-1 text-xs font-medium text-primary-700 hover:underline dark:text-primary-300"
        onClick={() => { setParts({ year: '', month: '', day: '' }); lastEmittedValue.current = ''; onChange(''); }}
      >{t('Clear')}</button>}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ImageUp, Printer, Trash2 } from 'lucide-react';
import { api } from '../api/index';
import { useObjectUrl } from '../hooks/useObjectUrl';
import { Button } from './ui/Button';

const PRESCRIPTION_FIELDS = ['logo', 'patient_name', 'patient_code', 'date', 'address', 'p', 'a', 'e', 'male_children', 'female_children', 'ld', 'lmp', 'labs', 'medical_history', 'ultrasound', 'previous_ultrasound', 'medications'];
const FIELD_LABELS = {
  logo: 'Clinic Logo', patient_name: 'Patient Name', patient_code: 'Patient Code', date: 'Date', address: 'Address', p: 'Births (P)', a: 'Abortions (A)', e: 'Ectopic Pregnancies (E)', male_children: 'Living Male Children', female_children: 'Living Female Children', ld: 'LD',
  lmp: 'LMP', labs: 'Lab Results', medical_history: 'Patient Medical History', ultrasound: 'Ultrasound Report', previous_ultrasound: 'Previous Ultrasound Report', medications: 'Medications',
};
const FIELD_MARKERS = { logo: 'Clinic Logo', p: 'P', a: 'A', e: 'E', male_children: '♂', female_children: '♀' };
const FIELDS_WITH_PRINT_LABEL = new Set(PRESCRIPTION_FIELDS.filter((key) => key !== 'logo'));
const LEGACY_LABEL_FIELDS = new Set(['p', 'a', 'e', 'male_children', 'female_children', 'ld', 'lmp']);
const DEFAULT_LAYOUT = {
  patient_name: { x: 8, y: 24, width: 44 }, patient_code: { x: 8, y: 32, width: 28 }, date: { x: 60, y: 24, width: 28 },
  address: { x: 8, y: 29, width: 80 }, p: { x: 8, y: 35, width: 18 },
  a: { x: 29, y: 35, width: 18 }, e: { x: 50, y: 35, width: 18 },
  male_children: { x: 8, y: 40, width: 20 }, female_children: { x: 32, y: 40, width: 20 },
  ld: { x: 8, y: 45, width: 30 }, lmp: { x: 8, y: 50, width: 35 },
  labs: { x: 70, y: 31, width: 24 }, medical_history: { x: 8, y: 57, width: 84 },
  ultrasound: { x: 8, y: 67, width: 40 }, previous_ultrasound: { x: 52, y: 67, width: 40 }, medications: { x: 8, y: 81, width: 84 },
  logo: { x: 40, y: 9, width: 20 },
};

export default function ClinicPrintTemplateField({ kind, title, hasTemplate = false, t }) {
  const isLogo = kind === 'logo';
  const qc = useQueryClient();
  const fileInput = useRef(null);
  const [activePosition, setActivePosition] = useState('patient_name');
  const [layout, setLayout] = useState(null);
  const { data: clinicProfileData } = useQuery({ queryKey: ['clinic', 'profile'], queryFn: api.clinic.getProfile });
  const hasClinicLogo = Boolean(clinicProfileData?.data?.has_clinic_logo);
  const layoutJson = clinicProfileData?.data?.[`${kind}_template_layout_json`];
  const { data: imageBlob } = useQuery({
    queryKey: ['clinic', 'template', kind],
    queryFn: () => api.clinic.getPrintTemplate(kind),
    enabled: hasTemplate,
    staleTime: Infinity,
    retry: false,
  });
  const previewUrl = useObjectUrl(imageBlob);

  useEffect(() => {
    if (isLogo) return;
    let stored = null;
    try { stored = layoutJson ? JSON.parse(layoutJson) : null; } catch { stored = null; }
    const rtl = document.documentElement.dir === 'rtl';
    const fields = kind === 'prescription' ? PRESCRIPTION_FIELDS : ['patient_name', 'date'];
    setLayout(Object.fromEntries(fields.map((key) => [key, {
      ...(DEFAULT_LAYOUT[key] || {
        x: key === 'patient_name' ? (rtl ? 55 : 5) : (rtl ? 14 : 67), y: 38, width: key === 'patient_name' ? (rtl ? 37 : 52) : 28,
      }),
      ...(key === 'male_children' ? (stored?.male_children || stored?.children || {}) : (stored?.[key] || {})),
      visible: (key === 'male_children' ? (stored?.male_children || stored?.children) : stored?.[key])?.visible !== false,
      show_label: (() => {
        const saved = key === 'male_children' ? (stored?.male_children || stored?.children) : stored?.[key];
        if (LEGACY_LABEL_FIELDS.has(key)) return saved?.show_label !== false;
        return saved?.show_label_customized === true && saved?.show_label !== false;
      })(),
      show_label_customized: (key === 'male_children' ? (stored?.male_children || stored?.children) : stored?.[key])?.show_label_customized === true,
    }])));
  }, [isLogo, kind, layoutJson]);

  const upload = useMutation({
    mutationFn: (file) => {
      const formData = new FormData();
      formData.append('file', file);
      return api.clinic.uploadPrintTemplate(kind, formData);
    },
    onSuccess: () => {
      toast.success(t('Clinic print design saved'));
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
      qc.invalidateQueries({ queryKey: ['clinic', 'template', kind] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not upload print design')),
  });

  const remove = useMutation({
    mutationFn: () => api.clinic.deletePrintTemplate(kind),
    onSuccess: () => {
      toast.success(t('Clinic print design removed'));
      qc.setQueryData(['clinic', 'template', kind], undefined);
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not remove print design')),
  });

  const saveLayout = useMutation({
    mutationFn: () => api.clinic.savePrintTemplateLayout(kind, layout),
    onSuccess: () => {
      toast.success(t('Print field positions saved'));
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || t('Could not save print positions')),
  });

  const placeActiveField = (event) => {
    if (isLogo || !layout) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const fieldWidth = Number(layout[activePosition]?.width || 10);
    const x = Math.max(0, Math.min(100 - fieldWidth, ((event.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
    setLayout((current) => ({ ...current, [activePosition]: { ...current[activePosition], x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) } }));
  };

  const onFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      toast.error(t('Choose a JPG, PNG, or WEBP image'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error(t('Image must be 12 MB or smaller'));
      return;
    }
    upload.mutate(file);
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
          <p className="mt-1 text-xs text-slate-500">{t(isLogo ? 'Upload your clinic logo. It is automatically added to the Professional prescription.' : kind === 'prescription' ? 'Upload your finished prescription page, then position patient data, P, A, E, male and female children, LD, LMP, lab results, current and previous ultrasound reports, and medication fields on the preview.' : 'Upload your complete report page. Patient name and current date can be positioned on the preview.')}</p>
          <p className="mt-1 text-xs text-slate-500">{t(isLogo ? 'Use a transparent PNG or JPG/WEBP image, up to 12 MB.' : 'Use a portrait A4 JPG, PNG, or WEBP image, up to 12 MB.')}</p>
        </div>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange} className="hidden" />
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="secondary" loading={upload.isPending} leftIcon={<ImageUp size={14} />} onClick={() => fileInput.current?.click()}>
            {hasTemplate ? t('Replace Design') : t('Upload Design')}
          </Button>
          {hasTemplate && <Button type="button" size="sm" variant="outline" loading={remove.isPending} leftIcon={<Trash2 size={14} />} onClick={() => remove.mutate()}>{t('Delete')}</Button>}
        </div>
      </div>
      {previewUrl ? (
        <div className="flex flex-wrap items-start gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className={`relative ${isLogo ? 'h-24 w-36' : 'aspect-[148/210] w-64 sm:w-72'} shrink-0 overflow-hidden rounded border border-slate-200 bg-white`} onClick={placeActiveField} role={isLogo ? undefined : 'button'} tabIndex={isLogo ? undefined : 0}>
            <img src={previewUrl} alt={title} className={`absolute inset-0 h-full w-full ${isLogo ? 'object-contain p-2' : 'object-fill'}`} />
            {!isLogo && layout && Object.keys(layout).filter((key) => layout[key].visible !== false).map((key) => <span key={key} className={`absolute -translate-y-1/2 truncate rounded-sm bg-white/95 px-1 text-[9px] font-bold text-blue-900 ring-1 ${activePosition === key ? 'ring-primary-600' : 'ring-blue-300'}`} style={{ left: `${layout[key].x}%`, top: `${layout[key].y}%`, width: `${layout[key].width}%` }}>{t(FIELD_MARKERS[key] || FIELD_LABELS[key] || key)}</span>)}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            <p className="font-medium">{t('Current clinic design')}</p>
            <p className="mt-1">{t('The uploaded design is used as the printed page background.')}</p>
            {!isLogo && layout && <div className="mt-3 space-y-2">
              <p>{t('Choose which items to print. Select an item, then click where it belongs on the page.')}</p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {(kind === 'prescription' ? PRESCRIPTION_FIELDS : ['patient_name', 'date']).map((key) => <div key={key} className={`flex items-center gap-2 rounded-md border px-2 py-1.5 ${activePosition === key ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20' : 'border-slate-200 dark:border-slate-700'}`}>
                  <input type="checkbox" aria-label={`${t('Show')} ${t(FIELD_LABELS[key])}`} checked={layout[key]?.visible !== false} onChange={(event) => {
                    const visible = event.target.checked;
                    const keys = kind === 'prescription' ? PRESCRIPTION_FIELDS : ['patient_name', 'date'];
                    const next = keys.find((field) => field !== key && layout[field]?.visible !== false);
                    setLayout((current) => ({ ...current, [key]: { ...current[key], visible } }));
                    if (visible) setActivePosition(key);
                    if (!visible && activePosition === key && next) setActivePosition(next);
                  }} className="accent-primary-600" />
                  <Button type="button" size="xs" variant="ghost" className="min-w-0 flex-1 justify-start truncate" disabled={layout[key]?.visible === false} onClick={() => setActivePosition(key)}>{t(FIELD_LABELS[key])}</Button>
                </div>)}
              </div>
              {activePosition === 'logo' && !hasClinicLogo && <p className="rounded-md bg-amber-50 px-2 py-1.5 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{t('Upload your clinic logo first, then position it on the prescription.')}</p>}
              {layout[activePosition]?.visible !== false && <p className="text-xs text-primary-700 dark:text-primary-300">{t('Selected field')}: <strong>{t(FIELD_LABELS[activePosition])}</strong></p>}
              {kind === 'prescription' && FIELDS_WITH_PRINT_LABEL.has(activePosition) && layout[activePosition]?.visible !== false && <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                <input type="checkbox" checked={layout[activePosition]?.show_label === true} onChange={(event) => setLayout((current) => ({ ...current, [activePosition]: { ...current[activePosition], show_label: event.target.checked, show_label_customized: true } }))} className="mt-0.5 accent-primary-600" />
                <span><strong className="block">{t('Print label with value')}</strong><span className="text-slate-500">{t('Turn this off when the label is already printed on your form.')}</span></span>
              </label>}
              {layout[activePosition]?.visible !== false && <div className="grid min-w-64 gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                <label className="grid grid-cols-[90px_1fr_auto] items-center gap-2"><span>{t('Horizontal position')}</span><input type="range" min="0" max={Math.max(0, 100 - Number(layout[activePosition]?.width || 5))} step="0.5" value={layout[activePosition]?.x ?? 0} onChange={(event) => setLayout((current) => ({ ...current, [activePosition]: { ...current[activePosition], x: Number(event.target.value) } }))} /><span>{layout[activePosition]?.x}%</span></label>
                <label className="grid grid-cols-[90px_1fr_auto] items-center gap-2"><span>{t('Vertical position')}</span><input type="range" min="0" max="100" step="0.5" value={layout[activePosition]?.y ?? 0} onChange={(event) => setLayout((current) => ({ ...current, [activePosition]: { ...current[activePosition], y: Number(event.target.value) } }))} /><span>{layout[activePosition]?.y}%</span></label>
                <label className="grid grid-cols-[90px_1fr_auto] items-center gap-2"><span>{t('Field width')}</span><input type="range" min="5" max={Math.max(5, 100 - Number(layout[activePosition]?.x || 0))} step="1" value={layout[activePosition]?.width ?? 10} onChange={(event) => setLayout((current) => ({ ...current, [activePosition]: { ...current[activePosition], width: Number(event.target.value) } }))} /><span>{layout[activePosition]?.width}%</span></label>
              </div>}
              <Button type="button" size="xs" loading={saveLayout.isPending} onClick={() => saveLayout.mutate()}>{t('Save Print Positions')}</Button>
            </div>}
          </div>
        </div>
      ) : !hasTemplate ? (
        <div className="flex items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <Printer size={14} /> {t('No custom design uploaded yet. The standard page is used until you upload one.')}
        </div>
      ) : null}
    </section>
  );
}

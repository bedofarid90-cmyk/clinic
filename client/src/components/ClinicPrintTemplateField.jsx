import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ImageUp, Printer, Trash2 } from 'lucide-react';
import { api } from '../api/index';
import { Button } from './ui/Button';

const PRESCRIPTION_FIELDS = ['patient_name', 'date', 'address', 'p', 'ld', 'lmp', 'labs', 'ultrasound', 'medications'];
const FIELD_LABELS = {
  patient_name: 'Patient Name', date: 'Date', address: 'Address', p: 'P (Para)', ld: 'L.D.',
  lmp: 'L.M.P.', labs: 'Lab Results', ultrasound: 'Ultrasound Report', medications: 'Medications',
};
const DEFAULT_LAYOUT = {
  patient_name: { x: 8, y: 24, width: 44 }, date: { x: 60, y: 24, width: 28 },
  address: { x: 8, y: 29, width: 80 }, p: { x: 8, y: 35, width: 30 },
  ld: { x: 8, y: 40, width: 30 }, lmp: { x: 8, y: 45, width: 35 },
  labs: { x: 70, y: 31, width: 24 }, ultrasound: { x: 8, y: 53, width: 84 },
  medications: { x: 8, y: 69, width: 84 },
};

export default function ClinicPrintTemplateField({ kind, title, hasTemplate = false, t }) {
  const isLogo = kind === 'logo';
  const qc = useQueryClient();
  const fileInput = useRef(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [activePosition, setActivePosition] = useState('patient_name');
  const [layout, setLayout] = useState(null);
  const { data: clinicProfileData } = useQuery({ queryKey: ['clinic', 'profile'], queryFn: api.clinic.getProfile });
  const layoutJson = clinicProfileData?.data?.[`${kind}_template_layout_json`];
  const { data: imageBlob } = useQuery({
    queryKey: ['clinic', 'template', kind],
    queryFn: () => api.clinic.getPrintTemplate(kind),
    enabled: hasTemplate,
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    if (!imageBlob) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(imageBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageBlob]);

  useEffect(() => {
    if (isLogo) return;
    let stored = null;
    try { stored = layoutJson ? JSON.parse(layoutJson) : null; } catch { stored = null; }
    const rtl = document.documentElement.dir === 'rtl';
    const fields = kind === 'prescription' ? PRESCRIPTION_FIELDS : ['patient_name', 'date'];
    setLayout(Object.fromEntries(fields.map((key) => [key, stored?.[key] || DEFAULT_LAYOUT[key] || {
      x: key === 'patient_name' ? (rtl ? 55 : 5) : (rtl ? 14 : 67), y: 38, width: key === 'patient_name' ? (rtl ? 37 : 52) : 28,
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
    const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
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
          <p className="mt-1 text-xs text-slate-500">{t(isLogo ? 'Upload your clinic logo. It is automatically added to the Professional prescription.' : kind === 'prescription' ? 'Upload your finished prescription page, then position patient data, P, LD, LMP, lab results, ultrasound, and medication fields on the preview.' : 'Upload your complete report page. Patient name and current date can be positioned on the preview.')}</p>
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
          <div className={`relative ${isLogo ? 'h-24 w-36' : 'h-64 w-44 sm:h-80 sm:w-56'} shrink-0 overflow-hidden rounded border border-slate-200 bg-white`} onClick={placeActiveField} role={isLogo ? undefined : 'button'} tabIndex={isLogo ? undefined : 0}>
            <img src={previewUrl} alt={title} className={`absolute inset-0 h-full w-full ${isLogo ? 'object-contain p-2' : 'object-fill'}`} />
            {!isLogo && layout && Object.keys(layout).map((key) => <span key={key} className={`absolute -translate-y-1/2 truncate rounded-sm bg-white/90 px-1 text-[7px] font-bold text-blue-900 ring-1 ${activePosition === key ? 'ring-primary-600' : 'ring-blue-300'}`} style={{ left: `${layout[key].x}%`, top: `${layout[key].y}%`, width: `${layout[key].width}%` }}>{t(FIELD_LABELS[key] || key)}</span>)}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            <p className="font-medium">{t('Current clinic design')}</p>
            <p className="mt-1">{t('The uploaded design is used as the printed page background.')}</p>
            {!isLogo && layout && <div className="mt-3 space-y-2">
              <p>{t('Select a field, then click its writing line on the preview.')}</p>
              <div className="flex flex-wrap gap-2">
                {(kind === 'prescription' ? PRESCRIPTION_FIELDS : ['patient_name', 'date']).map((key) => <Button key={key} type="button" size="xs" variant={activePosition === key ? 'primary' : 'outline'} onClick={() => setActivePosition(key)}>{t(FIELD_LABELS[key])}</Button>)}
              </div>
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

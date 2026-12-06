/**
 * @file pages/reception/Patients.jsx
 * @description Patient list, search, registration, and editing for reception staff.
 * Medical history is NOT accessible from this module.
 */

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Search, User, Edit2 } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { formatDate } from '../../utils/formatters';
import { useLanguage } from '../../utils/LanguageContext';

const BLOOD_TYPES = [
  { value: '', label: 'Unknown' },
  ...['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(v => ({ value: v, label: v })),
];

export default function ReceptionPatients() {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);
  const [editingPatient, setEditingPatient] = useState(null);

  useEffect(() => {
    if (location.pathname.endsWith('/new')) {
      setShowNew(true);
    }
  }, [location.pathname]);

  const { data, isLoading } = useQuery({
    queryKey: ['patients', { search, page }],
    queryFn: () => api.patients.getAll({ search, page, limit: 20 }),
    placeholderData: (prev) => prev,
  });

  const { register, handleSubmit, reset, formState: { errors } } = useForm();

  const closeModal = () => {
    setShowNew(false);
    setEditingPatient(null);
    reset({});
    if (location.pathname.endsWith('/new')) {
      navigate('/reception/patients', { replace: true });
    }
  };

  const createPatient = useMutation({
    mutationFn: api.patients.create,
    onSuccess: (res) => {
      const code = res?.data?.patient?.patient_code || '';
      toast.success(`${t('Patient registered')}: ${code}`);
      qc.invalidateQueries({ queryKey: ['patients'] });
      closeModal();
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || t('Registration failed')),
  });

  const updatePatient = useMutation({
    mutationFn: ({ id, payload }) => api.patients.update(id, payload),
    onSuccess: () => {
      toast.success(t('Patient updated'));
      qc.invalidateQueries({ queryKey: ['patients'] });
      closeModal();
    },
    onError: (err) => toast.error(err?.response?.data?.message || err.message || t('Update failed')),
  });

  const openEdit = (p) => {
    setEditingPatient(p);
    reset({
      full_name: p.full_name || '',
      phone: p.phone || '',
      secondary_phone: p.secondary_phone || '',
      date_of_birth: p.date_of_birth || '',
      age: p.age ?? '',
      blood_type: p.blood_type || '',
      national_id: p.national_id || '',
      address: p.address || '',
      emergency_contact_name: p.emergency_contact_name || '',
      emergency_contact_phone: p.emergency_contact_phone || '',
    });
    setShowNew(true);
  };

  const onSubmit = (formData) => {
    if (editingPatient) {
      updatePatient.mutate({ id: editingPatient.id, payload: formData });
    } else {
      createPatient.mutate(formData);
    }
  };

  const patients = data?.data?.patients || [];
  const pagination = data?.data?.pagination || {};
  const totalPages = pagination.pages || 1;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('Patients')}</h1>
        <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => { setEditingPatient(null); reset({}); setShowNew(true); }}>
          {t('Register New Patient')}
        </Button>
      </div>

      {/* Search */}
      <Input
        placeholder={t('Search by name, phone, or patient code...')}
        leftAddon={<Search size={14} />}
        value={search}
        onChange={e => { setSearch(e.target.value); setPage(1); }}
      />

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
        {isLoading ? (
          <div className="text-center py-12 text-sm text-slate-400">{t('Searching...')}</div>
        ) : patients.length === 0 ? (
          <div className="flex flex-col items-center py-12 text-slate-400">
            <User size={36} className="mb-2 opacity-30" />
            <p className="text-sm">{search ? `${t('No patients matching')} "${search}"` : t('No patients registered yet')}</p>
          </div>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
                <tr>
                  {['Code', 'Name', 'Age', 'Phone', 'Blood', 'Registered', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left">{t(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {patients.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-primary-600 dark:text-primary-400">{p.patient_code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{p.full_name}</td>
                    <td className="px-4 py-3 text-slate-500">
                      {p.age ?? (p.date_of_birth ? `${Math.floor((Date.now() - new Date(p.date_of_birth)) / 31557600000)}` : '—')}
                    </td>
                    <td className="px-4 py-3 text-slate-500 font-mono">{p.phone}</td>
                    <td className="px-4 py-3">
                      <span className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 text-xs font-bold">
                        {p.blood_type || '?'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-400 text-xs">{formatDate(p.created_at)}</td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => openEdit(p)}
                        className="text-slate-400 hover:text-primary-600 p-1 rounded"
                        title={t('Edit Patient')}
                      >
                        <Edit2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                <span>{pagination.total} {t('patients total')}</span>
                <div className="flex gap-2">
                  <Button size="xs" variant="outline" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← {t('Prev')}</Button>
                  <span className="px-2 py-1">{t('Page')} {page} {t('of')} {totalPages}</span>
                  <Button size="xs" variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>{t('Next')} →</Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Register / Edit Patient Modal */}
      <Modal isOpen={showNew} onClose={closeModal} title={editingPatient ? t('Edit Patient') : t('Register New Patient')} size="lg">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Input label={t('Full Name')} required placeholder={t('Patient full name')}
                error={errors.full_name?.message}
                {...register('full_name', { required: t('Name is required') })} />
            </div>
            <Input label={t('Phone')} required placeholder="01xxxxxxxxx"
              error={errors.phone?.message}
              {...register('phone', { required: t('Phone is required') })} />
            <Input label={t('Secondary Phone')} placeholder="01xxxxxxxxx" {...register('secondary_phone')} />
            <Input label={t('Date of Birth')} type="date" {...register('date_of_birth')} />
            <Input label={t('Age (if DOB unknown)')} type="number" min="0" max="120" {...register('age')} />
            <Select label={t('Blood Type')} options={BLOOD_TYPES.map(o => ({ ...o, label: t(o.label) }))} {...register('blood_type')} />
            <Input label={t('National ID')} placeholder={t('14-digit ID')} {...register('national_id')} />
            <div className="sm:col-span-2">
              <Input label={t('Address')} placeholder={t('Street, City')} {...register('address')} />
            </div>
            <Input label={t('Emergency Contact Name')} {...register('emergency_contact_name')} />
            <Input label={t('Emergency Contact Phone')} {...register('emergency_contact_phone')} />
          </div>
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={closeModal}>{t('Cancel')}</Button>
            <Button type="submit" loading={createPatient.isPending || updatePatient.isPending} leftIcon={<Plus size={14} />}>
              {editingPatient ? t('Save Changes') : t('Register Patient')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

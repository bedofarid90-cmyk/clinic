/**
 * @file pages/doctor/ClinicSettings.jsx
 * @description SaaS Tenant Clinic Profile, Service Pricing, Prescription Branding, and Team Management.
 */

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import { Building2, Users, Plus, Save, UserCheck, UserX } from 'lucide-react';
import { api } from '../../api/index';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { Modal } from '../../components/ui/Modal';
import { Badge } from '../../components/ui/Badge';

const STAFF_ROLES = [
  { value: 'receptionist',     label: 'Receptionist' },
  { value: 'assistant_doctor', label: 'Assistant Doctor' },
  { value: 'main_doctor',      label: 'Main Doctor' },
];

export default function ClinicSettings() {
  const qc = useQueryClient();
  const { setClinic } = useAuthStore();
  const [showAddStaff, setShowAddStaff] = useState(false);

  const { data: profileData } = useQuery({
    queryKey: ['clinic', 'profile'],
    queryFn: api.clinic.getProfile,
  });

  const { data: staffData, isLoading: staffLoading } = useQuery({
    queryKey: ['clinic', 'staff'],
    queryFn: api.clinic.getStaff,
  });

  const { register, handleSubmit, reset } = useForm();
  const staffForm = useForm({ defaultValues: { role: 'receptionist' } });

  useEffect(() => {
    if (profileData?.data) {
      reset(profileData.data);
    }
  }, [profileData?.data, reset]);

  const updateProfile = useMutation({
    mutationFn: api.clinic.updateProfile,
    onSuccess: (res) => {
      toast.success('Clinic settings saved');
      if (res?.data) setClinic(res.data);
      qc.invalidateQueries({ queryKey: ['clinic', 'profile'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Update failed'),
  });

  const createStaff = useMutation({
    mutationFn: api.clinic.createStaff,
    onSuccess: () => {
      toast.success('Team member added!');
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
      qc.invalidateQueries({ queryKey: ['clinic', 'usage'] });
      setShowAddStaff(false);
      staffForm.reset({ role: 'receptionist' });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Failed to add staff'),
  });

  const toggleStaffStatus = useMutation({
    mutationFn: ({ id, is_active }) => api.clinic.updateStaff(id, { is_active }),
    onSuccess: () => {
      toast.success('Staff status updated');
      qc.invalidateQueries({ queryKey: ['clinic', 'staff'] });
    },
    onError: (err) => toast.error(err?.response?.data?.message || 'Action failed'),
  });

  const staff = staffData?.data || [];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Clinic Settings & Team</h1>
        <p className="text-sm text-slate-500">
          Workspace code: <code className="font-mono text-primary-600">{profileData?.data?.slug}</code>
        </p>
      </div>

      {/* Clinic Profile Form */}
      <form onSubmit={handleSubmit(d => updateProfile.mutate(d))} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Building2 size={17} className="text-primary-600" /> Clinic Profile & Pricing
          </h2>
          <Button type="submit" size="sm" loading={updateProfile.isPending} leftIcon={<Save size={14} />}>
            Save Changes
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label="Clinic Name" {...register('name')} />
          <Input label="Lead Doctor / Owner" {...register('owner_name')} />
          <Input label="Phone" {...register('phone')} />
          <Input label="Address" {...register('address')} />
          <Input label="Specialty" {...register('specialty')} />
          <Input label="Currency" {...register('currency')} />
          <Input label="Default Consultation Fee" type="number" {...register('default_consultation_fee')} />
          <Input label="Default Follow-up Fee" type="number" {...register('default_followup_fee')} />
          <Input label="Default Ultrasound Fee" type="number" {...register('default_ultrasound_fee')} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <Textarea label="Prescription Pad Header" rows={2} {...register('prescription_header')} />
          <Textarea label="Prescription Pad Footer" rows={2} {...register('prescription_footer')} />
        </div>
      </form>

      {/* Staff Management */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users size={17} className="text-primary-600" /> Staff Accounts ({staff.length})
            </h2>
            <p className="text-xs text-slate-500">Manage doctors, assistants, and receptionists for your clinic</p>
          </div>
          <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => setShowAddStaff(true)}>Add Staff</Button>
        </div>

        {staffLoading ? (
          <div className="text-center py-8 text-sm text-slate-400">Loading staff...</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {staff.map(member => (
              <div key={member.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{member.full_name}</p>
                  <p className="text-xs text-slate-500 font-mono">@{member.username} {member.email ? `· ${member.email}` : ''}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant="info" size="sm">{member.role.replace('_', ' ')}</Badge>
                  <Badge variant={member.is_active ? 'success' : 'danger'} size="sm" dot>
                    {member.is_active ? 'Active' : 'Inactive'}
                  </Badge>
                  <button
                    onClick={() => toggleStaffStatus.mutate({ id: member.id, is_active: !member.is_active })}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1"
                    title={member.is_active ? 'Deactivate' : 'Activate'}
                  >
                    {member.is_active ? <UserX size={16} /> : <UserCheck size={16} />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Staff Modal */}
      <Modal isOpen={showAddStaff} onClose={() => setShowAddStaff(false)} title="Add Clinic Team Member" size="md">
        <form onSubmit={staffForm.handleSubmit(d => createStaff.mutate(d))} className="space-y-3">
          <Input
            label="Full Name"
            required
            error={staffForm.formState.errors.full_name?.message}
            {...staffForm.register('full_name', { required: 'Required' })}
          />
          <Select label="Role" required options={STAFF_ROLES} {...staffForm.register('role')} />
          <Input
            label="Username"
            required
            placeholder="e.g. nurse_aya"
            error={staffForm.formState.errors.username?.message}
            {...staffForm.register('username', { required: 'Username required' })}
          />
          <Input label="Email (Optional)" type="email" {...staffForm.register('email')} />
          <Input
            label="Password"
            type="password"
            required
            placeholder="Min 6 characters"
            error={staffForm.formState.errors.password?.message}
            {...staffForm.register('password', { required: 'Password required', minLength: { value: 6, message: 'Min 6 characters' } })}
          />
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
            <Button type="button" variant="secondary" onClick={() => setShowAddStaff(false)}>Cancel</Button>
            <Button type="submit" loading={createStaff.isPending}>Create Account</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

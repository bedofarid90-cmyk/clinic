/**
 * @file pages/SignupPage.jsx
 * @description Self-service SaaS clinic onboarding page. Creates a new tenant clinic and owner account.
 */

import React, { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { Stethoscope, ArrowRight } from 'lucide-react';
import { api } from '../api/index';
import { useAuthStore } from '../store/authStore';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { formatCurrency } from '../utils/formatters';

export default function SignupPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialPlan = searchParams.get('plan') || 'pro';
  const { registerClinic, isLoading } = useAuthStore();

  const { data: plansData } = useQuery({
    queryKey: ['saas', 'plans'],
    queryFn: api.saas.getPlans,
  });

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm({
    defaultValues: { plan_id: initialPlan },
  });

  const clinicName = watch('clinic_name');
  useEffect(() => {
    if (clinicName) {
      const autoSlug = clinicName
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      setValue('slug', autoSlug);
    }
  }, [clinicName, setValue]);

  const plans = plansData?.data || [];
  const planOptions = plans.length > 0
    ? plans.map(p => ({ value: p.id, label: `${p.name} (${formatCurrency(p.price_monthly)}/mo)` }))
    : [
        { value: 'starter', label: 'Starter Clinic (EGP 499/mo)' },
        { value: 'pro', label: 'Pro Ob/Gyn Center (EGP 1,299/mo)' },
        { value: 'enterprise', label: 'Medical Center Enterprise (EGP 2,999/mo)' },
      ];

  const onSubmit = async (data) => {
    const res = await registerClinic(data);
    if (res?.success) {
      navigate('/doctor', { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-950 via-slate-900 to-slate-950 flex items-center justify-center p-4 py-10">
      <div className="w-full max-w-lg">
        <div className="text-center mb-6">
          <Link to="/" className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary-500 shadow-xl mb-3">
            <Stethoscope size={28} className="text-white" />
          </Link>
          <h1 className="text-2xl font-bold text-white">Create Your Clinic Workspace</h1>
          <p className="text-slate-400 text-sm mt-1">14-day free trial · No credit card required</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Input
                  label="Clinic Name"
                  required
                  placeholder="e.g. Al-Noor Women's Clinic"
                  error={errors.clinic_name?.message}
                  {...register('clinic_name', { required: 'Clinic name is required' })}
                />
              </div>
              <Input
                label="Workspace Code (Slug)"
                placeholder="al-noor-clinic"
                hint="Used if staff share usernames across clinics"
                {...register('slug')}
              />
              <Select label="Subscription Plan" options={planOptions} {...register('plan_id')} />
              <div className="sm:col-span-2">
                <Input
                  label="Lead Doctor Full Name"
                  required
                  placeholder="Dr. Ahmed Hassan"
                  error={errors.owner_name?.message}
                  {...register('owner_name', { required: 'Doctor name is required' })}
                />
              </div>
              <Input
                label="Work Email"
                type="email"
                required
                placeholder="doctor@clinic.com"
                error={errors.email?.message}
                {...register('email', { required: 'Email is required' })}
              />
              <Input label="Clinic Phone" placeholder="01xxxxxxxxx" {...register('phone')} />
              <Input
                label="Username"
                required
                placeholder="dr_ahmed"
                error={errors.username?.message}
                {...register('username', { required: 'Username is required' })}
              />
              <Input
                label="Password"
                type="password"
                required
                placeholder="Min 6 characters"
                error={errors.password?.message}
                {...register('password', { required: 'Password is required', minLength: { value: 6, message: 'Min 6 characters' } })}
              />
            </div>

            <Button type="submit" fullWidth size="lg" loading={isLoading} rightIcon={<ArrowRight size={16} />}>
              Launch Clinic Workspace
            </Button>
          </form>

          <p className="text-center text-xs text-slate-500 mt-4">
            Already have a clinic workspace?{' '}
            <Link to="/login" className="text-primary-600 hover:underline font-medium">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

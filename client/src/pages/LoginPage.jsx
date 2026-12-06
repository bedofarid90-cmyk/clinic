/**
 * @file pages/LoginPage.jsx
 * @description Multi-tenant SaaS login page supporting email/username + optional clinic workspace slug.
 */

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Stethoscope, Eye, EyeOff, Lock, User, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { LanguageSwitcher, useLanguage } from '../utils/LanguageContext';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

const ROLE_REDIRECT = {
  super_admin:      '/admin',
  receptionist:     '/reception',
  assistant_doctor: '/assistant',
  main_doctor:      '/doctor',
};

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const { t } = useLanguage();
  const [showPassword, setShowPassword] = useState(false);
  const [showSlugField, setShowSlugField] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  React.useEffect(() => {
    try {
      const token = localStorage.getItem('clinic_token');
      if (token) JSON.parse(token);
    } catch {
      localStorage.removeItem('clinic_token');
      localStorage.removeItem('clinic_user');
      localStorage.removeItem('clinic_tenant');
      sessionStorage.removeItem('clinic_token');
      sessionStorage.removeItem('clinic_user');
      sessionStorage.removeItem('clinic_tenant');
    }
  }, []);

  const { register, handleSubmit, formState: { errors } } = useForm();

  const onSubmit = async (data) => {
    setIsLoading(true);
    try {
      const result = await login({
        username: data.username,
        password: data.password,
        ...(data.clinic_slug ? { clinic_slug: data.clinic_slug } : {}),
      });

      if (!result?.success) {
        if (result?.code === 'CLINIC_SLUG_REQUIRED') {
          setShowSlugField(true);
        }
        return;
      }

      const redirect = ROLE_REDIRECT[result.role] ?? '/';
      navigate(redirect, { replace: true });
    } catch (err) {
      toast.error(t(err.message || 'Sign in failed'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      <div className="absolute top-4 right-4"><LanguageSwitcher /></div>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <Link to="/" className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary-500 shadow-2xl mb-4">
            <Stethoscope size={32} className="text-white" />
          </Link>
          <h1 className="text-2xl font-bold text-white">{t('Ob/Gyn Cloud')}</h1>
          <p className="text-slate-400 text-sm mt-1">{t('Multi-Tenant Clinic SaaS Platform')}</p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-5">{t('Sign In')}</h2>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label={t('Username or Email')}
              required
              leftAddon={<User size={15} />}
              placeholder={t('Enter username or email')}
              error={errors.username?.message}
              {...register('username', { required: 'Username or email is required' })}
            />

            <Input
              label={t('Password')}
              type={showPassword ? 'text' : 'password'}
              required
              leftAddon={<Lock size={15} />}
              rightAddon={
                <button
                  type="button"
                  onClick={() => setShowPassword(s => !s)}
                  className="pointer-events-auto"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              }
              placeholder={t('Enter your password')}
              error={errors.password?.message}
              {...register('password', { required: 'Password is required' })}
            />

            {showSlugField ? (
              <Input
                label={t('Clinic Workspace Code')}
                leftAddon={<Building2 size={15} />}
                placeholder={t('e.g. demo-clinic')}
                {...register('clinic_slug')}
              />
            ) : (
              <button
                type="button"
                onClick={() => setShowSlugField(true)}
                className="text-xs text-primary-600 hover:underline"
              >
                {t('Signing into a specific clinic workspace code?')}
              </button>
            )}

            <Button type="submit" fullWidth loading={isLoading} size="lg" className="mt-2">
              {t('Sign In')}
            </Button>
          </form>

          <p className="text-center text-xs text-slate-500 mt-4">
            <a href={`https://wa.me/201092337441?text=${encodeURIComponent('مرحبًا، أود الاستفسار عن إنشاء حساب عيادة.')}`} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline font-medium">
              {t('Contact Developer')}
            </a>
          </p>

        </div>
      </div>
    </div>
  );
}

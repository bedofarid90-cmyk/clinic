/**
 * @fileoverview Main SaaS application router with multi-role and public onboarding routes.
 */

import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';

/* ── Public Pages ──────────────────────────────────────────────────────────── */
import LandingPage from '@/pages/LandingPage';
import LoginPage   from '@/pages/LoginPage';

/* ── Layouts ───────────────────────────────────────────────────────────────── */
import ReceptionLayout from '@/components/layout/ReceptionLayout';
import AssistantLayout from '@/components/layout/AssistantLayout';
import DoctorLayout    from '@/components/layout/DoctorLayout';
import AdminLayout     from '@/components/layout/AdminLayout';

/* ── Reception sub-pages ───────────────────────────────────────────────────── */
const ReceptionDashboard    = React.lazy(() => import('@/pages/reception/Dashboard'));
const ReceptionPatients     = React.lazy(() => import('@/pages/reception/Patients'));
const ReceptionAppointments = React.lazy(() => import('@/pages/reception/Appointments'));
const ReceptionQueue        = React.lazy(() => import('@/pages/reception/Queue'));
const ReceptionFinancial    = React.lazy(() => import('@/pages/reception/Financial'));

/* ── Assistant sub-pages ───────────────────────────────────────────────────── */
const AssistantDashboard    = React.lazy(() => import('@/pages/assistant/Dashboard'));
const AssistantTriage       = React.lazy(() => import('@/pages/assistant/Triage'));
const AssistantQueue        = React.lazy(() => import('@/pages/assistant/Queue'));
const AssistantPatients     = React.lazy(() => import('@/pages/assistant/Patients'));

/* ── Doctor sub-pages ──────────────────────────────────────────────────────── */
const DoctorDashboard       = React.lazy(() => import('@/pages/doctor/Dashboard'));
const DoctorConsultation    = React.lazy(() => import('@/pages/doctor/Consultation'));
const DoctorQueue           = React.lazy(() => import('@/pages/doctor/Queue'));
const DoctorHistory         = React.lazy(() => import('@/pages/doctor/History'));
const DoctorPrescription    = React.lazy(() => import('@/pages/doctor/Prescription'));
const DoctorDrugs           = React.lazy(() => import('@/pages/doctor/Drugs'));
const DoctorTemplates       = React.lazy(() => import('@/pages/doctor/Templates'));
const DoctorReports         = React.lazy(() => import('@/pages/doctor/Reports'));
const ClinicSettings        = React.lazy(() => import('@/pages/doctor/ClinicSettings'));
const BillingPage           = React.lazy(() => import('@/pages/doctor/BillingPage'));

/* ── Super Admin pages ─────────────────────────────────────────────────────── */
const SuperAdminDashboard   = React.lazy(() => import('@/pages/admin/SuperAdminDashboard'));

const ROLE_HOME = {
  super_admin:      '/admin',
  receptionist:     '/reception',
  assistant_doctor: '/assistant',
  main_doctor:      '/doctor',
};

function PageSpinner() {
  return (
    <div className="flex h-screen items-center justify-center bg-white dark:bg-slate-900">
      <div className="flex flex-col items-center gap-4">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ allowedRole, children }) {
  const { isAuthenticated, user, clinic } = useAuthStore();
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  if ((location.pathname === '/doctor/settings' || location.pathname === '/doctor/billing') && !user?.is_owner) {
    return <FeatureDisabledPage />;
  }

  const roles = Array.isArray(allowedRole) ? allowedRole : [allowedRole];
  if (user && !roles.includes(user.role)) {
    const home = ROLE_HOME[user.role] ?? '/login';
    return <Navigate to={home} replace />;
  }
  const feature = featureForPath(location.pathname);
  if (feature && clinic?.enabled_features && !clinic.enabled_features.includes(feature)) {
    return <FeatureDisabledPage />;
  }
  return children;
}

function featureForPath(path) {
  const routes = [
    ['/reception/patients', 'patients'], ['/reception/appointments', 'appointments'], ['/reception/queue', 'appointments'], ['/reception/financial', 'financial'], ['/reception/shift-end', 'financial'],
    ['/assistant/patients', 'patients'], ['/assistant/triage', 'triage'],
    ['/doctor/consultation', 'consultations'], ['/doctor/prescription', 'prescriptions'], ['/doctor/triage', 'triage'], ['/doctor/history', 'patients'], ['/doctor/patients', 'patients'], ['/doctor/drugs', 'drugs'], ['/doctor/templates', 'templates'], ['/doctor/reports', 'financial'], ['/doctor/billing', 'billing'],
  ];
  return routes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] || null;
}

function FeatureDisabledPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center">
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Feature disabled</h1>
        <p className="mt-2 text-sm text-slate-500">This feature is turned off for your clinic. Contact the clinic owner if you need access.</p>
      </div>
    </div>
  );
}

function HomeGate() {
  const { isAuthenticated, user } = useAuthStore();
  if (isAuthenticated && user?.role) {
    return <Navigate to={ROLE_HOME[user.role] ?? '/login'} replace />;
  }
  return <LandingPage />;
}

function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 bg-white dark:bg-slate-900 px-4 text-center">
      <div className="text-8xl font-bold text-primary-300 dark:text-primary-700 select-none">404</div>
      <h1 className="text-2xl font-semibold text-slate-800 dark:text-slate-100">Page Not Found</h1>
      <button
        onClick={() => navigate(-1)}
        className="rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
      >
        Go Back
      </button>
    </div>
  );
}

function DarkModeInit() {
  useEffect(() => {
    const stored = localStorage.getItem('clinic-theme') || localStorage.getItem('theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (stored === 'dark' || (!stored && prefersDark)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);
  return null;
}

export default function App() {
  const restoreSession = useAuthStore((s) => s.restoreSession);
  const refreshSession = useAuthStore((s) => s.refreshSession);
  useEffect(() => { restoreSession(); refreshSession(); }, [restoreSession, refreshSession]);

  return (
    <>
      <DarkModeInit />
      <React.Suspense fallback={<PageSpinner />}>
        <Routes>
          {/* Public SaaS Routes */}
          <Route path="/" element={<HomeGate />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<Navigate to="/" replace />} />

          {/* Super Admin */}
          <Route
            path="/admin/*"
            element={
              <ProtectedRoute allowedRole="super_admin">
                <AdminLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<React.Suspense fallback={<PageSpinner />}><SuperAdminDashboard /></React.Suspense>} />
          </Route>

          {/* Reception */}
          <Route
            path="/reception/*"
            element={
              <ProtectedRoute allowedRole="receptionist">
                <ReceptionLayout />
              </ProtectedRoute>
            }
          >
            <Route index            element={<React.Suspense fallback={<PageSpinner />}><ReceptionDashboard /></React.Suspense>} />
            <Route path="dashboard" element={<React.Suspense fallback={<PageSpinner />}><ReceptionDashboard /></React.Suspense>} />
            <Route path="patients"  element={<React.Suspense fallback={<PageSpinner />}><ReceptionPatients /></React.Suspense>} />
            <Route path="patients/new" element={<React.Suspense fallback={<PageSpinner />}><ReceptionPatients /></React.Suspense>} />
            <Route path="appointments" element={<React.Suspense fallback={<PageSpinner />}><ReceptionAppointments /></React.Suspense>} />
            <Route path="queue"     element={<React.Suspense fallback={<PageSpinner />}><ReceptionQueue /></React.Suspense>} />
            <Route path="financial" element={<React.Suspense fallback={<PageSpinner />}><ReceptionFinancial /></React.Suspense>} />
            <Route path="shift-end" element={<React.Suspense fallback={<PageSpinner />}><ReceptionFinancial /></React.Suspense>} />
          </Route>

          {/* Assistant Doctor */}
          <Route
            path="/assistant/*"
            element={
              <ProtectedRoute allowedRole="assistant_doctor">
                <AssistantLayout />
              </ProtectedRoute>
            }
          >
            <Route index           element={<React.Suspense fallback={<PageSpinner />}><AssistantDashboard /></React.Suspense>} />
            <Route path="triage"   element={<React.Suspense fallback={<PageSpinner />}><AssistantTriage /></React.Suspense>} />
            <Route path="queue"    element={<React.Suspense fallback={<PageSpinner />}><AssistantQueue /></React.Suspense>} />
            <Route path="patients" element={<React.Suspense fallback={<PageSpinner />}><AssistantPatients /></React.Suspense>} />
          </Route>

          {/* Main Doctor */}
          <Route
            path="/doctor/*"
            element={
              <ProtectedRoute allowedRole="main_doctor">
                <DoctorLayout />
              </ProtectedRoute>
            }
          >
            <Route index                         element={<React.Suspense fallback={<PageSpinner />}><DoctorDashboard /></React.Suspense>} />
            <Route path="queue"                  element={<React.Suspense fallback={<PageSpinner />}><DoctorQueue /></React.Suspense>} />
            <Route path="triage/:visitId"        element={<React.Suspense fallback={<PageSpinner />}><AssistantTriage /></React.Suspense>} />
            <Route path="consultation/:visitId"  element={<React.Suspense fallback={<PageSpinner />}><DoctorConsultation /></React.Suspense>} />
            <Route path="history"                element={<React.Suspense fallback={<PageSpinner />}><DoctorHistory /></React.Suspense>} />
            <Route path="patients"               element={<React.Suspense fallback={<PageSpinner />}><DoctorHistory /></React.Suspense>} />
            <Route path="drugs"                  element={<React.Suspense fallback={<PageSpinner />}><DoctorDrugs /></React.Suspense>} />
            <Route path="templates"              element={<React.Suspense fallback={<PageSpinner />}><DoctorTemplates /></React.Suspense>} />
            <Route path="reports"                element={<React.Suspense fallback={<PageSpinner />}><DoctorReports /></React.Suspense>} />
            <Route path="settings"               element={<React.Suspense fallback={<PageSpinner />}><ClinicSettings /></React.Suspense>} />
            <Route path="billing"                element={<React.Suspense fallback={<PageSpinner />}><BillingPage /></React.Suspense>} />
            <Route path="prescription/:visitId"  element={<React.Suspense fallback={<PageSpinner />}><DoctorPrescription /></React.Suspense>} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </React.Suspense>
    </>
  );
}

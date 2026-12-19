import React from 'react';
import ConsultationPage from './ConsultationPage';

/** Keep a visit rendering error from leaving the doctor's workspace blank. */
class ConsultationErrorBoundary extends React.Component {
  state = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unknown rendering error' };
  }

  componentDidCatch(error, errorInfo) {
    // Preserve the stack for diagnosis without exposing technical details or
    // patient data in the visible interface.
    console.error('[ConsultationPage] Render failed:', error, errorInfo?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const isArabic = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

    return (
      <main
        role="alert"
        dir={isArabic ? 'rtl' : 'ltr'}
        className="mx-auto mt-10 max-w-xl rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm dark:border-rose-900 dark:bg-slate-900"
      >
        <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          {isArabic ? 'تعذر فتح الزيارة' : 'Unable to open this visit'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
          {isArabic
            ? 'حدث خطأ أثناء عرض بيانات الزيارة. لم يتم حفظ أي تغييرات غير مؤكدة. أعد تحميل الصفحة، وإذا استمرت المشكلة أرسل رسالة الخطأ من Console للدعم.'
            : 'An error occurred while displaying this visit. Unconfirmed changes were not saved. Reload the page; if the problem continues, send support the error shown in the browser console.'}
        </p>
        {import.meta.env.DEV && (
          <details className="mt-4 text-left" dir="ltr">
            <summary className="cursor-pointer text-xs font-semibold text-slate-500">
              {isArabic ? 'تفاصيل الخطأ للمطور' : 'Developer error details'}
            </summary>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-100 p-3 text-xs text-rose-700 dark:bg-slate-950 dark:text-rose-300">
              {this.state.errorMessage}
            </pre>
          </details>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700"
          >
            {isArabic ? 'إعادة تحميل الزيارة' : 'Reload visit'}
          </button>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isArabic ? 'العودة' : 'Go back'}
          </button>
        </div>
      </main>
    );
  }
}

export default function Consultation() {
  return (
    <ConsultationErrorBoundary>
      <ConsultationPage />
    </ConsultationErrorBoundary>
  );
}

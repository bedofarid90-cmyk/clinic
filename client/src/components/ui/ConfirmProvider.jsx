import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../utils/LanguageContext';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const { language, t } = useLanguage();
  const [dialog, setDialog] = useState(null);
  const resolveRef = useRef(null);

  const finish = useCallback((confirmed) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setDialog(null);
    resolve?.(confirmed);
  }, []);

  const confirm = useCallback((message, options = {}) => new Promise((resolve) => {
    resolveRef.current?.(false);
    resolveRef.current = resolve;
    setDialog({
      message,
      title: options.title || t('Confirm action'),
      confirmLabel: options.confirmLabel || t('Confirm'),
      cancelLabel: options.cancelLabel || t('Cancel'),
      tone: options.tone || 'danger',
    });
  }), [t]);

  useEffect(() => {
    if (!dialog) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') finish(false);
      if (event.key === 'Enter') finish(true);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [dialog, finish]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {dialog && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) finish(false); }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-message"
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 rounded-xl bg-amber-100 p-2 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                <AlertTriangle size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-900 dark:text-slate-100">{dialog.title}</h2>
                <p id="confirm-dialog-message" className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-300">{dialog.message}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => finish(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => finish(true)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-offset-2 ${dialog.tone === 'primary' ? 'bg-primary-600 hover:bg-primary-700 focus:ring-primary-500' : 'bg-red-600 hover:bg-red-700 focus:ring-red-500'}`}
              >
                {dialog.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}

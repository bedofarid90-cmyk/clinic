/**
 * @fileoverview Application entry point.
 * Wraps the app in:
 * - React Query for server state management
 * - BrowserRouter for client-side routing
 * - Toaster for toast notifications (react-hot-toast)
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import App from './App.jsx';
import './index.css';
import { LanguageProvider, useLanguage } from './utils/LanguageContext.jsx';
import { ConfirmProvider } from './components/ui/ConfirmProvider.jsx';

function LocalizedToaster() {
  const { language } = useLanguage();
  return (
    <Toaster
      position="top-center"
      reverseOrder={false}
      gutter={8}
      containerStyle={{ zIndex: 9999, direction: language === 'ar' ? 'rtl' : 'ltr' }}
      toastOptions={{
        duration: 4000,
        style: { fontFamily: 'var(--font-sans), Inter, sans-serif', fontSize: '14px', borderRadius: '12px', padding: '12px 16px', maxWidth: '420px' },
        success: { iconTheme: { primary: '#14b8a6', secondary: '#fff' }, style: { background: '#f0fdfa', color: '#134e4a', border: '1px solid #99f6e4' } },
        error: { iconTheme: { primary: '#f43f5e', secondary: '#fff' }, style: { background: '#fff1f2', color: '#881337', border: '1px solid #fecdd3' } },
        loading: { style: { background: '#fffbeb', color: '#78350f', border: '1px solid #fde68a' } },
      }}
    />
  );
}

/**
 * Global React Query client with sensible defaults for a clinic system:
 * - staleTime: 30s — data stays fresh for half a minute
 * - retry: 1   — only retry once on failure before showing error
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: 0,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <ConfirmProvider>
          <BrowserRouter>
            <App />
            <LocalizedToaster />
          </BrowserRouter>
        </ConfirmProvider>
      </LanguageProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);

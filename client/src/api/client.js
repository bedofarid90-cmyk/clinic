/**
 * @fileoverview Axios HTTP client with auth, multi-tenant SaaS quota/subscription handling, and error interceptors.
 */

import axios from 'axios';
import toast from 'react-hot-toast';
import { translateUiText } from '../utils/LanguageContext';
import { getTabSessionHeaders } from '../utils/tabSession';

function resolveApiRoot() {
  const configured = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL;
  if (!configured) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    return `http://${host}:3001`;
  }
  try {
    const parsed = new URL(configured);
    const pageHost = typeof window !== 'undefined' ? window.location.hostname : '';
    if (['localhost', '127.0.0.1'].includes(pageHost) && ['localhost', '127.0.0.1'].includes(parsed.hostname)) {
      parsed.hostname = pageHost;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return configured.replace(/\/+$/, '');
  }
}

export const API_ROOT = resolveApiRoot();
export const API_BASE = `${API_ROOT}/api/v1`;

const client = axios.create({
  baseURL: API_BASE,
  timeout: 20_000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

client.interceptors.request.use(
  async (config) => {
    config.headers = config.headers || {};
    Object.assign(config.headers, await getTabSessionHeaders());
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (typeof config.headers?.delete === 'function') config.headers.delete('Content-Type');
      else if (config.headers) {
        for (const key of Object.keys(config.headers)) {
          if (key.toLowerCase() === 'content-type') delete config.headers[key];
        }
      }
    }
    return config;
  },
  (error) => Promise.reject(error),
);

let redirecting401 = false;

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const message = error?.response?.data?.message;
    if (typeof message === 'string') {
      error.response.data.message = translateUiText(message);
    }

    // TRIAGE_LOCKED is handled by the page that knows whether the user tried to
    // open, save, or enter a consultation. Avoid a duplicate generic English
    // toast that races the contextual Arabic/English message from that page.
    if (status === 409 && error?.response?.data?.code === 'TRIAGE_LOCKED') {
      return Promise.reject(error);
    }

    if (!error.response) {
      toast.error(translateUiText('Unable to connect to the server. Please check your connection.'), {
        id: 'api-network-error',
        duration: 4000,
      });
      return Promise.reject(error);
    }

    switch (status) {
      case 401: {
        const publicPaths = ['/login', '/signup', '/'];
        if (!redirecting401 && !publicPaths.includes(window.location.pathname)) {
          redirecting401 = true;
          toast.error(translateUiText('Session expired. Please sign in again.'));
          window.dispatchEvent(new Event('clinic:session-expired'));
          setTimeout(() => {
            redirecting401 = false;
          }, 1200);
        }
        break;
      }

      case 402:
        toast.error(translateUiText(message ?? 'Subscription limit reached. Please upgrade your plan.'));
        break;

      case 403:
        toast.error(translateUiText(message ?? 'Access denied.'));
        break;

      case 400:
      case 404:
      case 409:
      case 422:
        break;

      case 500:
      case 502:
      case 503:
        toast.error(translateUiText(message ?? 'Server error occurred. Please try again later.'));
        break;

      default:
        if (status >= 400 && message) {
          toast.error(translateUiText(message));
        }
        break;
    }

    return Promise.reject(error);
  },
);

export default client;

/**
 * @fileoverview Axios HTTP client with auth, multi-tenant SaaS quota/subscription handling, and error interceptors.
 */

import axios from 'axios';
import toast from 'react-hot-toast';
import { translateUiText } from '../utils/LanguageContext';

export const API_ROOT = (import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');
export const API_BASE = `${API_ROOT}/api/v1`;

export function getStoredAuthToken() {
  try {
    const rawToken = sessionStorage.getItem('clinic_token') ?? localStorage.getItem('clinic_token');
    return JSON.parse(rawToken ?? 'null');
  } catch {
    return null;
  }
}

const client = axios.create({
  baseURL: API_BASE,
  timeout: 20_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

client.interceptors.request.use(
  (config) => {
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (typeof config.headers?.delete === 'function') config.headers.delete('Content-Type');
      else if (config.headers) {
        for (const key of Object.keys(config.headers)) {
          if (key.toLowerCase() === 'content-type') delete config.headers[key];
        }
      }
    }
    try {
      const token = getStoredAuthToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      /* Malformed localStorage value */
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

    if (!error.response) {
      toast.error(translateUiText('Unable to connect to the server. Please check your connection.'));
      return Promise.reject(error);
    }

    switch (status) {
      case 401: {
        const publicPaths = ['/login', '/signup', '/'];
        if (!redirecting401 && !publicPaths.includes(window.location.pathname)) {
          redirecting401 = true;
          toast.error(translateUiText('Session expired. Please sign in again.'));
          localStorage.removeItem('clinic_token');
          localStorage.removeItem('clinic_user');
          localStorage.removeItem('clinic_tenant');
          sessionStorage.removeItem('clinic_token');
          sessionStorage.removeItem('clinic_user');
          sessionStorage.removeItem('clinic_tenant');
          setTimeout(() => {
            redirecting401 = false;
            window.location.href = '/login';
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

      case 404:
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

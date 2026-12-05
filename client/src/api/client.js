/**
 * @fileoverview Axios HTTP client with auth, multi-tenant SaaS quota/subscription handling, and error interceptors.
 */

import axios from 'axios';
import toast from 'react-hot-toast';

export const API_ROOT = import.meta.env.VITE_API_URL || 'http://localhost:3001';
export const API_BASE = `${API_ROOT}/api/v1`;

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
    try {
      const token = JSON.parse(localStorage.getItem('clinic_token') ?? 'null');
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

    if (!error.response) {
      toast.error('Unable to connect to the server. Please check your connection.');
      return Promise.reject(error);
    }

    switch (status) {
      case 401: {
        const publicPaths = ['/login', '/signup', '/'];
        if (!redirecting401 && !publicPaths.includes(window.location.pathname)) {
          redirecting401 = true;
          toast.error('Session expired. Please sign in again.');
          localStorage.removeItem('clinic_token');
          localStorage.removeItem('clinic_user');
          localStorage.removeItem('clinic_tenant');
          setTimeout(() => {
            redirecting401 = false;
            window.location.href = '/login';
          }, 1200);
        }
        break;
      }

      case 402:
        toast.error(message ?? 'Subscription limit reached. Please upgrade your plan.');
        break;

      case 403:
        toast.error(message ?? 'Access denied.');
        break;

      case 404:
      case 422:
        break;

      case 500:
      case 502:
      case 503:
        toast.error(message ?? 'Server error occurred. Please try again later.');
        break;

      default:
        if (status >= 400 && message) {
          toast.error(message);
        }
        break;
    }

    return Promise.reject(error);
  },
);

export default client;

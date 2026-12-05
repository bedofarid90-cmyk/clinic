/**
 * @fileoverview Multi-tenant SaaS Authentication Zustand store.
 * Persists user, token, and clinic tenant metadata in localStorage.
 */

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import toast from 'react-hot-toast';
import { API_BASE } from '../api/client';

const TOKEN_KEY  = 'clinic_token';
const USER_KEY   = 'clinic_user';
const CLINIC_KEY = 'clinic_tenant';

const storage = {
  get: (key) => {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
    catch { return null; }
  },
  set: (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* ignore quota */ }
  },
  remove: (key) => {
    try { localStorage.removeItem(key); }
    catch { /* ignore */ }
  },
};

export const useAuthStore = create(
  subscribeWithSelector((set, get) => ({
    user:            null,
    clinic:          null,
    token:           null,
    isAuthenticated: false,
    isLoading:       false,
    error:           null,

    /**
     * Sign in with username/email + password (+ optional clinic_slug).
     */
    login: async (credentials) => {
      set({ isLoading: true, error: null });
      try {
        const response = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials),
        });

        const data = await response.json();

        if (!response.ok) {
          const message = data?.message ?? 'Invalid login credentials';
          set({ isLoading: false, error: message });
          toast.error(message);
          return { success: false, code: data?.code };
        }

        const { token, user, clinic } = data?.data ?? data;

        storage.set(TOKEN_KEY, token);
        storage.set(USER_KEY, user);
        storage.set(CLINIC_KEY, clinic || null);

        set({ user, clinic: clinic || null, token, isAuthenticated: true, isLoading: false, error: null });
        toast.success(`Welcome, ${user.full_name ?? user.username}`);
        return { success: true, role: user.role };
      } catch (err) {
        const message = 'Unable to reach server. Please check your connection.';
        set({ isLoading: false, error: message });
        toast.error(message);
        return { success: false };
      }
    },

    /**
     * Self-service SaaS clinic registration + auto-login.
     */
    registerClinic: async (payload) => {
      set({ isLoading: true, error: null });
      try {
        const response = await fetch(`${API_BASE}/saas/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        if (!response.ok) {
          const message = data?.message ?? 'Clinic registration failed';
          set({ isLoading: false, error: message });
          toast.error(message);
          return { success: false };
        }

        const { token, user, clinic } = data?.data ?? data;
        storage.set(TOKEN_KEY, token);
        storage.set(USER_KEY, user);
        storage.set(CLINIC_KEY, clinic || null);

        set({ user, clinic: clinic || null, token, isAuthenticated: true, isLoading: false, error: null });
        toast.success(data?.message || 'Clinic workspace created!');
        return { success: true, role: user.role };
      } catch {
        const message = 'Unable to reach server.';
        set({ isLoading: false, error: message });
        toast.error(message);
        return { success: false };
      }
    },

    logout: () => {
      const { token } = get();
      if (token) {
        fetch(`${API_BASE}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      }

      storage.remove(TOKEN_KEY);
      storage.remove(USER_KEY);
      storage.remove(CLINIC_KEY);

      set({ user: null, clinic: null, token: null, isAuthenticated: false, error: null });
      window.location.href = '/login';
    },

    restoreSession: () => {
      const token  = storage.get(TOKEN_KEY);
      const user   = storage.get(USER_KEY);
      const clinic = storage.get(CLINIC_KEY);

      if (token && user) {
        set({ token, user, clinic, isAuthenticated: true });
      }
    },

    setClinic: (clinic) => {
      storage.set(CLINIC_KEY, clinic);
      set({ clinic });
    },

    clearError: () => set({ error: null }),

    updateUser: (updates) => {
      const updated = { ...get().user, ...updates };
      storage.set(USER_KEY, updated);
      set({ user: updated });
    },
  })),
);

export const selectToken  = (s) => s.token;
export const selectUser   = (s) => s.user;
export const selectClinic = (s) => s.clinic;
export const selectRole   = (s) => s.user?.role ?? null;

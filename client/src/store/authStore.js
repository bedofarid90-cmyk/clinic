/**
 * In-memory clinic session state. The credential itself is held only in a
 * server-issued HttpOnly cookie and is never exposed to JavaScript storage.
 */
import { create } from 'zustand';
import toast from 'react-hot-toast';
import { API_BASE } from '../api/client';
import { translateUiText } from '../utils/LanguageContext';
import { getTabSessionHeaders } from '../utils/tabSession';

export const useAuthStore = create((set) => ({
  user: null,
  clinic: null,
  isAuthenticated: false,
  isLoading: true,
  error: null,

  login: async (credentials) => {
    set({ isLoading: true, error: null });
    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(await getTabSessionHeaders()) },
        body: JSON.stringify(credentials),
      });
      const data = await response.json();
      if (!response.ok) {
        const message = data?.message ?? 'Invalid login credentials';
        set({ isLoading: false, error: message });
        toast.error(translateUiText(message));
        return { success: false, code: data?.code };
      }

      const { user, clinic } = data?.data ?? data;
      set({ user, clinic: clinic || null, isAuthenticated: true, isLoading: false, error: null });
      toast.success(`${translateUiText('Welcome')}, ${user.full_name ?? user.username}`);
      return { success: true, role: user.role };
    } catch {
      const message = 'Unable to reach server. Please check your connection.';
      set({ isLoading: false, error: message });
      toast.error(translateUiText(message));
      return { success: false };
    }
  },

  logout: async () => {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include', headers: await getTabSessionHeaders() }).catch(() => {});
    set({ user: null, clinic: null, isAuthenticated: false, isLoading: false, error: null });
  },

  refreshSession: async () => {
    set({ isLoading: true });
    try {
      const response = await fetch(`${API_BASE}/auth/me`, { credentials: 'include', headers: await getTabSessionHeaders() });
      if (!response.ok) {
        set({ user: null, clinic: null, isAuthenticated: false, isLoading: false });
        return;
      }
      const { user, clinic } = (await response.json())?.data || {};
      if (!user) throw new Error('Missing authenticated user.');
      set({ user, clinic: clinic || null, isAuthenticated: true, isLoading: false, error: null });
    } catch {
      set({ user: null, clinic: null, isAuthenticated: false, isLoading: false });
    }
  },

  setClinic: (clinic) => set({ clinic }),
  clearError: () => set({ error: null }),
  updateUser: (updates) => set((state) => ({ user: state.user ? { ...state.user, ...updates } : null })),
}));

export const selectUser = (state) => state.user;
export const selectClinic = (state) => state.clinic;
export const selectRole = (state) => state.user?.role ?? null;

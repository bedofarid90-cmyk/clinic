/**
 * @fileoverview Patient queue Zustand store.
 * Syncs with `/api/v1/appointments/queue` and `/api/v1/appointments/:id/status`.
 */

import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import toast from 'react-hot-toast';
import { API_BASE, getStoredAuthToken } from '../api/client';
import { translateUiText } from '../utils/LanguageContext';

const POLL_INTERVAL_MS = 30_000;

export const useQueueStore = create(
  subscribeWithSelector((set, get) => ({
    queue:         [],
    loading:       false,
    lastFetched:   null,
    error:         null,
    pollingActive: false,
    _pollTimer:    null,

    fetchQueue: async () => {
      if (get().loading) return;
      set({ loading: true, error: null });

      try {
        const token = getStoredAuthToken();
        if (!token) {
          set({ loading: false });
          return;
        }
        const res = await fetch(`${API_BASE}/appointments/queue`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = await res.json();
        set({
          queue:       data?.data ?? [],
          loading:     false,
          lastFetched: new Date(),
          error:       null,
        });
      } catch (err) {
        set({ loading: false, error: err.message });
      }
    },

    updatePatientStatus: async (appointmentId, status) => {
      set((state) => ({
        queue: state.queue.map((entry) =>
          entry.appointment_id === appointmentId ? { ...entry, status } : entry,
        ),
      }));

      try {
        const token = getStoredAuthToken();
        const res = await fetch(`${API_BASE}/appointments/${appointmentId}/status`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ status }),
        });

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        get().fetchQueue();
      } catch {
        toast.error(translateUiText('Failed to update status.'));
        get().fetchQueue();
      }
    },

    checkInPatient: async (appointmentId) => {
      try {
        const token = getStoredAuthToken();
        const res = await fetch(`${API_BASE}/appointments/${appointmentId}/status`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ status: 'checked_in' }),
        });

        if (!res.ok) {
          const err = await res.json();
          toast.error(translateUiText(err?.message ?? 'Check-in failed'));
          return { success: false };
        }

        const data = await res.json();
        toast.success(translateUiText('Patient checked in!'));
        get().fetchQueue();
        return { success: true, appointment: data.data };
      } catch {
        toast.error(translateUiText('Unable to reach server'));
        return { success: false };
      }
    },

    startPolling: () => {
      if (get().pollingActive) return;
      get().fetchQueue();
      const timer = setInterval(() => {
        get().fetchQueue();
      }, POLL_INTERVAL_MS);
      set({ pollingActive: true, _pollTimer: timer });
    },

    stopPolling: () => {
      const timer = get()._pollTimer;
      if (timer) clearInterval(timer);
      set({ pollingActive: false, _pollTimer: null });
    },

    clearQueue: () => {
      get().stopPolling();
      set({ queue: [], lastFetched: null, error: null });
    },

    getByStatus: (status) => get().queue.filter((e) => e.status === status),
  })),
);

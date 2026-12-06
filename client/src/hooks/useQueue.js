/**
 * @fileoverview useQueue — React Query powered queue hook with 30-second polling.
 *
 * Combines React Query's `useQuery` for cache management with a 30-second
 * refetch interval. Also exposes mutation helpers for status updates and
 * patient check-in.
 *
 * Usage:
 * ```jsx
 * const { queue, waitingCount, isLoading, checkIn, updateStatus } = useQueue();
 * ```
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { visits, appointments } from '@/api/index';
import { translateUiText } from '../utils/LanguageContext';

/** React Query cache key for the queue */
export const QUEUE_QUERY_KEY = ['queue'];

/**
 * Hook that provides the live patient queue with auto-refresh every 30 seconds.
 *
 * @returns {{
 *   queue:         object[],
 *   waitingCount:  number,
 *   triageQueue:   object[],
 *   doctorQueue:   object[],
 *   isLoading:     boolean,
 *   isFetching:    boolean,
 *   error:         Error|null,
 *   refetch:       function,
 *   checkIn:       function,
 *   updateStatus:  function,
 * }}
 */
export function useQueue() {
  const queryClient = useQueryClient();

  /* ── Main queue query ─────────────────────────────────────────────────────── */
  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: QUEUE_QUERY_KEY,
    queryFn:  () => visits.getDoctorQueue(),
    refetchInterval: 30_000,          // auto-refresh every 30 seconds
    refetchIntervalInBackground: true, // keep refreshing even when tab is hidden
    staleTime: 20_000,
    select: (res) => {
      /* Normalize response shape — backend may return { queue: [...] } or [...] */
      const raw = res?.queue ?? res ?? [];
      return Array.isArray(raw) ? raw : [];
    },
  });

  const queue = data ?? [];

  /* ── Derived queue segments ─────────────────────────────────────────────── */
  const waitingCount = queue.filter((e) => e.status === 'waiting').length;
  const triageQueue  = queue.filter((e) => e.status === 'waiting');
  const doctorQueue  = queue.filter((e) => e.status === 'triage_done');

  /* ── Check-in mutation ──────────────────────────────────────────────────── */
  const checkInMutation = useMutation({
    mutationFn: (appointmentId) => appointments.updateStatus(appointmentId, 'checked_in'),
    onSuccess: () => {
      toast.success(translateUiText('Patient checked in!'));
      queryClient.invalidateQueries({ queryKey: QUEUE_QUERY_KEY });
    },
    onError: (err) => {
      toast.error(translateUiText(err?.response?.data?.message ?? 'Check-in failed'));
    },
  });

  /* ── Status update mutation ─────────────────────────────────────────────── */
  const updateStatusMutation = useMutation({
    mutationFn: ({ visitId, status }) =>
      visits.saveTriage(visitId, { status }),
    onMutate: async ({ visitId, status }) => {
      /* Optimistic update */
      await queryClient.cancelQueries({ queryKey: QUEUE_QUERY_KEY });
      const previous = queryClient.getQueryData(QUEUE_QUERY_KEY);
      queryClient.setQueryData(QUEUE_QUERY_KEY, (old) => {
        if (!old) return old;
        const arr = old?.queue ?? old;
        const updated = arr.map((e) => e.id === visitId ? { ...e, status } : e);
        return old?.queue ? { ...old, queue: updated } : updated;
      });
      return { previous };
    },
    onError: (err, _vars, context) => {
      /* Rollback */
      if (context?.previous) {
        queryClient.setQueryData(QUEUE_QUERY_KEY, context.previous);
      }
      toast.error(translateUiText(err?.response?.data?.message ?? 'Failed to update status.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: QUEUE_QUERY_KEY });
    },
  });

  return {
    queue,
    waitingCount,
    triageQueue,
    doctorQueue,
    isLoading,
    isFetching,
    error,
    refetch,
    checkIn:      checkInMutation.mutate,
    updateStatus: updateStatusMutation.mutate,
    isCheckingIn: checkInMutation.isPending,
    isUpdating:   updateStatusMutation.isPending,
  };
}

/**
 * @file pages/doctor/DoctorQueue.jsx
 * @description Main Doctor queue — shows ready and active patients, opens consultation.
 */

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Stethoscope, ChevronRight, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { Button } from '../../components/ui/Button';
import { formatGestAge } from '../../utils/formatters';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);

export default function DoctorQueue() {
  const navigate = useNavigate();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['queue', 'doctor'],
    queryFn: api.visits.getDoctorQueue,
    refetchInterval: 20_000,
  });

  const queue = data?.data || [];
  const waiting = queue.filter(p => p.status === 'ready_for_doctor');
  const inProgress = queue.filter(p => p.status === 'in_consultation');

  const openVisit = (visit) => {
    const id = visit.id ?? visit.visit_id;
    navigate(`/doctor/consultation/${id}`);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">My Patient Queue</h1>
          <p className="text-sm text-slate-500">
            {inProgress.length} in consultation · {waiting.length} waiting · {dayjs().format('HH:mm')}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>↻ Refresh</Button>
      </div>

      {inProgress.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">In Consultation</h2>
          {inProgress.map((p) => (
            <QueueCard key={p.id ?? p.visit_id} patient={p} onOpen={() => openVisit(p)} variant="active" />
          ))}
        </div>
      )}

      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Ready for Doctor ({waiting.length})</h2>
        {isLoading ? (
          <div className="text-center py-12 text-sm text-slate-400">Loading queue...</div>
        ) : waiting.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
            <Stethoscope size={32} className="mb-2 opacity-30" />
            <p className="text-sm">No patients waiting</p>
          </div>
        ) : (
          <div className="space-y-2">
            {waiting.map((p, i) => (
              <QueueCard key={p.id ?? p.visit_id} patient={p} index={i + 1} onOpen={() => openVisit(p)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function QueueCard({ patient: p, index, onOpen, variant }) {
  return (
    <div
      onClick={onOpen}
      className={`bg-white dark:bg-slate-900 rounded-xl border px-4 py-3 flex items-center gap-4 cursor-pointer transition-all hover:shadow-md ${
        variant === 'active'
          ? 'border-primary-400 dark:border-primary-600 bg-primary-50 dark:bg-primary-900/10'
          : 'border-slate-200 dark:border-slate-700 hover:border-primary-300'
      }`}
    >
      {index && (
        <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 font-bold text-sm flex items-center justify-center shrink-0">
          {index}
        </div>
      )}
      {variant === 'active' && (
        <div className="w-2.5 h-2.5 rounded-full bg-primary-500 animate-pulse shrink-0" />
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{p.full_name}</p>
          <span className="text-xs text-slate-400">{p.patient_code}</span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-xs text-slate-500">
          {p.visit_type && <span>{p.visit_type.replace(/_/g, ' ')}</span>}
          {p.age && <span>Age {p.age}</span>}
          {p.bp_systolic && <span>BP: {p.bp_systolic}/{p.bp_diastolic}</span>}
          {p.weight_kg && <span>Wt: {p.weight_kg}kg</span>}
          {p.chief_complaint && <span className="truncate max-w-[200px]">CC: {p.chief_complaint}</span>}
        </div>
        {(p.gestational_age_weeks !== null && p.gestational_age_weeks !== undefined) && (
          <p className="text-xs text-pink-600 dark:text-pink-400 font-medium mt-0.5">
            Pregnant: {formatGestAge(p.gestational_age_weeks, p.gestational_age_days)}
          </p>
        )}
      </div>

      <div className="text-right shrink-0 text-xs text-slate-400 flex items-center gap-1">
        <Clock size={12} />
        {p.triage_completed_at ? dayjs(p.triage_completed_at).fromNow() : '—'}
      </div>

      <ChevronRight size={16} className="text-slate-400 shrink-0" />
    </div>
  );
}

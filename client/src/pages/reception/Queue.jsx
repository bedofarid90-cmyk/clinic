/**
 * @file pages/reception/Queue.jsx
 * @description Reception live queue view — today's all-status patient flow.
 */

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { getStatusColor, getStatusLabel, getVisitTypeLabel } from '../../utils/formatters';
import dayjs from 'dayjs';
import { useLanguage } from '../../utils/LanguageContext';

export default function ReceptionQueue() {
  const qc = useQueryClient();
  const { t } = useLanguage();

  const { data, isLoading } = useQuery({
    queryKey: ['queue', 'all'],
    queryFn: api.appointments.getQueue,
    refetchInterval: 20_000,
  });

  const queue = data?.data || [];

  const grouped = {
    in_consultation:  queue.filter(q => q.status === 'in_consultation'),
    ready_for_doctor: queue.filter(q => q.status === 'ready_for_doctor'),
    in_triage:        queue.filter(q => q.status === 'in_triage'),
    checked_in:       queue.filter(q => q.status === 'checked_in'),
    completed:        queue.filter(q => q.status === 'completed'),
  };

  const GroupSection = ({ title, items, variant }) => {
    if (items.length === 0) return null;
    return (
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">{t(title)} ({items.length})</h2>
        <div className="space-y-1.5">
          {items.map(p => (
            <div key={p.appointment_id}
              className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{p.full_name}</p>
                <p className="text-xs text-slate-400">{p.patient_code} · {t(getVisitTypeLabel(p.visit_type))}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {p.checked_in_at && (
                  <span className="text-xs text-slate-400 flex items-center gap-1">
                    <Clock size={11}/>{dayjs(p.checked_in_at).format('HH:mm')}
                  </span>
                )}
                <Badge className={getStatusColor(p.status)} size="sm" dot>{t(getStatusLabel(p.status))}</Badge>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t("Today's Queue")}</h1>
          <p className="text-sm text-slate-500">{queue.length} {t('patients')} · {dayjs().format('HH:mm')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => qc.invalidateQueries({ queryKey: ['queue'] })}>↻ {t('Refresh')}</Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-sm text-slate-400">{t('Loading queue...')}</div>
      ) : queue.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
          <Activity size={36} className="mb-2 opacity-30"/>
          <p className="text-sm">{t('Queue is empty')}</p>
        </div>
      ) : (
        <div className="space-y-5">
          <GroupSection title="In Consultation" items={grouped.in_consultation} />
          <GroupSection title="Ready for Doctor" items={grouped.ready_for_doctor} />
          <GroupSection title="In Triage" items={grouped.in_triage} />
          <GroupSection title="Checked In — Waiting" items={grouped.checked_in} />
          <GroupSection title="Completed Today" items={grouped.completed} />
        </div>
      )}
    </div>
  );
}

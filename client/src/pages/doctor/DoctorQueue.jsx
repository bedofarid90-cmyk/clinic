import React from 'react';
import { useNavigate } from 'react-router-dom';
import TodayPatientsQueue from '../../components/layout/TodayPatientsQueue';
import { useLanguage } from '../../utils/LanguageContext';

export default function DoctorQueue() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const openVisit = (visit) => {
    const id = visit.visit_id ?? visit.id;
    if (id) navigate(`/doctor/consultation/${id}`);
  };
  const openTriage = visit => {
    if (visit.visit_id) navigate(`/doctor/triage/${visit.visit_id}`);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('My Patient Queue')}</h1>
        <p className="text-sm text-slate-500">{t('Today, waiting patients, and their current visit status')}</p>
      </div>
      <TodayPatientsQueue
        openableStatuses={['ready_for_doctor', 'in_consultation']}
        onOpenVisit={openVisit}
        triageableStatuses={['checked_in', 'in_triage', 'ready_for_doctor']}
        onOpenTriage={openTriage}
      />
    </div>
  );
}

/**
 * @file pages/doctor/History.jsx
 * @description Patient search and full EMR timeline viewer for doctors.
 */

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, User, Clock } from 'lucide-react';
import { api } from '../../api/index';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { formatDate, formatGestAge, getVisitTypeLabel } from '../../utils/formatters';

export default function DoctorHistory() {
  const [search, setSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState(null);

  const { data: searchResults } = useQuery({
    queryKey: ['patients', { search }],
    queryFn: () => api.patients.getAll({ search, limit: 12 }),
    enabled: search.length > 0,
  });

  const { data: historyData, isLoading: histLoading } = useQuery({
    queryKey: ['patient', selectedPatient?.id, 'visits'],
    queryFn: () => api.patients.getVisitHistory(selectedPatient.id),
    enabled: !!selectedPatient,
  });

  const patients = searchResults?.data?.patients || [];
  const visits = historyData?.data?.emr || historyData?.data?.visits || [];

  return (
    <div className="space-y-5 animate-fade-in">
      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Patient Records</h1>

      <Input
        placeholder="Search patient by name, phone, or code..."
        leftAddon={<Search size={14} />}
        value={search}
        onChange={e => { setSearch(e.target.value); setSelectedPatient(null); }}
      />

      {!selectedPatient && patients.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
          {patients.map(p => (
            <div
              key={p.id}
              className="px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
              onClick={() => { setSelectedPatient(p); setSearch(''); }}
            >
              <div className="w-9 h-9 rounded-full bg-primary-100 dark:bg-primary-900/40 flex items-center justify-center">
                <User size={16} className="text-primary-600 dark:text-primary-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{p.full_name}</p>
                <p className="text-xs text-slate-500">{p.patient_code} · Age {p.age ?? '?'} · {p.phone}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedPatient && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{selectedPatient.full_name}</h2>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                <span>{selectedPatient.patient_code}</span>
                <span>Age: {selectedPatient.age ?? '?'}</span>
                <span>Blood: {selectedPatient.blood_type || '?'}</span>
                <span>{selectedPatient.phone}</span>
              </div>
            </div>
            <button onClick={() => setSelectedPatient(null)} className="text-xs text-primary-600 hover:text-primary-800">← Back</button>
          </div>

          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <Clock size={14} /> Visit Timeline ({visits.length} visits)
          </h3>

          {histLoading ? (
            <div className="text-center py-8 text-sm text-slate-400">Loading history...</div>
          ) : visits.length === 0 ? (
            <div className="text-center py-8 text-sm text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
              No visit history found.
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-4 bottom-4 w-0.5 bg-slate-200 dark:bg-slate-700" />
              <div className="space-y-3 pl-10">
                {visits.map(v => (
                  <div key={v.id} className="relative bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                    <div className={`absolute -left-6 top-4 w-3 h-3 rounded-full border-2 border-white dark:border-slate-950 ${v.is_completed ? 'bg-green-500' : 'bg-primary-500'}`} />
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{formatDate(v.visit_date)}</p>
                        <p className="text-xs text-slate-500">{getVisitTypeLabel(v.visit_type)} · {v.doctor_name || 'N/A'}</p>
                      </div>
                      <Badge variant={v.is_completed ? 'success' : 'warning'} size="sm">
                        {v.is_completed ? 'Completed' : 'Active'}
                      </Badge>
                    </div>
                    {v.chief_complaint && <p className="text-xs text-slate-600 dark:text-slate-400"><strong>CC:</strong> {v.chief_complaint}</p>}
                    {v.diagnosis && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1"><strong>Dx:</strong> {v.diagnosis}</p>}
                    {v.clinical_notes && <p className="text-xs text-slate-500 mt-1 line-clamp-3">{v.clinical_notes}</p>}
                    {(v.gestational_age_weeks !== null && v.gestational_age_weeks !== undefined) && (
                      <p className="text-xs text-pink-600 dark:text-pink-400 mt-1">
                        GA: {formatGestAge(v.gestational_age_weeks, v.gestational_age_days)}
                      </p>
                    )}
                    {v.prescriptions?.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <p className="text-xs text-slate-500">
                          Rx: {v.prescriptions.flatMap(rx => rx.items || []).map(i => i.drug_name).join(', ')}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

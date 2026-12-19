import React, { createContext, lazy, Suspense, useCallback, useContext, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '../../api/index';
import { useLanguage } from '../../utils/LanguageContext';

const InitialExamController = lazy(() => import('../../pages/assistant/TriageQueue'));
const ReceptionInitialExamContext = createContext(null);

export function ReceptionInitialExamProvider({ children }) {
  const { t } = useLanguage();
  const [activeVisitId, setActiveVisitId] = useState(null);

  const openInitialExam = useCallback(async (appointment) => {
    try {
      const existingVisitId = appointment?.visit_id;
      const appointmentId = appointment?.appointment_id || appointment?.id;
      const visitId = existingVisitId || (appointmentId
        ? (await api.appointments.ensureVisit(appointmentId))?.data?.visit_id
        : null);
      if (!visitId) throw new Error(t('Could not open the initial examination. Refresh the queue and try again.'));
      setActiveVisitId(String(visitId));
    } catch (error) {
      toast.error(error?.response?.data?.message || error.message || t('Could not open the initial examination. Refresh the queue and try again.'));
    }
  }, [t]);

  return (
    <ReceptionInitialExamContext.Provider value={openInitialExam}>
      {children}
      {activeVisitId && <Suspense fallback={null}>
        <InitialExamController
          mode="reception"
          controllerOnly
          externalVisitId={activeVisitId}
          onControllerClose={() => setActiveVisitId(null)}
        />
      </Suspense>}
    </ReceptionInitialExamContext.Provider>
  );
}

export function useReceptionInitialExam() {
  const openInitialExam = useContext(ReceptionInitialExamContext);
  if (!openInitialExam) throw new Error('ReceptionInitialExamProvider is missing.');
  return openInitialExam;
}

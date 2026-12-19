import React from 'react';
import TriageQueue from '../assistant/TriageQueue';

/**
 * The main doctor works from one patient queue. Initial examination opens
 * inside that queue as a dialog instead of taking the doctor to the assistant
 * examination page.
 */
export default function DoctorQueue() {
  return <TriageQueue mode="doctor" />;
}

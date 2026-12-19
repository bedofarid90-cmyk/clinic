const parseIsoDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
};

export function calculateAgeOnDate(dateOfBirth, asOfDate) {
  const birth = parseIsoDate(dateOfBirth);
  const reference = parseIsoDate(asOfDate) || new Date();
  if (!birth || birth > reference) return null;

  let age = reference.getUTCFullYear() - birth.getUTCFullYear();
  if (reference.getUTCMonth() < birth.getUTCMonth()
    || (reference.getUTCMonth() === birth.getUTCMonth() && reference.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

export function getPatientAge(patient, asOfDate) {
  const fromBirthDate = calculateAgeOnDate(patient?.date_of_birth, asOfDate);
  if (fromBirthDate !== null) return fromBirthDate;
  if (patient?.age === null || patient?.age === undefined || patient.age === '') return null;
  const age = Number(patient?.age);
  return Number.isInteger(age) && age >= 0 && age <= 120 ? age : null;
}

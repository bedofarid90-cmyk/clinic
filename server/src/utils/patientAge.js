function calculateAgeOnDate(dateOfBirth, asOfDate) {
  if (typeof dateOfBirth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
    || typeof asOfDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOfDate)) return null;

  const birth = new Date(`${dateOfBirth}T00:00:00Z`);
  const reference = new Date(`${asOfDate}T00:00:00Z`);
  if (!Number.isFinite(birth.getTime()) || !Number.isFinite(reference.getTime())
    || birth.toISOString().slice(0, 10) !== dateOfBirth
    || reference.toISOString().slice(0, 10) !== asOfDate
    || birth > reference) return null;

  let age = reference.getUTCFullYear() - birth.getUTCFullYear();
  if (reference.getUTCMonth() < birth.getUTCMonth()
    || (reference.getUTCMonth() === birth.getUTCMonth() && reference.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

module.exports = { calculateAgeOnDate };

// Display helpers shared by the views: category labels, reminder options, dates and masking.

export const CATEGORY_LABELS = {
  nid: 'National ID',
  passport: 'Passport',
  licence: 'Driving licence',
  vehicle: 'Vehicle papers',
  insurance: 'Insurance',
  bill: 'Bill or subscription',
  certificate: 'Certificate',
  other: 'Other',
};

// Every reminder offset the defaults in PLAN.md section 5 use, in days before expiry.
export const REMINDER_OPTIONS = [1, 3, 7, 30, 60, 90, 180];

// Parses YYYY-MM-DD as a local date. new Date('2027-03-15') would read it as UTC.
export function parseIsoDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(isoDate) {
  if (!isoDate) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(parseIsoDate(isoDate));
}

export function formatTimestamp(ms) {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(ms));
}

// Shows the first two and last two characters, e.g. A0•••••89, as PLAN.md section 4 describes.
export function maskNumber(value) {
  if (value.length <= 4) return '•'.repeat(value.length);
  return value.slice(0, 2) + '•'.repeat(value.length - 4) + value.slice(-2);
}

export function reminderSummary(days) {
  const sorted = [...days].sort((a, b) => b - a);
  return sorted.map((d) => `${d} day${d === 1 ? '' : 's'}`).join(', ');
}

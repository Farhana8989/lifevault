// Expiry status and countdown rules (PLAN.md section 6). Pure functions, no DOM or storage access.

export const STATUS = {
  EXPIRED: 'expired',
  DUE: 'due',
  VALID: 'valid',
  NONE: 'none',
};

export const STATUS_LABELS = {
  expired: 'Expired',
  due: 'Due soon',
  valid: 'Valid',
  none: 'No expiry',
};

const DAY_MS = 86400000;

// Parses YYYY-MM-DD as a local date. new Date('2027-03-15') would read it as UTC.
export function parseIsoDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// Whole calendar days from today to the given date. Negative when the date has passed.
// Math.round absorbs the one-hour shift on daylight-saving days.
export function daysUntil(isoDate, today = new Date()) {
  return Math.round((parseIsoDate(isoDate) - startOfDay(today)) / DAY_MS);
}

// Returns { key, daysLeft }. daysLeft is null when the document never expires.
// The due window ends at the longest reminder offset. An empty reminder list means
// "due" only on the expiry day itself.
export function getStatus(doc, today = new Date()) {
  if (!doc.expiryDate) return { key: STATUS.NONE, daysLeft: null };

  const daysLeft = daysUntil(doc.expiryDate, today);
  if (daysLeft < 0) return { key: STATUS.EXPIRED, daysLeft };

  const window = doc.reminderDays.length ? Math.max(...doc.reminderDays) : 0;
  return { key: daysLeft <= window ? STATUS.DUE : STATUS.VALID, daysLeft };
}

export function countdownText({ key, daysLeft }) {
  if (key === STATUS.NONE) return 'Does not expire';
  if (daysLeft < 0) {
    const ago = -daysLeft;
    return ago === 1 ? 'Expired yesterday' : `Expired ${ago} days ago`;
  }
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return 'Expires tomorrow';
  return `${daysLeft} days left`;
}

// Soonest expiry first, so expired documents lead. Documents that never expire go last.
export function sortByExpiry(docs, today = new Date()) {
  const rank = (doc) => {
    const { daysLeft } = getStatus(doc, today);
    return daysLeft === null ? Infinity : daysLeft;
  };
  return [...docs].sort((a, b) => rank(a) - rank(b));
}

export function countByStatus(docs, today = new Date()) {
  const counts = { expired: 0, due: 0, valid: 0, none: 0 };
  for (const doc of docs) counts[getStatus(doc, today).key] += 1;
  return counts;
}

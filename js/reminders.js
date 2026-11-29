// Reminder logic. Phase 5 adds notifications and .ics export on top of this.

import { getStatus, STATUS } from './status.js';

// Documents that are expired or inside their reminder window, most urgent first.
export function attentionItems(docs, today = new Date()) {
  return docs
    .map((doc) => ({ doc, info: getStatus(doc, today) }))
    .filter(({ info }) => info.key === STATUS.EXPIRED || info.key === STATUS.DUE)
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft);
}

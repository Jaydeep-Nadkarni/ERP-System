/** Visual meaning of every status the API returns (labels + tone). */
export const TONES = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  info: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-900',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-900',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900',
  danger: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-900',
};

const S = (label, tone) => ({ label, tone });
export const STATUS = {
  // stock
  OK: S('OK', 'success'), MODERATE: S('Moderate', 'warning'), LOW: S('Low stock', 'danger'), OUT_OF_STOCK: S('Out of stock', 'danger'), NOT_SET: S('No minimum', 'neutral'),
  SLOW: S('Slow-moving', 'warning'), FAST: S('Fast-moving', 'brand'), NORMAL: S('Normal', 'neutral'),
  // PO
  OPEN: S('Open', 'info'), PARTIALLY_PRODUCED: S('Partially produced', 'violet'), PRODUCTION_COMPLETED: S('Production completed', 'brand'),
  PARTIALLY_DISPATCHED: S('Partially dispatched', 'warning'), FULLY_DISPATCHED: S('Fully dispatched', 'success'), CLOSED: S('Closed', 'neutral'),
  ON_HOLD: S('On hold', 'warning'), CANCELLED: S('Cancelled', 'danger'), ACTIVE: S('Active', 'success'),
  EARLY: S('Early', 'success'), ON_TIME: S('On time', 'success'), DELAYED: S('Delayed', 'danger'), NO_COMMITMENT: S('No commitment', 'neutral'),
  // generic
  PENDING: S('Pending', 'warning'), APPROVED: S('Approved', 'success'), REJECTED: S('Rejected', 'danger'), REVERSED: S('Reversed', 'danger'),
  DRAFT: S('Draft', 'neutral'), SUBMITTED: S('Submitted', 'info'), ORDERED: S('Ordered', 'brand'), PARTIALLY_RECEIVED: S('Partially received', 'warning'), RECEIVED: S('Received', 'success'),
  UNPAID: S('Unpaid', 'danger'), PARTIAL: S('Partial', 'warning'), PAID: S('Paid', 'success'), ACCEPTED: S('Accepted', 'success'),
  DISPATCHED: S('Dispatched', 'info'), IN_TRANSIT: S('In transit', 'brand'), DELIVERED: S('Delivered', 'success'), RETURNED: S('Returned', 'danger'),
  RESIGNED: S('Resigned', 'neutral'), TERMINATED: S('Terminated', 'danger'), ON_LEAVE: S('On leave', 'warning'), DISABLED: S('Disabled', 'neutral'),
  PRESENT: S('Present', 'success'), ABSENT: S('Absent', 'danger'), HALF_DAY: S('Half day', 'warning'), LEAVE: S('Leave', 'info'), HOLIDAY: S('Holiday', 'neutral'), WEEKLY_OFF: S('Weekly off', 'neutral'),
  UP: S('Up', 'success'), DOWN: S('Down', 'danger'), DEGRADED: S('Degraded', 'warning'), UNKNOWN: S('Unknown', 'neutral'),
  SUCCESS: S('Success', 'success'), FAILED: S('Failed', 'danger'), RUNNING: S('Running', 'info'),
  IN_REPAIR: S('In repair', 'warning'), SPARE: S('Spare', 'neutral'), RETIRED: S('Retired', 'neutral'),
  PREVIEWED: S('Previewed', 'info'), COMMITTED: S('Committed', 'success'), ROLLED_BACK: S('Rolled back', 'neutral'),
  ACKNOWLEDGED: S('Acknowledged', 'info'), RESOLVED: S('Resolved', 'success'),
  ACCIDENT: S('Accident', 'danger'), INCIDENT: S('Incident', 'warning'), NEAR_MISS: S('Near miss', 'info'),
  HM: S('HM', 'brand'), MM: S('MM', 'violet'), HIGH: S('High', 'danger'), MEDIUM: S('Medium', 'warning'),
  VALID: S('Valid', 'success'), WARNING: S('Warning', 'warning'), ERROR: S('Error', 'danger'), DUPLICATE: S('Duplicate', 'violet'), SKIP: S('Skipped', 'neutral'), SKIPPED: S('Skipped', 'neutral'),
};

export const SEVERITY = {
  CRITICAL: { label: 'Critical', tone: 'danger', dot: 'bg-rose-600' },
  HIGH: { label: 'High', tone: 'danger', dot: 'bg-rose-500' },
  MEDIUM: { label: 'Medium', tone: 'warning', dot: 'bg-amber-500' },
  LOW: { label: 'Low', tone: 'info', dot: 'bg-sky-500' },
  INFO: { label: 'Info', tone: 'neutral', dot: 'bg-slate-400' },
};

export const statusMeta = (s) => STATUS[s] || { label: s ? String(s).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—', tone: 'neutral' };

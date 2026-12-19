export const itemLabel = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1).replace(/-/g, ' ') : '');
export const isDemo = (name = '') => /^demo\b/i.test(name);
export const num = (n) => new Intl.NumberFormat('en-IN').format(n ?? 0);
export const pct = (part, whole) => (whole > 0 ? Math.max(0, Math.min(100, Math.round((part / whole) * 100))) : 0);
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

export const FULFILLMENT_LABEL = {
  OPEN: 'Open',
  PARTIALLY_ALLOCATED: 'Partly covered',
  FULLY_ALLOCATED: 'Fully covered',
  FULFILLED: 'Delivered',
};

export const PICKUP_STATUS = {
  CLAIMED: { label: 'Claimed, ready to collect', cls: 'badge-ice' },
  PICKED_UP: { label: 'Collected, on the way', cls: 'badge-warn' },
  DELIVERED: { label: 'Delivered', cls: 'badge-good' },
  CANCELLED: { label: 'Cancelled', cls: 'badge-warn' },
  ISSUE_REPORTED: { label: 'Issue reported', cls: 'badge-bad' },
  RETURNED: { label: 'Returned to collection point', cls: 'badge-ice' },
  LOST: { label: 'Marked lost', cls: 'badge-bad' },
};
export const ACTIVE_PICKUP = ['CLAIMED', 'PICKED_UP'];
import { BUSINESS_HOURS_IST } from '@/types/config';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const istDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

/**
 * Format an INR amount using Indian numbering groups (e.g. 125000 -> "₹1,25,000").
 */
export function formatINR(amount: number): string {
  if (!Number.isFinite(amount)) {
    return '₹0';
  }
  return inrFormatter.format(Math.round(amount));
}

/**
 * Format an ISO-8601 timestamp or Date in Asia/Kolkata (IST), independent of device timezone.
 */
export function formatIST(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return 'Invalid Date';
  }
  return `${istDateTimeFormatter.format(date)} IST`;
}

/**
 * Format a simulated IST hour (0-23.99, e.g. 14 -> "2:00 PM IST", 22.5 -> "10:30 PM IST").
 */
export function formatSimulatedHourIST(hourIST: number): string {
  const normalized = ((hourIST % 24) + 24) % 24;
  const wholeHour = Math.floor(normalized);
  const minutes = Math.round((normalized - wholeHour) * 60) % 60;
  const period = wholeHour >= 12 ? 'PM' : 'AM';
  const hour12 = wholeHour % 12 === 0 ? 12 : wholeHour % 12;
  const minuteStr = String(minutes).padStart(2, '0');
  return `${hour12}:${minuteStr} ${period} IST`;
}

/**
 * Check whether an IST hour falls within allowed outreach business hours:
 * 9:00 AM (inclusive) to 8:00 PM (exclusive), i.e., 9 <= hour < 20.
 */
export function isWithinBusinessHoursIST(hourIST: number): boolean {
  if (!Number.isFinite(hourIST)) {
    return false;
  }
  const normalized = ((hourIST % 24) + 24) % 24;
  return normalized >= BUSINESS_HOURS_IST.startHour && normalized < BUSINESS_HOURS_IST.endHour;
}

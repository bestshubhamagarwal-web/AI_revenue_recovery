import { describe, expect, it } from 'vitest';
import {
  formatINR,
  formatIST,
  formatSimulatedHourIST,
  isWithinBusinessHoursIST,
} from '@/utils/formatters';

describe('Phase 1: formatters', () => {
  it('E1-14: formats INR amounts with Indian digit grouping', () => {
    expect(formatINR(125_000)).toBe('₹1,25,000');
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(499)).toBe('₹499');
    expect(formatINR(50_000)).toBe('₹50,000');
    expect(formatINR(123_456_789)).toBe('₹12,34,56,789');
  });

  it('E1-15: formats UTC ISO timestamps into Asia/Kolkata (IST) regardless of host TZ', () => {
    // 2026-12-21T08:30:00.000Z is exactly 02:00:00 pm IST (UTC+05:30)
    const formatted = formatIST('2026-12-21T08:30:00.000Z');
    expect(formatted).toContain('21');
    expect(formatted).toContain('Dec');
    expect(formatted).toContain('2026');
    expect(formatted.toLowerCase()).toContain('02:00:00 pm');
    expect(formatted).toContain('IST');
  });

  it('formats simulated IST hours cleanly', () => {
    expect(formatSimulatedHourIST(0)).toBe('12:00 AM IST');
    expect(formatSimulatedHourIST(9)).toBe('9:00 AM IST');
    expect(formatSimulatedHourIST(14)).toBe('2:00 PM IST');
    expect(formatSimulatedHourIST(22.5)).toBe('10:30 PM IST');
  });

  it('evaluates IST business hours (9:00 AM inclusive to 8:00 PM exclusive)', () => {
    expect(isWithinBusinessHoursIST(0)).toBe(false);
    expect(isWithinBusinessHoursIST(8)).toBe(false);
    expect(isWithinBusinessHoursIST(8.99)).toBe(false);
    expect(isWithinBusinessHoursIST(9)).toBe(true);
    expect(isWithinBusinessHoursIST(14)).toBe(true);
    expect(isWithinBusinessHoursIST(19.99)).toBe(true);
    expect(isWithinBusinessHoursIST(20)).toBe(false);
    expect(isWithinBusinessHoursIST(22.5)).toBe(false);
    expect(isWithinBusinessHoursIST(23)).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SEED_COUNT,
  generateSeedData,
  isValidTransaction,
} from '@/data/seedGenerator';
import {
  ALLOWED_METHODS_BY_FAILURE,
  AMOUNT_MAX_INR,
  AMOUNT_MIN_INR,
  CUSTOMER_TIERS,
  FAILURE_CODES,
  PAYMENT_METHODS,
  deriveWorkflowType,
} from '@/types/transaction';

describe('Phase 1: generateSeedData & transaction validation', () => {
  it('E1-02: returns 75 records by default', () => {
    const data = generateSeedData();
    expect(data).toHaveLength(DEFAULT_SEED_COUNT);
    expect(data).toHaveLength(75);
  });

  it('E1-03: clamps count to [50, 100] and logs a warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(generateSeedData(10)).toHaveLength(50);
      expect(generateSeedData(500)).toHaveLength(100);
      expect(warnSpy).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('E1-04: produces identical datasets for the same seed', () => {
    const run1 = generateSeedData(75, 12345);
    const run2 = generateSeedData(75, 12345);
    expect(run1).toEqual(run2);
  });

  it('E1-05: generates unique TXN_XXXXX IDs for every record', () => {
    const data = generateSeedData();
    const ids = data.map((tx) => tx.transaction_id);
    expect(new Set(ids).size).toBe(data.length);
    for (const id of ids) {
      expect(id).toMatch(/^TXN_\d{5}$/);
    }
  });

  it('E1-06 & E1-07: keeps all amounts as integers in [499, 125000] and includes boundary values', () => {
    const data = generateSeedData();
    for (const tx of data) {
      expect(Number.isInteger(tx.amount)).toBe(true);
      expect(tx.amount).toBeGreaterThanOrEqual(AMOUNT_MIN_INR);
      expect(tx.amount).toBeLessThanOrEqual(AMOUNT_MAX_INR);
    }
    const amounts = new Set(data.map((tx) => tx.amount));
    expect(amounts.has(499)).toBe(true);
    expect(amounts.has(49_999)).toBe(true);
    expect(amounts.has(50_000)).toBe(true);
    expect(amounts.has(125_000)).toBe(true);
  });

  it('E1-08: covers every failure_code, payment_method, and customer_tier', () => {
    const data = generateSeedData();
    for (const code of FAILURE_CODES) {
      expect(data.some((tx) => tx.failure_code === code)).toBe(true);
    }
    for (const method of PAYMENT_METHODS) {
      expect(data.some((tx) => tx.payment_method === method)).toBe(true);
    }
    for (const tier of CUSTOMER_TIERS) {
      expect(data.some((tx) => tx.customer_tier === tier)).toBe(true);
    }
  });

  it('E1-09: satisfies Architecture §5 distribution targets', () => {
    const data = generateSeedData();
    const n = data.length;
    const pct = (predicate: (tx: (typeof data)[number]) => boolean) =>
      (data.filter(predicate).length / n) * 100;

    // Tiers: ~55% SMB, ~30% Mid-Market, ~15% Enterprise (±10 pts)
    expect(pct((tx) => tx.customer_tier === 'SMB')).toBeGreaterThanOrEqual(45);
    expect(pct((tx) => tx.customer_tier === 'SMB')).toBeLessThanOrEqual(65);
    expect(pct((tx) => tx.customer_tier === 'Mid-Market')).toBeGreaterThanOrEqual(20);
    expect(pct((tx) => tx.customer_tier === 'Mid-Market')).toBeLessThanOrEqual(40);
    expect(pct((tx) => tx.customer_tier === 'Enterprise')).toBeGreaterThanOrEqual(5);
    expect(pct((tx) => tx.customer_tier === 'Enterprise')).toBeLessThanOrEqual(25);

    // High value (>= ₹50,000): 15-20% (±5 pts -> 10-25%)
    const highValuePct = pct((tx) => tx.amount >= 50_000);
    expect(highValuePct).toBeGreaterThanOrEqual(10);
    expect(highValuePct).toBeLessThanOrEqual(25);

    // Failure codes within ±8 pts of Architecture §5 targets
    const targets: Record<(typeof FAILURE_CODES)[number], number> = {
      BANK_DOWNTIME: 22,
      SOFT_DECLINE: 20,
      INSUFFICIENT_FUNDS: 26,
      MANDATE_EXPIRED: 18,
      CARD_EXPIRED: 14,
    };
    for (const [code, target] of Object.entries(targets)) {
      const actual = pct((tx) => tx.failure_code === code);
      expect(actual).toBeGreaterThanOrEqual(target - 8);
      expect(actual).toBeLessThanOrEqual(target + 8);
    }
  });

  it('E1-10: injects attempts_made = 3, opt_out = true, and a combined record', () => {
    const data = generateSeedData();
    expect(data.some((tx) => tx.attempts_made === 3 && !tx.opt_out)).toBe(true);
    expect(data.some((tx) => tx.opt_out && tx.attempts_made < 3)).toBe(true);
    expect(data.some((tx) => tx.opt_out && tx.attempts_made === 3)).toBe(true);
  });

  it('E1-11: uses only realistic payment_method / failure_code pairs', () => {
    const data = generateSeedData();
    for (const tx of data) {
      const allowed = ALLOWED_METHODS_BY_FAILURE[tx.failure_code];
      expect(allowed).toContain(tx.payment_method);
    }
  });

  it('E1-12: derives workflow_type accurately for every transaction', () => {
    const data = generateSeedData();
    for (const tx of data) {
      expect(tx.workflow_type).toBe(deriveWorkflowType(tx.failure_code));
      if (tx.failure_code === 'BANK_DOWNTIME' || tx.failure_code === 'SOFT_DECLINE') {
        expect(tx.workflow_type).toBe('PAYMENT_DEGRADATION');
      } else {
        expect(tx.workflow_type).toBe('FAILED_SUBSCRIPTION');
      }
    }
  });

  it('E1-13: validates good records and rejects malformed ones', () => {
    const [sample] = generateSeedData();
    expect(sample).toBeDefined();
    expect(isValidTransaction(sample)).toBe(true);

    if (!sample) return;

    expect(isValidTransaction(null)).toBe(false);
    expect(isValidTransaction({ ...sample, amount: 0 })).toBe(false);
    expect(isValidTransaction({ ...sample, amount: -500 })).toBe(false);
    expect(isValidTransaction({ ...sample, amount: 498 })).toBe(false);
    expect(isValidTransaction({ ...sample, amount: 125_001 })).toBe(false);
    expect(isValidTransaction({ ...sample, amount: Number.NaN })).toBe(false);
    expect(isValidTransaction({ ...sample, amount: 1000.5 })).toBe(false);
    expect(isValidTransaction({ ...sample, attempts_made: -1 })).toBe(false);
    expect(isValidTransaction({ ...sample, attempts_made: 1.5 })).toBe(false);
    expect(isValidTransaction({ ...sample, days_since_failure: -1 })).toBe(false);
    expect(isValidTransaction({ ...sample, customer_tier: 'VIP' })).toBe(false);
    expect(isValidTransaction({ ...sample, payment_method: 'Crypto' })).toBe(false);
    expect(isValidTransaction({ ...sample, failure_code: 'UNKNOWN' })).toBe(false);
    expect(isValidTransaction({ ...sample, status: 'PENDING' })).toBe(false);
    expect(isValidTransaction({ ...sample, last_updated: 'not-a-date' })).toBe(false);
  });

  it('E1-16: includes customer names with commas/quotes and non-ASCII Unicode characters', () => {
    const data = generateSeedData();
    expect(data.some((tx) => /[,"]/.test(tx.customer_name))).toBe(true);
    expect(data.some((tx) => /[^\x00-\x7F]/.test(tx.customer_name))).toBe(true);
  });
});

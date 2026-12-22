import {
  ALLOWED_METHODS_BY_FAILURE,
  AMOUNT_MAX_INR,
  AMOUNT_MIN_INR,
  CUSTOMER_TIERS,
  FAILURE_CODES,
  PAYMENT_METHODS,
  RECOVERY_STATUSES,
  WORKFLOW_TYPES,
  deriveWorkflowType,
  type CustomerTier,
  type FailureCode,
  type PaymentMethod,
  type Transaction,
} from '@/types/transaction';
import { createMulberry32, pickWeighted, randomInt, type Rng } from '@/utils/prng';

export const DEFAULT_SEED_COUNT = 75;
export const DEFAULT_SEED_VALUE = 20261221;
export const MIN_SEED_COUNT = 50;
export const MAX_SEED_COUNT = 100;

/** Fixed reference timestamp so deterministic runs produce identical ISO dates. */
const BASE_TIMESTAMP_MS = Date.UTC(2026, 11, 21, 8, 30, 0); // 2026-12-21T08:30:00.000Z (2:00 PM IST)

const TIER_WEIGHTS: readonly { value: CustomerTier; weight: number }[] = [
  { value: 'SMB', weight: 55 },
  { value: 'Mid-Market', weight: 30 },
  { value: 'Enterprise', weight: 15 },
];

const FAILURE_CODE_WEIGHTS: readonly { value: FailureCode; weight: number }[] = [
  { value: 'BANK_DOWNTIME', weight: 22 },
  { value: 'SOFT_DECLINE', weight: 20 },
  { value: 'INSUFFICIENT_FUNDS', weight: 26 },
  { value: 'MANDATE_EXPIRED', weight: 18 },
  { value: 'CARD_EXPIRED', weight: 14 },
];

const METHOD_WEIGHTS_BY_FAILURE: Readonly<
  Record<FailureCode, readonly { value: PaymentMethod; weight: number }[]>
> = {
  BANK_DOWNTIME: [
    { value: 'UPI', weight: 52 },
    { value: 'NetBanking', weight: 30 },
    { value: 'Card', weight: 18 },
  ],
  SOFT_DECLINE: [
    { value: 'Card', weight: 52 },
    { value: 'UPI', weight: 48 },
  ],
  INSUFFICIENT_FUNDS: [
    { value: 'UPI', weight: 42 },
    { value: 'Card', weight: 24 },
    { value: 'NetBanking', weight: 22 },
    { value: 'Auto-Mandate', weight: 12 },
  ],
  MANDATE_EXPIRED: [{ value: 'Auto-Mandate', weight: 100 }],
  CARD_EXPIRED: [
    { value: 'Card', weight: 65 },
    { value: 'Auto-Mandate', weight: 35 },
  ],
};

/** Realistic Indian SaaS, D2C, B2B and individual customer names (includes Unicode, quotes & commas). */
const CUSTOMER_NAMES: readonly string[] = [
  'Aarav Technologies Pvt Ltd',
  'Kaveri Logistics Pvt Ltd',
  'Deccan Foods & Spices',
  'Vayu Logistics India',
  'Shree Gaṇesh Traders, "Pune"',
  'Nisha Verma',
  'Indus Cloud Systems',
  'Narmada AgriTech LLP',
  'Malabar Roasters Co.',
  'Sahyadri Pharma Labs',
  'Trupti Textiles, Surat',
  'Rohan Deshmukh',
  'Banyan FinServe Pvt Ltd',
  'Pragati Precision Tools',
  'Meera Krishnan',
  'Zaveri Jewels & Bullion',
  'Kochi Marine Exports',
  'Vikramaditya Infra Corp',
  'Saffron Kitchens D2C',
  'Ananya Chatterjee',
  'Ganga Solar Energy Ltd',
  'Nilgiri Tea Estates',
  'Arjun Malhotra',
  'Vindhya MedTech Solutions',
  'Chola Retail Ventures',
  'Kavita Subramanian',
  'Surya Packaging Industries',
  'Jaipur Handicrafts Collective',
  'Devika Nair',
  'Godavari Cold Chain',
  'Tejas Robotics Pvt Ltd',
  'Siddharth Kulkarni',
  'Panchsheel Auto Components',
  'Lotus Diagnostics Centre',
  'Priya Sundaram',
  'Bharat Mobility Fleet',
  'Aakash EduTech Labs',
  'Raghavendra Rao & Sons',
  'Nandini Dairy Co-op',
  'Karanveer Singh',
  'Konkan Fresh Seafoods',
  'Shakti Steel Fabricators',
  'Divya Menon',
  'Mahanadi Logistics Hub',
  'Zenith PayTech India',
  'Arundhati Joshi',
  'Mysuru Silk Emporium',
  'Trident Cloud Analytics',
  'Harshvardhan Patel',
  'Cauvery Water Systems',
  'Udaipur Heritage Stays',
  'Sneha Banerjee',
  'Satpura BioFuels Ltd',
  'Apex Kirana Network',
  'Pranav Iyer',
  'Odisha Minerals Corp',
  'Neev Construction Tech',
  'Rituja Bhosale',
  'Coromandel Chemicals',
  'Hindustan Paper Works',
  'Manish Tiwari',
  'Saraswati Publications',
  'Vellore Health Systems',
  'Tanvi Agarwal',
  'Pegasus Freight India',
  'Gokul Sweets & Namkeen',
  'Nikhil Sharma',
  'Shivalik Hardware Co.',
  'Dakshin EV Charging',
  'Shreya Gokhale',
  'Kalinga Power Grid',
  'Amritsar Grain Merchants',
  'Vivek Nambiar',
  'Maratha Heritage Foods',
  'Varanasi Handloom Guild',
  'Poonam Deshpande',
  'Noida SaaS Works',
  'Ranchi Steel & Alloys',
  'Lakshmi Narayan Enterprises',
  'Madras Coffee House',
];

function generateTierAmount(rng: Rng, tier: CustomerTier): number {
  switch (tier) {
    case 'SMB': {
      // ₹499 – ₹12,000, rounded nicely
      const raw = randomInt(rng, AMOUNT_MIN_INR, 12_000);
      return raw < 1000 ? raw : Math.round(raw / 50) * 50;
    }
    case 'Mid-Market': {
      // ₹12,000 – ₹55,000 (most below ₹50,000, ~15% crossing ₹50,000)
      const crossesThreshold = rng() < 0.15;
      const raw = crossesThreshold
        ? randomInt(rng, 50_000, 55_000)
        : randomInt(rng, 12_000, 49_500);
      return Math.round(raw / 100) * 100;
    }
    case 'Enterprise': {
      // ₹45,000 – ₹1,25,000 (mostly >= ₹50,000)
      const raw = randomInt(rng, 45_000, AMOUNT_MAX_INR);
      return Math.min(AMOUNT_MAX_INR, Math.round(raw / 500) * 500);
    }
  }
}

/**
 * Validate whether an unknown value is a well-formed Transaction
 * conforming to ProblemStatement §A and edge-case.md §2.
 */
export function isValidTransaction(value: unknown): value is Transaction {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const tx = value as Record<string, unknown>;

  if (typeof tx.transaction_id !== 'string' || tx.transaction_id.trim().length === 0) {
    return false;
  }
  if (typeof tx.customer_id !== 'string' || tx.customer_id.trim().length === 0) {
    return false;
  }
  if (typeof tx.customer_name !== 'string' || tx.customer_name.trim().length === 0) {
    return false;
  }
  if (typeof tx.customer_tier !== 'string' || !(CUSTOMER_TIERS as readonly string[]).includes(tx.customer_tier)) {
    return false;
  }
  if (
    typeof tx.amount !== 'number' ||
    !Number.isInteger(tx.amount) ||
    tx.amount < AMOUNT_MIN_INR ||
    tx.amount > AMOUNT_MAX_INR
  ) {
    return false;
  }
  if (
    typeof tx.payment_method !== 'string' ||
    !(PAYMENT_METHODS as readonly string[]).includes(tx.payment_method)
  ) {
    return false;
  }
  if (
    typeof tx.failure_code !== 'string' ||
    !(FAILURE_CODES as readonly string[]).includes(tx.failure_code)
  ) {
    return false;
  }
  if (typeof tx.attempts_made !== 'number' || !Number.isInteger(tx.attempts_made) || tx.attempts_made < 0) {
    return false;
  }
  if (
    typeof tx.days_since_failure !== 'number' ||
    !Number.isInteger(tx.days_since_failure) ||
    tx.days_since_failure < 0
  ) {
    return false;
  }
  if (typeof tx.status !== 'string' || !(RECOVERY_STATUSES as readonly string[]).includes(tx.status)) {
    return false;
  }
  if (typeof tx.opt_out !== 'boolean') {
    return false;
  }
  if (typeof tx.last_updated !== 'string' || Number.isNaN(Date.parse(tx.last_updated))) {
    return false;
  }
  if (typeof tx.workflow_type !== 'string' || !(WORKFLOW_TYPES as readonly string[]).includes(tx.workflow_type)) {
    return false;
  }

  return true;
}

/**
 * Generate a deterministic dataset of failed Indian payment/subscription events.
 *
 * - Default count is 75; counts outside [50, 100] are clamped with a dev warning.
 * - Same (count, seed) always produces an identical dataset.
 * - Guarantees boundary amounts (₹499, ₹49,999, ₹50,000, ₹1,25,000),
 *   full enum coverage, realistic method/failure pairs, Unicode/comma customer names,
 *   and pre-seeded edge cases (opt_out, attempts_made = 3, and both combined).
 */
export function generateSeedData(
  count: number = DEFAULT_SEED_COUNT,
  seed: number = DEFAULT_SEED_VALUE,
): Transaction[] {
  let targetCount = Math.round(count);
  if (!Number.isFinite(targetCount)) {
    targetCount = DEFAULT_SEED_COUNT;
  }
  if (targetCount < MIN_SEED_COUNT || targetCount > MAX_SEED_COUNT) {
    const clamped = Math.max(MIN_SEED_COUNT, Math.min(MAX_SEED_COUNT, targetCount));
    console.warn(
      `[seedGenerator] Requested count ${count} is outside [${MIN_SEED_COUNT}, ${MAX_SEED_COUNT}]; clamping to ${clamped}.`,
    );
    targetCount = clamped;
  }

  const rng = createMulberry32(seed);
  const transactions: Transaction[] = [];

  // Pre-compute deterministic edge-case counts matching Architecture §5:
  // ~8% attempts_made = 3, ~7% opt_out = true, plus 1 record with BOTH (EC-DATA-13).
  const maxRetryCount = Math.max(2, Math.round(targetCount * 0.08));
  const optOutCount = Math.max(2, Math.round(targetCount * 0.07));

  for (let i = 0; i < targetCount; i++) {
    const tier = pickWeighted(rng, TIER_WEIGHTS);
    const failureCode = pickWeighted(rng, FAILURE_CODE_WEIGHTS);
    const paymentMethod = pickWeighted(rng, METHOD_WEIGHTS_BY_FAILURE[failureCode]);
    const amount = generateTierAmount(rng, tier);
    const daysSinceFailure = randomInt(rng, 0, 14);
    const attemptsMade = pickWeighted(rng, [
      { value: 0, weight: 58 },
      { value: 1, weight: 28 },
      { value: 2, weight: 14 },
    ]);

    const txNum = 10_000 + i * 7 + randomInt(rng, 0, 5);
    const custNum = 2_000 + ((i * 13 + randomInt(rng, 0, 9)) % 8_000);
    const nameIndex = i < CUSTOMER_NAMES.length ? i : randomInt(rng, 0, CUSTOMER_NAMES.length - 1);
    const customerName = CUSTOMER_NAMES[nameIndex] ?? `Merchant ${i + 1}`;

    const offsetMs = (daysSinceFailure * 24 * 60 + randomInt(rng, 5, 600)) * 60_000;
    const lastUpdated = new Date(BASE_TIMESTAMP_MS - offsetMs).toISOString();

    transactions.push({
      transaction_id: `TXN_${String(txNum).padStart(5, '0')}`,
      customer_id: `CUST_${String(custNum).padStart(4, '0')}`,
      customer_name: customerName,
      customer_tier: tier,
      amount,
      payment_method: paymentMethod,
      failure_code: failureCode,
      attempts_made: attemptsMade,
      days_since_failure: daysSinceFailure,
      status: 'AT_RISK',
      opt_out: false,
      last_updated: lastUpdated,
      workflow_type: deriveWorkflowType(failureCode),
    });
  }

  // 1. Guarantee boundary amounts (EC-DATA-04 & EC-DATA-06): ₹499, ₹49,999, ₹50,000, ₹1,25,000.
  const smbRecord = transactions.find((t) => t.customer_tier === 'SMB');
  if (smbRecord) {
    smbRecord.amount = AMOUNT_MIN_INR; // ₹499
  }
  const midMarketRecords = transactions.filter((t) => t.customer_tier === 'Mid-Market');
  if (midMarketRecords[0]) {
    midMarketRecords[0].amount = 49_999; // Just below ₹50k escalation threshold
  }
  if (midMarketRecords[1]) {
    midMarketRecords[1].amount = 50_000; // Exactly at ₹50k escalation threshold
  }
  const enterpriseRecord = transactions.find((t) => t.customer_tier === 'Enterprise');
  if (enterpriseRecord) {
    enterpriseRecord.amount = AMOUNT_MAX_INR; // ₹1,25,000
  }

  // 2. Guarantee full enum coverage (EC-DATA-18) while preserving realistic pairs (EC-DATA-10).
  for (const code of FAILURE_CODES) {
    if (!transactions.some((t) => t.failure_code === code)) {
      const target = transactions[transactions.length - 1];
      if (target) {
        target.failure_code = code;
        target.payment_method = ALLOWED_METHODS_BY_FAILURE[code][0] ?? 'UPI';
        target.workflow_type = deriveWorkflowType(code);
      }
    }
  }
  for (const method of PAYMENT_METHODS) {
    if (!transactions.some((t) => t.payment_method === method)) {
      const candidate = transactions.find((t) => t.failure_code === 'INSUFFICIENT_FUNDS');
      if (candidate) {
        candidate.payment_method = method;
      }
    }
  }
  for (const tier of CUSTOMER_TIERS) {
    if (!transactions.some((t) => t.customer_tier === tier)) {
      const target = transactions[0];
      if (target) {
        target.customer_tier = tier;
      }
    }
  }

  // 3. Inject pre-seeded hard-stop edge cases (Architecture §5, EC-DATA-13):
  // Pick slots from the tail so we don't clobber the boundary-amount showcase records.
  let cursor = transactions.length - 1;

  // Record with BOTH opt_out = true AND attempts_made = 3 (EC-DATA-13).
  const combinedEdgeTx = transactions[cursor];
  if (combinedEdgeTx) {
    combinedEdgeTx.opt_out = true;
    combinedEdgeTx.attempts_made = 3;
    cursor--;
  }

  // Remaining opt_out = true records (attempts_made < 3).
  for (let o = 1; o < optOutCount && cursor >= 0; o++, cursor--) {
    const tx = transactions[cursor];
    if (tx) {
      tx.opt_out = true;
      tx.attempts_made = Math.min(tx.attempts_made, 2);
    }
  }

  // Remaining attempts_made = 3 records (opt_out = false).
  for (let r = 1; r < maxRetryCount && cursor >= 0; r++, cursor--) {
    const tx = transactions[cursor];
    if (tx) {
      tx.opt_out = false;
      tx.attempts_made = 3;
    }
  }

  return transactions;
}

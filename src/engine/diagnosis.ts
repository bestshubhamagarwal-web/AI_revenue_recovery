import type { InterventionType, Transaction } from '@/types/transaction';

export interface DiagnosisResult {
  rootCause: string;
  intervention: InterventionType;
  allowsBlindRetry: boolean;
}

/**
 * Step 2: Root-cause diagnosis and intervention router (Architecture §6.2).
 *
 * Guarantees that MANDATE_EXPIRED and CARD_EXPIRED never map to SMART_RETRY
 * and that unknown/corrupt failure codes fall back safely to HUMAN_ESCALATION.
 */
export function diagnose(tx: Transaction): DiagnosisResult {
  switch (tx.failure_code) {
    case 'BANK_DOWNTIME':
      return {
        rootCause: 'Transient issuer or NPCI/bank gateway outage (BANK_DOWNTIME)',
        intervention: 'SMART_RETRY',
        allowsBlindRetry: false,
      };
    case 'SOFT_DECLINE':
      return {
        rootCause: 'Temporary processor or network soft decline (SOFT_DECLINE)',
        intervention: 'SMART_RETRY',
        allowsBlindRetry: false,
      };
    case 'INSUFFICIENT_FUNDS':
      return {
        rootCause: 'Account or wallet balance temporarily low (INSUFFICIENT_FUNDS)',
        intervention: 'NUDGE_AND_GRACE_RETRY',
        allowsBlindRetry: false,
      };
    case 'MANDATE_EXPIRED':
      return {
        rootCause: 'Auto-debit / e-Mandate expired or revoked (MANDATE_EXPIRED)',
        intervention: 'UPDATE_PAYMENT_METHOD_LINK',
        allowsBlindRetry: false,
      };
    case 'CARD_EXPIRED':
      return {
        rootCause: 'Saved debit/credit card expired (CARD_EXPIRED)',
        intervention: 'UPDATE_PAYMENT_METHOD_LINK',
        allowsBlindRetry: false,
      };
    default:
      return {
        rootCause: 'Unclassified failure — manual review',
        intervention: 'HUMAN_ESCALATION',
        allowsBlindRetry: false,
      };
  }
}

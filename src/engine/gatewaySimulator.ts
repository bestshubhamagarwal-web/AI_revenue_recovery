import type { GatewayHealth, GuardrailConfig } from '@/types/config';
import type { FailureCode, InterventionType, Transaction } from '@/types/transaction';
import type { Rng } from '@/utils/prng';

/**
 * Fit-based recovery probabilities per failure code (Architecture §6.2 Step 4).
 */
export const RECOVERY_PROBABILITIES: Readonly<Record<FailureCode, number>> = Object.freeze({
  BANK_DOWNTIME: 0.72,
  SOFT_DECLINE: 0.65,
  INSUFFICIENT_FUNDS: 0.52,
  CARD_EXPIRED: 0.58,
  MANDATE_EXPIRED: 0.5,
});

/** Return the simulated payment gateway health from guardrail config. */
export function checkGatewayHealth(config: GuardrailConfig): GatewayHealth {
  return config.gatewayHealth;
}

export interface OutcomeResolution {
  recovered: boolean;
  probability: number;
}

/**
 * Resolve whether an executed intervention succeeds using an injectable RNG.
 * Strictly uses `rng() < p` for recovery so `rng() === p` fails deterministically (EC-OUT-02).
 */
export function resolveOutcome(
  tx: Transaction,
  intervention: InterventionType,
  rng: Rng,
): OutcomeResolution {
  if (intervention === 'NONE' || intervention === 'HUMAN_ESCALATION') {
    return { recovered: false, probability: 0 };
  }

  const probability = RECOVERY_PROBABILITIES[tx.failure_code] ?? 0;
  const roll = rng();
  return {
    recovered: roll < probability,
    probability,
  };
}

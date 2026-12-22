import { describe, expect, it } from 'vitest';
import { selectKpis } from '@/store/selectors';
import type { AuditLogEntry } from '@/types/audit';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';
import {
  AUDIT_CSV_HEADERS,
  buildExportFilename,
  escapeCsvField,
  exportAuditCSV,
  exportAuditJSON,
} from '@/utils/exporters';

function makeEntry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    audit_id: 'AUD_9001',
    batch_run_id: 'BATCH_01',
    sequence: 1,
    entry_type: 'AGENT',
    transaction_id: 'TXN_10492',
    customer_name: 'Kaveri Logistics Pvt Ltd',
    amount: 18_500,
    detection_summary: 'Detected AT_RISK UPI failure (₹18,500) — BANK_DOWNTIME',
    root_cause_diagnosis: 'Transient issuer or NPCI/bank gateway outage (BANK_DOWNTIME)',
    intervention_chosen: 'SMART_RETRY',
    guardrail_checks: [
      { rule: 'OPT_OUT_COMPLIANCE', result: 'PASSED', detail: 'Not opted out' },
      { rule: 'MAX_RETRIES', result: 'PASSED', detail: '0/3' },
    ],
    previous_status: 'AT_RISK',
    new_status: 'RECOVERED',
    outcome: 'RECOVERED',
    amount_recovered: 18_500,
    attempts_before: 0,
    attempts_after: 1,
    simulated_hour_ist: 14,
    timestamp: '2026-12-21T08:30:00.000Z',
    ...overrides,
  };
}

/** Minimal RFC-4180 single-line CSV parser for round-trip verification. */
function parseCsvRow(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

describe('Phase 7: compliance audit exporters', () => {
  it('E7-08 & E7-11: exports UTF-8 BOM CSV matching Architecture §9 header and numeric amounts', () => {
    const csv = exportAuditCSV([makeEntry()]);
    expect(csv.startsWith('\uFEFF')).toBe(true);

    const lines = csv.slice(1).split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(AUDIT_CSV_HEADERS.join(','));

    const parsed = parseCsvRow(lines[1]!);
    expect(parsed[0]).toBe('AUD_9001');
    expect(parsed[5]).toBe('18500');
    expect(parsed[13]).toBe('18500');
  });

  it('E7-09: round-trips customer names with quotes, commas, and Unicode unchanged', () => {
    const trickyName = 'Shree Gaṇesh "Traders", Pune';
    const csv = exportAuditCSV([makeEntry({ customer_name: trickyName })]);
    const dataLine = csv.slice(1).split('\r\n')[1]!;
    const parsed = parseCsvRow(dataLine);
    expect(parsed[4]).toBe(trickyName);
  });

  it('E7-10: neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvField('=HYPERLINK("http://evil.com","click")')).toBe(
      `"'=HYPERLINK(""http://evil.com"",""click"")"`,
    );
    expect(escapeCsvField('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(escapeCsvField('-2+3')).toBe("'-2+3");
    expect(escapeCsvField('@cmd')).toBe("'@cmd");
  });

  it('E7-12: produces valid JSON whose summary matches KPI selectors and includes config snapshot', () => {
    const entries = [makeEntry()];
    const kpis = selectKpis({
      transactions: [
        {
          transaction_id: 'TXN_10492',
          customer_id: 'CUST_2041',
          customer_name: 'Kaveri Logistics Pvt Ltd',
          customer_tier: 'SMB',
          amount: 18_500,
          payment_method: 'UPI',
          failure_code: 'BANK_DOWNTIME',
          attempts_made: 1,
          days_since_failure: 1,
          status: 'RECOVERED',
          opt_out: false,
          last_updated: '2026-12-21T08:30:00.000Z',
          workflow_type: 'PAYMENT_DEGRADATION',
        },
      ],
      auditLogs: entries,
      initialAtRiskTotal: 37_000,
    });

    const json = exportAuditJSON(entries, kpis, DEFAULT_GUARDRAIL_CONFIG, '2026-12-21T16:40:00.000Z');
    const parsed = JSON.parse(json);

    expect(parsed.exported_at).toBe('2026-12-21T16:40:00.000Z');
    expect(parsed.summary.total_events_evaluated).toBe(1);
    expect(parsed.summary.total_revenue_recovered_inr).toBe(kpis.recoveredAmount);
    expect(parsed.summary.recovery_rate_percent).toBe(50);
    expect(parsed.guardrail_config_snapshot.maxRetries).toBe(3);
    expect(parsed.guardrail_config_snapshot.highValueThresholdINR).toBe(50_000);
    expect(parsed.audit_logs).toHaveLength(1);
  });

  it('E7-13: builds filesystem-safe filenames with no colons and includes txId when scoped', () => {
    const full = buildExportFilename('csv', undefined, '2026-12-21T16:40:00.000Z');
    const single = buildExportFilename('json', 'TXN_10492', '2026-12-21T16:40:00.000Z');

    expect(full).not.toContain(':');
    expect(single).not.toContain(':');
    expect(full).toBe('revenue_recovery_audit_2026-12-21T16-40-00Z.csv');
    expect(single).toBe('revenue_recovery_audit_TXN_10492_2026-12-21T16-40-00Z.json');
  });
});

/**
 * Pure mapping from LiteLLM figures to the native Usage provider contract:
 * today / last 7 days / last 30 days rows, with key budget windows shown as
 * their used percentage and reset time, and rolling spend as a formatted value.
 */
import type { QuotaProviderUsageData, QuotaProviderWindow } from '@openchamber/sdk';
import type { Budget, Budgets, Rolling } from './litellm.ts';

export type QuotaUsage = {
  rolling?: Rolling | undefined;
  /** Approximate rolling spend from OpenChamber's local usage history. */
  localRolling?: Rolling | undefined;
  budgets?: Budgets | undefined;
  notice?: string | undefined;
  /** The key's own cumulative spend from `/key/info`. */
  spend?: number | undefined;
  /** Show the cumulative Spend row alongside rolling rows. */
  includeSpend?: boolean | undefined;
};

const PERIODS = [
  { key: 'day', label: 'Today' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'Last 30 days' },
] as const;

const LABEL_MAX = 128;
const ERROR_MAX = 2000;

export function buildQuotaData(targetName: string, usage: QuotaUsage): QuotaProviderUsageData {
  const windows: Record<string, QuotaProviderWindow> = {};

  for (const period of PERIODS) {
    const budget = usage.budgets?.[period.key];
    if (budget) {
      windows[period.label] = budgetWindow(budget);
    } else if (usage.rolling) {
      windows[period.label] = { usedPercent: null, valueLabel: formatUsd(usage.rolling[period.key]) };
    }
  }

  if (usage.budgets?.total) windows.Total = budgetWindow(usage.budgets.total);

  // When the key cannot read rolling activity and has no budget windows, fall
  // back to OpenChamber's local usage history for the selected provider.
  let usedLocal = false;
  if (Object.keys(windows).length === 0 && usage.localRolling) {
    const local = usage.localRolling;
    windows['Today (local)'] = { usedPercent: null, valueLabel: formatUsd(local.day) };
    windows['Last 7 days (local)'] = { usedPercent: null, valueLabel: formatUsd(local.week) };
    windows['Last 30 days (local)'] = { usedPercent: null, valueLabel: formatUsd(local.month) };
    usedLocal = true;
  }

  // The key's own cumulative spend is the total; show it alone when there are
  // no rolling rows, or alongside a fallback rolling estimate.
  if (
    (usedLocal || usage.includeSpend === true || Object.keys(windows).length === 0) &&
    usage.spend !== undefined
  ) {
    windows.Spend = { usedPercent: null, valueLabel: formatUsd(usage.spend) };
  }

  return {
    ok: true,
    configured: true,
    planLabel: clamp(targetName, LABEL_MAX),
    usage: { windows },
  };
}

export function noTargetData(message: string): QuotaProviderUsageData {
  return {
    ok: false,
    configured: true,
    error: clamp(message, ERROR_MAX),
    usage: null,
  };
}

/** USD with two decimals, four under a cent, and a plain `$0.00` for zero. */
export function formatUsd(value: number): string {
  if (value === 0) return '$0.00';
  const decimals = Math.abs(value) < 0.01 ? 4 : 2;
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/** Whole-number percentage, clamped to 0..100. */
export function usedPercent(budget: Budget): number {
  if (budget.cap <= 0) return budget.spend > 0 ? 100 : 0;
  return Math.round(Math.min(100, Math.max(0, (budget.spend / budget.cap) * 100)));
}

function budgetWindow(budget: Budget): QuotaProviderWindow {
  const spent = Number.isFinite(budget.spend) && budget.spend > 0 ? budget.spend : 0;
  const limit = Number.isFinite(budget.cap) && budget.cap > 0 ? budget.cap : null;
  return {
    usedPercent: usedPercent(budget),
    ...(budget.resetAt !== undefined ? { resetAt: budget.resetAt } : {}),
    value: { kind: 'spend', spent, limit },
  };
}

function clamp(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

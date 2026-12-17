/**
 * The LiteLLM calls and their normalisation: the key's own window from
 * `GET /key/info`, and the user's daily buckets from `GET /user/daily/activity`
 * for rolling day/week/month spend. Raw LiteLLM JSON never leaves this module.
 *
 * Both calls read the same `Target` — the proxy the section is pointed at — and
 * `readDailyActivity` also needs the windows the caller has already placed on
 * the local calendar (`service/dates.ts`).
 */
import { createHash } from 'node:crypto';
import type { DailyBucket } from './dates.ts';

export type KeyInfoFailure = 'unauthorized' | 'unsupported_proxy' | 'provider_unreachable' | 'upstream_error';

/** Today, the last 7 days and the last 30 days, each a local calendar day. */
export type Rolling = { day: number; week: number; month: number };

/** A key's own budget window, mapped onto one of the native Usage rows. */
export type BudgetPeriod = 'day' | 'week' | 'month' | 'total';

/** A cap and the spend against it in the window's current cycle. */
export type Budget = { cap: number; spend: number; resetAt?: number };

/** Only the periods the key actually has a window for. */
export type Budgets = Partial<Record<BudgetPeriod, Budget>>;

/** A LiteLLM proxy and the virtual key to read it with. */
export type Target = { host: string; key: string };

export type KeyInfo =
  | { ok: true; spend: number; userId?: string | undefined; budgets?: Budgets | undefined }
  | { ok: false; code: KeyInfoFailure };

/**
 * The probe's deadline. A discovery read probes every candidate in parallel, so
 * one dead endpoint must not stall the whole list.
 */
export const PROBE_TIMEOUT_MS = 2000;

export async function readKeyInfo(
  fetchImpl: typeof fetch,
  target: Target,
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<KeyInfo> {
  let response: Response;
  try {
    response = await fetchImpl(`${target.host}/key/info`, {
      headers: { authorization: `Bearer ${target.key}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, code: 'provider_unreachable' };
  }

  if (response.status === 401 || response.status === 403) return { ok: false, code: 'unauthorized' };
  if (response.status === 404) return { ok: false, code: 'unsupported_proxy' };
  if (!response.ok) return { ok: false, code: 'upstream_error' };

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, code: 'unsupported_proxy' };
  }

  const info = (body as { info?: Record<string, unknown> } | null)?.info;
  const spend = numberAt(info, 'spend');
  if (!info || spend === undefined) return { ok: false, code: 'unsupported_proxy' };

  const userId = typeof info.user_id === 'string' ? info.user_id : undefined;
  const budgets = readBudgets(info, spend);
  return {
    ok: true,
    spend,
    ...(userId !== undefined ? { userId } : {}),
    ...(budgets !== undefined ? { budgets } : {}),
  };
}

/**
 * The key's own windows, mapped onto the section's three periods.
 *
 * `max_budget` + `budget_duration` is the legacy single window; `budget_limits`
 * is the multi-window list, each paired with `budget_limits_usage`. A
 * `max_budget` with no duration is a lifetime cap, shown as `total`. Other
 * durations (5h, 12h, …) are ignored. When both forms cover one period, the
 * tighter one wins.
 */
function readBudgets(info: Record<string, unknown>, spend: number): Budgets | undefined {
  const budgets: Budgets = {};
  const legacyCap = numberAt(info, 'max_budget');
  if (legacyCap !== undefined) {
    const duration = typeof info.budget_duration === 'string' ? info.budget_duration.trim() : '';
    const period = duration.length > 0 ? periodFor(duration) : 'total';
    if (period) keepTighter(budgets, period, budgetWindow(info, 'budget_reset_at', { cap: legacyCap, spend }));
  }

  const limits = info.budget_limits;
  const usage = info.budget_limits_usage;
  if (Array.isArray(limits) && usage !== null && typeof usage === 'object') {
    const byDuration = usage as Record<string, unknown>;
    for (const entry of limits) {
      if (entry === null || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const rawDuration = typeof record.budget_duration === 'string' ? record.budget_duration.trim() : '';
      const cap = numberAt(record, 'max_budget');
      if (rawDuration.length === 0 || cap === undefined) continue;
      const period = periodFor(rawDuration);
      if (!period) continue;
      const usageEntry = byDuration[rawDuration] ?? byDuration[rawDuration.toLowerCase()];
      const windowSpend = numberAt(usageEntry, 'current_spend');
      if (windowSpend === undefined) continue;
      keepTighter(budgets, period, budgetWindow(record, 'reset_at', { cap, spend: windowSpend }));
    }
  }

  return Object.keys(budgets).length > 0 ? budgets : undefined;
}

/** Attach the window's reset time, when the proxy reports a readable one. */
function budgetWindow(
  source: Record<string, unknown>,
  key: string,
  window: { cap: number; spend: number },
): Budget {
  const resetAt = timestampAt(source, key);
  return resetAt === undefined ? window : { ...window, resetAt };
}

/** Parse LiteLLM reset timestamps to epoch milliseconds. */
function timestampAt(source: Record<string, unknown>, key: string): number | undefined {
  const raw = source[key];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return undefined;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms >= 0 && Number.isSafeInteger(ms) ? ms : undefined;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = Math.round(raw > 1e12 ? raw : raw * 1000);
    return Number.isSafeInteger(ms) && ms >= 0 ? ms : undefined;
  }
  return undefined;
}

function periodFor(duration: string): BudgetPeriod | null {
  switch (duration.toLowerCase()) {
    case '24h':
    case '1d':
    case '1day':
      return 'day';
    case '7d':
    case '1w':
    case '1week':
      return 'week';
    case '30d':
    case '1mo':
    case '1month':
      return 'month';
    default:
      return null;
  }
}

/** Keep the window whose spend is the largest share of its cap. */
function keepTighter(budgets: Budgets, period: BudgetPeriod, candidate: Budget): void {
  const current = budgets[period];
  if (!current || ratio(candidate) > ratio(current)) budgets[period] = candidate;
}

function ratio(window: { cap: number; spend: number }): number {
  if (window.cap <= 0) return window.spend > 0 ? Number.POSITIVE_INFINITY : 0;
  return window.spend / window.cap;
}

/**
 * Daily spend aggregated by `/spend/logs` for keys that cannot call
 * `/user/daily/activity` (for example service-account keys). Returns `null`
 * when the route is unavailable or the response is unreadable.
 */
export async function readSpendLogs(
  fetchImpl: typeof fetch,
  target: Target,
  startDate: string,
  endDate: string,
): Promise<DailyBucket[] | null> {
  const apiKey = createHash('sha256').update(target.key).digest('hex');
  const query = new URLSearchParams({
    api_key: apiKey,
    start_date: startDate,
    end_date: endDate,
  });

  let response: Response;
  try {
    response = await fetchImpl(`${target.host}/spend/logs?${query.toString()}`, {
      headers: { authorization: `Bearer ${target.key}` },
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!Array.isArray(body)) return null;

  const buckets: DailyBucket[] = [];
  for (const entry of body) {
    if (entry === null || typeof entry !== 'object') continue;
    const start = (entry as { startTime?: unknown }).startTime;
    const spend = (entry as { spend?: unknown }).spend;
    if (typeof start !== 'string' || typeof spend !== 'number' || !Number.isFinite(spend)) continue;
    const date = start.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) buckets.push({ date, spend });
  }
  return buckets;
}

/** Returns the daily buckets, or `null` when the activity call can't be used. */
export async function readDailyActivity(
  fetchImpl: typeof fetch,
  target: Target,
  startDate: string,
  endDate: string,
  timezoneOffsetMinutes: number,
): Promise<DailyBucket[] | null> {
  const apiKey = createHash('sha256').update(target.key).digest('hex');
  const buckets: DailyBucket[] = [];

  // The endpoint pages at roughly 15 days and can split one day across pages.
  // Keep every bucket; `bucketRolling` sums them by date. 30 days needs two
  // pages; the cap is a guard against a proxy that never clears `has_more`.
  for (let page = 1; page <= 4; page += 1) {
    const query = new URLSearchParams({
      api_key: apiKey,
      start_date: startDate,
      end_date: endDate,
      include_current_utc_day: 'true',
      timezone: String(timezoneOffsetMinutes),
      page: String(page),
    });

    let response: Response;
    try {
      response = await fetchImpl(`${target.host}/user/daily/activity?${query.toString()}`, {
        headers: { authorization: `Bearer ${target.key}` },
      });
    } catch {
      return null;
    }
    if (!response.ok) return null;

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return null;
    }

    const pageBody = body as { results?: unknown; metadata?: { has_more?: unknown } } | null;
    const results = pageBody?.results;
    if (!Array.isArray(results)) return null;

    for (const result of results) {
      const date = (result as { date?: unknown }).date;
      const spend = (result as { metrics?: { spend?: unknown } }).metrics?.spend;
      if (typeof date === 'string' && typeof spend === 'number') {
        buckets.push({ date, spend });
      }
    }

    if (pageBody?.metadata?.has_more !== true) break;
  }

  return buckets;
}

function numberAt(value: unknown, key: string): number | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const candidate = (value as Record<string, unknown>)[key];
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : undefined;
}

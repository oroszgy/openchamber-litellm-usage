/**
 * The service's routes, behind a `createService(deps)` seam so tests can drive
 * real HTTP against a fake LiteLLM with an injected filesystem, credential
 * reader, selection store, clock and clock-zone.
 *
 * Routes:
 * - `GET /health` — liveness;
 * - `POST /quota` — the host's native Usage provider role (`usage.read`);
 * - `GET /providers` — the picker page's list of candidates and selection;
 * - `POST /selection` — persist the selected proxy for the picker page.
 *
 * `service/main.ts` is the thin bootstrap that binds loopback.
 */
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import {
  readQuotaProviderRequest,
  type QuotaProviderResult,
  type QuotaProviderUsageData,
} from '@openchamber/sdk';
import { ConfigReadError, defaultProviderId, type ConfigEnv } from './config.ts';
import { createDiscovery, type Discovery, type Target, type Unavailable } from './discovery.ts';
import { bucketRolling, localDate, offsetMinutes, shiftDate } from './dates.ts';
import { readDailyActivity, readSpendLogs, type Budgets, type Rolling } from './litellm.ts';
import { readLocalRolling } from './local-usage.ts';
import { buildQuotaData, noTargetData, type QuotaUsage } from './quota.ts';
import type { SelectionStore } from './selection.ts';
import { describeExclusion } from '../shared/exclusions.ts';
import type {
  PickerProvidersResponse,
  PickerSelectionResponse,
} from '../shared/picker.ts';

export type ServiceDeps = {
  token: string;
  fetch: typeof fetch;
  readText: (path: string) => Promise<string | null>;
  readCredentialKey?: ((providerId: string) => Promise<string | null>) | undefined;
  selection: SelectionStore;
  now: () => Date;
  env: ConfigEnv & { timeZone?: string | undefined };
  log?: ((message: string) => void) | undefined;
};

type Answer = { status: number; body: unknown };
type Discover = (directory: string | null) => Promise<Discovery>;
type LogExcluded = (unavailable: Unavailable[]) => void;

const ROLLING_UNAVAILABLE = 'Rolling spend is unavailable for this key.';
const BODY_LIMIT = 64_000;

const error = (status: number, code: string, message: string): Answer => ({
  status,
  body: { error: { code, message } },
});

const quotaResult = (data: QuotaProviderUsageData): Answer => ({
  status: 200,
  body: { ok: true, data } satisfies QuotaProviderResult,
});

const quotaFailure = (message: string): Answer => ({
  status: 200,
  body: { ok: false, error: { message } } satisfies QuotaProviderResult,
});

export function createService(deps: ServiceDeps): RequestListener {
  const discover = createDiscovery({
    readText: deps.readText,
    readCredentialKey: deps.readCredentialKey,
    env: deps.env,
    fetch: deps.fetch,
    now: () => deps.now().getTime(),
  });
  let lastLoggedExclusions = '';
  const logExcluded: LogExcluded = (unavailable) => {
    if (!deps.log || unavailable.length === 0) return;
    const summary = unavailable.map((entry) => `${entry.id}: ${entry.code}`).join(', ');
    if (summary === lastLoggedExclusions) return;
    lastLoggedExclusions = summary;
    deps.log(`[litellm-usage] excluded LiteLLM candidates: ${summary}`);
  };

  return (request, response) => {
    void handle(deps, discover, logExcluded, request)
      .then((answer) => send(response, answer))
      .catch((cause: unknown) => {
        // Log locally; never hand the guest an internal message.
        deps.log?.(
          `[litellm-usage] unhandled service error: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (path === '/quota') {
          send(response, quotaFailure('The service could not complete the request.'));
          return;
        }
        send(response, error(502, 'upstream_error', 'The service could not complete the request.'));
      });
  };
}

async function handle(
  deps: ServiceDeps,
  discover: Discover,
  logExcluded: LogExcluded,
  request: IncomingMessage,
): Promise<Answer> {
  if (request.headers.authorization !== `Bearer ${deps.token}`) {
    return error(401, 'unauthorized', 'Missing or invalid bearer token.');
  }

  const url = new URL(request.url ?? '/', 'http://localhost');

  try {
    if (request.method === 'GET') {
      if (url.pathname === '/health') return { status: 200, body: { ok: true } };
      if (url.pathname === '/providers') return await listPickerProviders(deps, discover, logExcluded);
      return error(404, 'not_found', 'Not found.');
    }

    if (request.method === 'POST') {
      if (url.pathname === '/quota') return await quota(deps, discover, logExcluded, request);
      if (url.pathname === '/selection') return await selectProvider(deps, discover, logExcluded, request);
      return error(404, 'not_found', 'Not found.');
    }

    return error(404, 'not_found', 'Not found.');
  } catch (cause) {
    if (cause instanceof ConfigReadError) {
      if (url.pathname === '/quota') {
        return quotaFailure('The OpenCode configuration could not be read.');
      }
      return error(500, 'config_read_error', 'The OpenCode configuration could not be read.');
    }
    throw cause;
  }
}

async function listPickerProviders(
  deps: ServiceDeps,
  discover: Discover,
  logExcluded: LogExcluded,
): Promise<Answer> {
  // Quota fetches carry no directory, so the picker and quota agree on the
  // same user-level config layers.
  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  const selected = await effectiveSelection(deps.selection, discovery.confirmed);
  const body: PickerProvidersResponse = {
    selected: selected?.id ?? null,
    providers: [
      ...discovery.confirmed.map((target) => ({
        id: target.id,
        name: target.name,
        state: 'available' as const,
      })),
      ...discovery.unavailable.map((entry) => ({
        id: entry.id,
        name: entry.name,
        state: 'unavailable' as const,
        code: entry.code,
      })),
    ],
  };
  return { status: 200, body };
}

async function selectProvider(
  deps: ServiceDeps,
  discover: Discover,
  logExcluded: LogExcluded,
  request: IncomingMessage,
): Promise<Answer> {
  const raw = await readBody(request);
  if (raw === null) return error(400, 'bad_request', 'Invalid selection.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return error(400, 'bad_request', 'Invalid selection.');
  }
  const provider =
    parsed !== null && typeof parsed === 'object' && typeof (parsed as { provider?: unknown }).provider === 'string'
      ? (parsed as { provider: string }).provider
      : null;
  if (!provider) return error(400, 'bad_request', 'Invalid selection.');

  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  if (!discovery.confirmed.some((target) => target.id === provider)) {
    return error(400, 'unknown_provider', 'That LiteLLM proxy is not available.');
  }
  try {
    await deps.selection.write(provider);
  } catch {
    return error(500, 'selection_write_failed', 'The selection could not be saved.');
  }
  const body: PickerSelectionResponse = { selected: provider };
  return { status: 200, body };
}

async function quota(
  deps: ServiceDeps,
  discover: Discover,
  logExcluded: LogExcluded,
  request: IncomingMessage,
): Promise<Answer> {
  const raw = await readBody(request);
  if (raw === null) return error(400, 'bad_request', 'Invalid quota request.');
  const payload = readQuotaProviderRequest(raw);
  if (!payload) return error(400, 'bad_request', 'Invalid quota request.');
  if (payload.method !== 'usage.read') {
    return error(400, 'bad_request', 'Unsupported quota method.');
  }

  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  const target = await effectiveSelection(deps.selection, discovery.confirmed);
  if (!target) {
    return quotaResult(noTargetData(noTargetMessage(discovery.unavailable)));
  }

  const usage = await readUsage(deps, target);
  return quotaResult(buildQuotaData(target.name, usage));
}

/** The target is confirmed; read its rolling spend and key windows. */
async function readUsage(deps: ServiceDeps, target: Target): Promise<QuotaUsage> {
  const now = deps.now();
  const timeZone = deps.env.timeZone ?? 'UTC';
  const today = localDate(now, timeZone);

  const usage: QuotaUsage = { spend: target.info.spend };
  if (target.info.budgets) usage.budgets = target.info.budgets;

  let rolling: Rolling | null = null;
  if (target.info.userId) {
    const buckets = await readDailyActivity(
      deps.fetch,
      target,
      shiftDate(today, -29),
      today,
      offsetMinutes(now, timeZone),
    );
    if (buckets) rolling = bucketRolling(buckets, today);
  }

  if (rolling) {
    usage.rolling = rolling;
    return usage;
  }

  // `/spend/logs` gives LiteLLM's own daily spend when the key may not call
  // `/user/daily/activity` (e.g. service-account keys). Ask through tomorrow so
  // the proxy's midnight-upper-bound filter includes today's logs.
  const spendLogs = await readSpendLogs(deps.fetch, target, shiftDate(today, -29), shiftDate(today, 1));
  if (spendLogs) {
    usage.rolling = bucketRolling(spendLogs, today);
    usage.includeSpend = true;
    return usage;
  }

  usage.notice = ROLLING_UNAVAILABLE;
  const local = await readLocalUsage(deps, target, today);
  if (local) usage.localRolling = local;
  return usage;
}

async function readLocalUsage(deps: ServiceDeps, target: Target, today: string): Promise<Rolling | null> {
  const configHome = deps.env.xdgConfigHome ?? `${deps.env.home}/.config`;
  const text = await deps.readText(`${configHome}/openchamber/usage-history.json`).catch(() => null);
  return readLocalRolling(text, target.id, today);
}

async function effectiveSelection(
  selection: SelectionStore,
  confirmed: Target[],
): Promise<Target | null> {
  if (confirmed.length === 0) return null;
  const stored = await selection.read().catch(() => null);
  if (stored) {
    const found = confirmed.find((target) => target.id === stored);
    if (found) return found;
  }
  const byDefault = defaultProviderId(confirmed.map((target) => target.id));
  return confirmed.find((target) => target.id === byDefault) ?? confirmed[0] ?? null;
}

function noTargetMessage(unavailable: Unavailable[]): string {
  if (unavailable.length === 0) {
    return 'No LiteLLM provider found. Add a LiteLLM provider to OpenCode’s config.';
  }
  const details = unavailable
    .map((entry) => `${entry.name}: ${describeExclusion(entry.code)}`)
    .join('; ');
  return `No usable LiteLLM proxy found. ${details}.`;
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > BODY_LIMIT) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(response: ServerResponse, answer: Answer): void {
  response.writeHead(answer.status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(answer.body));
}

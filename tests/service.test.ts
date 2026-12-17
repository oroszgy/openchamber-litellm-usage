import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createService, type ServiceDeps, type ServiceHost } from '../service/app';
import { createMemorySelection, type SelectionStore } from '../service/selection';

const TOKEN = 'test-token';
const auth = () => ({ authorization: `Bearer ${TOKEN}` });
const CONFIG = '/home/test/.config/opencode/opencode.json';
const AUTH = '/home/test/.local/share/opencode/auth.json';

const cleaners: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleaners.length > 0) await cleaners.pop()!();
});

async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

type Fake = {
  url: string;
  calls: string[];
  auth: Array<string | undefined>;
  setInfo: (info: Record<string, unknown>) => void;
  setActivity: (activity: Record<string, unknown>) => void;
  setActivityStatus: (status: number) => void;
  setActivityPage: (page: (page: number) => Record<string, unknown>) => void;
  setSpendLogs: (logs: unknown, status?: number) => void;
};

async function fakeLitellm(seed?: {
  info?: Record<string, unknown>;
  activity?: Record<string, unknown>;
  activityStatus?: number;
  spendLogs?: unknown;
  spendLogsStatus?: number;
}): Promise<Fake> {
  const calls: string[] = [];
  const auth: Array<string | undefined> = [];
  let info = seed?.info ?? { spend: 1536.61, user_id: 'u1' };
  let activity = seed?.activity ?? { results: [] };
  let activityStatus = seed?.activityStatus ?? 200;
  let activityPage: ((page: number) => Record<string, unknown>) | null = null;
  let spendLogs: unknown = seed?.spendLogs ?? null;
  let spendLogsStatus = seed?.spendLogsStatus ?? 200;

  const server = createServer((req, res) => {
    calls.push(req.url ?? '');
    auth.push(req.headers.authorization);
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (body: unknown, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.endsWith('/key/info')) return send({ key: 'sk-test', info });
    if (url.pathname === '/user/daily/activity') {
      if (activityPage) return send(activityPage(Number(url.searchParams.get('page') ?? '1')), activityStatus);
      return send(activity, activityStatus);
    }
    if (url.pathname === '/spend/logs') {
      if (spendLogs === null) return send({ detail: 'not found' }, 404);
      return send(spendLogs, spendLogsStatus);
    }
    return send({ error: 'not found' }, 404);
  });
  const url = await listen(server);
  cleaners.push(() => new Promise((resolve) => server.close(() => resolve())));
  return {
    url,
    calls,
    auth,
    setInfo: (next) => {
      info = next;
    },
    setActivity: (next) => {
      activity = next;
    },
    setActivityStatus: (next) => {
      activityStatus = next;
    },
    setActivityPage: (next) => {
      activityPage = next;
    },
    setSpendLogs: (next, status = 200) => {
      spendLogs = next;
      spendLogsStatus = status;
    },
  };
}

type Harness = {
  url: string;
  reads: string[];
  fake: Fake;
  selection: SelectionStore;
  logs: string[];
};

async function service(
  fake: Fake,
  files: Record<string, string>,
  options: {
    env?: Partial<ServiceDeps['env']>;
    selection?: SelectionStore;
    readCredentialKey?: (providerId: string) => Promise<string | null>;
    host?: ServiceHost;
  } = {},
): Promise<Harness> {
  const reads: string[] = [];
  const logs: string[] = [];
  const selection = options.selection ?? createMemorySelection();
  const deps: ServiceDeps = {
    token: TOKEN,
    fetch,
    now: () => new Date('2026-10-09T12:00:00.000Z'),
    env: {
      home: '/home/test',
      xdgConfigHome: '/home/test/.config',
      xdgDataHome: '/home/test/.local/share',
      vars: {},
      timeZone: 'UTC',
      ...options.env,
    },
    readCredentialKey: options.readCredentialKey,
    selection,
    host: options.host,
    log: (message) => {
      logs.push(message);
    },
    readText: async (path) => {
      reads.push(path);
      return files[path] ?? null;
    },
  };
  const server = createServer(createService(deps));
  const url = await listen(server);
  cleaners.push(() => new Promise((resolve) => server.close(() => resolve())));
  return { url, reads, fake, selection, logs };
}

type HostRecord = {
  host: ServiceHost;
  emitted: Array<{ topic: string; data?: unknown }>;
  notes: Array<string | null>;
};

function fakeHost(options: { fail?: boolean } = {}): HostRecord {
  const emitted: Array<{ topic: string; data?: unknown }> = [];
  const notes: Array<string | null> = [];
  const fail = options.fail === true;
  const host: ServiceHost = {
    emit: async (topic, data) => {
      emitted.push({ topic, ...(data === undefined ? {} : { data }) });
      if (fail) throw new Error('host emit failed');
      return { delivered: true };
    },
    needsConfiguration: async (message) => {
      notes.push(message);
      if (fail) throw new Error('host note failed');
      return { saved: true };
    },
  };
  return { host, emitted, notes };
}

function config(entries: Record<string, unknown>, disabled?: string[]): string {
  return JSON.stringify({
    providers: entries,
    ...(disabled === undefined ? {} : { disabled_providers: disabled }),
  });
}

function v1Config(baseURL: string, id = 'litellm', name = 'LiteLLM'): string {
  return JSON.stringify({
    provider: { [id]: { name, options: { baseURL: `${baseURL}/v1`, apiKey: 'sk-test' } } },
  });
}

function v2Config(entries: Record<string, { name: string; baseURL: string; apiKey?: string }>, disabled?: string[]): string {
  const providers: Record<string, unknown> = {};
  for (const [id, entry] of Object.entries(entries)) {
    providers[id] = {
      name: entry.name,
      settings: { baseURL: entry.baseURL, ...(entry.apiKey ? { apiKey: entry.apiKey } : {}) },
    };
  }
  return config(providers, disabled);
}

function quotaBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    v: 1,
    requestId: 'req-1',
    method: 'usage.read',
    provider: 'ext-litellm-usage',
    input: { credentials: {} },
    ...overrides,
  });
}

async function postQuota(url: string, body = quotaBody(), headers: Record<string, string> = auth()) {
  return fetch(`${url}/quota`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body,
  });
}

type QuotaData = {
  ok: boolean;
  configured: boolean;
  error?: string;
  planLabel?: string | null;
  usage: null | {
    windows: Record<
      string,
      {
        usedPercent: number | null;
        valueLabel?: string | null;
        resetAt?: number | null;
        value?: { kind: 'spend'; spent: number; limit: number | null };
      }
    >;
  };
};

test('health is pure liveness and requires the bearer', async () => {
  const fake = await fakeLitellm();
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const unauth = await fetch(`${h.url}/health`);
  expect(unauth.status).toBe(401);

  const ok = await fetch(`${h.url}/health`, { headers: auth() });
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ ok: true });

  expect(fake.calls).toHaveLength(0);
  expect(h.reads).toHaveLength(0);
});

test('quota returns rolling rows as native Usage windows with a planLabel', async () => {
  const fake = await fakeLitellm({
    info: { spend: 1536.61, user_id: 'u1' },
    activity: {
      results: [
        { date: '2026-10-09', metrics: { spend: 1.2 } },
        { date: '2026-10-08', metrics: { spend: 1.0 } },
        { date: '2026-10-05', metrics: { spend: 0.5 } },
        { date: '2026-09-20', metrics: { spend: 3.0 } },
        { date: '2026-08-01', metrics: { spend: 9.0 } },
      ],
    },
  });
  const h = await service(fake, {
    [CONFIG]: v1Config(fake.url, 'litellm', 'LiteLLM DEV'),
  });

  const res = await postQuota(h.url);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: true; data: QuotaData };
  expect(body.ok).toBe(true);
  expect(body.data).toEqual({
    ok: true,
    configured: true,
    planLabel: 'LiteLLM DEV',
    usage: {
      windows: {
        Today: { usedPercent: null, valueLabel: '$1.20' },
        'Last 7 days': { usedPercent: null, valueLabel: '$2.70' },
        'Last 30 days': { usedPercent: null, valueLabel: '$5.70' },
      },
    },
  });
  expect(JSON.stringify(body)).not.toContain('sk-test');
  expect(JSON.stringify(body)).not.toContain(fake.url);

  const hash = createHash('sha256').update('sk-test').digest('hex');
  const activity = fake.calls.find((call) => call.startsWith('/user/daily/activity'))!;
  expect(activity).toContain(`api_key=${hash}`);
  expect(activity).toContain('end_date=2026-10-09');
  expect(fake.calls.filter((call) => call === '/key/info')).toHaveLength(1);
});

test('quota budget windows render used percent, reset time and structured spend values', async () => {
  const fake = await fakeLitellm({
    info: {
      spend: 0,
      user_id: 'u1',
      max_budget: 10,
      budget_duration: '24h',
      budget_reset_at: '2026-10-10T00:00:00+00:00',
      budget_limits: [
        { budget_duration: '7d', max_budget: 100, reset_at: '2026-10-12T00:00:00+00:00' },
        { budget_duration: '30d', max_budget: 100, reset_at: 'not-a-date' },
      ],
      budget_limits_usage: {
        '7d': { current_spend: 25 },
        '30d': { current_spend: 80 },
      },
    },
    activity: {
      results: [{ date: '2026-10-09', metrics: { spend: 4 } }],
    },
  });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const res = await postQuota(h.url);
  const body = (await res.json()) as { ok: true; data: QuotaData };

  const windows = body.data.usage!.windows;
  expect(windows['Today']).toEqual({
    usedPercent: 0,
    resetAt: Date.parse('2026-10-10T00:00:00+00:00'),
    value: { kind: 'spend', spent: 0, limit: 10 },
  });
  // rolling spend shows through when no budget covers the week? 7d covers it,
  // so the budget wins there.
  expect(windows['Last 7 days']).toEqual({
    usedPercent: 25,
    resetAt: Date.parse('2026-10-12T00:00:00+00:00'),
    value: { kind: 'spend', spent: 25, limit: 100 },
  });
  expect(windows['Last 30 days']).toEqual({
    usedPercent: 80,
    value: { kind: 'spend', spent: 80, limit: 100 },
  });
  expect(windows['Today']).toBeDefined();
});

test('a rolling row stays as formatted spend where no budget window matches', async () => {
  const fake = await fakeLitellm({
    info: {
      spend: 0,
      user_id: 'u1',
      budget_limits: [{ budget_duration: '24h', max_budget: 10, reset_at: '2026-10-10T00:00:00Z' }],
      budget_limits_usage: { '24h': { current_spend: 8.4 } },
    },
    activity: { results: [{ date: '2026-10-09', metrics: { spend: 2 } }] },
  });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.usage!.windows).toEqual({
    Today: {
      usedPercent: 84,
      resetAt: Date.parse('2026-10-10T00:00:00Z'),
      value: { kind: 'spend', spent: 8.4, limit: 10 },
    },
    'Last 7 days': { usedPercent: null, valueLabel: '$2.00' },
    'Last 30 days': { usedPercent: null, valueLabel: '$2.00' },
  });
});

test('a lifetime max_budget becomes a Total percentage row', async () => {
  const fake = await fakeLitellm({
    info: { spend: 42, user_id: 'u1', max_budget: 100 },
    activity: { results: [] },
  });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.usage!.windows.Total).toEqual({
    usedPercent: 42,
    value: { kind: 'spend', spent: 42, limit: 100 },
  });
});

test('activity paging sums a day split across pages', async () => {
  const fake = await fakeLitellm({
    info: { spend: 0, user_id: 'u1' },
    activity: { results: [], metadata: { has_more: false } },
  });
  const pages: Record<number, Record<string, unknown>> = {
    1: {
      results: [
        { date: '2026-10-09', metrics: { spend: 1.2 } },
        { date: '2026-10-08', metrics: { spend: 0.4 } },
      ],
      metadata: { has_more: true },
    },
    2: {
      results: [
        { date: '2026-10-08', metrics: { spend: 0.6 } },
        { date: '2026-09-20', metrics: { spend: 3.0 } },
      ],
      metadata: { has_more: false },
    },
  };
  fake.setActivityPage((page) => pages[page] ?? { results: [], metadata: { has_more: false } });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.usage!.windows['Today']).toEqual({ usedPercent: null, valueLabel: '$1.20' });
  expect(body.data.usage!.windows['Last 7 days']).toEqual({ usedPercent: null, valueLabel: '$2.20' });
  expect(body.data.usage!.windows['Last 30 days']).toEqual({ usedPercent: null, valueLabel: '$5.20' });
  expect(fake.calls.filter((call) => call.startsWith('/user/daily/activity'))).toHaveLength(2);
});

test('disabled_providers excludes a provider from targets and logs the reason', async () => {
  const fake = await fakeLitellm({
    info: { spend: 5, user_id: 'u1' },
    activity: { results: [{ date: '2026-10-09', metrics: { spend: 1 } }] },
  });
  const h = await service(
    fake,
    {
      [CONFIG]: v2Config(
        {
          litellm: { name: 'LiteLLM DEV', baseURL: `${fake.url}/v1`, apiKey: 'sk-test' },
          litellm_stagin: { name: 'LiteLLM', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk-staging' },
        },
        ['litellm'],
      ),
    },
  );

  // LiteLLM DEV is disabled and never probed; LiteLLM staging cannot be reached.
  const res = await postQuota(h.url);
  const body = (await res.json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(false);
  expect(body.data.error).toContain('LiteLLM DEV: disabled in OpenCode');
  expect(body.data.error).toContain('LiteLLM: could not be reached');
  expect(fake.calls.filter((call) => call === '/key/info')).toHaveLength(0);
  expect(h.logs.some((line) => line.includes('litellm: disabled'))).toBe(true);
});

test('a key from the OpenCode 2 credential fallback makes a provider usable', async () => {
  const fake = await fakeLitellm({
    info: { spend: 5, user_id: 'u1' },
    activity: { results: [{ date: '2026-10-09', metrics: { spend: 2.5 } }] },
  });
  const h = await service(
    fake,
    {
      [CONFIG]: v2Config({
        litellm: { name: 'LiteLLM DEV', baseURL: `${fake.url}/v1` },
      }),
    },
    { readCredentialKey: async (id) => (id === 'litellm' ? 'sk-db' : null) },
  );

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(true);
  expect(body.data.planLabel).toBe('LiteLLM DEV');
  expect(body.data.usage!.windows['Today']).toEqual({ usedPercent: null, valueLabel: '$2.50' });
});

test('the picker lists available and unavailable providers and stores a selection', async () => {
  const fake = await fakeLitellm();
  const fakeTwo = await fakeLitellm({ info: { spend: 1, user_id: 'u2' }, activity: { results: [] } });
  const selection = createMemorySelection();
  const h = await service(
    fake,
    {
      [CONFIG]: v2Config(
        {
          litellm: { name: 'LiteLLM DEV', baseURL: `${fake.url}/v1`, apiKey: 'sk-test' },
          litellm_stagin: { name: 'LiteLLM', baseURL: `${fakeTwo.url}/v1`, apiKey: 'sk-staging' },
          ghost: { name: 'Ghost', baseURL: 'https://ghost.example/v1' },
        },
        ['ghost'],
      ),
    },
    { selection },
  );

  const listRes = await fetch(`${h.url}/providers`, { headers: auth() });
  const listed = (await listRes.json()) as {
    selected: string | null;
    providers: Array<{ id: string; name: string; state: string; code?: string }>;
  };
  expect(listed.selected).toBe('litellm');
  expect(listed.providers.filter((p) => p.state === 'available').map((p) => p.id)).toEqual([
    'litellm',
    'litellm_stagin',
  ]);
  expect(listed.providers.find((p) => p.id === 'ghost')).toEqual({
    id: 'ghost',
    name: 'Ghost',
    state: 'unavailable',
    code: 'disabled',
  });

  const selectRes = await fetch(`${h.url}/selection`, {
    method: 'POST',
    headers: { ...auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'litellm_stagin' }),
  });
  expect(selectRes.status).toBe(200);
  expect(await selectRes.json()).toEqual({ selected: 'litellm_stagin' });
  expect(await selection.read()).toBe('litellm_stagin');

  const quota = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(quota.data.planLabel).toBe('LiteLLM');

  const bad = await fetch(`${h.url}/selection`, {
    method: 'POST',
    headers: { ...auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'ghost' }),
  });
  expect(bad.status).toBe(400);
  expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('unknown_provider');
});

test('the picker provider entry carries a sanitized url, spend and normalized budgets only', async () => {
  const fake = await fakeLitellm({
    info: {
      spend: 5.5,
      user_id: 'u1',
      max_budget: 10,
      budget_duration: '24h',
      budget_reset_at: '2026-10-10T00:00:00+00:00',
      budget_limits: [
        { budget_duration: '7d', max_budget: 100, reset_at: '2026-10-12T00:00:00+00:00' },
        { budget_duration: '30d', max_budget: 50, reset_at: 'not-a-date' },
      ],
      budget_limits_usage: {
        '7d': { current_spend: 25 },
        '30d': { current_spend: 10 },
      },
    },
    activity: { results: [] },
  });
  const base = `${fake.url}/team///v1/`;
  const withCredentials = `http://user:pass@${base.slice('http://'.length)}`;
  const h = await service(fake, {
    [CONFIG]: v2Config({
      litellm: { name: 'LiteLLM DEV', baseURL: withCredentials, apiKey: 'sk-test' },
    }),
  });

  const res = await fetch(`${h.url}/providers`, { headers: auth() });
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    selected: string | null;
    providers: Array<Record<string, unknown>>;
  };
  expect(body.providers).toEqual([
    {
      id: 'litellm',
      name: 'LiteLLM DEV',
      state: 'available',
      url: `${fake.url}/team`,
      spend: 5.5,
      budgets: {
        day: { usedPercent: 55, resetAt: Date.parse('2026-10-10T00:00:00+00:00') },
        week: { usedPercent: 25, resetAt: Date.parse('2026-10-12T00:00:00+00:00') },
        month: { usedPercent: 20 },
      },
    },
  ]);
  const entry = body.providers[0]!;
  expect(Object.keys(entry.budgets as Record<string, unknown>).sort()).toEqual([
    'day',
    'month',
    'week',
  ]);
  const budgetsJson = JSON.stringify(entry.budgets);
  expect(budgetsJson).not.toContain('cap');
  expect(budgetsJson).not.toContain('max_budget');
  expect(JSON.stringify(body)).not.toContain('sk-test');
  expect(JSON.stringify(body)).not.toContain('user:pass');
});

test('a successful selection emits the selection event and clears the configuration note', async () => {
  const fake = await fakeLitellm();
  const host = fakeHost();
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) }, { host: host.host });

  const res = await fetch(`${h.url}/selection`, {
    method: 'POST',
    headers: { ...auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'litellm' }),
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ selected: 'litellm' });
  expect(host.emitted).toEqual([{ topic: 'selection', data: { selected: 'litellm' } }]);
  expect(host.notes).toEqual([null]);
});

test('quota sets a no-target or config-read note and clears it on success', async () => {
  const fake = await fakeLitellm({
    info: { spend: 1, user_id: 'u1' },
    activity: { results: [] },
  });

  const missingHost = fakeHost();
  const missing = await service(fake, {}, { host: missingHost.host });
  const missingBody = (await (await postQuota(missing.url)).json()) as {
    ok: true;
    data: QuotaData;
  };
  expect(missingBody.data.ok).toBe(false);
  expect(missingBody.data.error).toContain('No LiteLLM provider found');
  expect(missingHost.notes).toHaveLength(1);
  expect(missingHost.notes[0]).toContain('No LiteLLM provider found');
  await postQuota(missing.url);
  expect(missingHost.notes).toHaveLength(1);

  const usableHost = fakeHost();
  const usable = await service(fake, { [CONFIG]: v1Config(fake.url) }, { host: usableHost.host });
  const usableBody = (await (await postQuota(usable.url)).json()) as {
    ok: true;
    data: QuotaData;
  };
  expect(usableBody.data.ok).toBe(true);
  expect(usableHost.notes).toEqual([null]);

  const brokenHost = fakeHost();
  const broken = await service(fake, { [CONFIG]: '{ not json' }, { host: brokenHost.host });
  const brokenBody = (await (await postQuota(broken.url)).json()) as {
    ok: false;
    error: { message: string };
  };
  expect(brokenBody.error.message).toBe('The OpenCode configuration could not be read.');
  expect(brokenHost.notes).toEqual(['The OpenCode configuration could not be read.']);
});

test('a long no-target host note is clamped to the host message limit', async () => {
  const fake = await fakeLitellm();
  const host = fakeHost();
  const entries: Record<string, { name: string; baseURL: string }> = {};
  const ids: string[] = [];
  for (let index = 0; index < 20; index += 1) {
    const id = `p${index}`;
    ids.push(id);
    entries[id] = {
      name: `Provider ${index} ${'x'.repeat(30)}`,
      baseURL: `http://127.0.0.1:9/${index}/v1`,
    };
  }
  const h = await service(fake, { [CONFIG]: v2Config(entries, ids) }, { host: host.host });

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(false);
  expect(body.data.error!.length).toBeLessThanOrEqual(2000);
  expect(host.notes).toHaveLength(1);
  expect(host.notes[0]!.length).toBe(200);
  expect(host.notes[0]!.startsWith('No usable LiteLLM proxy found.')).toBe(true);
});

test('host failures are logged and never alter HTTP responses', async () => {
  const fake = await fakeLitellm({
    info: { spend: 1, user_id: 'u1' },
    activity: { results: [] },
  });

  const host = fakeHost({ fail: true });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) }, { host: host.host });

  const quotaRes = await postQuota(h.url);
  expect(quotaRes.status).toBe(200);
  const quotaBody = (await quotaRes.json()) as { ok: true; data: QuotaData };
  expect(quotaBody.data.ok).toBe(true);

  const selectRes = await fetch(`${h.url}/selection`, {
    method: 'POST',
    headers: { ...auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'litellm' }),
  });
  expect(selectRes.status).toBe(200);
  expect(await selectRes.json()).toEqual({ selected: 'litellm' });
  expect(host.emitted).toHaveLength(1);
  expect(host.notes).toEqual([null]);
  expect(h.logs.some((line) => line.includes('host configuration note failed'))).toBe(true);
  expect(h.logs.some((line) => line.includes('host selection event failed'))).toBe(true);

  const noTargetHost = fakeHost({ fail: true });
  const noTarget = await service(fake, {}, { host: noTargetHost.host });
  const noTargetRes = await postQuota(noTarget.url);
  expect(noTargetRes.status).toBe(200);
  const noTargetBody = (await noTargetRes.json()) as { ok: true; data: QuotaData };
  expect(noTargetBody.data.ok).toBe(false);
  expect(noTargetBody.data.error).toContain('No LiteLLM provider found');
  expect(noTargetHost.notes).toHaveLength(1);
  expect(noTarget.logs.some((line) => line.includes('host configuration note failed'))).toBe(true);

  const configHost = fakeHost({ fail: true });
  const broken = await service(fake, { [CONFIG]: '{ not json' }, { host: configHost.host });
  const brokenRes = await postQuota(broken.url);
  expect(brokenRes.status).toBe(200);
  const brokenBody = (await brokenRes.json()) as { ok: false; error: { message: string } };
  expect(brokenBody.error.message).toBe('The OpenCode configuration could not be read.');
  expect(configHost.notes).toEqual(['The OpenCode configuration could not be read.']);
});

test('a stored selection that is no longer confirmed falls back to the default usable provider', async () => {
  const fake = await fakeLitellm({
    info: { spend: 1, user_id: 'u1' },
    activity: { results: [] },
  });
  const selection: SelectionStore = {
    read: async () => 'removed',
    write: async () => {},
  };
  const h = await service(
    fake,
    { [CONFIG]: v1Config(fake.url, 'litellm', 'LiteLLM DEV') },
    { selection },
  );

  const listed = (await (await fetch(`${h.url}/providers`, { headers: auth() })).json()) as {
    selected: string | null;
  };
  expect(listed.selected).toBe('litellm');

  const quota = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(quota.data.planLabel).toBe('LiteLLM DEV');
});

test('spend logs give real rolling rows when the activity call is unavailable', async () => {
  const fake = await fakeLitellm({
    info: { spend: 60.037, user_id: null },
    spendLogs: [
      { startTime: '2026-10-09', spend: 5.5 },
      { startTime: '2026-10-07', spend: 38.1 },
      { startTime: '2026-10-05', spend: 1.2 },
      { startTime: '2026-08-01', spend: 100 },
      { startTime: '2026-10-10', spend: 0 },
    ],
  });
  const h = await service(fake, {
    [CONFIG]: v1Config(fake.url),
    '/home/test/.config/openchamber/usage-history.json': JSON.stringify({
      days: { '2026-10-09': { p: { models: [{ providerID: 'litellm', cost: 999 }] } } },
    }),
  });

  const res = await postQuota(h.url);
  const body = (await res.json()) as { ok: true; data: QuotaData };
  expect(body.data.usage!.windows).toEqual({
    Today: { usedPercent: null, valueLabel: '$5.50' },
    'Last 7 days': { usedPercent: null, valueLabel: '$44.80' },
    'Last 30 days': { usedPercent: null, valueLabel: '$44.80' },
    Spend: { usedPercent: null, valueLabel: '$60.04' },
  });

  const hash = createHash('sha256').update('sk-test').digest('hex');
  const spendCall = fake.calls.find((call) => call.startsWith('/spend/logs'))!;
  expect(spendCall).toContain(`api_key=${hash}`);
  expect(spendCall).toContain('start_date=2026-09-10');
  expect(spendCall).toContain('end_date=2026-10-10');
  const spendIndex = fake.calls.indexOf(spendCall);
  expect(fake.auth[spendIndex]).toBe('Bearer sk-test');
});

test('a failed activity call falls back to local usage history and key spend', async () => {
  const fake = await fakeLitellm({ info: { spend: 5, user_id: 'u1' } });
  fake.setActivityStatus(403);
  const history = JSON.stringify({
    version: 1,
    days: {
      '2026-10-09': { p: { models: [{ providerID: 'litellm', cost: 1.25 }] } },
      '2026-10-05': { p: { models: [{ providerID: 'litellm', cost: 2.5 }] } },
      '2026-09-20': { p: { models: [{ providerID: 'litellm', cost: 4 }] } },
    },
  });
  const h = await service(fake, {
    [CONFIG]: v1Config(fake.url),
    '/home/test/.config/openchamber/usage-history.json': history,
  });

  const res = await postQuota(h.url);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(true);
  expect(body.data.usage!.windows).toEqual({
    'Today (local)': { usedPercent: null, valueLabel: '$1.25' },
    'Last 7 days (local)': { usedPercent: null, valueLabel: '$3.75' },
    'Last 30 days (local)': { usedPercent: null, valueLabel: '$7.75' },
    Spend: { usedPercent: null, valueLabel: '$5.00' },
  });
});

test('a failed activity call without local history falls back to the key spend row', async () => {
  const fake = await fakeLitellm({ info: { spend: 5, user_id: 'u1' } });
  fake.setActivityStatus(403);
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const res = await postQuota(h.url);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(true);
  expect(body.data.usage!.windows).toEqual({
    Spend: { usedPercent: null, valueLabel: '$5.00' },
  });
});

test('a key without a user_id skips the activity call and shows its spend', async () => {
  const fake = await fakeLitellm({ info: { spend: 60.037 } });
  const h = await service(fake, { [CONFIG]: v1Config(fake.url) });

  const body = (await (await postQuota(h.url)).json()) as { ok: true; data: QuotaData };
  expect(body.data.usage!.windows).toEqual({
    Spend: { usedPercent: null, valueLabel: '$60.04' },
  });
  expect(fake.calls.some((call) => call.startsWith('/user/daily/activity'))).toBe(false);
});

test('a quoted malformed quota body is a 400', async () => {
  const fake = await fakeLitellm();
  const h = await service(fake, {});

  expect((await postQuota(h.url, 'not json')).status).toBe(400);
  expect((await postQuota(h.url, quotaBody({ method: 'other' }))).status).toBe(400);
  expect((await postQuota(h.url, quotaBody(), {})).status).toBe(401);
});

test('an unreadable config never leaks as an internal error', async () => {
  const fake = await fakeLitellm();
  const h = await service(fake, { [CONFIG]: '{ this is not json' });

  const quota = await postQuota(h.url);
  expect(quota.status).toBe(200);
  const quotaBodyParsed = (await quota.json()) as { ok: false; error: { message: string } };
  expect(quotaBodyParsed.ok).toBe(false);
  expect(quotaBodyParsed.error.message).toBe('The OpenCode configuration could not be read.');

  const providers = await fetch(`${h.url}/providers`, { headers: auth() });
  expect(providers.status).toBe(500);
  expect(((await providers.json()) as { error: { code: string } }).error.code).toBe('config_read_error');
});

test('no config at all is no usable proxy, not a fatal error', async () => {
  const fake = await fakeLitellm();
  const h = await service(fake, {});

  const listed = await fetch(`${h.url}/providers`, { headers: auth() });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({ selected: null, providers: [] });

  const quota = await postQuota(h.url);
  const body = (await quota.json()) as { ok: true; data: QuotaData };
  expect(body.data.ok).toBe(false);
  expect(body.data.error).toContain('No LiteLLM provider found');
});

test('the project-local config is not read because quota fetches have no directory', async () => {
  const fake = await fakeLitellm();
  const h = await service(fake, { '/proj/opencode.json': v1Config(fake.url) });

  const listed = (await (await fetch(`${h.url}/providers`, { headers: auth() })).json()) as {
    selected: string | null;
    providers: unknown[];
  };
  expect(listed.providers).toEqual([]);
});

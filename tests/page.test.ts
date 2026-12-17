import { expect, test } from 'bun:test';
import { HostRequestError, type HostReadyContext, type ToastRequest } from '@openchamber/sdk';
import { start, type PageHost } from '../page/app';
import type { PickerProvidersResponse } from '../shared/picker';

if (typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = () => {};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const tokens = {
  background: '#fff',
  elevated: '#fff',
  foreground: '#1a1a1a',
  muted: '#5f524c',
  subtle: '#eee',
  border: '#d6ccc0',
  hover: '#f5f0e5',
  selection: '#efe7d8',
  focus: '#1a1a1a',
  primary: '#1a1a1a',
  mutedSurface: '#f5f0e5',
  elevatedForeground: '#1a1a1a',
  active: '#efe7d8',
  selectionForeground: '#1a1a1a',
  primaryForeground: '#fff',
  primaryText: '#1a1a1a',
  successText: '#0a7a2f',
  warningText: '#9a5b00',
  errorText: '#c0392b',
  infoText: '#1f5fa8',
  success: '#0a7a2f',
  warning: '#b45309',
  error: '#c0392b',
  info: '#1f5fa8',
  font: 'system-ui',
  mono: 'monospace',
  radius: '8px',
};

function readyContext(): HostReadyContext {
  return {
    directory: null,
    theme: { mode: 'light', tokens },
    surface: 'page',
  } as unknown as HostReadyContext;
}

type Request = { method: string; path: string; body?: string };
type Answer = { status: number; body: string };
type Handler = (request: Request) => Answer | Promise<Answer>;
type ServiceListener = (event: { topic: string; data: unknown }) => void;

function pageHost(handler: Handler): {
  host: PageHost;
  requests: Request[];
  toasts: ToastRequest[];
  openedUrls: string[];
  emit: (topic: string, data?: unknown) => void;
} {
  const requests: Request[] = [];
  const toasts: ToastRequest[] = [];
  const openedUrls: string[] = [];
  let serviceListener: ServiceListener | null = null;
  const host = {
    onReady: (listener: (context: HostReadyContext) => void) => {
      queueMicrotask(() => listener(readyContext()));
      return () => {};
    },
    serviceRequest: async (request: Request) => {
      requests.push(request);
      return handler(request);
    },
    onServiceEvent: (listener: ServiceListener) => {
      serviceListener = listener;
      return () => {
        if (serviceListener === listener) serviceListener = null;
      };
    },
    toast: async (request: ToastRequest) => {
      toasts.push(request);
    },
    openUrl: async (url: string) => {
      openedUrls.push(url);
    },
  } as unknown as PageHost;
  return {
    host,
    requests,
    toasts,
    openedUrls,
    emit: (topic, data = null) => serviceListener?.({ topic, data }),
  };
}

const providers: PickerProvidersResponse = {
  selected: 'litellm',
  providers: [
    {
      id: 'litellm',
      name: 'LiteLLM DEV',
      state: 'available',
      url: 'https://litellm.dev.example/ui',
      spend: 1.234,
      budgets: {
        day: { usedPercent: 20 },
        month: { usedPercent: 85 },
      },
    },
    {
      id: 'litellm_stagin',
      name: 'LiteLLM',
      state: 'available',
      spend: 0.0042,
    },
    { id: 'ghost', name: 'Ghost', state: 'unavailable', code: 'disabled' },
  ],
};

test('renders available providers with details as selectable rows and unavailable ones muted with reasons', async () => {
  const { host } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const rows = [...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')];
  expect(rows.map((row) => row.querySelector('.oc-sdk-row-title')?.textContent)).toEqual([
    'LiteLLM DEV',
    'LiteLLM',
  ]);
  expect(rows.map((row) => row.querySelector('.oc-sdk-row-sub')?.textContent)).toEqual([
    'https://litellm.dev.example/ui · key spend $1.23',
    'key spend $0.0042',
  ]);
  expect(rows.map((row) => row.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  expect(rows.map((row) => row.getAttribute('role'))).toEqual(['option', 'option']);
  const badges = [...root.querySelectorAll<HTMLSpanElement>('.oc-sdk-badge')];
  expect(badges.map((badge) => badge.textContent)).toEqual(['30d 85%', 'no budgets']);
  expect(badges[0]?.dataset.tone).toBe('error');
  expect(badges[1]?.dataset.tone).toBeUndefined();
  expect(root.querySelector('.llu-unavailable .llu-unavailable-name')?.textContent).toBe('Ghost');
  expect(root.querySelector('.llu-unavailable .llu-unavailable-reason')?.textContent).toBe(
    'disabled in OpenCode',
  );
});

test('choosing a provider posts the selection, marks it selected, and toasts', async () => {
  const { host, requests, toasts } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    if (request.path === '/selection') {
      return { status: 200, body: JSON.stringify({ selected: 'litellm_stagin' }) };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const rows = [...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')];
  rows[1]?.click();
  await settle();

  const select = requests.find((request) => request.path === '/selection');
  expect(select?.method).toBe('POST');
  expect(JSON.parse(select?.body ?? '{}')).toEqual({ provider: 'litellm_stagin' });
  const updated = [...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')];
  expect(updated[0]?.getAttribute('aria-selected')).toBe('false');
  expect(updated[1]?.getAttribute('aria-selected')).toBe('true');
  expect(toasts).toEqual([{ kind: 'success', message: 'LiteLLM Usage now shows LiteLLM.' }]);
});

test('a selection failure keeps the previous selection and shows the service message', async () => {
  const { host } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    if (request.path === '/selection') {
      return {
        status: 400,
        body: JSON.stringify({ error: { code: 'unknown_provider', message: 'That LiteLLM proxy is not available.' } }),
      };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  [...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')][1]?.click();
  await settle();

  expect(root.querySelector('.llu-selection-error .oc-sdk-banner-title')?.textContent).toBe(
    'That LiteLLM proxy is not available.',
  );
  expect(root.querySelector('.llu-selection-error .oc-sdk-banner')?.getAttribute('data-tone')).toBe('error');
  expect([...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')][0]?.getAttribute('aria-selected')).toBe(
    'true',
  );
});

test('the Refresh button reloads providers with a loading state', async () => {
  let calls = 0;
  const { host, requests } = pageHost((request) => {
    if (request.path === '/providers') {
      calls += 1;
      return {
        status: 200,
        body: JSON.stringify(calls === 1 ? providers : { ...providers, selected: 'litellm_stagin' }),
      };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const refresh = root.querySelector<HTMLButtonElement>('.llu-header .oc-sdk-btn');
  expect(refresh?.textContent).toBe('Refresh');
  refresh?.click();
  expect(root.querySelector<HTMLButtonElement>('.llu-header .oc-sdk-btn')?.dataset.loading).toBe('true');
  await settle();

  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(2);
  expect([...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')][1]?.getAttribute('aria-selected')).toBe(
    'true',
  );
});

test('a failed load shows a mapped error and a Retry button that reloads the list', async () => {
  let fail = true;
  const { host, requests } = pageHost((request) => {
    if (request.path === '/providers') {
      if (fail) return { status: 502, body: JSON.stringify({ error: { message: 'Service unavailable.' } }) };
      return { status: 200, body: JSON.stringify(providers) };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();
  expect(root.querySelector('.llu-load-error .oc-sdk-banner-title')?.textContent).toBe('Service unavailable.');
  const retry = root.querySelector<HTMLButtonElement>('.llu-load-error .oc-sdk-btn');
  expect(retry?.textContent).toBe('Retry');

  fail = false;
  retry?.click();
  await settle();

  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(2);
  expect(root.querySelectorAll('.oc-sdk-row')).toHaveLength(2);
});

test('host error codes are mapped to actionable messages', async () => {
  const cases: Array<{ cause: unknown; expected: string }> = [
    {
      cause: new HostRequestError('NO_SERVICE', 'The service is not running.'),
      expected: 'Allow the local service in Settings → Extensions.',
    },
    {
      cause: new HostRequestError('NOT_GRANTED', 'Not granted.'),
      expected: 'Allow the local service in Settings → Extensions.',
    },
    {
      cause: new HostRequestError('SERVICE_FAILED', 'The service crashed.'),
      expected: 'The local service failed to start. Try again or check its log in Settings → Extensions.',
    },
    {
      cause: new HostRequestError('HOST_TIMEOUT', 'Timed out.'),
      expected: 'OpenChamber could not reach the local service.',
    },
    {
      cause: new HostRequestError('HOST_UNAVAILABLE', 'No host.'),
      expected: 'OpenChamber could not reach the local service.',
    },
    {
      cause: new HostRequestError('REQUEST_FAILED', 'Request failed.'),
      expected: 'OpenChamber could not reach the local service.',
    },
    {
      cause: { code: 'NO_SERVICE', message: 'Service not running.' },
      expected: 'Allow the local service in Settings → Extensions.',
    },
  ];

  for (const { cause, expected } of cases) {
    const { host } = pageHost(() => {
      throw cause;
    });
    const root = document.createElement('div');
    start(host, root);
    await settle();
    expect(root.querySelector('.llu-load-error .oc-sdk-banner-title')?.textContent).toBe(expected);
  }
});

test('the dashboard button opens the selected provider url and is hidden otherwise', async () => {
  const { host, openedUrls } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const dashboard = root.querySelector<HTMLButtonElement>('.llu-dashboard .oc-sdk-btn');
  expect(dashboard?.textContent).toBe('Open LiteLLM dashboard ↗');
  dashboard?.click();
  await settle();
  expect(openedUrls).toEqual(['https://litellm.dev.example/ui']);

  const noUrl: PickerProvidersResponse = {
    selected: 'litellm',
    providers: [{ id: 'litellm', name: 'LiteLLM DEV', state: 'available' }],
  };
  const second = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(noUrl) };
    return { status: 404, body: '{}' };
  });
  const secondRoot = document.createElement('div');
  start(second.host, secondRoot);
  await settle();
  expect(secondRoot.querySelector('.llu-dashboard')).toBeNull();

  const badUrl: PickerProvidersResponse = {
    selected: 'litellm',
    providers: [
      { id: 'litellm', name: 'LiteLLM DEV', state: 'available', url: 'javascript:alert(1)' },
    ],
  };
  const third = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(badUrl) };
    return { status: 404, body: '{}' };
  });
  const thirdRoot = document.createElement('div');
  start(third.host, thirdRoot);
  await settle();
  expect(thirdRoot.querySelector('.llu-dashboard')).toBeNull();
});

test('a selection service event quietly reloads providers', async () => {
  let calls = 0;
  const { host, requests, emit } = pageHost((request) => {
    if (request.path === '/providers') {
      calls += 1;
      return {
        status: 200,
        body: JSON.stringify(calls === 1 ? providers : { ...providers, selected: 'litellm_stagin' }),
      };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();
  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(1);

  emit('selection', { selected: 'litellm_stagin' });
  expect(root.querySelectorAll('.oc-sdk-row')).toHaveLength(2);
  await settle();

  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(2);
  expect([...root.querySelectorAll<HTMLButtonElement>('.oc-sdk-row')][1]?.getAttribute('aria-selected')).toBe(
    'true',
  );

  emit('something-else', null);
  await settle();
  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(2);
});

test('an empty available list shows the empty state and keeps unavailable reasons', async () => {
  let calls = 0;
  const empty: PickerProvidersResponse = {
    selected: null,
    providers: [{ id: 'ghost', name: 'Ghost', state: 'unavailable', code: 'no_key' }],
  };
  const { host, requests } = pageHost((request) => {
    if (request.path === '/providers') {
      calls += 1;
      return { status: 200, body: JSON.stringify(empty) };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  expect(root.querySelector('.oc-sdk-empty-title')?.textContent).toBe('No usable LiteLLM proxy found');
  expect(root.querySelector('.llu-unavailable .llu-unavailable-name')?.textContent).toBe('Ghost');
  expect(root.querySelector('.llu-unavailable .llu-unavailable-reason')?.textContent).toBe('no API key');
  const refresh = root.querySelector<HTMLButtonElement>('.llu-empty .oc-sdk-btn');
  expect(refresh?.textContent).toBe('Refresh');
  refresh?.click();
  await settle();

  expect(calls).toBe(2);
});

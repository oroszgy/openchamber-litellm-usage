import { expect, test } from 'bun:test';
import type { HostReadyContext } from '@openchamber/sdk';
import { start, type PageHost } from '../page/app';
import type { PickerProvidersResponse } from '../shared/picker';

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

function pageHost(handler: Handler): { host: PageHost; requests: Request[] } {
  const requests: Request[] = [];
  const host = {
    onReady: (listener: (context: HostReadyContext) => void) => {
      queueMicrotask(() => listener(readyContext()));
      return () => {};
    },
    serviceRequest: async (request: Request) => {
      requests.push(request);
      return handler(request);
    },
  } as unknown as PageHost;
  return { host, requests };
}

const providers: PickerProvidersResponse = {
  selected: 'litellm',
  providers: [
    { id: 'litellm', name: 'LiteLLM DEV', state: 'available' },
    { id: 'litellm_stagin', name: 'LiteLLM', state: 'available' },
    { id: 'ghost', name: 'Ghost', state: 'unavailable', code: 'disabled' },
  ],
};

test('renders available providers as selectable rows and unavailable ones muted with reasons', async () => {
  const { host } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.llu-provider')];
  expect(buttons.map((button) => button.textContent?.trim())).toEqual(['LiteLLM DEV', 'LiteLLM']);
  expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
  expect(buttons[1]?.getAttribute('aria-pressed')).toBe('false');
  expect(root.querySelector('.llu-unavailable .llu-unavailable-name')?.textContent).toBe('Ghost');
  expect(root.querySelector('.llu-unavailable .llu-unavailable-reason')?.textContent).toBe(
    'disabled in OpenCode',
  );
});

test('choosing a provider posts the selection and marks it selected', async () => {
  const { host, requests } = pageHost((request) => {
    if (request.path === '/providers') return { status: 200, body: JSON.stringify(providers) };
    if (request.path === '/selection') {
      return { status: 200, body: JSON.stringify({ selected: 'litellm_stagin' }) };
    }
    return { status: 404, body: '{}' };
  });
  const root = document.createElement('div');

  start(host, root);
  await settle();

  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.llu-provider')];
  buttons[1]?.click();
  await settle();

  const select = requests.find((request) => request.path === '/selection');
  expect(select?.method).toBe('POST');
  expect(JSON.parse(select?.body ?? '{}')).toEqual({ provider: 'litellm_stagin' });
  const updated = [...root.querySelectorAll<HTMLButtonElement>('.llu-provider')];
  expect(updated[0]?.getAttribute('aria-pressed')).toBe('false');
  expect(updated[1]?.getAttribute('aria-pressed')).toBe('true');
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

  [...root.querySelectorAll<HTMLButtonElement>('.llu-provider')][1]?.click();
  await settle();

  expect(root.querySelector('.llu-error')?.textContent).toBe('That LiteLLM proxy is not available.');
  expect([...root.querySelectorAll<HTMLButtonElement>('.llu-provider')][0]?.getAttribute('aria-pressed')).toBe(
    'true',
  );
});

test('a failed load shows a retry that reloads the list', async () => {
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
  expect(root.querySelector('.llu-error')?.textContent).toBe('Service unavailable.');

  fail = false;
  root.querySelector<HTMLButtonElement>('.llu-retry')?.click();
  await settle();

  expect(requests.filter((request) => request.path === '/providers')).toHaveLength(2);
  expect(root.querySelectorAll('.llu-provider')).toHaveLength(2);
});

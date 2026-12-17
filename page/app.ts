/**
 * The picker page's wiring: list every discovered LiteLLM candidate, let the
 * user choose one of the usable ones, and persist the choice through the
 * service. Unavailable and disabled candidates stay visible, muted, with the
 * reason they cannot be selected.
 */
import type { HostClient } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';
import { describeExclusion } from '../shared/exclusions.ts';
import type {
  PickerProvider,
  PickerProvidersResponse,
  PickerSelectionResponse,
} from '../shared/picker.ts';

export type PageHost = Pick<HostClient, 'onReady' | 'serviceRequest'>;

export function start(host: PageHost, root: HTMLElement): void {
  let started = false;
  let current: PickerProvidersResponse | null = null;
  let busy = false;
  let notice: string | null = null;

  host.onReady((ctx) => {
    applyHostReady(ctx, document.documentElement);
    if (started) return;
    started = true;
    void load();
  });

  async function load(): Promise<void> {
    notice = null;
    showLoading();
    try {
      current = await request<PickerProvidersResponse>('/providers');
      render();
    } catch (cause) {
      showError(cause);
    }
  }

  async function choose(id: string): Promise<void> {
    if (busy || !current || current.selected === id) return;
    busy = true;
    notice = null;
    render();
    try {
      const answer = await request<PickerSelectionResponse>('/selection', 'POST', { provider: id });
      current = { ...current, selected: answer.selected };
    } catch (cause) {
      notice = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
      if (current) render();
    }
  }

  async function request<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
    const answer = await host.serviceRequest({
      method,
      path,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (answer.status >= 400) {
      let message = `The service returned ${answer.status}.`;
      try {
        const parsed = JSON.parse(answer.body) as { error?: { message?: string } } | null;
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        // Keep the generic status message.
      }
      throw new Error(message);
    }
    return JSON.parse(answer.body) as T;
  }

  function showLoading(): void {
    root.replaceChildren(
      page([
        header(),
        element('p', 'llu-hint', 'Loading LiteLLM proxies…'),
      ]),
    );
  }

  function showError(cause: unknown): void {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'llu-retry';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => {
      void load();
    });
    root.replaceChildren(
      page([
        header(),
        element('p', 'llu-error', cause instanceof Error ? cause.message : String(cause)),
        retry,
      ]),
    );
  }

  function render(): void {
    if (!current) return;
    const available = current.providers.filter((provider) => provider.state === 'available');
    const unavailable = current.providers.filter((provider) => provider.state === 'unavailable');
    const nodes: Node[] = [header()];

    if (available.length === 0) {
      nodes.push(element('p', 'llu-hint', 'No usable LiteLLM proxy found.'));
    } else {
      nodes.push(element('h2', 'llu-heading', 'Available'));
      const list = document.createElement('div');
      list.className = 'llu-list';
      for (const provider of available) {
        list.append(providerButton(provider, current.selected === provider.id));
      }
      nodes.push(list);
    }

    if (unavailable.length > 0) {
      nodes.push(element('h2', 'llu-heading', 'Unavailable'));
      const list = document.createElement('div');
      list.className = 'llu-list';
      for (const provider of unavailable) {
        list.append(unavailableRow(provider));
      }
      nodes.push(list);
    }

    if (notice) nodes.push(element('p', 'llu-error', notice));
    nodes.push(
      element(
        'p',
        'llu-notice',
        'The native Usage section shows one proxy at a time. Changes appear on its next refresh.',
      ),
    );
    root.replaceChildren(page(nodes));
  }

  function providerButton(provider: PickerProvider, selected: boolean): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'llu-provider';
    button.setAttribute('aria-pressed', selected ? 'true' : 'false');
    button.disabled = busy;
    button.append(element('span', 'llu-provider-name', provider.name));
    const mark = document.createElement('span');
    mark.className = 'llu-provider-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
    button.append(mark);
    button.addEventListener('click', () => {
      void choose(provider.id);
    });
    return button;
  }

  function unavailableRow(provider: PickerProvider): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'llu-unavailable';
    row.append(element('span', 'llu-unavailable-name', provider.name));
    const reason = provider.code ? describeExclusion(provider.code) : 'unavailable';
    row.append(element('span', 'llu-unavailable-reason', reason));
    return row;
  }
}

function page(children: Node[]): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'llu-page';
  container.append(...children);
  return container;
}

function header(): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.append(
    element('h1', 'llu-title', 'LiteLLM Usage'),
    element('p', 'llu-description', 'Choose which LiteLLM proxy the native Usage section shows.'),
  );
  return wrapper;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

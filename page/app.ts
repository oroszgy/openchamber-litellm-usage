/**
 * The picker page's wiring: list every discovered LiteLLM candidate, let the
 * user choose one of the usable ones, and persist the choice through the
 * service. Unavailable and disabled candidates stay visible, muted, with the
 * reason they cannot be selected.
 */
import { HostRequestError, type HostClient } from '@openchamber/sdk';
import {
  applyHostReady,
  mountBanner,
  mountButton,
  mountEmpty,
  mountList,
  mountSpinner,
  type ListItem,
  type Tone,
} from '@openchamber/sdk/ui';
import { describeExclusion } from '../shared/exclusions.ts';
import type {
  PickerBudgetPeriod,
  PickerProvider,
  PickerProvidersResponse,
  PickerSelectionResponse,
} from '../shared/picker.ts';

export type PageHost = Pick<HostClient, 'onReady' | 'serviceRequest' | 'onServiceEvent' | 'toast' | 'openUrl'>;

const BUDGET_SHORT: Record<PickerBudgetPeriod, string> = {
  day: '24h',
  week: '7d',
  month: '30d',
  total: 'Total',
};

const BUDGET_ORDER: readonly PickerBudgetPeriod[] = ['day', 'week', 'month', 'total'];

export function start(host: PageHost, root: HTMLElement): void {
  let started = false;
  let current: PickerProvidersResponse | null = null;
  let busy = false;
  let loading = false;
  let loadToken = 0;
  let notice: string | null = null;

  host.onReady((ctx) => {
    applyHostReady(ctx, document.documentElement);
    if (started) return;
    started = true;
    void load();
  });

  const unsubscribe = host.onServiceEvent((event) => {
    if (event.topic !== 'selection' || !started) return;
    void load({ quiet: true });
  });
  // Keep teardown harmless even if a host returns no unsubscribe function.
  if (typeof unsubscribe !== 'function') void unsubscribe;

  async function load(options: { quiet?: boolean } = {}): Promise<void> {
    const token = ++loadToken;
    loading = true;
    if (!options.quiet) {
      notice = null;
      showLoading();
    }
    try {
      const answer = await request<PickerProvidersResponse>('/providers');
      if (token !== loadToken) return;
      current = answer;
      loading = false;
      render();
    } catch (cause) {
      if (token !== loadToken) return;
      loading = false;
      if (options.quiet && current) return;
      showError(errorMessage(cause));
    }
  }

  async function choose(id: string): Promise<void> {
    if (busy || !current || current.selected === id) return;
    busy = true;
    notice = null;
    render();
    try {
      const answer = await request<PickerSelectionResponse>('/selection', 'POST', { provider: id });
      if (current) current.selected = answer.selected;
      busy = false;
      render();
      const provider = current?.providers.find((candidate) => candidate.id === answer.selected);
      const name = provider?.name ?? answer.selected;
      try {
        void Promise.resolve(
          host.toast({ kind: 'success', message: `LiteLLM Usage now shows ${name}.` }),
        ).catch(() => {});
      } catch {
        // Toasts are best-effort.
      }
    } catch (cause) {
      notice = errorMessage(cause);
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
    const loadingRow = document.createElement('div');
    loadingRow.className = 'llu-loading';
    mountSpinner(loadingRow);
    loadingRow.append(element('p', 'llu-hint', 'Loading LiteLLM proxies…'));
    root.replaceChildren(page([header(), loadingRow]));
  }

  function showError(message: string): void {
    const banner = document.createElement('div');
    banner.className = 'llu-load-error';
    mountBanner(banner, {
      tone: 'error',
      title: message,
      action: {
        label: 'Retry',
        onClick: () => {
          void load();
        },
      },
    });
    root.replaceChildren(page([header(), banner]));
  }

  function render(): void {
    if (!current) return;
    const available = current.providers.filter((provider) => provider.state === 'available');
    const unavailable = current.providers.filter((provider) => provider.state === 'unavailable');
    const nodes: Node[] = [header()];

    if (notice) {
      const banner = document.createElement('div');
      banner.className = 'llu-selection-error';
      mountBanner(banner, { tone: 'error', title: notice });
      nodes.push(banner);
    }

    if (available.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'llu-empty';
      mountEmpty(empty, {
        title: 'No usable LiteLLM proxy found',
        body:
          unavailable.length > 0
            ? 'Fix the reasons below or add a LiteLLM provider to OpenCode’s config, then refresh.'
            : 'Add a LiteLLM provider to OpenCode’s config, then refresh.',
        action: {
          label: 'Refresh',
          onClick: () => {
            void load();
          },
        },
      });
      nodes.push(empty);
    } else {
      nodes.push(element('h2', 'llu-heading', 'Available'));
      const listContainer = document.createElement('div');
      listContainer.className = 'llu-provider-list';
      mountList(listContainer, {
        items: available.map(providerItem),
        selectedId: current?.selected ?? null,
        onSelect: (id) => {
          void choose(id);
        },
        ariaLabel: 'Available LiteLLM proxies',
      });
      nodes.push(listContainer);

      const selected = available.find((provider) => provider.id === current?.selected);
      const dashboardUrl = httpUrl(selected?.url);
      if (dashboardUrl) {
        const actions = document.createElement('div');
        actions.className = 'llu-dashboard';
        mountButton(actions, {
          label: 'Open LiteLLM dashboard ↗',
          variant: 'outline',
          size: 'sm',
          onClick: () => {
            void openDashboard(dashboardUrl);
          },
        });
        nodes.push(actions);
      }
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

    const noticeBanner = document.createElement('div');
    noticeBanner.className = 'llu-notice';
    mountBanner(noticeBanner, {
      tone: 'info',
      title: 'Changes apply on the next Usage refresh',
      body: 'The native Usage card updates on its own schedule (up to 3 minutes).',
    });
    nodes.push(noticeBanner);

    root.replaceChildren(page(nodes));
  }

  async function openDashboard(url: string): Promise<void> {
    try {
      await host.openUrl(url);
    } catch {
      // Opening a browser tab is best-effort.
    }
  }

  function header(): HTMLElement {
    const wrapper = document.createElement('header');
    wrapper.className = 'llu-header';
    const text = document.createElement('div');
    text.className = 'llu-header-text';
    text.append(
      element('h1', 'llu-title', 'LiteLLM Usage'),
      element('p', 'llu-description', 'Choose which LiteLLM proxy the native Usage section shows.'),
    );
    const actions = document.createElement('div');
    actions.className = 'llu-header-actions';
    mountButton(actions, {
      label: 'Refresh',
      variant: 'outline',
      size: 'sm',
      loading,
      onClick: () => {
        void load();
      },
    });
    wrapper.append(text, actions);
    return wrapper;
  }

  function providerItem(provider: PickerProvider): ListItem {
    const parts: string[] = [];
    if (provider.url) parts.push(provider.url);
    if (typeof provider.spend === 'number' && Number.isFinite(provider.spend)) {
      parts.push(`key spend ${formatUsd(provider.spend)}`);
    }
    const subtitle = parts.join(' · ');
    return {
      id: provider.id,
      title: provider.name,
      ...(subtitle ? { subtitle } : {}),
      badge: budgetBadge(provider),
    };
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

function budgetBadge(provider: PickerProvider): { label: string; tone: Tone } {
  let highest: { period: PickerBudgetPeriod; usedPercent: number } | null = null;
  if (provider.budgets) {
    for (const period of BUDGET_ORDER) {
      const budget = provider.budgets[period];
      if (!budget || !Number.isFinite(budget.usedPercent)) continue;
      if (highest === null || budget.usedPercent > highest.usedPercent) {
        highest = { period, usedPercent: budget.usedPercent };
      }
    }
  }
  if (highest === null) return { label: 'no budgets', tone: 'neutral' };
  const pct = Math.round(highest.usedPercent);
  const tone: Tone = pct >= 80 ? 'error' : pct >= 50 ? 'warning' : 'info';
  return { label: `${BUDGET_SHORT[highest.period]} ${pct}%`, tone };
}

function errorMessage(cause: unknown): string {
  const code =
    cause instanceof HostRequestError
      ? cause.code
      : cause !== null && typeof cause === 'object' && typeof (cause as { code?: unknown }).code === 'string'
        ? (cause as { code: string }).code
        : null;
  if (code === 'NO_SERVICE' || code === 'NOT_GRANTED') {
    return 'Allow the local service in Settings → Extensions.';
  }
  if (code === 'SERVICE_FAILED') {
    return 'The local service failed to start. Try again or check its log in Settings → Extensions.';
  }
  if (code === 'HOST_TIMEOUT' || code === 'HOST_UNAVAILABLE' || code === 'REQUEST_FAILED') {
    return 'OpenChamber could not reach the local service.';
  }
  if (cause instanceof Error) return cause.message;
  if (cause !== null && typeof cause === 'object' && typeof (cause as { message?: unknown }).message === 'string') {
    return (cause as { message: string }).message;
  }
  return String(cause);
}

function httpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** USD with two decimals, four under a cent, and a plain `$0.00` for zero. */
function formatUsd(value: number): string {
  if (value === 0) return '$0.00';
  const decimals = Math.abs(value) < 0.01 ? 4 : 2;
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function page(children: Node[]): HTMLDivElement {
  const container = document.createElement('div');
  container.className = 'llu-page';
  container.append(...children);
  return container;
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

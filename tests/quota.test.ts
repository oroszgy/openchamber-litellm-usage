import { expect, test } from 'bun:test';
import { buildQuotaData, formatUsd, noTargetData, usedPercent } from '../service/quota';

test('formatUsd uses two decimals, four only under a cent, and $0.00 for zero', () => {
  expect(formatUsd(1536.61)).toBe('$1,536.61');
  expect(formatUsd(12.5)).toBe('$12.50');
  expect(formatUsd(0.1234)).toBe('$0.12');
  expect(formatUsd(0.005)).toBe('$0.0050');
  expect(formatUsd(0)).toBe('$0.00');
  expect(formatUsd(1)).toBe('$1.00');
});

test('usedPercent rounds, clamps and handles a zero cap', () => {
  expect(usedPercent({ cap: 3, spend: 1 })).toBe(33);
  expect(usedPercent({ cap: 0, spend: 0 })).toBe(0);
  expect(usedPercent({ cap: 0, spend: 1 })).toBe(100);
  expect(usedPercent({ cap: 10, spend: 20 })).toBe(100);
});

test('rolling spend becomes native valueLabel windows with no percent', () => {
  const data = buildQuotaData('LiteLLM DEV', {
    rolling: { day: 1.2, week: 8.4, month: 21 },
  });
  expect(data).toEqual({
    ok: true,
    configured: true,
    planLabel: 'LiteLLM DEV',
    usage: {
      windows: {
        Today: { usedPercent: null, valueLabel: '$1.20' },
        'Last 7 days': { usedPercent: null, valueLabel: '$8.40' },
        'Last 30 days': { usedPercent: null, valueLabel: '$21.00' },
      },
    },
  });
});

test('budget windows win over rolling and carry resetAt when present', () => {
  const data = buildQuotaData('LiteLLM', {
    rolling: { day: 0, week: 18, month: 21 },
    budgets: {
      day: { cap: 10, spend: 8.4, resetAt: 1790000000000 },
      month: { cap: 100, spend: 21 },
    },
  });
  expect(data.usage?.windows).toEqual({
    Today: {
      usedPercent: 84,
      resetAt: 1790000000000,
      value: { kind: 'spend', spent: 8.4, limit: 10 },
    },
    'Last 7 days': { usedPercent: null, valueLabel: '$18.00' },
    'Last 30 days': {
      usedPercent: 21,
      value: { kind: 'spend', spent: 21, limit: 100 },
    },
  });
});

test('a lifetime cap appends a Total window', () => {
  const data = buildQuotaData('LiteLLM', {
    rolling: { day: 0, week: 0, month: 0 },
    budgets: { total: { cap: 100, spend: 42 } },
  });
  expect(data.usage?.windows.Total).toEqual({
    usedPercent: 42,
    value: { kind: 'spend', spent: 42, limit: 100 },
  });
});

test('a zero cap has a null limit and negative spend clamps to zero', () => {
  const data = buildQuotaData('LiteLLM', {
    budgets: { day: { cap: 0, spend: -5 } },
  });
  expect(data.usage?.windows.Today).toEqual({
    usedPercent: 0,
    value: { kind: 'spend', spent: 0, limit: null },
  });
});

test('no rolling and no budgets falls back to local rolling rows plus key spend', () => {
  const data = buildQuotaData('LiteLLM', {
    spend: 60.037,
    localRolling: { day: 4.2, week: 7.7, month: 17.7 },
    notice: 'Rolling spend is unavailable for this key.',
  });
  expect(data.ok).toBe(true);
  expect(data.usage).toEqual({
    windows: {
      'Today (local)': { usedPercent: null, valueLabel: '$4.20' },
      'Last 7 days (local)': { usedPercent: null, valueLabel: '$7.70' },
      'Last 30 days (local)': { usedPercent: null, valueLabel: '$17.70' },
      Spend: { usedPercent: null, valueLabel: '$60.04' },
    },
  });
});

test('rolling rows from spend logs keep the cumulative Spend row', () => {
  const data = buildQuotaData('LiteLLM', {
    spend: 60.04,
    includeSpend: true,
    rolling: { day: 5.5, week: 44.8, month: 44.8 },
  });
  expect(data.usage?.windows).toEqual({
    Today: { usedPercent: null, valueLabel: '$5.50' },
    'Last 7 days': { usedPercent: null, valueLabel: '$44.80' },
    'Last 30 days': { usedPercent: null, valueLabel: '$44.80' },
    Spend: { usedPercent: null, valueLabel: '$60.04' },
  });
});

test('no rolling, no local history and no budgets falls back to the key spend row', () => {
  const data = buildQuotaData('LiteLLM', {
    spend: 60.037,
    notice: 'Rolling spend is unavailable for this key.',
  });
  expect(data.ok).toBe(true);
  expect(data.usage).toEqual({
    windows: { Spend: { usedPercent: null, valueLabel: '$60.04' } },
  });
});

test('no rolling, no budgets and no spend is an empty windows object, not an error', () => {
  const data = buildQuotaData('LiteLLM', { notice: 'Rolling spend is unavailable for this key.' });
  expect(data.ok).toBe(true);
  expect(data.usage).toEqual({ windows: {} });
});

test('planLabel is truncated to the host label limit', () => {
  const data = buildQuotaData('x'.repeat(200), { rolling: { day: 0, week: 0, month: 0 } });
  expect(data.planLabel?.length).toBe(128);
});

test('noTargetData is a configured error with a bounded message', () => {
  expect(noTargetData('No usable LiteLLM proxy found.')).toEqual({
    ok: false,
    configured: true,
    error: 'No usable LiteLLM proxy found.',
    usage: null,
  });
  expect(noTargetData('x'.repeat(5000)).error?.length).toBe(2000);
});

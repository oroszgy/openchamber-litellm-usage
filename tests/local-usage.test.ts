import { expect, test } from 'bun:test';
import { readLocalRolling } from '../service/local-usage';

function history(days: Record<string, Array<{ providerID: string; cost: number }>>): string {
  const out: Record<string, unknown> = {};
  for (const [date, models] of Object.entries(days)) {
    out[date] = {
      projectA: { models },
    };
  }
  return JSON.stringify({ version: 1, days: out });
}

test('sums the selected provider cost for today and the trailing 7 and 30 days', () => {
  const text = history({
    '2026-10-09': [
      { providerID: 'litellm_stagin', cost: 4.2 },
      { providerID: 'opencode-go', cost: 99 },
    ],
    '2026-10-08': [{ providerID: 'litellm_stagin', cost: 1.5 }],
    '2026-10-03': [{ providerID: 'litellm_stagin', cost: 2.0 }],
    '2026-09-20': [{ providerID: 'litellm_stagin', cost: 10 }],
    '2026-09-01': [{ providerID: 'litellm_stagin', cost: 50 }],
  });
  expect(readLocalRolling(text, 'litellm_stagin', '2026-10-09')).toEqual({
    day: 4.2,
    week: 7.7,
    month: 17.7,
  });
});

test('returns null when the selected provider has no usage-history entries', () => {
  const text = history({
    '2026-10-09': [{ providerID: 'opencode-go', cost: 99 }],
  });
  expect(readLocalRolling(text, 'litellm_stagin', '2026-10-09')).toBeNull();
});

test('keeps a zero-cost provider entry as zero rows', () => {
  const text = history({
    '2026-10-09': [{ providerID: 'litellm_stagin', cost: 0 }],
  });
  expect(readLocalRolling(text, 'litellm_stagin', '2026-10-09')).toEqual({
    day: 0,
    week: 0,
    month: 0,
  });
});

test('a missing or malformed history is no fallback, not an error', () => {
  expect(readLocalRolling(null, 'litellm_stagin', '2026-10-09')).toBeNull();
  expect(readLocalRolling('not json', 'litellm_stagin', '2026-10-09')).toBeNull();
  expect(readLocalRolling('{"days": null}', 'litellm_stagin', '2026-10-09')).toBeNull();
});

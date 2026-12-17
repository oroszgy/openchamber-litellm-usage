/**
 * Approximate rolling spend from OpenChamber's local usage history, used only
 * when LiteLLM's own activity endpoint is unavailable for the key.
 *
 * OpenChamber records each day's model costs under `days[date][project].models`
 * in `usage-history.json`, keyed by provider id. This sums the selected
 * provider's cost for today and the trailing 7/30 days.
 */
import { shiftDate } from './dates.ts';
import type { Rolling } from './litellm.ts';

type UsageModel = { providerID?: unknown; cost?: unknown };
type UsageProject = { models?: unknown };
type UsageDay = Record<string, UsageProject>;
type UsageHistory = { days?: unknown };

export function readLocalRolling(
  text: string | null,
  providerId: string,
  today: string,
): Rolling | null {
  if (!text) return null;
  let parsed: UsageHistory;
  try {
    parsed = JSON.parse(text) as UsageHistory;
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || parsed.days === null || typeof parsed.days !== 'object') {
    return null;
  }

  const byDate = new Map<string, number>();
  let found = false;
  for (const [date, projects] of Object.entries(parsed.days as Record<string, unknown>)) {
    if (projects === null || typeof projects !== 'object') continue;
    let total = 0;
    for (const project of Object.values(projects as UsageDay)) {
      if (project === null || typeof project !== 'object' || !Array.isArray(project.models)) continue;
      for (const model of project.models as UsageModel[]) {
        if (model === null || typeof model !== 'object' || model.providerID !== providerId) continue;
        found = true;
        if (typeof model.cost === 'number' && Number.isFinite(model.cost)) total += model.cost;
      }
    }
    byDate.set(date, (byDate.get(date) ?? 0) + total);
  }
  if (!found) return null;

  const weekStart = shiftDate(today, -6);
  const monthStart = shiftDate(today, -29);
  let day = 0;
  let week = 0;
  let month = 0;
  for (const [date, cost] of byDate) {
    if (date === today) day += cost;
    if (date >= weekStart && date <= today) week += cost;
    if (date >= monthStart && date <= today) month += cost;
  }
  return { day, week, month };
}

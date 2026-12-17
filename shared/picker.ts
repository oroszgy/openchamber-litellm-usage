/**
 * The picker page ↔ service HTTP contract. Types only, erased from both
 * bundles.
 */
import type { ExclusionCode } from './exclusions.ts';

/** Which of the key's own budget windows a picker summary describes. */
export type PickerBudgetPeriod = 'day' | 'week' | 'month' | 'total';

/** A budget window as shown in the picker: used share and reset time. */
export type PickerBudget = {
  usedPercent: number;
  resetAt?: number;
};

export type PickerProvider = {
  id: string;
  name: string;
  state: 'available' | 'unavailable';
  code?: ExclusionCode;
  /** Management API base, with credentials/query/fragment stripped; available only. */
  url?: string;
  /** The key's own cumulative spend from `/key/info`; available only. */
  spend?: number;
  /** The key's own budget windows by period; available only. */
  budgets?: Partial<Record<PickerBudgetPeriod, PickerBudget>>;
};

/** `GET /providers`: every candidate, with the effective selection. */
export type PickerProvidersResponse = {
  selected: string | null;
  providers: PickerProvider[];
};

/** `POST /selection` answer. */
export type PickerSelectionResponse = { selected: string };

/** Service event topic sent after the stored selection changes. */
export type PickerSelectionEvent = { selected: string };

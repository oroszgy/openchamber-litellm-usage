/**
 * The picker page ↔ service HTTP contract. Types only, erased from both
 * bundles.
 */
import type { ExclusionCode } from './exclusions.ts';

export type PickerProvider = {
  id: string;
  name: string;
  state: 'available' | 'unavailable';
  code?: ExclusionCode;
};

/** `GET /providers`: every candidate, with the effective selection. */
export type PickerProvidersResponse = {
  selected: string | null;
  providers: PickerProvider[];
};

/** `POST /selection` answer. */
export type PickerSelectionResponse = { selected: string };

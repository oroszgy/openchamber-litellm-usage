# 6. Structured spend values and a native picker page

- **Status**: Accepted — implemented
- **Date**: 2026-12-17
- **Supersedes**: the spend/cap-detail, `planLabel`-visibility and picker-page
  notes of [ADR-0005](0005-native-usage-provider.md), and the "no spend/cap
  detail" note of [ADR-0004](0004-narrow-to-one-key-and-key-budget-windows.md).

## Context

ADR-0005 moved the extension into OpenChamber's native Usage provider role. It
accepted two host limitations that no longer apply:

- Budget windows were sent as `usedPercent` only, so the Usage page showed just
  a percentage and reset time. OpenChamber's quota contract also accepts a
  structured `value: { kind: 'spend', spent, limit }` on each window; the host
  formats it in the user's locale and, on the Usage page, renders
  `$spent of $limit` with the progress bar. Work Status rows still prefer the
  percentage when `usedPercent` is present.
- The picker page was a minimal desktop-only list. The OpenChamber SDK offers a
  plain-DOM UI kit matching the host's controls, mobile pages
  (`page.mobile: true`), `toast`/`openUrl`, `onServiceEvent`, and a service-host
  `needsConfiguration` note. LiteLLM's `/key/info` probe already returns key
  spend and budget windows for every confirmed target, so the picker can show
  those details without another network call. In OpenChamber 2.10.2+ the host
  also shows `planLabel` in the Work Status card header.

## Decision

- **Structured spend values.** Budget windows carry
  `value: { kind: 'spend', spent, limit }` alongside `usedPercent` and
  `resetAt`; a non-positive cap becomes `null`. Rolling-spend rows keep
  `valueLabel` formatted USD. The Usage page headline becomes `$spent of
  $limit`; Work Status rows keep their percentage and reset time.
- **Picker page.** Add `page.mobile: true` and rebuild the page on
  `@openchamber/sdk/ui`. Each available proxy shows its sanitized management
  root, key spend and tightest budget badge. Add Refresh, a dashboard link
  through `host.openUrl`, a toast after selecting, actionable host-error
  messages, and service-event reloads when another picker changes the
  selection.
- **Service host integration.** The service emits `selection` after persisting
  a choice and sets/clears the host's configuration note (`needsConfiguration`)
  when no usable target exists or the OpenCode config cannot be read. Both are
  best-effort: a host error never fails the HTTP response.
- **Scope unchanged.** One selected key on one proxy, key budget windows only;
  no per-model budgets, team/member budgets, notifications or custom status
  section.

## Consequences

- Budget rows show `$spent of $cap` on the Usage page again, but only through
  the host's own structured value and formatting; Work Status stays a
  percentage.
- The picker exposes only the management root, key spend and normalized budget
  percentages/reset times — never the virtual key or raw LiteLLM budget data.
- On the phone the picker is reachable from the More menu and opens full
  screen.
- Configuration problems are visible under Settings → Extensions even when the
  native Usage card is not open.
- The extension remains compatible with OpenChamber 2.10.1; the `planLabel` line
  in the Work Status card header and some host-integration niceties depend on
  newer hosts and degrade silently.

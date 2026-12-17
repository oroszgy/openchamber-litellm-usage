# Changelog

All notable, user-observable changes to this extension are recorded here. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
version follows [Semantic Versioning](https://semver.org/) — minor for a feature,
patch for a fix. The bump and the entry land in the same commit as the change; see
the Versioning section of `AGENTS.md`.

## 0.6.1 — 2026-12-17

### Changed

- The native Usage card is now named **LiteLLM** instead of **LiteLLM Usage**,
  so the word “Usage” is not repeated inside the Usage section. The extension
  page and the extension itself keep the **LiteLLM Usage** name.

## 0.6.0 — 2026-12-17

### Added

- **Spend/cap detail on the Usage page.** Budget-window rows now send the
  host's native structured spend value, so the Usage page shows
  `$spent of $limit` (formatted in your locale) with the progress bar and reset
  time. Work Status rows keep the percentage and reset time.
- **Picker page details and mobile support.** The extension page now works on
  the phone, shows each proxy's management URL, key spend and tightest budget
  badge, has a **Refresh** button, opens the selected proxy's dashboard via
  OpenChamber's browser panel, reports selection through a host toast, and
  stays in sync across open picker pages.
- **Setup visibility.** When no usable LiteLLM proxy exists or OpenCode's
  config cannot be read, Settings → Extensions shows a **Needs setup** note
  until the service can read a usable proxy.

### Changed

- The picker page now uses OpenChamber's guest UI kit and actionable host-error
  messages instead of hand-rolled controls and generic failures.
- README, ADR-0005 and the glossary updated for structured spend values,
  `planLabel` in the Work Status card header on OpenChamber 2.10.2+, and the
  picker behavior (see ADR-0006).

## 0.5.0 — 2026-12-17

### Added

- **Native Usage provider.** LiteLLM figures now appear inside OpenChamber's
  native **Usage** section as a **LiteLLM Usage** card (Work Status and the full
  Usage page), using the host's rows, typography, spacing, status colours and
  reset text. Requires OpenChamber **2.10.1+**.
- **Proxy picker page.** Sidebar → Extension pages → **LiteLLM Usage** lets you
  choose among enabled, confirmed LiteLLM proxies. Unavailable and disabled
  candidates stay listed muted with their reason; the choice is persisted in the
  service's data dir, falling back to the default usable proxy.
- **OpenCode 2 credentials.** Keys fall back to OpenCode 2's read-only
  `opencode.db` `credential` table after inline config and `auth.json`.
- **Reset times.** Budget-window rows show LiteLLM's per-window reset time via
  the host's native `resetAt` (e.g. `Last 7 days  Mon 01:00  4%`).
- **Rolling spend fallback.** If `/user/daily/activity` is unavailable (e.g. a
  service-account key blocked from user analytics), real daily totals come from
  LiteLLM's `/spend/logs` for the key, plus a `Spend` row with the key's
  cumulative `spend` from `/key/info`. If `/spend/logs` is also unavailable and
  the key has no budget windows, `Today/Last 7 days/Last 30 days (local)` are
  approximated from OpenChamber's `usage-history.json` (or `Spend` alone when
  the history has no entry), instead of “No rate limits reported.”

### Changed

- Rolling spend is passed as native `valueLabel` windows; budget-window rows
  show only the percentage and tone. `planLabel` carries the selected proxy's
  name to the Usage page header.
- `disabled_providers` is honored: those providers are excluded before probing.
  Unavailable candidates are omitted from the native card (host default), logged
  with their reason, and listed muted on the picker page.
- The extension icon is now the official LiteLLM monogram in black/white
  (`icon.svg` / `icon-dark.svg`).

### Removed

- The custom Work Status **LiteLLM Usage** section, its iframe, CSS and service
  routes, and the header provider select.
- The `$spend of $cap` detail beside budget percentages.

## 0.4.0 — 2026-10-29

### Added

- **Provider picker.** When more than one LiteLLM target is confirmed, a select
  beside the section title chooses which proxy to monitor. The choice is
  remembered per server; with one target there is no picker.
- **Quota usage.** When the key has its own daily, weekly or monthly budget
  window, its row shows the percentage used and the window's spend and cap,
  e.g. `Today  $8.40 of $10.00  84%`. The 50% / 80% tone matches the native
  Usage section.
- A **`Total` row** for a lifetime cap (`max_budget` with no duration).

### Changed

- The section now uses the native Work Status row metrics: 28 px rows, 13 px
  text, a muted label, a right-aligned tabular value, the same status colours,
  and no second horizontal inset inside the host's `mx-1`.
- Zero renders as `$0.00`; four decimals are kept only for a nonzero amount under
  `$0.01`.
- The service reads **every page** of `/user/daily/activity` and sums the parts
  of a day that span pages, so the 30-day total is a real 30-day total.

### Removed

- The **lifetime/window spend toggle** and its stored preference. The section
  shows rolling spend and key budget windows only.
- Team and member budgets, remaining budget, reset dates, soft budgets,
  per-model and TPM/RPM limits.
- The unconfirmed-candidate list. Only confirmed targets cross the wire; the
  service logs why a candidate was not confirmed.

## 0.3.0 — 2026-10-16

### Added

- Recognize the proxy by **probing** it (`GET /key/info`) instead of by name, so
  a provider added through OpenChamber's own UI is found wherever OpenCode keeps
  it — including `<project>/.opencode/` and the `$OPENCODE_CONFIG` file — and a
  typo in its id or name no longer hides a working proxy.
- List the candidates the probe **did not** confirm, each with the reason
  (`no key`, `rejected the key`, `did not answer /key/info`, `could not be
  reached`, `unexpected response`), in place of the bare "no provider" hint.
- Resolve `{env:NAME}` and `{file:path}` key references in a provider's
  `apiKey`, and honour `$OPENCODE_CONFIG_DIR`.

### Changed

- Read config layers in OpenCode's own precedence — `user < project <
  $OPENCODE_CONFIG` — so a managed or custom entry wins over the project, and a
  provider is read from `.opencode/opencode.json` as well as the project root.
- `/usage` re-uses the probe's read, so it makes one LiteLLM call on the happy
  path. The precise `unauthorized`, `unsupported_proxy` and `provider_unreachable`
  codes now describe an unconfirmed candidate on `/providers`; a proxy that is
  down reads as "no provider" plus the reason.

## 0.2.1 — 2026-10-12

### Fixed

- Stop the figures flickering while a session is active. The section now
  refreshes **in place** when the host reports a session or theme change — the
  current figures stay until the new ones arrive, a burst of host pushes
  collapses into a single request, and a failed refresh keeps the last figures
  rather than replacing them with an error.

## 0.2.0 — 2026-10-12

First public release.

- Show **rolling spend** — today, the last 7 days and the last 30 days, each a
  local calendar day — from the key's daily activity, always visible.
- Hide the key's spend figure behind a persisted **Show/Hide** toggle, revealed as
  **Lifetime spend** on an unbudgeted key and **Spend** when the key carries a
  budget window.
- Discover the proxy's URL and key from OpenCode's own provider config, with no
  credential form, and read it read-only.
- Report a present but unreadable OpenCode config as a fatal `config_read_error`
  rather than silently finding no provider.
- Match OpenChamber's default typography and theme tokens in the section.

## 0.1.0 — 2026-10-08

- Scaffold the extension: manifest (status section + local service), the Work
  Status frame, and the service loopback shell.

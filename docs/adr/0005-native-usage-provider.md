# 5. Native Usage provider only

- **Status**: Accepted — implemented; superseded in part by
  [ADR-0006](0006-structured-spend-and-picker-integration.md) (structured spend
  values, `planLabel` visibility and the picker page)
- **Date**: 2026-12-17
- **Supersedes**: the custom Work Status section, header picker, row metrics,
  spend/cap detail and "no reset dates" parts of
  [ADR-0004](0004-narrow-to-one-key-and-key-budget-windows.md); the guest-side
  unconfirmed-candidate privacy stance of
  [ADR-0003](0003-probe-gated-discovery.md) for the picker page; and the
  header-select picker note in
  [ADR-0001](0001-discover-provider-from-opencode-config.md).

## Context

The extension drew its own Work Status **LiteLLM Usage** section in a sandboxed
iframe. Matching the host's native rows by hand never quite matched fonts,
indent, spacing or behaviour.

OpenChamber 2.10.1 adds a supported **Usage provider** role:
`contributes.service.provides: ["quota"]` plus `contributes.quota`, answered by
the extension's local service at `POST /quota` (`usage.read`). The host draws
the extension's card inside its native Usage section — Work Status, the Usage
page, header, phone and tray — using its own row components, styles, tones and
reset formatting.

The role has constraints: one extension is one provider card (`ext-<panel.id>`)
with a static manifest name and icon; `windows` keys double as displayed row
labels and must be unique; the native card has no multi-proxy picker and no
per-row spend/cap detail; `planLabel` is rendered only on the Usage page header;
quota fetches carry no project directory.

On the target machine the second LiteLLM provider's key lived only in OpenCode
2's SQLite credential store (`opencode.db`, `credential` table), not in config
or `auth.json`; and OpenCode's `disabled_providers` listed the other provider.

## Decision

**Use the host's native Usage provider role exclusively.** Remove the custom
status section, its iframe, CSS, build and service routes.

- **Rows.** One selected proxy's rolling spend maps to native windows keyed
  `Today`, `Last 7 days`, `Last 30 days` with `usedPercent: null` and
  `valueLabel` formatted USD. Key budget windows replace their period's row
  with `usedPercent` (percent only — no `$spend of $cap` detail) and `resetAt`
  from LiteLLM's `reset_at` / `budget_reset_at`. A lifetime cap is a `Total`
  row. Other durations stay ignored. If `/user/daily/activity` is unavailable
  (no `user_id`, route forbidden, or LiteLLM blocks service-account keys from
  user analytics), `GET /spend/logs?api_key=<sha256>&start_date=…&end_date=…`
  supplies LiteLLM's daily totals, shown with a cumulative `Spend` row from
  `info.spend`. If `/spend/logs` is also unavailable and no budget window
  exists, approximate `Today/Last 7 days/Last 30 days (local)` rows are summed
  from OpenChamber's local `usage-history.json` for the selected provider, plus
  `Spend` (or `Spend` alone when the history has no entry). `planLabel` carries
  the selected proxy name; Work Status rows carry no proxy name.
- **Selection.** Add a full-screen `page` (Sidebar → Extension pages → LiteLLM
  Usage). It lists usable targets selectable by name and unavailable/disabled
  candidates muted with their reason. The choice is persisted by the service in
  `OPENCHAMBER_SERVICE_DATA_DIR/selection.json`; if the stored id is no longer
  usable the service falls back to the usable target closest to `litellm`.
- **Discovery.** Read user-level OpenCode config layers (no directory), keys
  from inline config → `auth.json` → read-only OpenCode 2 `opencode.db`
  `credential` table. Honor `disabled_providers` by excluding those candidates
  before probing. Only enabled, probe-confirmed targets are usable; unavailable
  candidates are omitted from the native card (host default: no disabled row),
  logged, and listed muted on the picker page. With no usable target the card
  shows the collected reasons as its error.
- **Host floor.** Require OpenChamber ≥ 2.10.1 and upgrade `@openchamber/sdk` to
  2.10.1; the role does not exist in older hosts or SDK 2.1.x.

## Consequences

- Native rows and behaviour come from the host; no custom row styling to drift.
- The custom section and header select are gone. The selected proxy is visible
  on the picker page and as `planLabel` on the Usage page, not in Work Status.
- One proxy at a time; showing several would require multiple extension
  packages, and enumerating them inside one card conflicts with unique row keys.
- Spend/cap detail is lost; only percentages, reset times and rolling amounts
  remain.
- Project-local provider config is not read by quota fetches; only user-level
  layers are.
- The service reads another application's SQLite credential store (read-only),
  within the existing same-user trust boundary, and writes only its selection
  file.
- A key restricted by LiteLLM from calling `/key/info` cannot be read (`key
  rejected`), even if its LLM routes work.

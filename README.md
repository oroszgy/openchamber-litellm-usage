# <picture><source media="(prefers-color-scheme: dark)" srcset="icon-dark.svg"><img src="icon.svg" alt="" width="32" height="32"></picture> LiteLLM Usage for OpenChamber

An [OpenChamber](https://openchamber.dev) extension that shows your self-hosted
[LiteLLM](https://docs.litellm.ai) proxy's spend **inside OpenChamber's native
Usage section** — the same section that shows OpenCode Go, OpenRouter and the
other providers, in Work Status and on the full Usage page. It also adds a
**LiteLLM Usage** extension page (Sidebar → Extension pages) to choose which
LiteLLM proxy is shown.

## Features

- **Native figures** — a **LiteLLM Usage** provider card in OpenChamber's Usage
  section, with the host's own rows, typography, spacing, indentation, status
  colours, reset text and 50% / 80% tones.
- **Rolling spend** — today, the last 7 days and the last 30 days, each totalled
  over your local calendar days, shown as native `valueLabel` amounts.
- **Key budget windows** — when the key has its own budget window, its Usage
  page row shows the spent amount against the cap (`$1.20 of $30.00`) with the
  progress bar and, when the proxy reports it, the reset time; Work Status rows
  show the percentage and reset time, e.g. `Last 7 days  Mon 01:00  4%`.
- **Rolling fallback** — if the key cannot read `/user/daily/activity` (no
  `user_id`, route forbidden, or a service-account key blocked from user
  analytics), daily totals come from LiteLLM's `/spend/logs` for the key, plus a
  `Spend` row with the key's cumulative `spend` from `/key/info`. If
  `/spend/logs` is also unavailable, `Today (local)`, `Last 7 days (local)` and
  `Last 30 days (local)` are approximated from OpenChamber's local
  `usage-history.json` (OpenCode usage on this machine, not LiteLLM's totals
  across clients).
- **Pick your proxy** — the **LiteLLM Usage** extension page (desktop and
  phone) lists enabled, confirmed LiteLLM targets with their management URL,
  key spend and tightest budget badge; disabled and unconfirmed candidates stay
  visible muted with their reason. Refresh re-probes providers, the selected
  proxy's dashboard opens in OpenChamber's browser panel when available, and
  the selection is remembered in the service's data dir. Open picker pages stay
  in sync when the selection changes.
- **Zero configuration** — the proxy's URL and key are read from the OpenCode
  provider you already use, including OpenCode 2's credential store, so there is
  nothing to paste.
- **Read-only** — the extension only ever reads LiteLLM; it never writes to it.
  Its only local write is the selected proxy id.
- **Setup visibility** — when no usable LiteLLM proxy is found or OpenCode's
  config cannot be read, OpenChamber's Settings → Extensions card shows a
  **Needs setup** note; it clears once a usable proxy answers.

> **Key windows only.** The card shows rolling spend and the key's own
> daily/weekly/monthly/total budget windows. Team and member budgets, remaining
> budget, soft budgets, per-model or TPM/RPM limits are not shown.

## Install

The extension needs OpenChamber **2.10.1 or newer** (it uses the host's Usage
provider role). In OpenChamber, open **Settings → Extensions**, paste this
repository's URL into **Folder, ZIP, or URL**, and choose **Add**:

```
https://github.com/oroszgy/openchamber-litellm-usage
```

Approve the extension and **allow its local service**. A **LiteLLM Usage** card
then joins the native **Usage** section (make sure that section is enabled and
expanded in Work Status), and **LiteLLM Usage** appears under **Extension
pages** (on the phone, in the sessions list’s **More** menu). Installed from a
git URL, the extension updates itself: when the
version bumps, the card offers **Update**. Add a release tag to the URL to pin
one, for example `#v0.6.0`.

The built bundles (`service/main.js`, `page/main.js`) ship in the repository,
because OpenChamber never compiles an extension. To run a checkout instead, build
it and install the folder — see [Development](#development).

## How it finds your proxy

There is no credential form. The extension reads the proxy **base URL** and
**virtual key** from OpenCode's own configuration, so a user who already calls
the proxy from OpenCode — including one added through OpenChamber's provider UI —
gets the Usage card working with no new input.

- **Config layers.** Quota fetches carry no project directory, so discovery reads
  OpenCode's user-level config as `.json` and `.jsonc`: the global
  `~/.config/opencode/opencode.json(c)` (or `$OPENCODE_CONFIG_DIR`) and then
  `$OPENCODE_CONFIG` (else OpenChamber's managed copy). The same provider id in
  a later source wins.
- **Keys.** A candidate's key is its inline `apiKey` in `options` (v1) or
  `settings` (v2), with `{env:NAME}` and `{file:path}` references resolved; then
  OpenCode's `auth.json` entry `<id>.key`; then OpenCode 2's credential store
  `~/.local/share/opencode/opencode.db` (`credential` table, active
  `{type:"key"}` value), read read-only.
- **Disabled providers.** A provider listed in OpenCode's `disabled_providers`
  is excluded before probing.
- **Probe.** A candidate is used only if `GET <management-root>/key/info`
  confirms it is a LiteLLM proxy. Unconfirmed candidates stay out of the native
  card; the picker page lists them muted with the reason (`no API key`, `key
  rejected`, `could not be reached`, …) and the service logs why. A proxy that
  answers `/key/info` but restricts it (for example a key limited to the LLM
  routes) reads as `key rejected`.
- **Selection.** The picker page stores the chosen provider id in the service's
  `OPENCHAMBER_SERVICE_DATA_DIR/selection.json`. If it is absent or no longer
  usable, the service uses the usable provider whose id is closest to `litellm`.
  With no usable provider, the native card shows the error and the reasons.

## How spend is read

- **Rolling spend** comes from `GET /user/daily/activity`, bucketed in the
  service over local calendar days. The endpoint pages at roughly 15 days and
  can split one day across pages, so the service reads every page and sums the
  buckets by date. When that endpoint is unavailable (including service-account
  keys LiteLLM blocks from user analytics), the service reads
  `GET /spend/logs?api_key=<sha256>&start_date=…&end_date=…`, whose daily rows
  are LiteLLM's own spend for the key.
- **Quota usage** comes from the key's own `GET /key/info`: the legacy
  `max_budget` + `budget_duration` window, and the multi-window `budget_limits`
  paired with `budget_limits_usage`. `24h`/`1d` maps to Today, `7d` to Last 7
  days, `30d`/`1mo` to Last 30 days. A `max_budget` with no duration is a
  separate `Total` row. Other durations, such as 5 hours, are not shown. When
  both forms cover a period, the tighter window wins. Budget windows also send
  the host's native structured spend value (`spent` and `limit`), so the Usage
  page formats `$spent of $limit` in your locale while the host keeps the
  threshold tones and progress bar; Work Status keeps the percentage.
- **Reset times** come from `budget_limits[].reset_at` and, for a legacy single
  budget, `info.budget_reset_at`, passed to the host as native `resetAt`.
- When LiteLLM rolling activity and `/spend/logs` are both unavailable and no
  budget window exists, the service reads
  `~/.config/openchamber/usage-history.json` and sums the selected provider's
  model costs for today and the trailing 7/30 days as `(local)` rows; the key's
  `info.spend` is shown as a `Spend` row. If the history has no entry for the
  provider, only `Spend` is shown.
- The key's `total_spend` is never read: LiteLLM does not backfill it, and it
  can disagree with the key's own `spend`.
- The service answers the host's `POST /quota` (`usage.read`) with native windows
  keyed `Today`, `Last 7 days`, `Last 30 days` and `Total`; `planLabel` carries
  the selected proxy's configured name. The Usage page header shows
  `Plan: <name>`, and OpenChamber 2.10.2+ also draws that plan label in the
  Work Status card header; the rows themselves carry no proxy name. The picker
  page shows the current choice.
- The picker's `GET /providers` answer enriches each available proxy with its
  sanitized management root, key spend and normalized budget percentages/reset
  times from the probe; the virtual key and raw budget caps never cross the
  wire. Saving a selection emits a `selection` service event, and the service
  keeps OpenChamber's configuration note in sync when no usable proxy exists or
  the config cannot be read.

## Security

- **The key stays with the service, not the page.** The sandboxed extension page
  never receives the proxy key. A host-spawned local service reads the config and
  credentials, attaches the key to each LiteLLM request, and returns only
  normalised figures.
- **The service is local.** It binds loopback and requires the host-issued bearer
  on **every** route (including `/health`), so nothing else on the machine can
  use it as an open relay.
- **It reads another application's credential files at rest** — OpenCode's
  config, `auth.json`, and OpenCode 2's SQLite credential table. This does not
  widen the local trust boundary: any process running as you can already read
  those files. The database is opened read-only.
- **Read-only toward LiteLLM.** The extension makes no LiteLLM writes.

## Limitations

- **Key windows only.** A key governed by a team or member budget shows its own
  spend and windows, but not the binding team/member quota.
- **One selected proxy at a time.** The native Usage card shows one LiteLLM target
  (chosen on the picker page); it does not aggregate several. `disabled_providers`
  is honored, so a disabled proxy does not appear as usable.
- **User-level config only.** Quota fetches carry no project directory, so
  project-local `opencode.json` providers are not read.
- **Work Status row names stay generic.** The native card is always named
  `LiteLLM Usage`; the active proxy appears as the card's `planLabel` on the
  Usage page and, on OpenChamber 2.10.2+, in the Work Status card header, and
  on the picker page — never in individual row labels.
- **Read on demand.** The host refreshes the card on its own Usage refresh
  cadence; the extension does not poll on a timer.
- **No history.** Only today, the last 7 days, the last 30 days and key windows
  are shown.
- **Route-restricted keys.** A key that LiteLLM does not allow to call
  `/key/info` (for example one limited to LLM routes) cannot be read and shows as
  `key rejected`.
- **Local fallback is approximate.** `(local)` rows come from OpenChamber's own
  usage history for this machine and provider; they are not LiteLLM's totals
  across clients. Real rolling rows use `/user/daily/activity` (needs a
  user-bound key) or `/spend/logs` (must be allowed for the key; LiteLLM rejects
  `/user/daily/activity` for service-account keys).

## Development

Development requires **[Bun](https://bun.sh) ≥ 1.4**. The exact version is pinned
in `packageManager` (`bun@1.4.0`): the committed bundles are produced by Bun's
bundler, whose output can change between releases, so the same version must
generate them.

```sh
bun install
bun run build    # regenerates the committed service/main.js and page/main.js
bun run check    # typecheck + build + tests
bun test
```

The bundles are generated by `bun run build` and committed, so the extension
installs straight from the repository URL. A source change must regenerate and
commit them; never hand-edit them. To iterate, point **Settings → Extensions** at
this folder once, then rebuild and reload.

The local service is a **long-lived process**, so reloading the page does not
reload it. After a change under `service/`, rebuild and then disable and re-enable
the extension (or restart OpenChamber); otherwise the card keeps talking to the
old service.

## License

[MIT](LICENSE) © 2026 György Orosz.

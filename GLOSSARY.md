# LiteLLM Usage

The OpenChamber extension that shows one selected LiteLLM virtual key's spend
inside OpenChamber's native Usage section: rolling day/week/month totals, and
the key's own budget windows when it has them.

Team and member budgets, remaining budget, soft budgets and per-model budgets
are not part of the extension. The narrow scope is recorded in
[ADR-0004](docs/adr/0004-narrow-to-one-key-and-key-budget-windows.md) and its
native-Usage replacement in
[ADR-0005](docs/adr/0005-native-usage-provider.md).

## Language

**Spend**:
The amount spent in a period or in a budget window's current cycle.
_Avoid_: Usage, cost

**Key spend**:
The key's own cumulative `spend` reported by `/key/info`. Shown as a `Spend` row
only when rolling spend is unavailable and no budget window exists.
_Avoid_: Lifetime spend, total spend

**Rolling spend window**:
A trailing period — today, the last 7 days, the last 30 days, each a local
calendar day — over which spend is totalled for display. Distinct from a budget
window.
_Avoid_: Activity, report

**Spend logs**:
LiteLLM's `GET /spend/logs?api_key=<sha256>&start_date=…&end_date=…` daily
totals for a key, used as the rolling-spend source when
`/user/daily/activity` is unavailable.
_Avoid_: Activity logs

**Local rolling spend**:
An approximate rolling spend totalled from OpenChamber's local
`usage-history.json` for the selected provider, used only when LiteLLM's rolling
activity and spend logs are unavailable. Shown as `(local)` rows; it covers this
machine's OpenCode usage, not LiteLLM's totals across clients.
_Avoid_: Rolling spend window

**Budget window**:
A time-boxed spend cap on a virtual key that resets on its own schedule. Only
the key's own windows are shown.
_Avoid_: Rate limit, quota window

**Quota**:
The cap amount of a budget window, in USD.
_Avoid_: Limit, budget

**Quota used**:
The share of a budget window's quota spent in its current cycle, as a
percentage.
_Avoid_: Usage, burn

**Lifetime cap**:
A key's spend cap with no reset; a total, not a period. Shown as a separate
total row.
_Avoid_: Lifetime budget, total budget

**Unbudgeted key**:
A virtual key with neither a budget window nor a lifetime cap. Its card shows
rolling spend only.
_Avoid_: Unlimited key, no-limit key

**Virtual key**:
A LiteLLM-issued credential that identifies a caller and can read its own spend.
_Avoid_: Token, API key

**Provider**:
An entry in OpenCode's configuration naming a model endpoint; the extension
reads a LiteLLM provider's URL and key from it.
_Avoid_: Config, connection

**Candidate**:
A provider that might be a LiteLLM proxy, before a probe confirms it.
_Avoid_: Match, hit

**Disabled provider**:
A candidate whose OpenCode provider id is listed in OpenCode's
`disabled_providers`; it is excluded before probing.
_Avoid_: Unavailable provider

**Target**:
A candidate a probe has confirmed is a LiteLLM proxy, together with the virtual
key used to read it. A disabled candidate is never a target.
_Avoid_: Endpoint, upstream

**Unconfirmed candidate**:
A candidate the probe did not confirm. It stays out of the native Usage card,
appears muted with its reason on the picker page, and the service logs why.
_Avoid_: Rejected provider, failed provider

**Management root**:
The proxy's management-API base: the provider's `baseURL` with a trailing `/v1`
removed.
_Avoid_: API root, base URL

**Native Usage section**:
OpenChamber's own collapsible Usage section in Work Status, and the full Usage
page that shares its data. The extension contributes a card to it; there is no
separate Work Status section.
_Avoid_: Usage panel, status section

**Usage provider**:
The host role (`contributes.service.provides: ["quota"]` plus
`contributes.quota`) through which an extension's service feeds a card into the
native Usage section. The host's wire name for the role is `quota`.
_Avoid_: Quota provider, status section

**Usage card**:
The provider entry the host draws for the extension in the native Usage
section, named from the manifest (`LiteLLM Usage`). Its name and icon are
static; `planLabel` carries the selected proxy's name to the Usage page header
and, on OpenChamber 2.10.2+, the Work Status card header.
_Avoid_: Usage section, panel

**Selected proxy**:
The target whose figures the Usage card shows, chosen on the **LiteLLM Usage**
extension page and remembered by the service. One proxy is shown at a time.
_Avoid_: Default proxy, active provider

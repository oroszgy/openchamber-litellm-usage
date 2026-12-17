// service/main.ts
import { readFile as readFile2 } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = new WeakMap;
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== undefined)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1000));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_IDLE_MS = 10 * 60000;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_STATUS_MESSAGE_MAX = 200;
var SERVICE_HOST_TIMEOUT_MS = 30000;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
var MENTIONS_IDLE_MS = 10 * 60000;
class ServiceHostError extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
}
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== undefined)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === undefined ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark }),
    providerAccounts: {
      list: () => call("providerAccounts.list", {}).then(({ providers }) => providers),
      activate: (input) => call("providerAccounts.activate", input)
    }
  };
};
// node_modules/@openchamber/sdk/dist/file-editor.js
var patternExpressions = new Map;
// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
var HOST_PUSH_TYPES = new Set([
  "workspace",
  "shells",
  "knowledge",
  "ready",
  "directory",
  "session",
  "connection",
  "settings",
  "session-lifecycle",
  "item",
  "resolve",
  "action",
  "service-event",
  "status-control-event",
  "popover-closed",
  "file-open",
  "file-snapshot",
  "file-saved",
  "generate-late",
  "microphone-audio",
  "microphone-ended"
]);
// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
var QUOTA_PROVIDER_WIRE_VERSION = 1;
var QUOTA_PROVIDER_METHODS = ["usage.read"];
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
var isQuotaProviderMethod = (value) => QUOTA_PROVIDER_METHODS.some((method) => method === value);
var readQuotaProviderRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, method, provider, input } = wire;
  if (v !== QUOTA_PROVIDER_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (String(provider) !== provider || provider.length === 0)
    return null;
  if (String(method) !== method || !isQuotaProviderMethod(method))
    return null;
  if (Object(input) !== input || input === null || input === undefined || Array.isArray(input))
    return null;
  const { credentials } = input;
  if (Object(credentials) !== credentials || credentials === null || Array.isArray(credentials))
    return null;
  if (Object.values(Object(credentials)).some((credential) => Object(credential) !== credential || credential === null || Array.isArray(credential)))
    return null;
  return { v: QUOTA_PROVIDER_WIRE_VERSION, requestId, method, provider, input: { credentials } };
};
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// service/config.ts
import { dirname, isAbsolute, join } from "node:path";

// service/jsonc.ts
function parseJsonc(text) {
  return JSON.parse(stripJsonc(text));
}
function stripJsonc(text) {
  let out = "";
  let inString = false;
  for (let index = 0;index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      out += char;
      if (char === "\\") {
        out += text[index + 1] ?? "";
        index += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && text[index + 1] === "/") {
      while (index < text.length && text[index] !== `
`)
        index += 1;
      out += `
`;
      continue;
    }
    if (char === "/" && text[index + 1] === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/"))
        index += 1;
      index += 1;
      continue;
    }
    out += char;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

// service/config.ts
class ConfigReadError extends Error {
  path;
  constructor(path) {
    super(`The OpenCode config at ${path} is unreadable.`);
    this.path = path;
    this.name = "ConfigReadError";
  }
}
function managementRoot(baseURL) {
  const trimmed = baseURL.replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed.slice(0, -3) : trimmed;
}
async function readCandidates(directory, deps) {
  const { env } = deps;
  const vars = env.vars ?? {};
  const configHome = env.xdgConfigHome ?? `${env.home}/.config`;
  const dataHome = env.xdgDataHome ?? `${env.home}/.local/share`;
  const configDir = vars.OPENCODE_CONFIG_DIR ?? `${configHome}/opencode`;
  const layers = [`${configDir}/opencode.jsonc`, `${configDir}/opencode.json`];
  if (directory) {
    layers.push(`${directory}/opencode.jsonc`, `${directory}/opencode.json`, `${directory}/.opencode/opencode.jsonc`, `${directory}/.opencode/opencode.json`);
  }
  const custom = vars.OPENCODE_CONFIG;
  if (custom) {
    layers.push(custom);
  } else {
    layers.push(`${env.home}/.config/openchamber/opencode.managed.jsonc`, `${env.home}/.config/openchamber/opencode.managed.json`);
  }
  const merged = {};
  const disabled = new Set;
  for (const path of layers) {
    const text = await deps.readText(path);
    if (text === null)
      continue;
    let config;
    try {
      config = parseJsonc(text);
    } catch {
      throw new ConfigReadError(path);
    }
    if (Array.isArray(config.disabled_providers)) {
      for (const id of config.disabled_providers) {
        if (typeof id === "string" && id.length > 0)
          disabled.add(id);
      }
    }
    const entries = { ...config.provider, ...config.providers };
    const baseDir = dirname(path);
    for (const [id, entry] of Object.entries(entries)) {
      const resolved = await resolveEntry(entry, baseDir, deps);
      const prior = merged[id];
      merged[id] = { ...prior, ...resolved, options: { ...prior?.options, ...resolved.options } };
    }
  }
  const authKeys = await readAuthKeys(`${dataHome}/opencode/auth.json`, deps.readText);
  const candidates = [];
  for (const [id, entry] of Object.entries(merged)) {
    const baseURL = entry.options?.baseURL;
    if (!baseURL)
      continue;
    const key = entry.options?.apiKey ?? authKeys[id] ?? await readCredentialKey(deps.readCredentialKey, id) ?? null;
    candidates.push({
      id,
      name: entry.name ?? id,
      host: managementRoot(baseURL),
      key,
      disabled: disabled.has(id)
    });
  }
  return candidates;
}
async function readCredentialKey(reader, providerId) {
  if (!reader)
    return null;
  try {
    return await reader(providerId);
  } catch {
    return null;
  }
}
function defaultProviderId(ids) {
  let best = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const score = editDistance(id.toLowerCase(), "litellm");
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}
async function resolveEntry(entry, baseDir, deps) {
  const baseURL = entry.options?.baseURL ?? entry.settings?.baseURL;
  const rawKey = entry.options?.apiKey ?? entry.settings?.apiKey;
  const apiKey = await resolveKey(rawKey, baseDir, deps);
  return {
    ...entry.name !== undefined ? { name: entry.name } : {},
    options: {
      ...baseURL !== undefined ? { baseURL } : {},
      ...apiKey !== null ? { apiKey } : {}
    }
  };
}
async function resolveKey(raw, baseDir, deps) {
  if (!raw)
    return null;
  const envRef = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(raw);
  if (envRef)
    return deps.env.vars?.[envRef[1]] ?? null;
  const fileRef = /^\{file:(.+)\}$/.exec(raw);
  if (fileRef) {
    const target = fileRef[1].trim();
    const path = target.startsWith("~/") ? join(deps.env.home, target.slice(2)) : isAbsolute(target) ? target : join(baseDir, target);
    const text = await deps.readText(path);
    return text === null ? null : text.trim();
  }
  return raw;
}
async function readAuthKeys(path, readText) {
  const text = await readText(path);
  if (text === null)
    return {};
  try {
    const data = JSON.parse(text);
    const keys = {};
    for (const [id, entry] of Object.entries(data)) {
      if (entry?.key)
        keys[id] = entry.key;
    }
    return keys;
  } catch {
    return {};
  }
}
function editDistance(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const grid = Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_2, col) => row === 0 ? col : col === 0 ? row : 0));
  for (let row = 1;row < rows; row += 1) {
    for (let col = 1;col < cols; col += 1) {
      const cost = a[row - 1] === b[col - 1] ? 0 : 1;
      const above = grid[row - 1]?.[col] ?? 0;
      const left = grid[row]?.[col - 1] ?? 0;
      const diagonal = grid[row - 1]?.[col - 1] ?? 0;
      grid[row][col] = Math.min(above + 1, left + 1, diagonal + cost);
    }
  }
  return grid[a.length]?.[b.length] ?? 0;
}

// service/litellm.ts
import { createHash } from "node:crypto";
var PROBE_TIMEOUT_MS = 2000;
async function readKeyInfo(fetchImpl, target, timeoutMs = PROBE_TIMEOUT_MS) {
  let response;
  try {
    response = await fetchImpl(`${target.host}/key/info`, {
      headers: { authorization: `Bearer ${target.key}` },
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch {
    return { ok: false, code: "provider_unreachable" };
  }
  if (response.status === 401 || response.status === 403)
    return { ok: false, code: "unauthorized" };
  if (response.status === 404)
    return { ok: false, code: "unsupported_proxy" };
  if (!response.ok)
    return { ok: false, code: "upstream_error" };
  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, code: "unsupported_proxy" };
  }
  const info = body?.info;
  const spend = numberAt(info, "spend");
  if (!info || spend === undefined)
    return { ok: false, code: "unsupported_proxy" };
  const userId = typeof info.user_id === "string" ? info.user_id : undefined;
  const budgets = readBudgets(info, spend);
  return {
    ok: true,
    spend,
    ...userId !== undefined ? { userId } : {},
    ...budgets !== undefined ? { budgets } : {}
  };
}
function readBudgets(info, spend) {
  const budgets = {};
  const legacyCap = numberAt(info, "max_budget");
  if (legacyCap !== undefined) {
    const duration = typeof info.budget_duration === "string" ? info.budget_duration.trim() : "";
    const period = duration.length > 0 ? periodFor(duration) : "total";
    if (period)
      keepTighter(budgets, period, budgetWindow(info, "budget_reset_at", { cap: legacyCap, spend }));
  }
  const limits = info.budget_limits;
  const usage = info.budget_limits_usage;
  if (Array.isArray(limits) && usage !== null && typeof usage === "object") {
    const byDuration = usage;
    for (const entry of limits) {
      if (entry === null || typeof entry !== "object")
        continue;
      const record = entry;
      const rawDuration = typeof record.budget_duration === "string" ? record.budget_duration.trim() : "";
      const cap = numberAt(record, "max_budget");
      if (rawDuration.length === 0 || cap === undefined)
        continue;
      const period = periodFor(rawDuration);
      if (!period)
        continue;
      const usageEntry = byDuration[rawDuration] ?? byDuration[rawDuration.toLowerCase()];
      const windowSpend = numberAt(usageEntry, "current_spend");
      if (windowSpend === undefined)
        continue;
      keepTighter(budgets, period, budgetWindow(record, "reset_at", { cap, spend: windowSpend }));
    }
  }
  return Object.keys(budgets).length > 0 ? budgets : undefined;
}
function budgetWindow(source, key, window2) {
  const resetAt = timestampAt(source, key);
  return resetAt === undefined ? window2 : { ...window2, resetAt };
}
function timestampAt(source, key) {
  const raw = source[key];
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0)
      return;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms >= 0 && Number.isSafeInteger(ms) ? ms : undefined;
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const ms = Math.round(raw > 1000000000000 ? raw : raw * 1000);
    return Number.isSafeInteger(ms) && ms >= 0 ? ms : undefined;
  }
  return;
}
function periodFor(duration) {
  switch (duration.toLowerCase()) {
    case "24h":
    case "1d":
    case "1day":
      return "day";
    case "7d":
    case "1w":
    case "1week":
      return "week";
    case "30d":
    case "1mo":
    case "1month":
      return "month";
    default:
      return null;
  }
}
function keepTighter(budgets, period, candidate) {
  const current = budgets[period];
  if (!current || ratio(candidate) > ratio(current))
    budgets[period] = candidate;
}
function ratio(window2) {
  if (window2.cap <= 0)
    return window2.spend > 0 ? Number.POSITIVE_INFINITY : 0;
  return window2.spend / window2.cap;
}
async function readSpendLogs(fetchImpl, target, startDate, endDate) {
  const apiKey = createHash("sha256").update(target.key).digest("hex");
  const query = new URLSearchParams({
    api_key: apiKey,
    start_date: startDate,
    end_date: endDate
  });
  let response;
  try {
    response = await fetchImpl(`${target.host}/spend/logs?${query.toString()}`, {
      headers: { authorization: `Bearer ${target.key}` }
    });
  } catch {
    return null;
  }
  if (!response.ok)
    return null;
  let body;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (!Array.isArray(body))
    return null;
  const buckets = [];
  for (const entry of body) {
    if (entry === null || typeof entry !== "object")
      continue;
    const start = entry.startTime;
    const spend = entry.spend;
    if (typeof start !== "string" || typeof spend !== "number" || !Number.isFinite(spend))
      continue;
    const date = start.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date))
      buckets.push({ date, spend });
  }
  return buckets;
}
async function readDailyActivity(fetchImpl, target, startDate, endDate, timezoneOffsetMinutes) {
  const apiKey = createHash("sha256").update(target.key).digest("hex");
  const buckets = [];
  for (let page = 1;page <= 4; page += 1) {
    const query = new URLSearchParams({
      api_key: apiKey,
      start_date: startDate,
      end_date: endDate,
      include_current_utc_day: "true",
      timezone: String(timezoneOffsetMinutes),
      page: String(page)
    });
    let response;
    try {
      response = await fetchImpl(`${target.host}/user/daily/activity?${query.toString()}`, {
        headers: { authorization: `Bearer ${target.key}` }
      });
    } catch {
      return null;
    }
    if (!response.ok)
      return null;
    let body;
    try {
      body = await response.json();
    } catch {
      return null;
    }
    const pageBody = body;
    const results = pageBody?.results;
    if (!Array.isArray(results))
      return null;
    for (const result of results) {
      const date = result.date;
      const spend = result.metrics?.spend;
      if (typeof date === "string" && typeof spend === "number") {
        buckets.push({ date, spend });
      }
    }
    if (pageBody?.metadata?.has_more !== true)
      break;
  }
  return buckets;
}
function numberAt(value, key) {
  if (value === null || typeof value !== "object")
    return;
  const candidate = value[key];
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : undefined;
}

// service/discovery.ts
var PROBE_CACHE_MS = 60000;
function createDiscovery(deps) {
  const cache = new Map;
  const now = deps.now ?? Date.now;
  async function probe(candidate, at) {
    if (candidate.key === null)
      return { ok: false, code: "no_key" };
    const cacheKey = `${candidate.host}\x00${candidate.key}`;
    const cached = cache.get(cacheKey);
    if (cached && at - cached.at < PROBE_CACHE_MS)
      return cached.result;
    const result = await readKeyInfo(deps.fetch, { host: candidate.host, key: candidate.key });
    cache.set(cacheKey, { at, result });
    return result;
  }
  return async function discover(directory) {
    const candidates = await readCandidates(directory, deps);
    const at = now();
    const probed = await Promise.all(candidates.map(async (candidate) => ({
      candidate,
      result: candidate.disabled ? null : await probe(candidate, at)
    })));
    const confirmed = [];
    const unavailable = [];
    for (const { candidate, result } of probed) {
      if (result === null) {
        unavailable.push({ id: candidate.id, name: candidate.name, host: candidate.host, code: "disabled" });
      } else if (result.ok && candidate.key !== null) {
        confirmed.push({
          id: candidate.id,
          name: candidate.name,
          host: candidate.host,
          key: candidate.key,
          info: result
        });
      } else {
        unavailable.push({
          id: candidate.id,
          name: candidate.name,
          host: candidate.host,
          code: result.ok ? "no_key" : result.code
        });
      }
    }
    return { confirmed, unavailable };
  };
}

// service/dates.ts
function offsetMinutes(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(date);
  const part = (type) => Number(parts.find((entry) => entry.type === type)?.value ?? "0");
  const wallClock = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return Math.round((date.getTime() - wallClock) / 60000);
}
function localDate(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value ?? "01";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function shiftDate(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}
function bucketRolling(buckets, today) {
  const weekStart = shiftDate(today, -6);
  const monthStart = shiftDate(today, -29);
  let day = 0;
  let week = 0;
  let month = 0;
  for (const bucket of buckets) {
    if (bucket.date === today)
      day += bucket.spend;
    if (bucket.date >= weekStart && bucket.date <= today)
      week += bucket.spend;
    if (bucket.date >= monthStart && bucket.date <= today)
      month += bucket.spend;
  }
  return { day: round(day), week: round(week), month: round(month) };
}
function round(value) {
  return Math.round(value * 1e6) / 1e6;
}

// service/local-usage.ts
function readLocalRolling(text, providerId, today) {
  if (!text)
    return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || parsed.days === null || typeof parsed.days !== "object") {
    return null;
  }
  const byDate = new Map;
  let found = false;
  for (const [date, projects] of Object.entries(parsed.days)) {
    if (projects === null || typeof projects !== "object")
      continue;
    let total = 0;
    for (const project of Object.values(projects)) {
      if (project === null || typeof project !== "object" || !Array.isArray(project.models))
        continue;
      for (const model of project.models) {
        if (model === null || typeof model !== "object" || model.providerID !== providerId)
          continue;
        found = true;
        if (typeof model.cost === "number" && Number.isFinite(model.cost))
          total += model.cost;
      }
    }
    byDate.set(date, (byDate.get(date) ?? 0) + total);
  }
  if (!found)
    return null;
  const weekStart = shiftDate(today, -6);
  const monthStart = shiftDate(today, -29);
  let day = 0;
  let week = 0;
  let month = 0;
  for (const [date, cost] of byDate) {
    if (date === today)
      day += cost;
    if (date >= weekStart && date <= today)
      week += cost;
    if (date >= monthStart && date <= today)
      month += cost;
  }
  return { day, week, month };
}

// service/quota.ts
var PERIODS = [
  { key: "day", label: "Today" },
  { key: "week", label: "Last 7 days" },
  { key: "month", label: "Last 30 days" }
];
var LABEL_MAX = 128;
var ERROR_MAX = 2000;
function buildQuotaData(targetName, usage) {
  const windows = {};
  for (const period of PERIODS) {
    const budget = usage.budgets?.[period.key];
    if (budget) {
      windows[period.label] = budgetWindow2(budget);
    } else if (usage.rolling) {
      windows[period.label] = { usedPercent: null, valueLabel: formatUsd(usage.rolling[period.key]) };
    }
  }
  if (usage.budgets?.total)
    windows.Total = budgetWindow2(usage.budgets.total);
  let usedLocal = false;
  if (Object.keys(windows).length === 0 && usage.localRolling) {
    const local = usage.localRolling;
    windows["Today (local)"] = { usedPercent: null, valueLabel: formatUsd(local.day) };
    windows["Last 7 days (local)"] = { usedPercent: null, valueLabel: formatUsd(local.week) };
    windows["Last 30 days (local)"] = { usedPercent: null, valueLabel: formatUsd(local.month) };
    usedLocal = true;
  }
  if ((usedLocal || usage.includeSpend === true || Object.keys(windows).length === 0) && usage.spend !== undefined) {
    windows.Spend = { usedPercent: null, valueLabel: formatUsd(usage.spend) };
  }
  return {
    ok: true,
    configured: true,
    planLabel: clamp(targetName, LABEL_MAX),
    usage: { windows }
  };
}
function noTargetData(message) {
  return {
    ok: false,
    configured: true,
    error: clamp(message, ERROR_MAX),
    usage: null
  };
}
function formatUsd(value) {
  if (value === 0)
    return "$0.00";
  const decimals = Math.abs(value) < 0.01 ? 4 : 2;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })}`;
}
function usedPercent(budget) {
  if (budget.cap <= 0)
    return budget.spend > 0 ? 100 : 0;
  return Math.round(Math.min(100, Math.max(0, budget.spend / budget.cap * 100)));
}
function budgetWindow2(budget) {
  const spent = Number.isFinite(budget.spend) && budget.spend > 0 ? budget.spend : 0;
  const limit = Number.isFinite(budget.cap) && budget.cap > 0 ? budget.cap : null;
  return {
    usedPercent: usedPercent(budget),
    ...budget.resetAt !== undefined ? { resetAt: budget.resetAt } : {},
    value: { kind: "spend", spent, limit }
  };
}
function clamp(value, max) {
  return value.length <= max ? value : value.slice(0, max);
}

// shared/exclusions.ts
var REASONS = {
  disabled: "disabled in OpenCode",
  no_key: "no API key",
  unauthorized: "key rejected",
  unsupported_proxy: "not a LiteLLM proxy",
  provider_unreachable: "could not be reached",
  upstream_error: "returned an error"
};
function describeExclusion(code) {
  return REASONS[code];
}

// service/app.ts
var ROLLING_UNAVAILABLE = "Rolling spend is unavailable for this key.";
var CONFIG_UNREADABLE = "The OpenCode configuration could not be read.";
var BODY_LIMIT = 64000;
var error = (status, code, message) => ({
  status,
  body: { error: { code, message } }
});
var quotaResult = (data) => ({
  status: 200,
  body: { ok: true, data }
});
var quotaFailure = (message) => ({
  status: 200,
  body: { ok: false, error: { message } }
});
function createService(deps) {
  const discover = createDiscovery({
    readText: deps.readText,
    readCredentialKey: deps.readCredentialKey,
    env: deps.env,
    fetch: deps.fetch,
    now: () => deps.now().getTime()
  });
  let lastLoggedExclusions = "";
  const logExcluded = (unavailable) => {
    if (!deps.log || unavailable.length === 0)
      return;
    const summary = unavailable.map((entry) => `${entry.id}: ${entry.code}`).join(", ");
    if (summary === lastLoggedExclusions)
      return;
    lastLoggedExclusions = summary;
    deps.log(`[litellm-usage] excluded LiteLLM candidates: ${summary}`);
  };
  const host = deps.host;
  let lastConfigurationNote;
  const hostOps = {
    emitSelection: async (provider) => {
      if (!host)
        return;
      const event = { selected: provider };
      try {
        await host.emit("selection", event);
      } catch (cause) {
        deps.log?.(`[litellm-usage] host selection event failed: ${errorMessage(cause)}`);
      }
    },
    noteConfiguration: async (message) => {
      if (!host)
        return;
      const note = message === null ? null : clamp2(message, SERVICE_STATUS_MESSAGE_MAX);
      if (lastConfigurationNote === note)
        return;
      lastConfigurationNote = note;
      try {
        await host.needsConfiguration(note);
      } catch (cause) {
        deps.log?.(`[litellm-usage] host configuration note failed: ${errorMessage(cause)}`);
      }
    }
  };
  return (request, response) => {
    handle(deps, discover, logExcluded, hostOps, request).then((answer) => send(response, answer)).catch((cause) => {
      deps.log?.(`[litellm-usage] unhandled service error: ${cause instanceof Error ? cause.message : String(cause)}`);
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      if (path === "/quota") {
        send(response, quotaFailure("The service could not complete the request."));
        return;
      }
      send(response, error(502, "upstream_error", "The service could not complete the request."));
    });
  };
}
async function handle(deps, discover, logExcluded, hostOps, request) {
  if (request.headers.authorization !== `Bearer ${deps.token}`) {
    return error(401, "unauthorized", "Missing or invalid bearer token.");
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  try {
    if (request.method === "GET") {
      if (url.pathname === "/health")
        return { status: 200, body: { ok: true } };
      if (url.pathname === "/providers")
        return await listPickerProviders(deps, discover, logExcluded);
      return error(404, "not_found", "Not found.");
    }
    if (request.method === "POST") {
      if (url.pathname === "/quota")
        return await quota(deps, discover, logExcluded, hostOps, request);
      if (url.pathname === "/selection") {
        return await selectProvider(deps, discover, logExcluded, hostOps, request);
      }
      return error(404, "not_found", "Not found.");
    }
    return error(404, "not_found", "Not found.");
  } catch (cause) {
    if (cause instanceof ConfigReadError) {
      if (url.pathname === "/quota") {
        await hostOps.noteConfiguration(CONFIG_UNREADABLE);
        return quotaFailure(CONFIG_UNREADABLE);
      }
      return error(500, "config_read_error", CONFIG_UNREADABLE);
    }
    throw cause;
  }
}
async function listPickerProviders(deps, discover, logExcluded) {
  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  const selected = await effectiveSelection(deps.selection, discovery.confirmed);
  const body = {
    selected: selected?.id ?? null,
    providers: [
      ...discovery.confirmed.map(availableProvider),
      ...discovery.unavailable.map((entry) => ({
        id: entry.id,
        name: entry.name,
        state: "unavailable",
        code: entry.code
      }))
    ]
  };
  return { status: 200, body };
}
function availableProvider(target) {
  const url = publicRoot(target.host);
  const budgets = pickerBudgets(target.info.budgets);
  return {
    id: target.id,
    name: target.name,
    state: "available",
    ...url !== undefined ? { url } : {},
    spend: target.info.spend,
    ...budgets !== undefined ? { budgets } : {}
  };
}
function publicRoot(host) {
  let url;
  try {
    url = new URL(host);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return;
  const path = url.pathname.replace(/\/+$/, "");
  return path.length === 0 ? url.origin : `${url.origin}${path}`;
}
var BUDGET_PERIODS = ["day", "week", "month", "total"];
function pickerBudgets(budgets) {
  if (!budgets)
    return;
  const mapped = {};
  for (const period of BUDGET_PERIODS) {
    const budget = budgets[period];
    if (!budget)
      continue;
    mapped[period] = {
      usedPercent: usedPercent(budget),
      ...budget.resetAt !== undefined ? { resetAt: budget.resetAt } : {}
    };
  }
  return Object.keys(mapped).length > 0 ? mapped : undefined;
}
async function selectProvider(deps, discover, logExcluded, hostOps, request) {
  const raw = await readBody(request);
  if (raw === null)
    return error(400, "bad_request", "Invalid selection.");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return error(400, "bad_request", "Invalid selection.");
  }
  const provider = parsed !== null && typeof parsed === "object" && typeof parsed.provider === "string" ? parsed.provider : null;
  if (!provider)
    return error(400, "bad_request", "Invalid selection.");
  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  if (!discovery.confirmed.some((target) => target.id === provider)) {
    return error(400, "unknown_provider", "That LiteLLM proxy is not available.");
  }
  try {
    await deps.selection.write(provider);
  } catch {
    return error(500, "selection_write_failed", "The selection could not be saved.");
  }
  await hostOps.emitSelection(provider);
  await hostOps.noteConfiguration(null);
  const body = { selected: provider };
  return { status: 200, body };
}
async function quota(deps, discover, logExcluded, hostOps, request) {
  const raw = await readBody(request);
  if (raw === null)
    return error(400, "bad_request", "Invalid quota request.");
  const payload = readQuotaProviderRequest(raw);
  if (!payload)
    return error(400, "bad_request", "Invalid quota request.");
  if (payload.method !== "usage.read") {
    return error(400, "bad_request", "Unsupported quota method.");
  }
  const discovery = await discover(null);
  logExcluded(discovery.unavailable);
  const target = await effectiveSelection(deps.selection, discovery.confirmed);
  if (!target) {
    const message = noTargetMessage(discovery.unavailable);
    await hostOps.noteConfiguration(message);
    return quotaResult(noTargetData(message));
  }
  const usage = await readUsage(deps, target);
  const data = buildQuotaData(target.name, usage);
  await hostOps.noteConfiguration(null);
  return quotaResult(data);
}
async function readUsage(deps, target) {
  const now = deps.now();
  const timeZone = deps.env.timeZone ?? "UTC";
  const today = localDate(now, timeZone);
  const usage = { spend: target.info.spend };
  if (target.info.budgets)
    usage.budgets = target.info.budgets;
  let rolling = null;
  if (target.info.userId) {
    const buckets = await readDailyActivity(deps.fetch, target, shiftDate(today, -29), today, offsetMinutes(now, timeZone));
    if (buckets)
      rolling = bucketRolling(buckets, today);
  }
  if (rolling) {
    usage.rolling = rolling;
    return usage;
  }
  const spendLogs = await readSpendLogs(deps.fetch, target, shiftDate(today, -29), shiftDate(today, 1));
  if (spendLogs) {
    usage.rolling = bucketRolling(spendLogs, today);
    usage.includeSpend = true;
    return usage;
  }
  usage.notice = ROLLING_UNAVAILABLE;
  const local = await readLocalUsage(deps, target, today);
  if (local)
    usage.localRolling = local;
  return usage;
}
async function readLocalUsage(deps, target, today) {
  const configHome = deps.env.xdgConfigHome ?? `${deps.env.home}/.config`;
  const text = await deps.readText(`${configHome}/openchamber/usage-history.json`).catch(() => null);
  return readLocalRolling(text, target.id, today);
}
async function effectiveSelection(selection, confirmed) {
  if (confirmed.length === 0)
    return null;
  const stored = await selection.read().catch(() => null);
  if (stored) {
    const found = confirmed.find((target) => target.id === stored);
    if (found)
      return found;
  }
  const byDefault = defaultProviderId(confirmed.map((target) => target.id));
  return confirmed.find((target) => target.id === byDefault) ?? confirmed[0] ?? null;
}
function noTargetMessage(unavailable) {
  if (unavailable.length === 0) {
    return "No LiteLLM provider found. Add a LiteLLM provider to OpenCode’s config.";
  }
  const details = unavailable.map((entry) => `${entry.name}: ${describeExclusion(entry.code)}`).join("; ");
  return `No usable LiteLLM proxy found. ${details}.`;
}
async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > BODY_LIMIT)
      return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}
function send(response, answer) {
  response.writeHead(answer.status, { "content-type": "application/json" });
  response.end(JSON.stringify(answer.body));
}
function errorMessage(cause) {
  return cause instanceof Error ? cause.message : String(cause);
}
function clamp2(value, max) {
  return value.length <= max ? value : value.slice(0, max);
}

// service/credentials.ts
import { join as join2 } from "node:path";
import { DatabaseSync } from "node:sqlite";
function createCredentialReader(env) {
  const dbPath = env.vars?.OPENCODE_DB ?? join2(env.xdgDataHome ?? `${env.home}/.local/share`, "opencode", "opencode.db");
  let connection;
  let unavailable = false;
  function open() {
    if (unavailable)
      return null;
    if (connection !== undefined)
      return connection;
    try {
      connection = new DatabaseSync(dbPath, { readOnly: true });
      return connection;
    } catch {
      unavailable = true;
      connection = null;
      return null;
    }
  }
  return async (providerId) => {
    const db = open();
    if (!db)
      return null;
    try {
      const rows = db.prepare(`SELECT value FROM credential
           WHERE integration_id = ? AND (active = 1 OR active IS NULL)
           ORDER BY CASE WHEN active = 1 THEN 0 ELSE 1 END, time_updated DESC`).all(providerId);
      for (const row of rows) {
        if (typeof row.value !== "string")
          continue;
        try {
          const parsed = JSON.parse(row.value);
          if (parsed?.type === "key" && typeof parsed.key === "string" && parsed.key.length > 0) {
            return parsed.key;
          }
        } catch {}
      }
      return null;
    } catch {
      return null;
    }
  };
}

// service/selection.ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join as join3 } from "node:path";
function createMemorySelection() {
  let value = null;
  return {
    read: async () => value,
    write: async (providerId) => {
      value = providerId;
    }
  };
}
function createFileSelection(dataDir) {
  if (!dataDir)
    return createMemorySelection();
  const file = join3(dataDir, "selection.json");
  return {
    read: async () => {
      try {
        const parsed = JSON.parse(await readFile(file, "utf8"));
        return typeof parsed?.provider === "string" && parsed.provider.length > 0 ? parsed.provider : null;
      } catch {
        return null;
      }
    },
    write: async (providerId) => {
      await mkdir(dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ provider: providerId }), { mode: 384 });
      await rename(temp, file);
    }
  };
}

// service/main.ts
var PORT = Number(process.env.OPENCHAMBER_SERVICE_PORT ?? "");
var TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!Number.isInteger(PORT) || PORT <= 0) {
  process.stderr.write(`OPENCHAMBER_SERVICE_PORT is missing or invalid
`);
  process.exit(1);
}
if (!TOKEN) {
  process.stderr.write(`OPENCHAMBER_SERVICE_TOKEN is missing
`);
  process.exit(1);
}
var env = {
  home: homedir(),
  xdgConfigHome: process.env.XDG_CONFIG_HOME,
  xdgDataHome: process.env.XDG_DATA_HOME,
  vars: process.env,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
};
var host = createServiceHost({ env: process.env });
var server = createServer(createService({
  token: TOKEN,
  fetch,
  now: () => new Date,
  env,
  readCredentialKey: createCredentialReader(env),
  selection: createFileSelection(process.env.OPENCHAMBER_SERVICE_DATA_DIR),
  host,
  log: (message) => {
    process.stderr.write(`${message}
`);
  },
  readText: async (path) => {
    try {
      return await readFile2(path, "utf8");
    } catch {
      return null;
    }
  }
}));
server.listen(PORT, "127.0.0.1");

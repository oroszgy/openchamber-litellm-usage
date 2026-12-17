# AGENTS.md

## What this repo is

`openchamber-litellm-usage` — an OpenChamber extension that adds a **LiteLLM
Usage** card to OpenChamber's **native Usage section** through the host's Usage
provider role (`contributes.service.provides: ["quota"]` + `contributes.quota`,
service route `POST /quota`), plus a **LiteLLM Usage** extension page (sidebar →
Extension pages) for choosing which LiteLLM proxy is shown. It has no rail
panel: the `contributes.panel` block in `package.json` is the manifest's
required identity block (id, name, icon); it carries no `entry`, so no rail page
appears.

## Repo map

- `page/` — the picker extension page (`index.html` + `app.ts`/`main.ts` → built
  `main.js`). Lists enabled, confirmed proxies selectable by name and
  unavailable/disabled candidates muted with their reason; saves the choice via
  the service.
- `service/` — the local service (`main.ts` → built `main.js`). `main.ts` is the
  thin loopback bootstrap; `app.ts` is `createService(deps)`, the seam the tests
  use. `config.ts` discovers candidates from user-level OpenCode config and
  honors `disabled_providers`; `credentials.ts` reads OpenCode 2's SQLite
  credential store read-only; `discovery.ts` probes candidates and reports
  unavailable reasons; `litellm.ts` makes the LiteLLM calls and maps key budget
  windows (including reset times); `local-usage.ts` sums approximate local
  rolling spend from OpenChamber's `usage-history.json`; `quota.ts` maps figures
  to the host's native Usage provider contract; `selection.ts` persists the
  selected proxy; `dates.ts` is the pure calendar maths; `jsonc.ts` parses
  OpenCode's config.
- `shared/` — shared types and exclusion reasons imported by both the service
  and the page.
- `docs/adr/` — accepted decisions; `GLOSSARY.md` — domain vocabulary.
- `CODING_STANDARDS.md` — the review-time conventions (read before reviewing).
- `package.json` — the `openchamber` manifest block is the source of truth for the
  extension's id, page, service role (`quota`), required capabilities and
  OpenChamber engine floor (`>=2.10.1`).
- **Built bundles** (`service/main.js`, `page/main.js`) are committed so the repo
  installs directly from a URL. Regenerate with `bun run build`; never hand-edit
  them, and never commit a source change without them. CI's `check:bundles` fails
  on drift.
- **Before committing** — `bun run check` (typecheck + build + tests).

## Versioning

A user-observable change gets a version bump and a `CHANGELOG.md` entry, landed in
one **release commit** on its feature branch, e.g.
`release: 0.5.0 — native Usage provider`. Bump the minor for a feature, the
patch for a fix: OpenChamber reloads an extension when its `version` changes, so
the bump is what makes a new manifest take effect. The release commit must carry
regenerated bundles. Docs- and chore-only changes leave the version alone.

## Agent skills

Skills come from <https://github.com/mattpocock/skills>. They are vendored into
`.agents/skills/` and pinned by `skills-lock.json` (both gitignored, since they
regenerate). Reinstall with:

```sh
npx skills@latest add mattpocock/skills
```

### Issue tracker

Issues and specs live as GitHub issues in `oroszgy/openchamber-litellm-usage`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical roles, label string equal to name: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

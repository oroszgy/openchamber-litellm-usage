/**
 * Read-only access to OpenCode 2's credential store (`opencode.db`, table
 * `credential`). Used as a fallback after a provider's inline key and
 * `auth.json`: a provider added through OpenChamber's provider UI keeps its key
 * there, as a JSON `{ "type": "key", "key": "…" }` value.
 *
 * Any missing file, missing table or unreadable value is "no key", never a
 * discovery failure. The database is opened read-only; it is never created or
 * modified.
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ConfigEnv } from './config.ts';

export function createCredentialReader(env: ConfigEnv): (providerId: string) => Promise<string | null> {
  const dbPath =
    env.vars?.OPENCODE_DB ??
    join(env.xdgDataHome ?? `${env.home}/.local/share`, 'opencode', 'opencode.db');
  let connection: DatabaseSync | null | undefined;
  let unavailable = false;

  function open(): DatabaseSync | null {
    if (unavailable) return null;
    if (connection !== undefined) return connection;
    try {
      connection = new DatabaseSync(dbPath, { readOnly: true });
      return connection;
    } catch {
      unavailable = true;
      connection = null;
      return null;
    }
  }

  return async (providerId: string): Promise<string | null> => {
    const db = open();
    if (!db) return null;
    try {
      const rows = db
        .prepare(
          `SELECT value FROM credential
           WHERE integration_id = ? AND (active = 1 OR active IS NULL)
           ORDER BY CASE WHEN active = 1 THEN 0 ELSE 1 END, time_updated DESC`,
        )
        .all(providerId) as Array<{ value?: unknown }>;
      for (const row of rows) {
        if (typeof row.value !== 'string') continue;
        try {
          const parsed = JSON.parse(row.value) as { type?: unknown; key?: unknown } | null;
          if (parsed?.type === 'key' && typeof parsed.key === 'string' && parsed.key.length > 0) {
            return parsed.key;
          }
        } catch {
          // An unparseable value is not a key.
        }
      }
      return null;
    } catch {
      return null;
    }
  };
}

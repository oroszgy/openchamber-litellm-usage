import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createCredentialReader } from '../service/credentials';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function makeDb(path: string, rows: Array<{ id: string; integration: string; value: string; active: number | null }>): void {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE credential (
      id text PRIMARY KEY,
      integration_id text,
      label text NOT NULL,
      value text NOT NULL,
      active integer,
      time_created integer NOT NULL,
      time_updated integer NOT NULL
    );
  `);
  const insert = db.prepare(
    'INSERT INTO credential (id, integration_id, label, value, active, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const row of rows) {
    insert.run(row.id, row.integration, row.integration, row.value, row.active, 1, 1);
  }
  db.close();
}

function tempEnv() {
  const dir = mkdtempSync(join(tmpdir(), 'llu-credentials-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'opencode'));
  const dbPath = join(dir, 'opencode', 'opencode.db');
  return {
    dbPath,
    env: { home: dir, xdgDataHome: dir, vars: {} },
  };
}

test('reads an active key credential from OpenCode 2 sqlite store', async () => {
  const { dbPath, env } = tempEnv();
  makeDb(dbPath, [
    { id: 'c1', integration: 'litellm_stagin', value: JSON.stringify({ type: 'key', key: 'sk-staging' }), active: 1 },
  ]);
  const read = createCredentialReader(env);
  expect(await read('litellm_stagin')).toBe('sk-staging');
  expect(await read('missing')).toBeNull();
});

test('prefers the active key and ignores non-key or inactive values', async () => {
  const { dbPath, env } = tempEnv();
  makeDb(dbPath, [
    { id: 'c0', integration: 'litellm', value: JSON.stringify({ type: 'key', key: 'sk-inactive' }), active: 0 },
    { id: 'c1', integration: 'litellm', value: JSON.stringify({ type: 'oauth', access: 'x' }), active: 1 },
    { id: 'c2', integration: 'litellm', value: 'not json', active: 1 },
    { id: 'c3', integration: 'litellm', value: JSON.stringify({ type: 'key', key: 'sk-active' }), active: 1 },
  ]);
  expect(await createCredentialReader(env)('litellm')).toBe('sk-active');
});

test('a missing database or table is no key, never an error', async () => {
  const { env } = tempEnv();
  expect(await createCredentialReader(env)('litellm')).toBeNull();
});

test('OPENCODE_DB overrides the default database path', async () => {
  const { dbPath, env } = tempEnv();
  makeDb(dbPath, [
    { id: 'c1', integration: 'litellm_stagin', value: JSON.stringify({ type: 'key', key: 'sk-override' }), active: 1 },
  ]);
  const read = createCredentialReader({ ...env, xdgDataHome: '/nonexistent', vars: { OPENCODE_DB: dbPath } });
  expect(await read('litellm_stagin')).toBe('sk-override');
});

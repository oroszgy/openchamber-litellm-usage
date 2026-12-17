/**
 * The selected LiteLLM proxy. The picker page writes it through the service,
 * and the host's quota role reads it from the same long-lived service. Stored
 * in the extension-owned service data dir as `selection.json`.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type SelectionStore = {
  read: () => Promise<string | null>;
  write: (providerId: string) => Promise<void>;
};

export function createMemorySelection(): SelectionStore {
  let value: string | null = null;
  return {
    read: async () => value,
    write: async (providerId) => {
      value = providerId;
    },
  };
}

export function createFileSelection(dataDir: string | undefined): SelectionStore {
  if (!dataDir) return createMemorySelection();
  const file = join(dataDir, 'selection.json');
  return {
    read: async () => {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8')) as { provider?: unknown } | null;
        return typeof parsed?.provider === 'string' && parsed.provider.length > 0 ? parsed.provider : null;
      } catch {
        return null;
      }
    },
    write: async (providerId) => {
      await mkdir(dataDir, { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ provider: providerId }), { mode: 0o600 });
      await rename(temp, file);
    },
  };
}

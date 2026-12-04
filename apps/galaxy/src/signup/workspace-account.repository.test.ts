import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { dossierAccounts, workspaceAccounts } from './workspace-account.repository';

// A workspace's GitHub account, read once per workspace and kept (./workspace-account.repository.ts), on a stubbed client.

type Answer = { data: unknown; error: { message: string } | null };

function stubDb(answers: Answer[]) {
  const asked: unknown[] = [];
  const db = {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (column: string, value: unknown) => ({
          maybeSingle: () => {
            asked.push([table, columns, column, value]);
            return Promise.resolve(answers.shift() ?? { data: null, error: null });
          },
        }),
      }),
    }),
  };
  return { db: db as unknown as Pick<SupabaseClient, 'from'>, asked };
}

describe('a workspace\'s GitHub account', () => {
  it('is read from the workspace\'s row', async () => {
    const { db, asked } = stubDb([{ data: { github_org: 'acme' }, error: null }]);
    expect(await workspaceAccounts(db)('w-acme')).toBe('acme');
    expect(asked).toEqual([['workspaces', 'github_org', 'id', 'w-acme']]);
  });

  it('is none for a workspace without one, or no such workspace', async () => {
    const { db } = stubDb([{ data: { github_org: null }, error: null }, { data: null, error: null }]);
    const accountOf = workspaceAccounts(db);
    expect(await accountOf('w-none')).toBeNull();
    expect(await accountOf('w-gone')).toBeNull();
  });

  it('is asked of the database once per workspace', async () => {
    const { db, asked } = stubDb([{ data: { github_org: 'acme' }, error: null }, { data: { github_org: 'other' }, error: null }]);
    const accountOf = workspaceAccounts(db);
    await Promise.all([accountOf('w-acme'), accountOf('w-acme')]);
    expect(await accountOf('w-acme')).toBe('acme');
    expect(await accountOf('w-other')).toBe('other');
    expect(asked).toHaveLength(2);
  });

  it('throws when the read fails, and asks again next time', async () => {
    const { db, asked } = stubDb([{ data: null, error: { message: 'down' } }, { data: { github_org: 'acme' }, error: null }]);
    const accountOf = workspaceAccounts(db);
    await expect(accountOf('w-acme')).rejects.toThrow('workspaces: down');
    expect(await accountOf('w-acme')).toBe('acme');
    expect(asked).toHaveLength(2);
  });
});

describe('a dossier\'s workspace\'s GitHub account', () => {
  it('is its workspace\'s account', async () => {
    const { db, asked } = stubDb([{ data: { workspace_id: 'w-acme' }, error: null }]);
    const accountOf = (workspace: string) => Promise.resolve(workspace === 'w-acme' ? 'acme' : null);
    expect(await dossierAccounts(db, accountOf)('d-1')).toBe('acme');
    expect(asked).toEqual([['dossiers', 'workspace_id', 'id', 'd-1']]);
  });

  it('is none for no such dossier', async () => {
    const { db } = stubDb([{ data: null, error: null }]);
    expect(await dossierAccounts(db, () => Promise.resolve('acme'))('d-gone')).toBeNull();
  });

  it('throws when the dossier cannot be read', async () => {
    const { db } = stubDb([{ data: null, error: { message: 'down' } }]);
    await expect(dossierAccounts(db, () => Promise.resolve('acme'))('d-1')).rejects.toThrow('dossiers: down');
  });
});

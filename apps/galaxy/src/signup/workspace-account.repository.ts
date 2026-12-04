// A workspace's GitHub account (`workspaces.github_org`), which says the repositories the Omni App acts on for it
// (./owns-repository.ts). The column is written once, as the workspace is made from the App's installation, so an answer is kept
// for the life of the server: a page's many reads ask the database once per workspace. A failed read is not kept.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { AccountOf } from './owns-repository';

const AccountRow = z.object({ github_org: z.string().nullable() }).nullable();
const DossierRow = z.object({ workspace_id: z.string() }).nullable();

/** The GitHub account of a dossier's workspace, by the dossier's id; null for no such dossier, or a workspace with none. */
export function dossierAccounts(db: Pick<SupabaseClient, 'from'>, accountOf: AccountOf): (dossierId: string) => Promise<string | null> {
  return async (dossierId) => {
    const { data, error } = await db.from('dossiers').select('workspace_id').eq('id', dossierId).maybeSingle();
    if (error) throw new Error(`dossiers: ${error.message}`);
    const row = DossierRow.parse(data);
    return row ? accountOf(row.workspace_id) : null;
  };
}

export function workspaceAccounts(db: Pick<SupabaseClient, 'from'>): AccountOf {
  const kept = new Map<string, Promise<string | null>>();
  return (workspaceId) => {
    const known = kept.get(workspaceId);
    if (known) return known;
    const read = (async () => {
      const { data, error } = await db.from('workspaces').select('github_org').eq('id', workspaceId).maybeSingle();
      if (error) throw new Error(`workspaces: ${error.message}`);
      return AccountRow.parse(data)?.github_org ?? null;
    })();
    kept.set(workspaceId, read);
    read.catch(() => kept.delete(workspaceId));
    return read;
  };
}

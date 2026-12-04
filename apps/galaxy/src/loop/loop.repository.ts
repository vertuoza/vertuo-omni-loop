// The loop's reads' one database call (PRD 1665, s1; ADR-0095): where a repository belongs for a
// person, repo_workspace(), which no signed-in role may call, so it runs on the service role's client
// it is handed (./loop-reads-live.ts). No rule lives here: the service reads what comes back.
import type { SupabaseClient } from '@supabase/supabase-js';
import { propertyOf } from 'omni-loop/kit/lib/narrow.ts';
import type { Database } from '../../../../supabase/database.types';

type Db = SupabaseClient<Database>;

/** The plain words when the database refuses without saying why. */
const NO_REASON = 'This repository is not in your workspace.';

/** Where a repository belongs for a person: their workspace's id and its GitHub account (`github_org`, null when it has none), or
 * the database's reason why none. repo_workspace() places a repository no workspace owns in the person's first workspace, so the
 * account is what says whether the workspace owns it. */
export type LoopWorkspaces = {
  workspaceOf(person: string, repo: string): Promise<{ workspace: string; account: string | null } | { refusal: string }>;
};

/** The workspace's GitHub account (`github_org`); null when it has none. */
async function accountOf(db: Db, workspace: string): Promise<string | null> {
  const { data, error } = await db.from('workspaces').select('github_org').eq('id', workspace).maybeSingle();
  if (error) throw new Error(`workspaces: ${error.message}`);
  const account = propertyOf(data, 'github_org');
  return typeof account === 'string' && account ? account : null;
}

export function loopRepository(db: Db): LoopWorkspaces {
  return {
    async workspaceOf(person, repo) {
      const { data, error } = await db.rpc('repo_workspace', { person, repo });
      if (error) throw new Error(`repo_workspace: ${error.message}`);
      const row: unknown = Array.isArray(data) ? data[0] : data;
      const workspace = propertyOf(row, 'workspace_id');
      if (typeof workspace === 'string' && workspace) return { workspace, account: await accountOf(db, workspace) };
      const refusal = propertyOf(row, 'refusal');
      return { refusal: typeof refusal === 'string' && refusal ? refusal : NO_REASON };
    },
  };
}

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '../../../../supabase/database.types.ts';
import type { ProductSubSessions, WorkspaceSubSessions } from './sub-sessions-switch.model';
import { setProductSubSessions, setWorkspaceSubSessions } from './sub-sessions-switch.repository';

// The sub-sessions switches' writes in the browser (PRD omni-loop-36 s9): the database's setters called as
// the signed-in person, with the publishable key only; in the demo, nothing is written and the switch
// only moves.

export type SwitchSource = { kind: 'demo' } | { kind: 'database'; url: string; key: string };

/** What a switch writes: the workspace's default, or one product's own value. */
export type SwitchTarget =
  | { scope: 'workspace'; workspace: string; value: WorkspaceSubSessions }
  | { scope: 'product'; product: string; value: ProductSubSessions };

/** Writes the switch's new value; whether it was accepted. */
export function switchSubSessions(source: SwitchSource, target: SwitchTarget): Promise<boolean> {
  if (source.kind === 'demo') return Promise.resolve(true);
  const db = createBrowserClient<Database>(source.url, source.key);
  return target.scope === 'workspace'
    ? setWorkspaceSubSessions(db, target.workspace, target.value)
    : setProductSubSessions(db, target.product, target.value);
}

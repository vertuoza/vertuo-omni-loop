import 'server-only';
import type { MemberSession } from '../data/member-session';
import { memberWorkspace } from '../data/workspace';
import type { ProductSubSessions } from './sub-sessions-switch.model';
import { productsSubSessionsOf, workspaceSubSessionsOf } from './sub-sessions-switch.repository';
import type { WorkspaceSwitchView } from './sub-sessions-switch';

// The Products page's sub-sessions read (PRD omni-loop-36 s9), as the signed-in person, so row-level security
// decides what it returns. Null when it cannot be read, and the switch is then left out. In the demo, a
// workspace an owner reads Off, whose switch only moves. A product's switch is read by its Settings
// (product-knowledge/settings/sub-sessions-load.ts).

/** What the Products page draws: the workspace's switch and each product's own value, for its tiles. */
export interface ProductsSubSessions {
  view: WorkspaceSwitchView;
  products: Record<string, ProductSubSessions>;
}

/** The Products page's switch; `owner` is what the page's list already read. */
export async function loadWorkspaceSubSessions(session: MemberSession, owner: boolean): Promise<ProductsSubSessions | null> {
  if (session.kind === 'demo') return { view: { workspace: 'demo', value: 'off', owner: true, source: { kind: 'demo' } }, products: {} };
  if (session.kind !== 'signed-in') return null;
  const workspace = await memberWorkspace(session.db, session.user.id);
  if (workspace === null) return null;
  const [value, products] = await Promise.all([workspaceSubSessionsOf(session.db, workspace.id), productsSubSessionsOf(session.db, workspace.id)]);
  if (value === null) return null;
  return { view: { workspace: workspace.id, value, owner, source: { kind: 'database', ...session.env } }, products };
}


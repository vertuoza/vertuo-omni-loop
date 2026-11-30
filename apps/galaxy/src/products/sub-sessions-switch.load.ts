import 'server-only';
import type { MemberSession } from '../data/member-session';
import { memberWorkspace } from '../data/workspace';
import type { ProductSubSessions } from './sub-sessions-switch.model';
import { productsSubSessionsOf, productSubSessionsOf, workspaceSubSessionsOf } from './sub-sessions-switch.repository';
import type { ProductSwitchView, WorkspaceSwitchView } from './sub-sessions-switch';

// The sub-sessions switches' reads (PRD omni-loop-36 s9), as the signed-in person, so row-level security
// decides what they return. Null when they cannot be read, and the switch is then left out. In the demo, a
// workspace an owner reads Off, whose switches only move.

/** What the Products page draws: the workspace's switch and each product's own value, for its tiles. */
export interface ProductsSubSessions {
  view: WorkspaceSwitchView;
  products: Record<string, ProductSubSessions>;
}

const DEMO_SOURCE = { kind: 'demo' } as const;

/** The Products page's switch; `owner` is what the page's list already read. */
export async function loadWorkspaceSubSessions(session: MemberSession, owner: boolean): Promise<ProductsSubSessions | null> {
  if (session.kind === 'demo') return { view: { workspace: 'demo', value: 'off', owner: true, source: DEMO_SOURCE }, products: {} };
  if (session.kind !== 'signed-in') return null;
  const workspace = await memberWorkspace(session.db, session.user.id);
  if (workspace === null) return null;
  const [value, products] = await Promise.all([workspaceSubSessionsOf(session.db, workspace.id), productsSubSessionsOf(session.db, workspace.id)]);
  if (value === null) return null;
  return { view: { workspace: workspace.id, value, owner, source: { kind: 'database', ...session.env } }, products };
}

/** A product's switch in its Settings. */
export async function loadProductSubSessions(session: MemberSession, product: string): Promise<ProductSwitchView | null> {
  if (session.kind === 'demo') return { product, value: 'follow', workspaceValue: 'off', owner: true, source: DEMO_SOURCE };
  if (session.kind !== 'signed-in') return null;
  const own = await productSubSessionsOf(session.db, product);
  if (own === null) return null;
  const [workspaceValue, role] = await Promise.all([workspaceSubSessionsOf(session.db, own.workspace), roleOf(session, own.workspace)]);
  if (workspaceValue === null) return null;
  return { product, value: own.product, workspaceValue, owner: role === 'owner', source: { kind: 'database', ...session.env } };
}

async function roleOf(session: Extract<MemberSession, { kind: 'signed-in' }>, workspace: string): Promise<unknown> {
  const { data, error } = await session.db.from('workspace_members').select('role').eq('workspace_id', workspace).eq('user_id', session.user.id).maybeSingle();
  return error ? null : data?.role;
}

import 'server-only';
import type { MemberSession } from '../../data/member-session';
import type { ProductSwitchView } from '../../products/sub-sessions-switch';
import { productSubSessionsOf, workspaceSubSessionsOf } from '../../products/sub-sessions-switch.repository';
import { roleIn } from './mcp-server.repository';

// The Sub-sessions switch of a product's Settings, read (PRD omni-loop-36 s9) as the signed-in person, so
// row-level security decides what it returns: the product's own value, its workspace's, and whether the
// person owns the workspace. Null when it cannot be read, and the switch is then left out. In the demo, a
// product following a workspace that reads Off, whose switch only moves.

export async function loadProductSubSessions(session: MemberSession, product: string): Promise<ProductSwitchView | null> {
  if (session.kind === 'demo') return { product, value: 'follow', workspaceValue: 'off', owner: true, source: { kind: 'demo' } };
  if (session.kind !== 'signed-in') return null;
  const own = await productSubSessionsOf(session.db, product);
  if (own === null) return null;
  const [workspaceValue, role] = await Promise.all([workspaceSubSessionsOf(session.db, own.workspace), roleIn(session.db, own.workspace, session.user.id)]);
  if (workspaceValue === null) return null;
  return { product, value: own.product, workspaceValue, owner: role === 'owner', source: { kind: 'database', ...session.env } };
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { productValueOf, workspaceValueOf, type ProductSubSessions, type WorkspaceSubSessions } from './sub-sessions-switch.model';

// The sub-sessions switches' storage (PRD omni-loop-36 s9), on the client it is given, the signed-in
// person's, so row-level security decides what each read returns. The writes are
// set_workspace_sub_sessions() and set_product_sub_sessions()
// (supabase/migrations/20270129210000_sub_sessions_flag.sql): only the workspace's owner may call them
// (42501 anyone else). No rule lives here.

type Db = Pick<SupabaseClient, 'from'>;

/** The workspace's default; null when it cannot be read. */
export async function workspaceSubSessionsOf(db: Db, workspace: string): Promise<WorkspaceSubSessions | null> {
  const { data, error } = await db.from('workspaces').select('sub_sessions').eq('id', workspace).maybeSingle();
  const row: { sub_sessions?: unknown } | null = data;
  return error || row === null ? null : workspaceValueOf(row.sub_sessions);
}

/** Each product of the workspace's own value, by product id; empty when it cannot be read. */
export async function productsSubSessionsOf(db: Db, workspace: string): Promise<Record<string, ProductSubSessions>> {
  const { data, error } = await db.from('products').select('id, sub_sessions').eq('workspace_id', workspace);
  const rows: { id: string; sub_sessions?: unknown }[] | null = data;
  if (error || rows === null) return {};
  return Object.fromEntries(rows.map((row) => [row.id, productValueOf(row.sub_sessions)]));
}

/** A product's own value and its workspace's; null when it cannot be read. */
export async function productSubSessionsOf(db: Db, product: string): Promise<{ workspace: string; product: ProductSubSessions } | null> {
  const { data, error } = await db.from('products').select('workspace_id, sub_sessions').eq('id', product).maybeSingle();
  const row: { workspace_id: string; sub_sessions?: unknown } | null = data;
  return error || row === null ? null : { workspace: row.workspace_id, product: productValueOf(row.sub_sessions) };
}

/** The caller's role in the workspace; null when it cannot be read. */
export async function roleIn(db: Db, workspace: string, user: string): Promise<unknown> {
  const { data, error } = await db.from('workspace_members').select('role').eq('workspace_id', workspace).eq('user_id', user).maybeSingle();
  const row: { role?: unknown } | null = data;
  return error ? null : row?.role;
}

/** Switches the workspace's default as the caller; whether the database accepted it. */
export async function setWorkspaceSubSessions(db: Pick<SupabaseClient, 'rpc'>, workspace: string, value: WorkspaceSubSessions): Promise<boolean> {
  const { error } = await db.rpc('set_workspace_sub_sessions', { p_workspace: workspace, p_value: value });
  return !error;
}

/** Switches a product's own value as the caller; whether the database accepted it. */
export async function setProductSubSessions(db: Pick<SupabaseClient, 'rpc'>, product: string, value: ProductSubSessions): Promise<boolean> {
  const { error } = await db.rpc('set_product_sub_sessions', { p_product: product, p_value: value });
  return !error;
}

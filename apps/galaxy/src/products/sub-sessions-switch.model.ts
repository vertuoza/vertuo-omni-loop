// The two sub-sessions switches of the Omni page as pure data (PRD omni-loop-36 s9): the workspace's
// default above the list on /app/products (`Off`, `On`), and each product's own in its Settings
// (`Follow the workspace`, `On`, `Off`). Their words, their options, and what a product reads once it
// follows the workspace, as the kit resolves it (kit/lib/sub-session/flag.ts). Nothing here fetches or
// writes: the values are stored in workspaces.sub_sessions and products.sub_sessions
// (supabase/migrations/20270129210000_sub_sessions_flag.sql), and only the workspace's owner switches them.

const WORKSPACE_VALUES = ['off', 'on'] as const;
const PRODUCT_VALUES = ['follow', 'on', 'off'] as const;

export type WorkspaceSubSessions = (typeof WORKSPACE_VALUES)[number];
export type ProductSubSessions = (typeof PRODUCT_VALUES)[number];

export const WORKSPACE_TITLE = 'Sub-sessions for every product';
export const PRODUCT_TITLE = 'Sub-sessions';
export const SWITCH_LEDE = 'Builds each repository in its own session.';
export const OWNER_ONLY = 'Only the workspace’s owner switches this.';
export const REFUSED = 'Only the workspace’s owner can change this.';

const LABELS: Record<ProductSubSessions, string> = { follow: 'Follow the workspace', on: 'On', off: 'Off' };

export interface SwitchOption<V extends string> {
  id: V;
  label: string;
}

export const WORKSPACE_OPTIONS: readonly SwitchOption<WorkspaceSubSessions>[] = WORKSPACE_VALUES.map((id) => ({ id, label: LABELS[id] }));
export const PRODUCT_OPTIONS: readonly SwitchOption<ProductSubSessions>[] = PRODUCT_VALUES.map((id) => ({ id, label: LABELS[id] }));

/** A stored workspace value as the switch reads it: anything but `on` reads Off, as the kit does. */
export const workspaceValueOf = (value: unknown): WorkspaceSubSessions => (value === 'on' ? 'on' : 'off');

/** A stored product value as the switch reads it: anything unknown reads Follow the workspace. */
export const productValueOf = (value: unknown): ProductSubSessions => (value === 'on' || value === 'off' ? value : 'follow');

/** What a product reads: its own `on` or `off`, else the workspace's. */
export const effectiveOf = (workspace: WorkspaceSubSessions, product: ProductSubSessions): WorkspaceSubSessions =>
  product === 'follow' ? workspace : product;

/** The state a switch's title shows: `On` or `Off`. */
export const stateLabel = (value: WorkspaceSubSessions): string => LABELS[value];

/** The product switch's line under its title: what the workspace says, which a Follow reads. */
export const followLine = (workspace: WorkspaceSubSessions): string => `The workspace says ${LABELS[workspace]}.`;

/** The note a product's tile adds on the Products page: only when the product reads On. */
export const tileNote = (workspace: WorkspaceSubSessions, product: ProductSubSessions | undefined): string | null =>
  effectiveOf(workspace, product ?? 'follow') === 'on' ? 'sub-sessions on' : null;


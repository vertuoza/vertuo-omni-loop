import { describe, expect, it, vi } from 'vitest';
import {
  productsSubSessionsOf, productSubSessionsOf, roleIn, setProductSubSessions, setWorkspaceSubSessions, workspaceSubSessionsOf,
} from './sub-sessions-switch.repository';

// The sub-sessions switches' storage on a stubbed client (PRD omni-loop-36 s9): the columns it reads, the
// setters it calls with their arguments, and a refusal or a failed read answered as such.

type Answer = { data: unknown; error: unknown };

/** A client whose every read chain answers `answer`, recording the table and the filters. */
function reads(answer: Answer) {
  const seen: unknown[][] = [];
  const chain = {
    select: (columns: string) => { seen.push(['select', columns]); return chain; },
    eq: (column: string, value: string) => { seen.push(['eq', column, value]); return chain; },
    maybeSingle: () => Promise.resolve(answer),
    then: (resolve: (a: Answer) => unknown) => Promise.resolve(answer).then(resolve),
  };
  const from = (table: string) => { seen.push(['from', table]); return chain; };
  return { db: { from } as unknown as Parameters<typeof workspaceSubSessionsOf>[0], seen };
}

describe('the sub-sessions reads', () => {
  it('reads the workspace\'s default, and null when it cannot', async () => {
    const ok = reads({ data: { sub_sessions: 'on' }, error: null });
    expect(await workspaceSubSessionsOf(ok.db, 'w-1')).toBe('on');
    expect(ok.seen).toEqual([['from', 'workspaces'], ['select', 'sub_sessions'], ['eq', 'id', 'w-1']]);
    expect(await workspaceSubSessionsOf(reads({ data: null, error: { message: 'down' } }).db, 'w-1')).toBeNull();
    expect(await workspaceSubSessionsOf(reads({ data: null, error: null }).db, 'w-1')).toBeNull();
  });

  it('reads each product\'s own value by id, and none when it cannot', async () => {
    const ok = reads({ data: [{ id: 'p-1', sub_sessions: 'on' }, { id: 'p-2', sub_sessions: 'follow' }], error: null });
    expect(await productsSubSessionsOf(ok.db, 'w-1')).toEqual({ 'p-1': 'on', 'p-2': 'follow' });
    expect(ok.seen).toContainEqual(['eq', 'workspace_id', 'w-1']);
    expect(await productsSubSessionsOf(reads({ data: null, error: { message: 'down' } }).db, 'w-1')).toEqual({});
  });

  it('reads a product\'s own value and its workspace', async () => {
    expect(await productSubSessionsOf(reads({ data: { workspace_id: 'w-1', sub_sessions: 'off' }, error: null }).db, 'p-1')).toEqual({ workspace: 'w-1', product: 'off' });
    expect(await productSubSessionsOf(reads({ data: null, error: null }).db, 'p-1')).toBeNull();
  });

  it('reads the caller\'s role in the workspace, and null when it cannot', async () => {
    const ok = reads({ data: { role: 'owner' }, error: null });
    expect(await roleIn(ok.db, 'w-1', 'u-1')).toBe('owner');
    expect(ok.seen).toEqual([['from', 'workspace_members'], ['select', 'role'], ['eq', 'workspace_id', 'w-1'], ['eq', 'user_id', 'u-1']]);
    expect(await roleIn(reads({ data: null, error: { message: 'down' } }).db, 'w-1', 'u-1')).toBeNull();
  });
});

describe('the sub-sessions setters', () => {
  it('AC-9: calls the owner-only setters, and answers false when the database refuses', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'on', error: null });
    expect(await setWorkspaceSubSessions({ rpc } as never, 'w-1', 'on')).toBe(true);
    expect(rpc).toHaveBeenCalledWith('set_workspace_sub_sessions', { p_workspace: 'w-1', p_value: 'on' });
    expect(await setProductSubSessions({ rpc } as never, 'p-1', 'follow')).toBe(true);
    expect(rpc).toHaveBeenCalledWith('set_product_sub_sessions', { p_product: 'p-1', p_value: 'follow' });
    const refused = vi.fn().mockResolvedValue({ data: null, error: { code: '42501', message: 'Only the workspace\'s owner can switch sub-sessions.' } });
    expect(await setWorkspaceSubSessions({ rpc: refused } as never, 'w-1', 'off')).toBe(false);
    expect(await setProductSubSessions({ rpc: refused } as never, 'p-1', 'on')).toBe(false);
  });
});

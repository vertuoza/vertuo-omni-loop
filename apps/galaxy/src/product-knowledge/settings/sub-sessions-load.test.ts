import { describe, expect, it, vi } from 'vitest';
import type { MemberSession } from '../../data/member-session';

// The Sub-sessions switch of a product's Settings, read (PRD omni-loop-36 s9) with the storage stubbed: the
// demo's switch, nothing signed out or unreadable, and the owner told apart from any other member.

interface Stubs {
  own: { workspace: string; product: 'follow' | 'on' | 'off' } | null;
  workspace: 'off' | 'on' | null;
  role: string | null;
}

const state = vi.hoisted((): Stubs => ({ own: null, workspace: null, role: null }));

vi.mock('server-only', () => ({}));
vi.mock('../../products/sub-sessions-switch.repository', () => ({
  productSubSessionsOf: () => Promise.resolve(state.own),
  workspaceSubSessionsOf: () => Promise.resolve(state.workspace),
}));
vi.mock('./mcp-server.repository', () => ({ roleIn: () => Promise.resolve(state.role) }));

const { loadProductSubSessions } = await import('./sub-sessions-load');

const SIGNED_IN = { kind: 'signed-in', db: {}, user: { id: 'u-1' }, env: { url: 'https://db.example', key: 'publishable' } } as unknown as MemberSession;

describe('loadProductSubSessions', () => {
  it('draws the demo\'s switch, following a workspace that reads Off', async () => {
    expect(await loadProductSubSessions({ kind: 'demo' }, 'p-1')).toEqual({ product: 'p-1', value: 'follow', workspaceValue: 'off', owner: true, source: { kind: 'demo' } });
  });

  it('reads nothing signed out, nor when the product or its workspace cannot be read', async () => {
    expect(await loadProductSubSessions({ kind: 'sign-in' }, 'p-1')).toBeNull();
    state.own = null;
    expect(await loadProductSubSessions(SIGNED_IN, 'p-1')).toBeNull();
    state.own = { workspace: 'w-1', product: 'on' };
    state.workspace = null;
    expect(await loadProductSubSessions(SIGNED_IN, 'p-1')).toBeNull();
  });

  it('AC-9: lets the owner switch it, and any other member only read it', async () => {
    state.own = { workspace: 'w-1', product: 'on' };
    state.workspace = 'off';
    state.role = 'owner';
    expect(await loadProductSubSessions(SIGNED_IN, 'p-1')).toEqual({
      product: 'p-1', value: 'on', workspaceValue: 'off', owner: true, source: { kind: 'database', url: 'https://db.example', key: 'publishable' },
    });
    state.role = 'member';
    expect((await loadProductSubSessions(SIGNED_IN, 'p-1'))?.owner).toBe(false);
  });
});

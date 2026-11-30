import { describe, expect, it, vi } from 'vitest';
import { propertyOf } from 'omni-loop/kit/lib/narrow.ts';
import { readSubSessions, type SubSessionsDeps } from './sub-sessions-api';

// GET /api/products/sub-sessions?repo=<owner/name>[&product=] (PRD omni-loop-36 s1), with a stubbed
// Supabase client: the two values of the repository's product as product_sub_sessions() answers them
// for the caller, and each refusal, in plain words.

const ADA = { id: '00000000-0000-4000-8000-0000000000a1', email: 'ada@acme.test', member: true };
const CARL = { id: '00000000-0000-4000-8000-0000000000c1', email: 'carl@other.test', member: false };
const INSTALL = 'https://github.com/apps/omni-loop-invader/installations/new';
const MOBILE = { name: 'Mobile', key: 'mobile', workspace: 'on', product: 'off' };

type Answer = { data: unknown; error: unknown };

function world({ database = true, answer }: { database?: boolean; answer?: Answer } = {}) {
  const calls: Array<{ fn: string; args: unknown }> = [];
  const users: Record<string, typeof ADA> = { 'ada-token': ADA, 'carl-token': CARL };
  const client = (token: string) => ({
    auth: {
      getUser: (jwt: string) => Promise.resolve({ data: { user: users[jwt] ?? null }, error: users[jwt] ? null : { status: 401, message: 'bad jwt' } }),
    },
    rpc: (fn: string, args: unknown) => {
      calls.push({ fn, args });
      if (answer) return Promise.resolve(answer);
      if (!users[token]?.member) return Promise.resolve({ data: null, error: { code: '42501', message: 'you are not a member of Acme, which owns acme/mobile' } });
      return Promise.resolve({ data: MOBILE, error: null });
    },
  });
  const deps: SubSessionsDeps = { connect: database ? (client as unknown as NonNullable<SubSessionsDeps['connect']>) : null, installLink: INSTALL };
  const get = async (query: string, token: string | null = 'ada-token') => {
    const response = await readSubSessions(new Request(`https://omni.example/api/products/sub-sessions${query}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }), deps);
    const body: unknown = await response.json();
    return { status: response.status, body, cache: response.headers.get('cache-control') };
  };
  return { calls, get };
}

describe('GET /api/products/sub-sessions', () => {
  it("answers the product's two values, never cached, naming the product only when asked", async () => {
    const w = world();
    expect(await w.get('?repo=acme/mobile')).toEqual({ status: 200, body: MOBILE, cache: 'no-store' });
    await w.get('?repo=acme/mobile&product=mobile');
    expect(w.calls).toEqual([
      { fn: 'product_sub_sessions', args: { p_repo: 'acme/mobile' } },
      { fn: 'product_sub_sessions', args: { p_repo: 'acme/mobile', p_product: 'mobile' } },
    ]);
  });

  it('refuses a malformed repository or product, with no database call', async () => {
    const w = world();
    expect(await w.get('?repo=mobile')).toMatchObject({ status: 400, body: { error: '`repo` must be the repository as owner/name.' } });
    expect(await w.get('')).toMatchObject({ status: 400 });
    expect(await w.get('?repo=acme/mobile&product=')).toMatchObject({ status: 400 });
    expect(await w.get(`?repo=acme/mobile&product=${'x'.repeat(201)}`)).toMatchObject({ status: 400 });
    expect(w.calls).toEqual([]);
  });

  it('refuses a call with no valid sign-in', async () => {
    expect((await world().get('?repo=acme/mobile', null)).status).toBe(401);
    expect((await world().get('?repo=acme/mobile', 'stale-token')).status).toBe(401);
  });

  it("refuses a caller outside the repository's workspace with the database's reason and the install link", async () => {
    const got = await world().get('?repo=acme/mobile', 'carl-token');
    expect(got.status).toBe(403);
    expect(propertyOf(got.body, 'error')).toContain('you are not a member of Acme');
  });

  it("answers the database's own words for no product (404) and several products (409)", async () => {
    const none = await world({ answer: { data: null, error: { code: 'P0002', message: 'acme/mobile is in no product yet.' } } }).get('?repo=acme/mobile');
    expect(none).toMatchObject({ status: 404, body: { error: 'acme/mobile is in no product yet.' } });
    const several = await world({ answer: { data: null, error: { code: '21000', message: 'acme/mobile is in 2 products: A, B; pass --product to name one.' } } }).get('?repo=acme/mobile');
    expect(several).toMatchObject({ status: 409, body: { error: 'acme/mobile is in 2 products: A, B; pass --product to name one.' } });
    const shape = await world({ answer: { data: null, error: { code: '22023', message: 'Repository: owner/name.' } } }).get('?repo=acme/mobile');
    expect(shape).toMatchObject({ status: 400, body: { error: 'Repository: owner/name.' } });
  });

  it('answers 500 when the database fails or answers out of shape, and 503 with no database', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await world({ answer: { data: null, error: { code: 'XX000', message: 'boom' } } }).get('?repo=acme/mobile')).status).toBe(500);
    expect((await world({ answer: { data: { ...MOBILE, workspace: 'follow' }, error: null } }).get('?repo=acme/mobile')).status).toBe(500);
    expect((await world({ database: false }).get('?repo=acme/mobile')).status).toBe(503);
    log.mockRestore();
  });
});

// The sub-sessions flag (PRD omni-loop-36 s1): a product's own value wins, `follow` reads the
// workspace's, and anything the page does not answer clearly reads off, with why.
import { describe, expect, it } from 'vitest';
import { AskCallError } from '../ask/client.ts';
import type { TokenStore } from '../ask/client.ts';
import { readSubSessions, resolveSubSessions, subSessionsLine, subSessionsReading } from './flag.ts';

describe('resolveSubSessions', () => {
  it('AC-1: a workspace On and a product Off read off, from the product', () => {
    expect(resolveSubSessions('on', 'off')).toEqual({ flag: 'off', from: 'product' });
  });

  it.each([
    ['off', 'follow', 'off', 'workspace'],
    ['on', 'follow', 'on', 'workspace'],
    ['off', 'on', 'on', 'product'],
    ['on', 'on', 'on', 'product'],
    ['off', 'off', 'off', 'product'],
    ['on', 'off', 'off', 'product'],
  ] as const)('AC-1: workspace %s and product %s read %s (%s)', (workspace, product, flag, from) => {
    expect(resolveSubSessions(workspace, product)).toEqual({ flag, from });
  });
});

describe('subSessionsReading', () => {
  it('AC-1: reads the page\'s two values through the resolution', async () => {
    const reading = await subSessionsReading(() => Promise.resolve({ name: 'Mobile', key: 'mobile', workspace: 'on', product: 'off' }));
    expect(reading).toEqual({ flag: 'off', from: 'product', why: null });
    expect(subSessionsLine(reading)).toBe('sub-sessions: off (product)');
    expect(subSessionsLine(await subSessionsReading(() => Promise.resolve({ workspace: 'on', product: 'follow' })))).toBe('sub-sessions: on (workspace)');
  });

  it('AC-1: an unreadable page reads off, saying why', async () => {
    const malformed = await subSessionsReading(() => Promise.resolve({ workspace: 'maybe', product: 'follow' }));
    expect(subSessionsLine(malformed)).toBe('sub-sessions: off · malformed reply');
    expect(await subSessionsReading(() => Promise.reject(new AskCallError('x')))).toEqual({ flag: 'off', from: null, why: 'unreachable' });
    expect(await subSessionsReading(() => Promise.reject(new AskCallError('x', { status: 403 })))).toEqual({ flag: 'off', from: null, why: 'refused (403)' });
    const several = await subSessionsReading(() => Promise.reject(new AskCallError('x', { status: 409, reason: 'a/b is in 2 products: A, B; pass --product to name one.' })));
    expect(subSessionsLine(several)).toBe('sub-sessions: off · refused (409): a/b is in 2 products: A, B; pass --product to name one.');
  });

  it('lets an error that is not a call error through', async () => {
    await expect(subSessionsReading(() => Promise.reject(new TypeError('bug')))).rejects.toThrow('bug');
  });
});

/** A token store holding one sign-in for `host`, or none. */
function store(host: string | null): TokenStore {
  return { read: (asked) => (asked === host ? { access_token: 'a', refresh_token: 'r' } : null), write: () => undefined };
}

describe('readSubSessions', () => {
  it('reads off without calling when no Omni page is set or nobody signed in', async () => {
    const fetch = () => Promise.reject(new Error('called'));
    expect(subSessionsLine(await readSubSessions(null, { repo: 'a/b', fetch }))).toBe('sub-sessions: off · no Omni page is set here (ask.url)');
    expect(subSessionsLine(await readSubSessions('https://omni.test', { repo: 'a/b', tokens: store(null), fetch }))).toBe('sub-sessions: off · no sign-in (omni signin)');
  });

  it('asks the route for the repository and the product named', async () => {
    const asked: string[] = [];
    const fetch = (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response(JSON.stringify({ name: 'Mobile', key: 'mobile', workspace: 'off', product: 'on' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    };
    const reading = await readSubSessions('https://omni.test', { repo: 'a/b', product: 'mobile', tokens: store('omni.test'), fetch });
    expect(subSessionsLine(reading)).toBe('sub-sessions: on (product)');
    expect(asked).toEqual(['https://omni.test/api/products/sub-sessions?repo=a%2Fb&product=mobile']);
  });
});

// `omni session flag [--product <key>]` (PRD omni-loop-36 s1), through `main()` on a fixture repository
// with the sub-sessions route stubbed: the line, the call and the exit code (0 read, 1 not read).
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../../test/fixture.ts';
import { main } from '../../bin/omni.ts';
import type { Tokens } from '../ask/schema.ts';

const HOST = 'omni.test';

function io() {
  const out: string[] = [];
  return { out: () => out.join(''), stdout: { write: (s: string) => out.push(s) }, stderr: { write: () => undefined } };
}

const memoryTokens = (entries: Record<string, Tokens>) =>
  ({ read: (host: string) => entries[host] ?? null, write: (host: string, tokens: Tokens) => { entries[host] = tokens; } });

const checkout = (url = 'https://omni.test') =>
  makeRepo({ git: true, files: { '.omni-loop/config.yml': `kit: 1\nrepo:\n  slug: acme/widgets\nask:\n  url: ${url}\n` } }).root;

/** Answers every call with `status` and `body`, recording each URL. */
function stub(status: number, body: unknown) {
  const urls: string[] = [];
  const fetch = (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { urls, fetch };
}

async function flagOf(args: string[], fetch: unknown, signedIn = true) {
  const s = io();
  const tokens = memoryTokens(signedIn ? { [HOST]: { access_token: 'a', refresh_token: 'r' } } : {});
  const code = await main(['session', 'flag', ...args], { cwd: checkout(), ...s, tokens, env: {}, fetch });
  return { code, out: s.out() };
}

describe('omni session flag', () => {
  it('AC-1: prints off from the product when the workspace is on and the product off, and exits 0', async () => {
    const { urls, fetch } = stub(200, { name: 'Widgets', key: 'widgets', workspace: 'on', product: 'off' });
    expect(await flagOf([], fetch)).toEqual({ code: 0, out: 'sub-sessions: off (product)\n' });
    expect(urls).toEqual(['https://omni.test/api/products/sub-sessions?repo=acme%2Fwidgets']);
  });

  it('names the product asked with --product', async () => {
    const { urls, fetch } = stub(200, { name: 'Widgets', key: 'widgets', workspace: 'on', product: 'follow' });
    expect(await flagOf(['--product', 'widgets'], fetch)).toEqual({ code: 0, out: 'sub-sessions: on (workspace)\n' });
    expect(urls).toEqual(['https://omni.test/api/products/sub-sessions?repo=acme%2Fwidgets&product=widgets']);
  });

  it('AC-1: reads off, saying why, when the page refuses or nobody signed in, and exits 1', async () => {
    expect(await flagOf([], stub(409, { error: 'acme/widgets is in 2 products: A, B; pass --product to name one.' }).fetch))
      .toEqual({ code: 1, out: 'sub-sessions: off · refused (409): acme/widgets is in 2 products: A, B; pass --product to name one.\n' });
    const silent = stub(200, {});
    expect(await flagOf([], silent.fetch, false)).toEqual({ code: 1, out: 'sub-sessions: off · no sign-in (omni signin)\n' });
    expect(silent.urls).toEqual([]);
  });

  it('is a usage error with a stray argument', async () => {
    expect((await flagOf(['widgets'], stub(200, {}).fetch)).code).toBe(2);
  });
});

// Bug #3626, the ask client's side: with `retries`, a call that may pass is sent again, but a refresh token is
// sent once whatever answers, since replaying one the server rotated revokes the whole sign-in. A renewal that
// fails says why in the exchange's own words, never `unreachable` for a reply that came back.
import { describe, expect, it } from 'vitest';
import { askClient } from './client.ts';
import { appRetries } from './retry.ts';
import type { Tokens } from './schema.ts';

const HOST = 'omni.test';

function memoryTokens(entry: Tokens, omniToken?: string) {
  const store: Record<string, Tokens> = { [HOST]: entry };
  return { ...(omniToken ? { omniToken } : {}), read: (host: string) => store[host] ?? null, write: (host: string, tokens: Tokens) => { store[host] = tokens; } };
}

/** A client whose fetch answers `reply()` each time, the paths it was called on, and its recorded pauses. */
function clientAnswering(reply: () => Response, tokens = memoryTokens({ access_token: 'access-1', refresh_token: 'refresh-1' })) {
  const paths: string[] = [];
  const pauses: number[] = [];
  const fetch = (url: string) => {
    paths.push(new URL(url).pathname);
    return Promise.resolve(reply());
  };
  const sleep = (ms: number) => {
    pauses.push(ms);
    return Promise.resolve();
  };
  const client = askClient({ baseUrl: `https://${HOST}`, host: HOST, tokens, fetch, retries: appRetries(sleep) });
  return { client, paths, pauses };
}

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

describe('the ask client with retries', () => {
  it('sends a refresh token once, even when the app answers 503', async () => {
    const { client, paths, pauses } = clientAnswering(() => json(503, { error: 'database down' }));
    expect(await client.renewal()).toEqual({ outcome: 'failed', line: 'POST /api/ask/token: 503 database down' });
    expect({ paths, pauses }).toEqual({ paths: ['/api/ask/token'], pauses: [] });
  });

  it('keeps the one word renew() gave before for a failure: unreachable', async () => {
    const { client } = clientAnswering(() => json(502));
    expect(await client.renew()).toBe('unreachable');
  });

  it('trades a kit token again after a 503, and names the status and the reason once the budget is spent', async () => {
    const kitToken = ['omni', 'kit', 'b'.repeat(24)].join('_');
    const { client, paths, pauses } = clientAnswering(() => json(503, { error: 'database down' }), memoryTokens({ access_token: 'access-1' }, kitToken));
    expect(await client.renewal()).toEqual({ outcome: 'failed', line: `OMNI_TOKEN: ${HOST} answered 503: database down` });
    expect({ paths, pauses }).toEqual({ paths: ['/api/ask/token', '/api/ask/token', '/api/ask/token'], pauses: [1000, 2000] });
  });
});

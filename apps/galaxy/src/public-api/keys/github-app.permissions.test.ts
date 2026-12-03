import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { mintToken } from './github-app';

vi.mock('server-only', () => ({}));

// What a job's token may read beyond APP_PERMISSIONS (#3401): its CI runs, when the App's installation holds `actions`.
// `omni bug ci` reads a fix's runs with the job's token (level B of the bug-fix proof); without `actions: read` GitHub
// answers 403 and every runner bug fix without a preview hook stays a draft. GitHub refuses a token that asks a
// permission the installation lacks, so an installation without `actions` is asked exactly APP_PERMISSIONS, as before.
// The private key is made here, when the test runs: the repository holds no key (secret-shapes-guard).

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CREDS = { appId: '123456', privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString() };
const clock = () => Date.parse('2026-10-22T10:00:00Z');
const MINT = 'https://api.github.com/app/installations/5001/access_tokens';
const BASE = { contents: 'write', pull_requests: 'write', issues: 'write', metadata: 'read' };

/** The permissions the mint asked GitHub for, for an installation that holds `held`. */
async function asked(held: Record<string, string>): Promise<unknown> {
  const bodies: unknown[] = [];
  const fetchImpl = (url: string, init: RequestInit): Promise<Response> => {
    if (url === MINT && typeof init.body === 'string') bodies.push(JSON.parse(init.body));
    return Promise.resolve(new Response(JSON.stringify({ token: 'minted', expires_at: '2026-10-22T11:00:00Z' }), { status: 201 }));
  };
  const installation = { id: 5001, account: 'Acme', permissions: held };
  await mintToken(CREDS, installation, ['Acme/web'], fetchImpl, clock);
  expect(bodies).toHaveLength(1);
  return (bodies[0] as { permissions: unknown }).permissions;
}

describe('a job\'s token and its CI runs', () => {
  it('AC-12: asks actions: read when the installation holds actions at read, so the job can read its CI runs', async () => {
    expect(await asked({ ...BASE, actions: 'read' })).toEqual({ ...BASE, actions: 'read' });
  });

  it('AC-12: asks actions: read, never more, when the installation holds actions at write', async () => {
    expect(await asked({ ...BASE, actions: 'write' })).toEqual({ ...BASE, actions: 'read' });
  });

  it('AC-12: asks exactly contents, pull_requests, issues and metadata when the installation holds no actions, which GitHub would refuse', async () => {
    expect(await asked(BASE)).toEqual(BASE);
    expect(await asked({ ...BASE, actions: 'none' })).toEqual(BASE);
  });
});

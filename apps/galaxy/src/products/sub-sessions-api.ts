// The sub-sessions values of a product, read for the kit (PRD omni-loop-36 s1), as a plain function of a
// Request, so it is tested with a stubbed Supabase client and the route stays one line:
//
//   GET /api/products/sub-sessions?repo=<owner/name>[&product=<key or name>]
//     → 200 {name, key, workspace: 'off' | 'on', product: 'follow' | 'on' | 'off'}
//
// The kit (`omni session flag`) calls it with the terminal's sign-in and resolves the two values itself
// (kit/lib/sub-session/flag.ts). The database's product_sub_sessions()
// (supabase/migrations/20270129210000_sub_sessions_flag.sql), run as the caller, picks the product as
// knowledge_product_for_repo() does: the one named among the repository's products, else its only live
// one. Refusals follow ADR-0029, each `{error}` in plain words: 400 a malformed repository or product,
// 401 no valid bearer token, 403 a repository outside the caller's workspaces (with the App's install
// link), 404 no such product, 409 several products and none named, 503 no database here, 500 the
// database failed or answered out of shape.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { authenticate, withInstallLink, type TokenCheck } from '../ask/auth';
import { refuse, reply } from '../business-api/reply';
import { productSubSessions } from './sub-sessions-api.repository';

/** A Supabase client acting as one access token: the Auth server's check and the functions. */
export type SubSessionsClient = TokenCheck & Pick<SupabaseClient, 'rpc'>;

export type SubSessionsDeps = {
  /** A client acting as the given access token, or null when no database is configured. */
  connect: ((token: string) => SubSessionsClient) | null;
  /** The App's install link, put after the database's install hint; null or missing: the hint alone. */
  installLink?: string | null;
};

/** What product_sub_sessions() answers. */
const SubSessionsSchema = z.object({
  name: z.string(),
  key: z.string().nullable(),
  workspace: z.enum(['off', 'on']),
  product: z.enum(['follow', 'on', 'off']),
});

const OWNER_NAME = /^[\w.-]+\/[\w.-]+$/;
const BAD_REPO = '`repo` must be the repository as owner/name.';
const BAD_PRODUCT = '`product` must be a product\'s key or name, at most 200 characters.';

/** The database's refusals the route answers in its own words: the status and the words when it gave none. */
const REFUSALS: Record<string, readonly [number, string]> = {
  '22023': [400, BAD_REPO],
  P0002: [404, 'No such product.'],
  '21000': [409, 'This repository is in several products: pass --product to name one.'],
};

/** The database's refusal of a call, as the route answers it. */
function refusalOf({ code = '', message }: { code?: string; message?: string }, installLink: string | null | undefined): Response {
  if (code === '42501') return refuse(403, withInstallLink(message || 'Not a member of the workspace that owns this repository.', installLink));
  const known = REFUSALS[code];
  if (known) return refuse(known[0], message || known[1]);
  console.error(`sub-sessions: ${message || code || 'the database failed'}`);
  return refuse(500, 'Sub-sessions could not be read. Try again.');
}

/** The query's repository and product, or the refusal of a malformed one. */
function queryOf(url: string): { repo: string; product: string | null } | Response {
  const params = new URL(url).searchParams;
  const repo = params.get('repo') ?? '';
  if (repo.length > 200 || !OWNER_NAME.test(repo)) return refuse(400, BAD_REPO);
  const product = params.get('product');
  if (product !== null && (product.trim() === '' || product.length > 200)) return refuse(400, BAD_PRODUCT);
  return { repo, product };
}

export async function readSubSessions(request: Request, deps: SubSessionsDeps): Promise<Response> {
  if (!deps.connect) return refuse(503, 'Sub-sessions are not available here: this deployment has no database.');
  const auth = await authenticate(request.headers.get('authorization'), deps.connect);
  if (!auth.ok) return refuse(auth.status, auth.error);
  const query = queryOf(request.url);
  if (query instanceof Response) return query;
  const { repo, product } = query;
  const answer = await productSubSessions(deps.connect(auth.caller.token), repo, product);
  if (answer.error) return refusalOf(answer.error, deps.installLink);
  const values = SubSessionsSchema.safeParse(answer.data);
  if (!values.success) {
    console.error(`sub-sessions: the database answered out of shape for ${repo}: ${JSON.stringify(answer.data)}`);
    return refuse(500, 'Sub-sessions could not be read. Try again.');
  }
  return reply(200, values.data);
}

// The sub-sessions flag (PRD omni-loop-36 s1): whether `/omni:ultra-yolo` builds each repository of a
// wave in its own sub-session. The Omni page keeps two values (`GET /api/products/sub-sessions`): the
// workspace's default (`off` or `on`) and the product's (`follow`, `on` or `off`). A product's `on` or
// `off` wins; `follow` reads the workspace's. Any reading that is not a clear answer is `off`, with why,
// so ultra-yolo runs as it does without the flag.
import { z } from 'zod';
import { AskCallError } from '../ask/client.ts';
import type { Fetch, TokenStore } from '../ask/client.ts';
import { signedInClient } from '../ask/credentials.ts';

export type WorkspaceSubSessions = 'off' | 'on';
export type ProductSubSessions = 'follow' | 'on' | 'off';

/** The flag, where it came from, and why it fell back to `off` (null when the page answered it). */
export type SubSessionsReading =
  | { flag: 'on' | 'off'; from: 'product' | 'workspace'; why: null }
  | { flag: 'off'; from: null; why: string };

/** The flag of a product whose own value is `product`, in a workspace whose default is `workspace`. */
export function resolveSubSessions(workspace: WorkspaceSubSessions, product: ProductSubSessions): { flag: 'on' | 'off'; from: 'product' | 'workspace' } {
  return product === 'follow' ? { flag: workspace, from: 'workspace' } : { flag: product, from: 'product' };
}

const fallback = (why: string): SubSessionsReading => ({ flag: 'off', from: null, why });

/** The flag route's reply. */
const SubSessionsReplySchema = z.object({
  workspace: z.enum(['off', 'on']),
  product: z.enum(['follow', 'on', 'off']),
});

/** Why a call failed, in one line: the page's own words when it refused with some. */
function whyOf(error: AskCallError): string {
  if (error.status === null) return 'unreachable';
  return error.reason ? `refused (${error.status}): ${error.reason}` : `refused (${error.status})`;
}

/** Asks the flag through `call` and reads its reply. */
export async function subSessionsReading(call: () => Promise<unknown>): Promise<SubSessionsReading> {
  let body: unknown;
  try {
    body = await call();
  } catch (error) {
    if (!(error instanceof AskCallError)) throw error;
    return fallback(whyOf(error));
  }
  const reply = SubSessionsReplySchema.safeParse(body);
  if (!reply.success) return fallback('malformed reply');
  return { ...resolveSubSessions(reply.data.workspace, reply.data.product), why: null };
}

/** The flag's line, as `omni session flag` prints it. */
export const subSessionsLine = (reading: SubSessionsReading): string =>
  reading.why === null ? `sub-sessions: ${reading.flag} (${reading.from})` : `sub-sessions: off · ${reading.why}`;

/** The flag of the product a terminal in `repo` (owner/name) works on, `product` naming it (by key or
 * name) when the repository is in several: the flag route of `askUrl`, with the terminal's sign-in
 * (`tokens`, else the one kept in `home`). With no Omni page set or no sign-in it calls nothing and
 * falls back, saying why. */
export function readSubSessions(
  askUrl: string | null,
  { repo, product, tokens, home, fetch, callMs }: {
    repo: string;
    product?: string | undefined;
    tokens?: TokenStore | undefined;
    home?: string | undefined;
    fetch?: Fetch | undefined;
    callMs?: number | undefined;
  },
): Promise<SubSessionsReading> {
  if (!askUrl) return Promise.resolve(fallback('no Omni page is set here (ask.url)'));
  const client = signedInClient({ askUrl, tokens, home, fetch: fetch ?? globalThis.fetch, callMs });
  if (!client) return Promise.resolve(fallback('no sign-in (omni signin)'));
  return subSessionsReading(() => client.readSubSessions({ repo, product }));
}

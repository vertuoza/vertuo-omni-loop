import { latestBrief } from './brief.service';

// GET /app/missions/<id>/brief (PRD omni-loop-44): the Brief link of the Missions tab opens the mission's
// latest mission.html, as its page on Omni holds it. A mission's brief is HTML an agent wrote, so it never
// runs on the app's origin: it is served under a sandbox policy (an anonymous origin, so no cookie and no
// storage of the app's; no script; no request anywhere) and nosniff. Only a signed-in member of the
// mission's workspace reads it (L-GDPR-1); anyone else, signed out included, gets not found, the same as for
// an id that is no mission's or a mission whose page holds no brief yet. Never kept by any cache.

/** The brief's Content-Security-Policy: a sandbox with nothing allowed, nothing fetched but its own inline styles and data images. */
export const BRIEF_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

export type BriefDeps = {
  /** The signed-in person's reads, or null when nobody is signed in; null itself with no database. */
  reader: (() => Promise<{ latest: (id: string) => Promise<string | null> } | null>) | null;
  log: (line: string) => void;
};

const HEADERS = { 'content-security-policy': BRIEF_CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' };
const TEXT = 'text/plain; charset=utf-8';
const FAILED = 'The brief could not be read. Try again.';

const plain = (status: number, words: string) => new Response(words, { status, headers: { ...HEADERS, 'content-type': TEXT } });

/** The mission's latest brief to a member, sandboxed; not found to anyone else. */
export async function serveMissionBrief(id: string, deps: BriefDeps): Promise<Response> {
  try {
    const reader = deps.reader === null ? null : await deps.reader();
    const brief = reader === null ? null : await latestBrief(reader, id);
    if (brief === null) return plain(404, 'Not found');
    return new Response(brief, { status: 200, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8' } });
  } catch (error) {
    deps.log(`mission brief: ${error instanceof Error ? error.message : String(error)}`);
    return plain(500, FAILED);
  }
}

// A touch (PRD 902, s3): omni-app saw a webhook say something changed on GitHub — an issue, a comment, a
// pull request, a review, a check suite, a push into the delivery folder or onto a feature or phase-0
// branch — and POSTs `{ repository, issue?, issues?, pr?, branch? }` here, read from the payload alone, signed
// with the stage event's HMAC (STAGE_EVENT_SECRET, ../stages/event/event.ts).
//
//   - a missing secret, or a bad or missing signature → 401, nothing marked;
//   - a signed body that is not a touch → 400;
//   - no workspace owns the repository, or no dossier's snapshot matches → 202, an info line (most
//     touches: every repository of the organisation sends them, #1864);
//   - matched → each dossier's snapshot is marked stale (../dossier/snapshot/), and one refresh per
//     dossier runs after the response, under the snapshot's lease → 200.
//
// A touch resolves to the dossiers of its repository whose snapshot names it: the PRD the issue is (a
// PRD's number is its issue's), the PRD the branch's topic is in prd_topics, or the phase-0, feature or
// retro pull request the snapshot holds. Only a dossier with a snapshot can be stale: one with none is
// read on its first visit anyway.
//
// One push can change hundreds of PRD folders: its touch names them all (`issues`). Past MAX_REFRESHES dossiers
// matched, the touch marks them all stale and starts no refresh: hundreds at once stalled the database for every
// route. The 15-minute sync refreshes what is stale, a few at a time, and a page visited before then refreshes its own.
//
// PRD 2213 (s2): an `issues` touch whose issue is a concept's (a concept dossier of the repository, its
// number the issue's) also refreshes that concept's stored facts after the response, so a close or a
// reopen shows at once rather than at the next sync run. Any other issue does what it did.
//
// Bursts coalesce. A touch that lands while a refresh holds the lease moves the stale mark past the
// refresh's start, so the refresh's end leaves it set; the refresh started by a touch then runs one
// follow-up read. Every other touch's refresh finds the lease held and does nothing.
//
// PRD 2270 (s1): once the refresh a touch started has read, and the snapshot is current, a PRD whose asked
// outbox items all have a counted reply is handed to the runners, which queue `/omni:yolo-fix <n>` to the
// job that waited on those answers when ../runners/continue.ts says it continues, at most once.
//
// PRD 3480 (s3): a touch that names a pull request (a check suite completing on it, among others: the touch
// carries no event) also asks the runners, after the response, to continue the bug fixes parked for CI on it
// (../runners/continue-ci.ts decides). The sync asks again for every recent park, so a touch lost costs a wait.
import 'server-only';
import { z } from 'zod';
import { parseConfig } from 'omni-loop/kit/lib/config.ts';
import { IssueNumberSchema, PrdNumberSchema, PrNumberSchema, type IssueNumber, type PrdNumber, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import type { FixRef } from '../dossier/github/reader';
import { outboxStand, type OutboxStand } from '../dossier/page/stage';
import { answeredAll } from '../runners/continue';
import type { CiContinued } from '../runners/continue-ci';
import { refreshSnapshot, staleSnapshot, type SnapshotDeps, type SnapshotDossier } from '../dossier/snapshot/snapshot';
import { log as runLog, type LogEntry } from 'omni-loop/kit/lib/log/log.ts';
import { STAGE_SIGNATURE_HEADER, verifySignature } from '../stages/event/event';

export type Touch = { repository: string; issue?: IssueNumber; issues?: IssueNumber[]; pr?: PrNumber; branch?: string };

/** How many dossiers one touch refreshes itself; past it, they are marked stale and left to the sync. */
export const MAX_REFRESHES = 3;

/** A dossier's snapshot, as a touch is matched against it: its home repository, and the keys its summary
 * holds, the PRD's number, its issue's (null when it read none) and its pull requests' (#2970). */
export type TouchedSnapshot = { dossierId: string; repo: string; prd: PrdNumber; issue: IssueNumber | null; pulls: PrNumber[] };

export type TouchedDeps = {
  /** STAGE_EVENT_SECRET; unset, every touch is refused. */
  secret: string | undefined;
  /** The workspaces that own a repository (`owner/name`). */
  workspacesOf: (repository: string) => Promise<string[]>;
  /** The PRD a topic is in the workspace's repository (prd_topics); null when none. */
  prdByTopic: (workspace: string, repository: string, topic: string) => Promise<PrdNumber | null>;
  /** The snapshots of the workspace's dossiers in the repository (`owner/name`, in any case). */
  snapshotsOf: (workspace: string, repository: string) => Promise<TouchedSnapshot[]>;
  /** The snapshot's own deps: its store, the reader, the clock, and what runs after the response. */
  snapshot: SnapshotDeps;
  /** A concept: the workspace's concept dossier in the repository whose issue is `issue`; null when none. */
  conceptOf?: (workspace: string, repository: string, issue: IssueNumber) => Promise<FixRef | null>;
  /** Reads a concept's facts again and stores them (PRD 2213, s2). */
  refreshConcept?: (workspace: string, concept: FixRef) => Promise<void>;
  /** Asks the runners to continue the PRD whose asked items all have a counted reply (PRD 2270, s1): the
   * fix's job id when one was queued, else null. None, nothing is decided. */
  continueAnswered?: (ask: { workspace: string; repository: string; prd: PrdNumber; stand: OutboxStand }) => Promise<string | null>;
  /** Asks the runners to continue the bug fixes parked for CI on the pull request (PRD 3480, s3): what became of
   * each. None, nothing is asked. */
  continueCi?: (pull: { repository: string; pr: PrNumber }) => Promise<CiContinued[]>;
  /** Where a failure is written: console.error by default. */
  log?: (line: string) => void;
  /** Where an ordinary outcome is written (a touch that matches no dossier): kit/lib/log's info by default. */
  note?: (entry: LogEntry) => void;
};

export type Reply = { status: number; body: { ok?: true; stale?: number; error?: string } };

const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

const TouchBody = z.object({
  repository: z.string().regex(REPOSITORY),
  issue: IssueNumberSchema.optional(),
  issues: z.array(IssueNumberSchema).min(1).optional(),
  pr: PrNumberSchema.optional(),
  branch: z.string().min(1).optional(),
});

/** A well-formed touch, or null. */
export function parseTouch(value: unknown): Touch | null {
  const parsed = TouchBody.safeParse(value);
  if (!parsed.success) return null;
  const { repository, issue, issues, pr, branch } = parsed.data;
  return { repository, ...(issue === undefined ? {} : { issue }), ...(issues === undefined ? {} : { issues }), ...(pr === undefined ? {} : { pr }), ...(branch === undefined ? {} : { branch }) };
}

/** Every issue the touch names, once each. */
const issuesOf = ({ issue, issues = [] }: Touch): Set<IssueNumber> => new Set(issue === undefined ? issues : [issue, ...issues]);

/** The kit's default branch shapes: the webhook cannot read a repository's own config, and nor can this. */
const BRANCHES = (() => {
  const { branches } = parseConfig('kit: 1');
  return [branches.slice, branches.phase0, branches.retro, branches.feature];
})();

/** The topic a feature, slice, phase-0 or retro branch carries, by the kit's shapes; null for any other. */
export function topicOfBranch(branch: string): string | null {
  for (const template of BRANCHES) {
    const pattern = template.split(/(\{topic\}|\{slice\})/).map((part) => {
      if (part === '{topic}') return '(?<topic>[^/]+?)';
      if (part === '{slice}') return '[^/]+?';
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    const topic = new RegExp(`^${pattern}$`).exec(branch)?.groups?.['topic'];
    if (topic) return topic;
  }
  return null;
}

const why = (error: unknown) => (error instanceof Error ? error.message.split('\n')[0] : String(error));

/** The workspace's dossiers the touch names, each as the snapshot refreshes it. */
async function resolve(touch: Touch, workspace: string, deps: TouchedDeps): Promise<SnapshotDossier[]> {
  const prds = new Set<number>();
  const issues = issuesOf(touch);
  for (const named of issues) {
    const asPrd = PrdNumberSchema.safeParse(named);
    if (asPrd.success) prds.add(asPrd.data);
  }
  const topic = touch.branch === undefined ? null : topicOfBranch(touch.branch);
  const byTopic = topic === null ? null : await deps.prdByTopic(workspace, touch.repository, topic);
  if (byTopic !== null) prds.add(byTopic);

  // A touch that names no PRD, pull request or issue matches no snapshot: none is read.
  if (prds.size === 0 && touch.pr === undefined && issues.size === 0) return [];
  const repository = touch.repository.toLowerCase();
  return (await deps.snapshotsOf(workspace, touch.repository))
    .filter(({ repo }) => repo.toLowerCase() === repository)
    .filter(({ prd, issue, pulls }) => prds.has(prd)
      || (touch.pr !== undefined && pulls.includes(touch.pr))
      || (issue !== null && issues.has(issue)))
    .map(({ dossierId, repo, prd }) => ({ id: dossierId, workspace_id: workspace, home_repo: repo, prd }));
}

/** Marks the snapshot stale. While a refresh holds its lease, the mark moves to now, past the refresh's
 * start, so the refresh's end leaves it set and its follow-up reads again. */
async function markTouched(dossier: SnapshotDossier, deps: SnapshotDeps): Promise<void> {
  const now = new Date(deps.now()).toISOString();
  const kept = await deps.store.read(dossier.id);
  if (kept?.refreshingUntil && kept.refreshingUntil >= now) await deps.store.current(dossier.id, now);
  await staleSnapshot(dossier.id, deps);
}

/** Marks every snapshot stale at once, past the start of any refresh that runs. Throws when it cannot. */
async function markAllTouched(dossiers: readonly SnapshotDossier[], deps: SnapshotDeps): Promise<void> {
  for (const { id } of dossiers) deps.reader.forget(id);
  await deps.store.touchAll(dossiers.map(({ id }) => id), new Date(deps.now()).toISOString());
}

/** The refresh a touch starts, after the response: none when the snapshot is current again or another
 * refresh holds the lease; else one read, and one follow-up when it is still stale at its end. Answers
 * whether it read GitHub. */
export async function refreshAfterTouch(dossier: SnapshotDossier, deps: SnapshotDeps): Promise<boolean> {
  const log = deps.log ?? console.error;
  const stale = async () => {
    try {
      return (await deps.store.read(dossier.id))?.staleSince != null;
    } catch (error) {
      log(`touch: the snapshot of ${dossier.home_repo}#${dossier.prd} could not be read — ${why(error)}`);
      return false;
    }
  };
  if (!(await stale())) return false;
  if ((await refreshSnapshot(dossier, 'background', deps)) !== 'refreshed') return false;
  if (await stale()) await refreshSnapshot(dossier, 'background', deps);
  return true;
}

/** After the touch's read (PRD 2270, s1): once every asked item of the PRD has a counted reply, the
 * runners are asked to continue the job that waited (../runners/continue.ts decides the rest, and queues
 * at most one fix). Only a snapshot read whole and not touched since decides: a partial read keeps the
 * parts it could not read, and a later touch's own read decides then. A failure is logged, never thrown. */
async function continueAfterRead(dossier: SnapshotDossier, deps: TouchedDeps): Promise<void> {
  const { continueAnswered } = deps;
  if (!continueAnswered) return;
  const where = `${dossier.home_repo}#${String(dossier.prd)}`;
  try {
    const stand = await answeredStand(dossier, deps.snapshot);
    if (stand === null) return;
    const queued = await continueAnswered({ workspace: dossier.workspace_id, repository: dossier.home_repo, prd: dossier.prd, stand });
    if (queued === null) return;
    (deps.note ?? runLog.info)({
      event: 'touch', outcome: 'ok', repo: dossier.home_repo, prd: dossier.prd,
      message: `${where}: every asked item answered, /omni:yolo-fix ${String(dossier.prd)} queued as job ${queued}`,
    });
  } catch (error) {
    (deps.log ?? console.error)(`touch: ${where} could not be continued — ${why(error)}`);
  }
}

/** The stand of a current snapshot whose asked items all have a counted reply; null otherwise. */
async function answeredStand(dossier: SnapshotDossier, deps: SnapshotDeps): Promise<OutboxStand | null> {
  const kept = await deps.store.read(dossier.id);
  if (!kept || kept.staleSince !== null) return null;
  const stand = outboxStand(kept.summary);
  return answeredAll(stand) ? stand : null;
}

/** Asks, after the response, to continue the bug fixes parked for CI on the touch's pull request (PRD 3480, s3);
 * each one queued is noted, a failure logged, never thrown. */
function continueParkedAfter(touch: Touch, deps: TouchedDeps): void {
  const { continueCi } = deps;
  const { pr } = touch;
  if (!continueCi || pr === undefined) return;
  const where = `${touch.repository}#${String(pr)}`;
  deps.snapshot.later(async () => {
    try {
      for (const continued of await continueCi({ repository: touch.repository, pr })) {
        if (continued.queued === null) continue;
        (deps.note ?? runLog.info)({
          event: 'touch', outcome: 'ok', repo: continued.repo, message: `${where}: job ${continued.job} was parked for CI, continued as job ${continued.queued}`,
        });
      }
    } catch (error) {
      (deps.log ?? console.error)(`touch: the jobs parked for CI on ${where} could not be continued — ${why(error)}`);
    }
  });
}

/** The signed body's touch, or the reply that refuses it: 401 unsigned, 400 when it is no touch. */
function signedTouch({ body, headers }: { body: string; headers: Headers }, secret: string, log: (line: string) => void): Touch | Reply {
  const refused = (status: number, error: string): Reply => ({ status, body: { error } });
  if (!verifySignature(secret, body, headers.get(STAGE_SIGNATURE_HEADER))) return refused(401, 'bad signature');
  const json = ((): { ok: true; value: unknown } | { ok: false } => {
    try {
      return { ok: true, value: JSON.parse(body) };
    } catch {
      return { ok: false };
    }
  })();
  if (!json.ok) return refused(400, 'the body is not JSON');
  const touch = parseTouch(json.value);
  if (touch) return touch;
  log('touch: a signed body is not a touch');
  return refused(400, 'the body is not a touch');
}

/** Starts, after the response, the refresh of the concept `issue` is; 1 when there is one, else 0. */
async function refreshConceptOf(repository: string, issue: IssueNumber, workspace: string, deps: TouchedDeps): Promise<number> {
  const { conceptOf, refreshConcept } = deps;
  if (!conceptOf || !refreshConcept) return 0;
  const concept = await conceptOf(workspace, repository, issue);
  if (!concept) return 0;
  const log = deps.log ?? console.error;
  deps.snapshot.later(async () => {
    try {
      await refreshConcept(workspace, concept);
    } catch (error) {
      log(`touch: the concept ${repository}#${String(issue)} could not be refreshed — ${why(error)}`);
    }
  });
  return 1;
}

/** Starts the refresh of each concept the touch names, and counts them; past MAX_REFRESHES issues none is
 * looked up, the sync reads them. */
async function refreshConceptsOf(touch: Touch, workspace: string, deps: TouchedDeps): Promise<number> {
  const issues = issuesOf(touch);
  if (issues.size > MAX_REFRESHES) return 0;
  let started = 0;
  for (const issue of issues) started += await refreshConceptOf(touch.repository, issue, workspace, deps);
  return started;
}

/** The touch in words, for the log. */
const nameOf = (touch: Touch): string => `${touch.repository}${touch.issue ? ` issue #${touch.issue}` : ''}${touch.issues ? ` ${touch.issues.length} PRDs` : ''}${touch.pr ? ` pull request #${touch.pr}` : ''}${touch.branch ? ` on ${touch.branch}` : ''}`;

/** Marks the matched dossiers stale and starts the refresh of each after the response; past MAX_REFRESHES of
 * them, marks them all at once and starts none, the sync refreshes them. */
async function markMatched(touch: Touch, dossiers: readonly SnapshotDossier[], deps: TouchedDeps): Promise<void> {
  if (dossiers.length > MAX_REFRESHES) {
    await markAllTouched(dossiers, deps.snapshot);
    (deps.note ?? runLog.info)({
      event: 'touch', outcome: 'ok', status: 200, repo: touch.repository, message: `${nameOf(touch)}: ${dossiers.length} dossiers marked stale, left to the sync`,
    });
    return;
  }
  for (const dossier of dossiers) {
    await markTouched(dossier, deps.snapshot);
    deps.snapshot.later(async () => {
      if (await refreshAfterTouch(dossier, deps.snapshot)) await continueAfterRead(dossier, deps);
    });
  }
}

export async function receiveTouch(request: { body: string; headers: Headers }, deps: TouchedDeps): Promise<Reply> {
  const log = deps.log ?? console.error;
  if (!deps.secret) {
    log('touch: STAGE_EVENT_SECRET is not set on this deployment, every touch is refused');
    return { status: 401, body: { error: 'touches are not accepted here' } };
  }
  const touch = signedTouch(request, deps.secret, log);
  if ('status' in touch) return touch;
  continueParkedAfter(touch, deps);

  const what = nameOf(touch);
  try {
    const dossiers: SnapshotDossier[] = [];
    let concepts = 0;
    for (const workspace of await deps.workspacesOf(touch.repository)) {
      dossiers.push(...(await resolve(touch, workspace, deps)));
      concepts += await refreshConceptsOf(touch, workspace, deps);
    }
    if (dossiers.length === 0 && concepts > 0) return { status: 200, body: { ok: true, stale: 0 } };
    if (dossiers.length === 0) {
      (deps.note ?? runLog.info)({ event: 'touch', outcome: 'ok', status: 202, repo: touch.repository, message: `${what} matched no dossier` });
      return { status: 202, body: { stale: 0 } };
    }
    await markMatched(touch, dossiers, deps);
    return { status: 200, body: { ok: true, stale: dossiers.length } };
  } catch (error) {
    log(`touch: ${what} could not be resolved — ${why(error)}`);
    return { status: 500, body: { error: 'the touch could not be resolved' } };
  }
}

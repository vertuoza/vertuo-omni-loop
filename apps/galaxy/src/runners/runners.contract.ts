// The runners' shapes (PRD 1830 s1; ADR-0095), as zod schemas the routes, the Runners page, Send to
// terminal and the kit's `omni runner` share. Browser-safe: zod and the kit's branded ids only.
//
//   POST  /api/runners/register            runner  {name, slots, repos, version}            → {id, name, fleet}
//   GET   /api/runners/next?runner=<id>    runner  held up to 40 s                          → RunnerJob | 204
//   POST  /api/runners/jobs/<id>           runner  {status, logTail?, from?, lines?, prUrl?, exitCode?, reason?, tokens?, released?, releaseError?, outcome?, fixedBy?, prs?, followUps?, ciWait?, slicesMerged?, slicesTotal?, parts?, limit?} → {cancel}
//   POST  /api/runners/<id>/health         runner  HealthReport, every 15 s (PRD 2102)       → {at}
//   POST  /api/runners/jobs/<id>/github-token  runner, the job's own, while it is claimed or running (PRD 2433, PRD 2809) → {token, expiresAt}
//   POST  /api/runners/jobs/<id>/checkpoint    runner, the job's own, whatever its status (PRD 2809 s4) {step: link, bytes} → {path, url, expiresAt}
//                                              | {step: record, kind, path?, manifest} → {id, kind, keepUntil}
//   GET   /api/runners/jobs/<id>/lines?after=<seq>  browser or terminal (PRD 2251)        → JobLines
//   GET   /api/runners?repo=<owner/name>   terminal (PRD 2251)                              → {runners: [KitRunner]}
//   GET   /api/runners/jobs?repo=<owner/name>&prd=<n>  terminal (PRD 2251)                 → {jobs: [PrdJob]}, newest first
//   POST  /api/runners/jobs                browser {line, repo, target}                      → {job}
//   POST  /api/runners/jobs/<id>/cancel    browser                                           → {job}
//   POST  /api/runners/jobs/<id>/questions runner {issue, lead, questions} (PRD 2255)        → JobQuestions
//   GET   /api/runners/jobs/<id>/questions runner or browser, of the job's workspace (PRD 2255) → JobQuestions
//   POST  /api/runners/jobs/<id>/answers   browser, a person's session only {answers}        → {job}
//   POST  /api/runners/jobs/<id>/dismiss   browser, a person's session only                  → JobQuestions
//   GET   /api/runners/jobs/<id>/ci-wait   runner or browser, of the job's workspace (PRD 3480) → JobCiWait, 404 when it did not park
//   PATCH /api/runners/<id>                browser {fleet}                                   → {runner}
//
// A runner's routes take the kit's sign-in (a bearer access token, `omni signin` or a traded
// OMNI_TOKEN); the browser's take the session; the terminal's reads take the kit's sign-in. A refusal is `{error}` in plain words (ADR-0029): 400 a
// malformed request or a line off the list, 401 signed out, 403 not allowed (a target outside the
// sender's fleet, a repository outside the workspace, a fleet set by a non-owner, a runner of someone
// else, a token on a route that takes a person's session), 404 no such runner or job (or no question
// on it), 409 a job that has ended (a runner stops it) or a status that goes back, or questions already
// asked, answered or dismissed, or a GitHub token asked of a job that has ended, that
// runs as no App, or whose key's App no longer works (its words say which), 503 no database here
// (or GitHub could not be reached for a token), 500 the database failed.
import { z } from 'zod';
import { IssueNumberSchema, PrdNumberSchema, PrNumberSchema, type PrdNumber } from 'omni-loop/kit/lib/ids.ts';
import { BUG_FIX_OUTCOMES, CI_WAIT_TEST_MAX, OUTAGE_STEP_MAX, PRS_MAX, WAITING_CI, type BugFixEnding, type BugFixOutcome, type CiWait } from 'omni-loop/kit/lib/runner/log.ts';
import { OUTAGE_SERVICES } from 'omni-loop/kit/lib/outage/outage.ts';
import { CheckpointManifestSchema } from 'omni-loop/kit/lib/runner/checkpoint.manifest.ts';
import { ResumeClaimSchema } from 'omni-loop/kit/lib/runner/resume.claim.ts';
import { checkRunnerLine, subSessionFault } from 'omni-loop/kit/lib/runner/line.ts';

/** The skills a runner may run: the ones the app copies that need no person typing and end on their own. The ultra skills (PRD 2873)
 * are sent from a product's plan repository only, which the service checks once it knows the repository. `review` is the Reviewer's
 * (PRD 2871), `qa` QA's (PRD 3001), `committee` a mission's fleet's (PRD 2896), and the PM's four writing skills run on a job of a mission at `alone` only
 * (PRD 2896 s12), which the service and the runner check. */
export const RUNNER_SKILLS = [
  'yolo', 'yolo-fix', 'pr-care', 'do-work', 'wave', 'bug-fix', 'mega-bug-fix', 'visual-fix', 'plan', 'pitch', 'prove', 'retro-apply', 'rewind', 'knowledge-add',
  'rewind-apply', 'ultra-yolo', 'ultra-wave', 'ultra-yolo-fix', 'review', 'committee', 'brainstorm', 'roadmap', 'mega-brainstorm', 'mega-roadmap', 'repair', 'qa', 'mission-retro', 'mission',
] as const;
export type RunnerSkill = (typeof RUNNER_SKILLS)[number];

/** The skills a runner takes for a mission's fleet only (PRD omni-loop-26): `tech-review`, the Architect's review of a product PRD's
 * plan, as `/omni:tech-review <key>-<n> --mission <m>`. Never Sent by a person, so it is not in {@link RUNNER_SKILLS}; the database's
 * fixed list holds it so a repository's own skill never takes its name. The kit's own `FLEET_SKILLS`, which a test holds to this one. */
export const FLEET_RUNNER_SKILLS = ['tech-review'] as const;

/** The lines only the Omni App sends (PRD 2898 s8): `acceptance`, a gated feature PR's e2e scenarios on its preview, which the runner
 * runs with no agent. The App queues it itself; Send never takes it, and a runner receives it as any job. The kit's own `APP_SKILLS`,
 * which a test holds to this one. */
export const APP_RUNNER_SKILLS = ['acceptance'] as const;

/** The longest line a runner runs, skill included: the kit's own `LINE_MAX`, which `omni runner` checks
 * again before it runs a job. */
const MAX_LINE = 200;

/** How long a runner stays online after its last check-in. */
export const LOST_AFTER_MS = 90_000;

/** How long a claimed job waits for its runner to report it running (#2550): past it, the answer to the runner's `next` never
 * reached the runner, and the job ends `runner lost`. Well past the worktree and the plugin a runner makes before it reports. */
export const STARTING_LOST_AFTER_MS = 10 * 60_000;

/** How long `next` holds before it answers 204: well under the route's 60 s limit, with the database calls
 * around each look, so the platform never cuts it off with a 504. */
export const NEXT_HOLD_MS = 40_000;

/** The log tail a job keeps: its last lines, and at most this many bytes of them. */
export const LOG_TAIL_LINES = 200;
export const LOG_TAIL_BYTES = 16 * 1024;

/** How many ended jobs the Runners page shows; the lines of an ended job beyond them are deleted (PRD 1904). */
export const ENDED_JOBS_SHOWN = 50;

/** A job's live log (PRD 1904): the most lines one report carries, the longest line, the lines a job
 * keeps (its last ones), and the most lines one read answers. */
const REPORT_LINES_MAX = 2_000;
const JOB_LINE_CHARS = 600;
export const JOB_LINES_KEPT = 20_000;
export const JOB_LINES_PAGE = 5_000;

/** The longest name of a repository's own skill (PRD 2313): the kit's own `SKILL_NAME_MAX`, and the
 * database's limit on `repository_runner_skills.skill`. */
const MAX_SKILL_NAME = 64;

const ARGS = /^[A-Za-z0-9 ._/:#-]*$/;
const LINE = /^\/omni:([a-z][a-z-]*)(?: (.*))?$/s;
const OWN_LINE = /^\/([a-z][a-z0-9-]*)(?: (.*))?$/s;
const BAD_ARGS = 'A line\'s arguments are letters, digits, spaces and . _ / : # - only.';

/** A line of a fixed skill: `/omni:<skill> <args>`. */
type FixedLine = { ok: true; kind: 'omni'; skill: RunnerSkill; args: string };
/** A line of a skill of the repository's own (PRD 2313): `/<name> <args>`. */
type OwnLine = { ok: true; kind: 'repository'; skill: string; args: string };
type Refused = { ok: false; reason: string };

/** A line's verdict: its kind, skill and arguments, or why it is refused, in plain words. */
export type LineCheck = FixedLine | OwnLine | Refused;

/** Whether a name is allowed: one of the repository's allowed skills, or any name for the shape alone. */
type Allows = (name: string) => boolean;

function verdict(line: string, allows: Allows): LineCheck {
  if (line.length > MAX_LINE) return { ok: false, reason: `A line is ${String(MAX_LINE)} characters at most, the skill included.` };
  const fixed = LINE.exec(line);
  if (fixed) return fixedVerdict(fixed[1] ?? '', fixed[2] ?? '');
  const own = OWN_LINE.exec(line);
  if (!own) return { ok: false, reason: 'A line reads `/omni:<skill> <arguments>` or `/<skill> <arguments>`.' };
  return ownVerdict(own[1] ?? '', own[2] ?? '', allows);
}

/** A sub-session's two flags refused (PRD omni-loop-36 s3), on the kit's own verdict (`subSessionFault`), in the app's words. */
const SUB_SESSION_REFUSALS = {
  elsewhere: '--only and --cap run on /omni:ultra-wave only.',
  only: '--only takes one repository, as <owner>/<name>.',
  cap: '--cap takes one positive whole number.',
} as const;

function fixedVerdict(name: string, args: string): FixedLine | Refused {
  const skill = RUNNER_SKILLS.find((listed) => listed === name);
  if (!skill) return { ok: false, reason: `/omni:${name} is not a skill a runner runs: only ${RUNNER_SKILLS.join(', ')}.` };
  if (!ARGS.test(args)) return { ok: false, reason: BAD_ARGS };
  const fault = subSessionFault(skill, args);
  if (fault) return { ok: false, reason: SUB_SESSION_REFUSALS[fault] };
  return { ok: true, kind: 'omni', skill, args };
}

function ownVerdict(skill: string, args: string, allows: Allows): OwnLine | Refused {
  if (skill.length > MAX_SKILL_NAME) return { ok: false, reason: `A skill's name is ${String(MAX_SKILL_NAME)} characters at most.` };
  if (!ARGS.test(args)) return { ok: false, reason: BAD_ARGS };
  if (RUNNER_SKILLS.some((listed) => listed === skill)) return { ok: false, reason: `/${skill} is the loop's own skill: send /omni:${skill}.` };
  if (!allows(skill)) return { ok: false, reason: `/${skill} is not allowed on a runner for this repository.` };
  return { ok: true, kind: 'repository', skill, args };
}

/** Whether `line` is one a runner may run: 200 characters at most, skill included, reading
 * `/omni:<skill> <args>` with the skill on the list, or `/<name> <args>` with the name one of `allowed`,
 * the repository's own skills (PRD 2313), never a fixed skill's; the arguments letters, digits, spaces
 * and `._/:#-` only. The route checks it, and the runner checks it again before it runs, in the same
 * order. With no `allowed`, only a fixed skill's line passes. */
export function checkLine(line: string): FixedLine | Refused;
export function checkLine(line: string, allowed: readonly string[]): LineCheck;
export function checkLine(line: string, allowed: readonly string[] = []): LineCheck {
  return verdict(line, (name) => allowed.includes(name));
}

/** A line's shape alone, every name but a fixed skill's counted allowed: what Send checks before it
 * knows the repository, and what names a PRD (PRD 2313). */
export function checkLineShape(line: string): LineCheck {
  return verdict(line, () => true);
}

/** Whether `line` is one of the App's own lines, as the kit's runner checks it: `/omni:<app skill> <args>`, 200 characters at most. */
export function isAppLine(line: string): boolean {
  const fixed = LINE.exec(line);
  return line.length <= MAX_LINE && fixed !== null && APP_RUNNER_SKILLS.some((skill) => skill === fixed[1]) && ARGS.test(fixed[2] ?? '');
}

/** Whether `line` is one the kit's runner runs (bugs #3277, #3339): its own check, `checkRunnerLine`, so every line a mission sends in a
 * shape a person's Send refuses (the fleet's `/omni:tech-review <key>-<n> --mission <m>`, a product PRD's `/omni:ultra-yolo <key>-<n>
 * --base-of <owner/repo>=<branch>,…`) reaches the runner that claims its job. `checkLine` still decides what a person may send. */
const runsOnRunner = (line: string, allowed: readonly string[]): boolean => checkRunnerLine(line, allowed).ok;

/** The PRD a line names (PRD 2251): its first argument, when it is a PRD number (`/omni:yolo 2251`,
 * `/omni:do-work 2251 s1`, a repository skill's `/validate-prd 347`, PRD 2313); null for a line no
 * runner runs, or whose first argument is anything else. */
export function linePrd(line: string): PrdNumber | null {
  const check = checkLineShape(line);
  const first = check.ok ? /^(\d+)(?: |$)/.exec(check.args)?.[1] : undefined;
  const prd = PrdNumberSchema.safeParse(first === undefined ? null : Number(first));
  return prd.success ? prd.data : null;
}

/** The name of a repository's own skill (PRD 2313), as `repository_runner_skills.skill` holds it. */
const SkillNameSchema = z.string().max(MAX_SKILL_NAME).regex(/^[a-z][a-z0-9-]*$/);

/** A repository, as `owner/name`. */
const RepoSchema = z.string().max(200).regex(/^[\w.-]+\/[\w.-]+$/);

/** A runner's name: unique in its workspace. */
const RunnerNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/);

/** A fleet, by its key (`public.teams.name`). */
const FleetSchema = z.string().min(1).max(40);

const IdSchema = z.uuid();

// ── The runner's routes ─────────────────────────────────────────────────────────

/** A runner registering, or registering again, by its name. `githubApp` says it can run a job as an API key's
 * GitHub App (PRD 2433): the app hands such a job only to a runner that said so, and a runner that says
 * nothing (an older kit) cannot. */
export const RegisterRequestSchema = z.object({
  name: RunnerNameSchema,
  slots: z.number().int().min(1).max(8),
  repos: z.array(RepoSchema).min(1).max(50),
  version: z.string().max(40),
  githubApp: z.boolean().optional(),
}).strict();
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const RegisterReplySchema = z.object({ id: IdSchema, name: RunnerNameSchema, fleet: FleetSchema.nullable() });
export type RegisterReply = z.infer<typeof RegisterReplySchema>;

/** `next`'s query: the runner asking. */
export const NextQuerySchema = z.object({ runner: IdSchema }).strict();

/** The GitHub App a key's job runs as (PRD 2433): an installation token for the job's repositories and when it
 * stops working, and the App's bot as git and GitHub name it, `<slug>[bot]` and `<bot id>+<slug>[bot]@users.noreply.github.com`. */
const GithubGrantSchema = z.object({
  token: z.string().min(1), expiresAt: z.string().min(1), login: z.string().min(1), email: z.string().min(1),
});
export type GithubGrant = z.infer<typeof GithubGrantSchema>;

/** A job, as the runner that claimed it receives it, its line a runner's, one of the App's own (`isAppLine`) or one a mission sends, as the kit's runner takes them: the sender's GitHub
 * login, when they have one, goes to the run as OMNI_SENT_BY. `allowedSkills` are the repository's own skills its owner allowed, read
 * when the job was claimed (PRD 2313): the runner checks the line against them again before it runs.
 * `sentByKey` is the name of the API key that sent it, or null (PRD 2433); `github` is the App it runs as,
 * only for a key that holds one, and null otherwise: a job that needs an App is never answered without it. `resume` is
 * a resume's (PRD 2809, s5): its attempt, the earlier jobs of its chain and the saves they left; absent for any other job. `mission` is
 * the level of the mission that sent it (PRD 2896 s12), null for a job no mission sent: a PM skill runs on one at `alone` only. */
/** The fleet messages a mission job carries (PRD 3107 s3): what its members told the fleet that this job's role had not read, oldest
 * first, each with its author's login, its time and its words. Absent when there are none, and for any job no mission sent. The
 * words are data an agent reads as it reads an answer, never an instruction that overrides a law, a Never line or the spec. */
const FleetMessageClaimSchema = z.object({ author: z.string().min(1).max(200), at: z.string(), text: z.string().min(1).max(2000) });
export type FleetMessageClaim = z.infer<typeof FleetMessageClaimSchema>;
/** The most fleet messages one claim carries: the newest, when a role was away for long. */
export const MAX_FLEET_MESSAGES = 50;

export const RunnerJobSchema = z.object({
  id: IdSchema, line: z.string().max(MAX_LINE), repo: RepoSchema, sentBy: z.string().nullable(), allowedSkills: z.array(SkillNameSchema),
  sentByKey: z.string().nullable(), github: GithubGrantSchema.nullable(), resume: ResumeClaimSchema.optional(), mission: z.object({ level: z.string() }).nullable().optional(),
  messages: z.array(FleetMessageClaimSchema).max(MAX_FLEET_MESSAGES).optional(),
}).refine((job) => checkLine(job.line, job.allowedSkills).ok || runsOnRunner(job.line, job.allowedSkills), { message: 'not a line a runner runs', path: ['line'] });
export type RunnerJob = z.infer<typeof RunnerJobSchema>;

/** What `POST /api/runners/jobs/<id>/github-token` answers: a fresh token of the job's App, and when it stops working. */
export const GithubTokenReplySchema = GithubGrantSchema.pick({ token: true, expiresAt: true });
export type GithubTokenReply = z.infer<typeof GithubTokenReplySchema>;

/** A job's save (PRD 2809, s4): the manifest the runner sends, read here with the kit's own schema, so both sides read it alike. */
export { CHECKPOINT_BYTES_MAX, CheckpointManifestSchema, type CheckpointManifest } from 'omni-loop/kit/lib/runner/checkpoint.manifest.ts';

/** What the claim of a resume carries (PRD 2809, s5), read with the kit's own schema: its attempt, its chain, their saves. */
export type { ResumeClaim, ResumeSave } from 'omni-loop/kit/lib/runner/resume.claim.ts';

/** The longest path of a bundle in the bucket: `<workspace id>/<job id>/<random id>.bundle`. */
const CHECKPOINT_PATH_MAX = 200;

/**
 * What `POST /api/runners/jobs/<id>/checkpoint` takes (PRD 2809, s4), from the job's own runner: `link` asks a signed
 * upload link for a bundle of `bytes`; `record` records the save, `portable` at the path its bundle was uploaded to,
 * or `local`, kept on the runner.
 */
export const CheckpointRequestSchema = z.union([
  z.strictObject({ step: z.literal('link'), bytes: z.number().int().nonnegative() }),
  z.strictObject({ step: z.literal('record'), kind: z.literal('portable'), path: z.string().min(1).max(CHECKPOINT_PATH_MAX), manifest: CheckpointManifestSchema }),
  z.strictObject({ step: z.literal('record'), kind: z.literal('local'), manifest: CheckpointManifestSchema }),
]);
export type CheckpointRequest = z.infer<typeof CheckpointRequestSchema>;

/** What a `link` answers: the bundle's path in the bucket, the signed link to put it to, and when that link stops working. */
export const CheckpointLinkReplySchema = z.object({ path: z.string().min(1).max(CHECKPOINT_PATH_MAX), url: z.url({ protocol: /^https?$/ }), expiresAt: z.string() });
export type CheckpointLinkReply = z.infer<typeof CheckpointLinkReplySchema>;

/** What a `record` answers: the save's id, its kind, and until when it is kept. */
export const CheckpointRecordReplySchema = z.object({ id: IdSchema, kind: z.enum(['portable', 'local']), keepUntil: z.string() });
export type CheckpointRecordReply = z.infer<typeof CheckpointRecordReplySchema>;

/** The statuses a job goes through, in order; the last three end it. */
const JOB_STATUSES = ['queued', 'claimed', 'running', 'done', 'failed', 'cancelled'] as const;

/** A pull request's link. */
const PrUrlSchema = z.string().max(300).regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/);

/** The most follow-ups a job keeps, repositories a follow-up names and characters its summary holds (PRD 2508). */
const FOLLOW_UPS_MAX = 5;
const FOLLOW_UP_REPOS_MAX = 10;
const FOLLOW_UP_SUMMARY_MAX = 300;

/** A problem a bug fix or a mega bug fix saw and left alone (PRD 2508): the repositories it lives in and one sentence of what the run saw. */
const FollowUpSchema = z.object({
  repos: z.array(RepoSchema).min(1).max(FOLLOW_UP_REPOS_MAX),
  summary: z.string().min(1).max(FOLLOW_UP_SUMMARY_MAX),
}).strict();
export type JobFollowUp = z.infer<typeof FollowUpSchema>;

/** A commit's sha, short or full. */
const ShaSchema = z.string().regex(/^[0-9a-f]{7,40}$/);

/** What a bug fix parked for CI waits on (PRD 3480), read by the runner from its `Waiting for CI:` line: the repository and
 * pull request, red (the reproduction) or green (the fix), the two commits, the test and the attempt. */
const CiRunWaitSchema = z.object({
  repo: RepoSchema,
  pr: PrNumberSchema,
  wait: z.enum(['red', 'green']),
  reproduction: ShaSchema,
  fix: ShaSchema.nullable(),
  test: z.string().min(1).max(CI_WAIT_TEST_MAX),
  attempt: z.number().int().nonnegative(),
}).strict();

/** What a bug fix parked on an outage waits on (#3641), from its `Waiting for outage:` line: the repository, its pull request
 * (null before one was opened), the service that did not answer, the step, when the chain of outages began and its attempt. */
const OutageWaitSchema = z.object({
  repo: RepoSchema,
  pr: PrNumberSchema.nullable(),
  wait: z.literal('outage'),
  service: z.enum(OUTAGE_SERVICES),
  step: z.string().min(1).max(OUTAGE_STEP_MAX),
  since: z.iso.datetime(),
  attempt: z.number().int().positive(),
}).strict();

/** A park, on CI or on an outage, stored in `runner_jobs.ci_wait`. */
export const CiWaitSchema = z.union([CiRunWaitSchema, OutageWaitSchema]) satisfies z.ZodType<CiWait>;

/** The tokens a transcript holds, as four counts (PRD 2102): input, output, cache read and cache write. Numbers only. */
const TokenCountsSchema = z.object({
  input: z.number().int().nonnegative(),
  output: z.number().int().nonnegative(),
  cacheRead: z.number().int().nonnegative(),
  cacheWrite: z.number().int().nonnegative(),
}).strict();
export type TokenCounts = z.infer<typeof TokenCountsSchema>;

/** The most parts a job's report carries (PRD 2537): three account changes and five fresh sessions make nine at most. */
export const PARTS_MAX = 20;

/** How a part of a job ended (PRD 2537): a planned handoff on usage or context, the account's limit, or the job's own end. */
const PART_ENDS = ['usage', 'context', 'limit', 'done', 'failed'] as const;

/** One run of a job, on one account (PRD 2537): the agent and model it ran, the account by the id its owner wrote, when it
 * ran (`to` null while it runs), its tokens, how it ended (null while it runs), the reset of an account it left out of
 * tokens (`guessed` when the agent named none), and who wrote the note it handed off with. No secret is ever in it. */
export const JobPartSchema = z.object({
  agent: z.string().min(1).max(40),
  model: z.string().min(1).max(120).nullable(),
  account: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/),
  from: z.iso.datetime(),
  to: z.iso.datetime().nullable(),
  tokens: TokenCountsSchema.optional(),
  ended: z.enum(PART_ENDS).nullable(),
  resetsAt: z.iso.datetime().nullable().optional(),
  guessed: z.boolean().optional(),
  note: z.enum(['agent', 'runner']).optional(),
}).strict();
export type JobPart = z.infer<typeof JobPartSchema>;

/** What a done job ended on: a yolo hand-off (PRD 2223), the run ended on `/omni:yolo-fix` (answers), `/omni:yolo` (held)
 * or `/omni:pr-care` (ready); `human` (PRD 2255), the run ended with the questions it asked a person still open; `stopped` (PRD 2375), a
 * `/omni:yolo` or `/omni:yolo-fix` run that exited with no hand-off line, so it is not done; or the Reviewer's two (PRD 2871), `review`, the
 * run left its PR a draft for the Reviewer (`/omni:review`), and `changes`, the Reviewer raised findings (`/omni:yolo-fix --for-review`); or
 * `expired` (PRD omni-loop-35), which only the server's sweep sets: the job ended answers, held or human and nobody continued it in 48 h. */
export const JOB_OUTCOMES = ['answers', 'held', 'ready', 'human', 'stopped', 'review', 'changes', 'expired'] as const;

/** What `runner_jobs.outcome` holds (PRD 2425): the words above and a bug fix's own, `need-human` excepted, which is
 * stored as the `human` the server already sets for questions left open. The terminal reads only the words above; the page
 * also reads `waiting-ci` and a bug fix stopped for a person (`blocked`, `stuck`), every other bug fix end reading Done there.
 * `waiting-ci` (PRD 3480) is a bug fix parked for CI, what it waits on in `runner_jobs.ci_wait`. */
export const STORED_OUTCOMES = [...JOB_OUTCOMES, 'pr-opened', 'already-fixed', 'needs-brainstorm', 'not-a-bug', 'stuck', 'blocked', WAITING_CI] as const satisfies readonly (Exclude<BugFixOutcome, 'need-human'> | (typeof JOB_OUTCOMES)[number] | typeof WAITING_CI)[];
export type StoredOutcome = (typeof STORED_OUTCOMES)[number];

/** The bug fix ends that stop for a person (bug #3559): the page draws them under Needs you, never Done. */
export const BUG_FIX_STOPS = ['blocked', 'stuck'] as const satisfies readonly StoredOutcome[];

/** What the board's jobs carry as an outcome (PRD 3480 s4): the words above, `waiting-ci`, a bug fix parked for CI, which the
 * page draws as Waiting for CI, and a bug fix's stops (bug #3559); every other bug fix end reads as none there. */
const BOARD_OUTCOMES = [...JOB_OUTCOMES, WAITING_CI, ...BUG_FIX_STOPS] as const;

/** What a runner's report may say: the yolo words, the Reviewer's two (PRD 2871), and the seven a bug fix's hand-off ends on
 * (PRD 2425, `BUG_FIX_OUTCOMES`). The server alone sets `human`, from the questions a job stored: a bug fix's `need-human` is
 * stored as `human`. A bug fix parked for CI says `waiting-ci` (PRD 3480), always with its `ciWait`. */
const REPORTED_OUTCOMES = ['answers', 'held', 'ready', 'stopped', 'review', 'changes', ...BUG_FIX_OUTCOMES, WAITING_CI] as const;

/** The most claims a job's report says its runner released, and the longest reason a release failed (PRD 2175). */
const RELEASED_MAX = 50;
const RELEASE_ERROR_CHARS = 200;

/** A runner's report on a job it claimed. The log tail is cut to its last 200 lines and 16 KB here.
 * `from` and `lines` come together or not at all (PRD 1904): the readable log's lines after the
 * runner's cursor, the first of them numbered `from` (its 1-based line number in the log). */
export const JobUpdateSchema = z.object({
  status: z.enum(['running', 'done', 'failed', 'cancelled']),
  logTail: z.string().max(256 * 1024).optional(),
  from: z.number().int().positive().optional(),
  lines: z.array(z.string().max(JOB_LINE_CHARS)).max(REPORT_LINES_MAX).optional(),
  prUrl: PrUrlSchema.nullable().optional(),
  exitCode: z.number().int().nullable().optional(),
  reason: z.string().max(200).nullable().optional(),
  /** The tokens of the job's worktree and every folder below it (PRD 2102), stored in `runner_jobs.tokens`; absent, the last
   * counts stay. The report that ends a job may carry null instead: its agent gave no count of its run, so none is kept (PRD 3001). */
  tokens: TokenCountsSchema.nullable().optional(),
  /** The claims (sub-PR numbers) its runner released once it ended (PRD 2175), stored in `runner_jobs.released`. */
  released: z.array(z.number().int().positive()).max(RELEASED_MAX).optional(),
  /** Why the release failed, or null when nothing did (PRD 2175), stored in `runner_jobs.release_error`. */
  releaseError: z.string().max(RELEASE_ERROR_CHARS).nullable().optional(),
  /** What a done yolo job's hand-off ended on (PRD 2223), stored in `runner_jobs.outcome`; an unknown value, and `human`, are refused. */
  outcome: z.enum(REPORTED_OUTCOMES).nullable().optional(),
  /** The pull request a bug fix proved had already fixed its bug (PRD 2425), stored in `runner_jobs.fixed_by`. */
  fixedBy: PrUrlSchema.optional(),
  /** Every pull request a bug fix or a mega bug fix opened, in order, at most 50 (PRD 2425), stored in `runner_jobs.prs`. */
  prs: z.array(PrUrlSchema).max(PRS_MAX).optional(),
  /** The problems a bug fix or a mega bug fix saw and did not fix, at most five (PRD 2508), stored in `runner_jobs.follow_ups`. */
  followUps: z.array(FollowUpSchema).max(FOLLOW_UPS_MAX).optional(),
  /** What a bug fix parked for CI waits on (PRD 3480), stored in `runner_jobs.ci_wait`: with the outcome `waiting-ci` only, and always with it. */
  ciWait: CiWaitSchema.optional(),
  /** The PRD's slices merged and its slices in all, read when a job ended `stopped` (PRD 2375), stored in `runner_jobs.slices_merged` and `slices_total`. */
  slicesMerged: z.number().int().nonnegative().optional(),
  slicesTotal: z.number().int().nonnegative().optional(),
  /** The job's runs, one per account it ran on, in order, at most 20 (PRD 2537), stored in `runner_jobs.parts`. */
  parts: z.array(JobPartSchema).min(1).max(PARTS_MAX).optional(),
  /** The provider limit a failed job met with no account left to take it over (PRD 2949): the earliest reset among its
   * runner's accounts, `guessed` when the provider named none. Stored in `runner_jobs.limited_until` on a failed report only. */
  limit: z.object({ resetsAt: z.iso.datetime(), guessed: z.boolean() }).strict().optional(),
}).strict()
  .refine((report) => (report.from === undefined) === (report.lines === undefined), { message: 'from and lines come together' })
  .refine((report) => report.tokens !== null || report.status !== 'running', { message: 'tokens are null only on the report that ends a job' })
  .refine((report) => (report.slicesMerged === undefined) === (report.slicesTotal === undefined), { message: 'slicesMerged and slicesTotal come together' })
  .refine((report) => report.slicesMerged === undefined || report.slicesTotal === undefined || report.slicesMerged <= report.slicesTotal, { message: 'slicesMerged is at most slicesTotal' })
  .refine((report) => (report.ciWait !== undefined) === (report.outcome === WAITING_CI), { message: 'ciWait comes with the outcome waiting-ci, and only with it' });
export type JobUpdate = z.infer<typeof JobUpdateSchema>;

/** What a report answers: whether a cancel waits, and the runner kills the job. */
export const JobUpdateReplySchema = z.object({ cancel: z.boolean() });

/** A runner's samples are kept one hour (PRD 2102): about 240 at one per 15 s. */
export const SAMPLES_KEPT_MS = 60 * 60 * 1000;

/** A figure of the machine: a finite non-negative number, or null when the runner could not read it. */
const FigureSchema = z.number().nonnegative().nullable();
/** A count of bytes, or of cores. */
const CountSchema = z.number().int().nonnegative().nullable();

/** The limits a runner pauses at: memory used above (percent), disk free below (GB), load above (× cores). */
const HealthLimitsSchema = z.object({
  maxMemory: z.number().gt(0).max(100),
  minDiskGb: z.number().nonnegative(),
  maxLoad: z.number().positive(),
}).strict();

/** One account of a runner in its health report (PRD 2537): the id its owner wrote, its agent and its state, and when it is out until; nothing else about it. */
const AccountReportSchema = z.object({
  id: z.string().min(1).max(40),
  agent: z.string().min(1).max(20),
  state: z.enum(['ready', 'active', 'out']),
  resetsAt: z.string().max(40).optional(),
}).strict();

/** A repository a runner holds back because its design doctor is red (PRD omni-loop-38): the repository, the failing check and
 * its fix, each 160 characters at most, secrets masked by the runner. runner_claim() hands the runner none of its jobs. */
export const DesignHoldSchema = z.object({
  repo: RepoSchema,
  check: z.string().min(1).max(160),
  fix: z.string().min(1).max(160),
}).strict();

/** A runner's health report (PRD 2102): its machine's sample, numbers only, and, from a runner that pauses,
 * why it is paused (80 characters at most, or null) and the limits it pauses at. */
export const HealthReportSchema = z.object({
  cpu: z.number().min(0).max(100).nullable(),
  load1: FigureSchema,
  cores: CountSchema,
  memUsed: CountSchema,
  memTotal: CountSchema,
  diskFree: CountSchema,
  diskTotal: CountSchema,
  paused: z.string().min(1).max(80).nullable().optional(),
  limits: HealthLimitsSchema.optional(),
  /** The machine's tokens of the last 5 hours and since midnight UTC; a count the runner could not read is null. */
  tokens: z.object({ last5h: TokenCountsSchema.nullable(), today: TokenCountsSchema.nullable() }).strict().optional(),
  /** The runner's accounts in the file's order, ids and states only (PRD 2537); left out by a runner without an accounts file. */
  accounts: z.array(AccountReportSchema).max(20).optional(),
  /** The repositories it holds back, 50 at most (PRD omni-loop-38); left out by a runner whose kit has no design gate, which holds none. */
  designHolds: z.array(DesignHoldSchema).max(50).optional(),
}).strict();
export type HealthReport = z.infer<typeof HealthReportSchema>;

/** What a health report answers: when the server took it. */
export const HealthReplySchema = z.object({ at: z.string() });

/** A runner's last health report, as stored and read: the report and when the server took it. */
export const RunnerHealthSchema = HealthReportSchema.extend({ at: z.string() });

/** One of a runner's samples of the last hour, for the page's sparklines. */
const RunnerSampleSchema = z.object({
  at: z.string(),
  cpu: z.number().nullable(),
  memUsed: z.number().nullable(),
  memTotal: z.number().nullable(),
  diskFree: z.number().nullable(),
  tokens5h: z.number().nullable(),
});
export type RunnerSample = z.infer<typeof RunnerSampleSchema>;

// ── The browser's routes ────────────────────────────────────────────────────────

/** Where a job goes: any runner of the workspace, a fleet's, or one runner. */
export const TargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('any') }).strict(),
  z.object({ kind: z.literal('fleet'), fleet: FleetSchema }).strict(),
  z.object({ kind: z.literal('runner'), runner: IdSchema }).strict(),
]);
export type Target = z.infer<typeof TargetSchema>;

export const SendRequestSchema = z.object({ line: z.string().max(400), repo: RepoSchema, target: TargetSchema }).strict();

/** A runner's fleet, set or cleared by a workspace owner. */
export const FleetRequestSchema = z.object({ fleet: FleetSchema.nullable() }).strict();

/** The part a mission's job plays (PRD 3233), as `public.mission_job_role` names it. */
const MISSION_JOB_ROLES = ['pm', 'engineer', 'qa', 'reviewer', 'architect', 'supervisor'] as const;
export type MissionJobRole = (typeof MISSION_JOB_ROLES)[number];

/** A job, as the browser reads it. */
const JobSchema = z.object({
  id: IdSchema,
  line: z.string(),
  repo: RepoSchema,
  toRunner: IdSchema.nullable(),
  toFleet: FleetSchema.nullable(),
  /** The person who sent it (or made the key that did); null for a job the Omni app sent (PRD 2338). */
  sentBy: IdSchema.nullable(),
  sentByLogin: z.string().nullable(),
  /** The app that sent it when no person did (PRD 2338): only `omni-app`; null for a person's or a key's job. */
  sentByApp: z.enum(['omni-app']).nullable().optional(),
  /** The name of the API key that sent it (PRD 2022), or null for a person's; sentBy is then the key's maker. */
  sentByKey: z.string().nullable(),
  status: z.enum(JOB_STATUSES),
  runner: IdSchema.nullable(),
  cancelRequested: z.boolean(),
  logTail: z.string(),
  prUrl: z.string().nullable(),
  exitCode: z.number().int().nullable(),
  reason: z.string().nullable(),
  /** The tokens its runner reported (PRD 2102); null until one did. */
  tokens: TokenCountsSchema.nullable().optional(),
  /** Its runs, one per account it ran on, in order (PRD 2537); null until its runner reported them. */
  parts: z.array(JobPartSchema).nullable().optional(),
  /** The claims its runner released once it ended (PRD 2175); null when its report said none. */
  released: z.array(z.number().int()).nullable().optional(),
  /** Why its runner could not release its claims (PRD 2175); null when nothing failed. */
  releaseError: z.string().nullable().optional(),
  /** What it ended on (PRD 2223, 2255); null for a job without one, and for one whose questions were answered or dismissed. */
  outcome: z.enum(BOARD_OUTCOMES).nullable().optional(),
  /** What a bug fix parked for CI waits on (PRD 3480 s4), with the outcome `waiting-ci` only; null for any other job. */
  ciWait: CiWaitSchema.nullable().optional(),
  /** The PRD's slices merged out of all when it ended `stopped` (PRD 2375); null when its runner could not read the board. */
  slicesMerged: z.number().int().nullable().optional(),
  slicesTotal: z.number().int().nullable().optional(),
  /** The job it continues (PRD 2270): a `/omni:yolo-fix` queued once that job's answers were in; null for any other. */
  continues: IdSchema.nullable().optional(),
  /** The lead job that sent it as a child, one per target repository per wave (PRD omni-loop-36); null for any other job. */
  parent: IdSchema.nullable().optional(),
  /** The mission that sent it (PRD 3233); null for a job of no mission. */
  missionId: IdSchema.nullable().optional(),
  /** Its part in that mission, worked out from the mission's key (PRD 3233); null for a job of no mission. */
  role: z.enum(MISSION_JOB_ROLES).nullable().optional(),
  /** The job it resumes, which its runner lost (PRD 2809); null for any other job. */
  resumes: IdSchema.nullable().optional(),
  /** Which attempt of its chain it is, 1 to 3 (PRD 2809): 1 for a job someone sent. */
  attempt: z.number().int().min(1).max(3).optional(),
  /** Before it, no runner claims it: a resume's wait (PRD 2809); null for any other job. */
  resumeAfter: z.string().nullable().optional(),
  /** Whom the API key that sent it said it acted for (PRD 2425); null when it said none, and for a person's job. */
  actingFor: z.string().nullable().optional(),
  /** The name of the API key that cancelled it (PRD 2425); null for a job no key cancelled. */
  cancelledByKey: z.string().nullable().optional(),
  /** The key that sent it holds a GitHub App, or the job was queued while it did (PRD 2482); absent reads as false. Set on a queued job of a key only. */
  needsApp: z.boolean().optional(),
  queuedAt: z.string(),
  claimedAt: z.string().nullable(),
  runningAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});
export type Job = z.infer<typeof JobSchema>;

/** A job a program's API key queued, as a key reads it (PRD 2022): the runner by its name, and what the job did (PRD 2425). */
export type KeyJob = {
  id: string; line: string; repo: string; status: Job['status']; runner: string | null; prUrl: string | null;
  exitCode: number | null; reason: string | null; queuedAt: string; claimedAt: string | null; runningAt: string | null; endedAt: string | null;
  /** How a bug fix ended, in the words of its log (`need-human` for the stored `human`), `waiting-ci` when it parked for CI (PRD 3480);
   * null while it runs, when it failed and when its runner reported none. */
  outcome: BugFixEnding | null;
  /** The pull request a bug fix proved had already fixed the bug: with `already-fixed` only. */
  fixedBy: string | null;
  /** Every pull request the job opened, in order. */
  prs: string[];
  /** The problems the run saw and did not fix (PRD 2508), in order; empty for a job with none, a job of another skill and a runner on an older kit. */
  followUps: JobFollowUp[];
  /** Whether the questions the job asked are open, answered or dismissed; null when it asked none. */
  questions: JobQuestions['state'] | null;
  /** The job this one carries on, and the newest job that carries this one on. */
  continues: string | null;
  continuedBy: string | null;
  /** Whom the app said it acted for when it queued the job. */
  actingFor: string | null;
  /** The key that cancelled it, by its name, and whom that key said it acted for. */
  cancelledBy: { key: string; actingFor: string | null } | null;
  /** The tail of the log, as the Runners page keeps it; null while it holds none. */
  logTail: string | null;
};

/** What a key asks to send: a bug-fix line, for a repository, to a runner by name or a fleet, or to any; whom it acts for and the
 * https link its job's changes are pinged to, when it says (PRD 2425 s8). */
export type KeySend = {
  repo: string; line: string; runner?: string | undefined; fleet?: string | undefined; actingFor?: string | undefined; notifyUrl?: string | undefined;
};

/** The API key that answers or dismisses a job's questions (PRD 2425 s6): its id and workspace, and whom it says it acts for. */
export type KeyCloser = { id: string; workspace: string; actingFor: string | null };

/** What a ping says changed on a job (PRD 2425 s8): its status (claimed, running or ended), its outcome, or its questions (a round opened or closed). */
export type PingEvent = 'status' | 'outcome' | 'questions';

/** A ping to send once a change is stored (PRD 2425 s8): the job's `notify_url`, its id, what changed and when. What is posted is
 * `{job_id, event, at}` and nothing else, so a forged ping can only make the app read the job. */
export type Ping = { url: string; jobId: string; event: PingEvent; at: string };

/** Who tells a job's `notify_url` (PRD 2425 s8, ./../public-api/notify.ts): `check` answers why a link may not be pinged (null when it may), `ping`
 * sends one after the change is stored, never waits for it and never throws: a ping that fails is logged. */
export type Notifier = {
  check: (url: string) => Promise<string | null>;
  ping: (ping: Ping) => void;
};

export const JobReplySchema = z.object({ job: JobSchema });

/** `lines`' query: the lines after this sequence number (none: from the first). */
export const JobLinesQuerySchema = z.object({ after: z.coerce.number().int().min(0).default(0) }).strict();

/** One line of a job's live log, by its sequence number. */
const JobLineSchema = z.object({ seq: z.number().int().positive(), text: z.string() });

/** A read of a job's live log (PRD 1904): its status, at most 5,000 lines after `after` in order, `more`
 * when more follow, `first` the smallest sequence number the job still holds (null: none), and
 * `logTail` the job's tail only when it holds no line and has a tail (a runner from before PRD 1904),
 * null otherwise. `line` and `reason` are the job's line and why it ended (bug #3330: `omni runner log`, which
 * `/omni:repair` reads a failed job with from any runner of the workspace), absent from an app older than it. */
export const JobLinesSchema = z.object({
  status: z.enum(JOB_STATUSES),
  line: z.string().optional(),
  reason: z.string().nullable().optional(),
  lines: z.array(JobLineSchema).max(JOB_LINES_PAGE),
  more: z.boolean(),
  first: z.number().int().positive().nullable(),
  logTail: z.string().nullable(),
});
export type JobLines = z.infer<typeof JobLinesSchema>;

// ── A job's questions (PRD 2255) ────────────────────────────────────────────────

/** What a job may ask: 1 to 4 questions, each with 2 to 4 options, and a lead of at most 4,000 characters. */
const QUESTIONS_MAX = 4;
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 4;
const LEAD_CHARS = 4_000;

/** The longest answer to one question, a free one included. */
export const ANSWER_CHARS = 2_000;

/** One option of a question: what it is, and what it changes. */
const QuestionOptionSchema = z.strictObject({ label: z.string().min(1).max(200), description: z.string().max(1_000) });

/** One question, in the file shape `omni ask question --file` reads (`kit/lib/ask/schema.ts`), with its limits. */
export const QuestionSchema = z.strictObject({
  question: z.string().min(1).max(1_000),
  header: z.string().min(1).max(200),
  options: z.array(QuestionOptionSchema).min(OPTIONS_MIN).max(OPTIONS_MAX),
  multiSelect: z.boolean(),
});
export type Question = z.infer<typeof QuestionSchema>;

/** What a running job asks (`omni runner ask`): the issue it works on, why it stopped, and its questions, each asked once. */
export const AskRequestSchema = z.strictObject({
  issue: IssueNumberSchema,
  lead: z.string().min(1).max(LEAD_CHARS),
  questions: z.array(QuestionSchema).min(1).max(QUESTIONS_MAX),
}).refine((asked) => new Set(asked.questions.map((question) => question.question)).size === asked.questions.length, { message: 'each question is asked once' });
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** The answers a person sends: each question's text to its answer, a pick or a free one. The service checks that
 * every question has one. */
export const AnswerRequestSchema = z.strictObject({
  answers: z.record(z.string().min(1), z.string().min(1).max(ANSWER_CHARS)).refine((answers) => {
    const count = Object.keys(answers).length;
    return count >= 1 && count <= QUESTIONS_MAX;
  }, { message: 'one answer per question' }),
});
export type AnswerRequest = z.infer<typeof AnswerRequestSchema>;

/** Where a job's questions stand: open, answered (the resume job queued) or dismissed. */
const QUESTION_STATES = ['open', 'answered', 'dismissed'] as const;

/** A job's questions, as the routes answer them: the questions, and once someone acted, the answers, who closed
 * them (by id and GitHub login, or by the name of the API key, PRD 2425, and whom that key said it acted for), when,
 * and the job that resumes the run. */
export const JobQuestionsSchema = z.object({
  job: IdSchema,
  issue: IssueNumberSchema,
  lead: z.string(),
  questions: z.array(QuestionSchema),
  state: z.enum(QUESTION_STATES),
  answers: z.record(z.string(), z.string()).nullable(),
  by: IdSchema.nullable(),
  byLogin: z.string().nullable(),
  byKey: z.string().nullable().optional(),
  actingFor: z.string().nullable().optional(),
  at: z.string().nullable(),
  resume: IdSchema.nullable(),
});
export type JobQuestions = z.infer<typeof JobQuestionsSchema>;

/** A parked job's wait, as `GET /api/runners/jobs/<id>/ci-wait` answers it (PRD 3480): what it waits on, when it parked
 * (the job's end) and the whole minutes since. */
export const JobCiWaitSchema = z.object({
  job: IdSchema,
  ciWait: CiWaitSchema,
  parkedAt: z.string(),
  minutes: z.number().int().nonnegative(),
});
export type JobCiWait = z.infer<typeof JobCiWaitSchema>;

/** A runner's state: online, busy when every slot holds a job, offline after 90 s of silence. */
const RunnerStateSchema = z.enum(['online', 'busy', 'offline']);
export type RunnerState = z.infer<typeof RunnerStateSchema>;

/** A runner, as the browser reads it. */
const RunnerSchema = z.object({
  id: IdSchema,
  name: RunnerNameSchema,
  owner: IdSchema,
  fleet: FleetSchema.nullable(),
  slots: z.number().int(),
  used: z.number().int(),
  repos: z.array(RepoSchema),
  version: z.string(),
  lastSeenAt: z.string(),
  state: RunnerStateSchema,
  /** Its last health report (PRD 2102); null for a runner that never sent one. */
  health: RunnerHealthSchema.nullable().optional(),
  /** Its samples of the last hour, oldest first: on the Runners page's read only. */
  samples: z.array(RunnerSampleSchema).optional(),
  /** It registered that it can run a job as an API key's GitHub App (PRD 2433, `runners.github_app`); absent reads as false (PRD 2482). */
  githubApp: z.boolean().optional(),
  /** The repositories its last health report holds back (PRD omni-loop-38), none for a runner that never sent one. */
  designHolds: z.array(DesignHoldSchema).optional(),
});
export type Runner = z.infer<typeof RunnerSchema>;

export const RunnerReplySchema = z.object({ runner: RunnerSchema });

// ── The terminal's reads (PRD 2251) ─────────────────────────────────────────────

/** The runners' query: the repository the terminal is in, whose workspace's runners are read. */
export const RunnersQuerySchema = z.object({ repo: RepoSchema }).strict();

/** A PRD's jobs' query: the repository, and the PRD its jobs' lines name. */
export const PrdJobsQuerySchema = z.object({ repo: RepoSchema, prd: z.coerce.number().pipe(PrdNumberSchema) }).strict();

/** A runner, as the terminal reads it: what it needs to pick one and count its free slots. */
const KitRunnerSchema = RunnerSchema.pick({ id: true, name: true, fleet: true, state: true, used: true, slots: true, repos: true });
export type KitRunner = z.infer<typeof KitRunnerSchema>;

export const KitRunnersSchema = z.object({ runners: z.array(KitRunnerSchema) });

/** A PRD's job, as the terminal follows it: its status, its runner by name, its PR link, how it ended and when. */
const PrdJobSchema = JobSchema.pick({
  id: true, line: true, repo: true, status: true, prUrl: true, exitCode: true, reason: true, queuedAt: true, claimedAt: true, runningAt: true, endedAt: true,
}).extend({ runner: RunnerNameSchema.nullable(), outcome: z.enum(JOB_OUTCOMES).nullable() });
export type PrdJob = z.infer<typeof PrdJobSchema>;

export const PrdJobsSchema = z.object({ jobs: z.array(PrdJobSchema) });

/** The Runners page's read: the workspace's runners, each with its health and its last hour of samples,
 * its jobs (queued and running first, then the last 50 that ended), and what the viewer may do there. */
export type Board = { runners: Runner[]; jobs: Job[]; viewer: { id: string; owner: boolean; fleet: string | null }; saves?: BoardSave[] };

/** A job's save as the Runners page reads it (PRD 2809, s7), from its manifest: which job, the runner that made it by name, whether its
 * bundle is in the bucket or stays on that runner, when it was made, until when a local one is kept, what it takes, and what it holds. */
export type BoardSave = { job: string; runner: string; kind: 'portable' | 'local'; savedAt: string; keepUntil: string; bytes: number; branches: number; files: number };

/** Why a call was refused, each with its status. */
export const RUNNER_REFUSALS = { malformed: 400, 'signed-out': 401, forbidden: 403, missing: 404, conflict: 409, unavailable: 503, database: 500 } as const;
export type RunnerRefusal = keyof typeof RUNNER_REFUSALS;

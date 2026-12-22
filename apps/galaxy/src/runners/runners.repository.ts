// The runners' storage (PRD 1830 s1; ADR-0095), on the client it is given: the service role's, since
// the routes alone write the tables (supabase/migrations/20261207100000_runners.sql, and a job's live
// lines, supabase/migrations/20261208090000_runner_job_lines.sql, PRD 1904; a runner's health and
// samples, supabase/migrations/20261211100000_runner_health.sql, PRD 2102) and the service holds the
// rules. Every answer is parsed where it comes in; it holds no rule. A refusal of the
// database, or an answer out of shape, throws, naming the call: the controller answers 500 and logs it.
// The two functions that act on a job's questions (supabase/migrations/20261218100000_runner_job_questions.sql,
// PRD 2255) are the exception: their refusals are rules of the database (no row, closed, not a member,
// answers that do not match), so they are read by their code and answered, never thrown.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { IssueNumberSchema, type IssueNumber, type PrdNumber, type PrNumber } from 'omni-loop/kit/lib/ids.ts';
import { WAITING_CI } from 'omni-loop/kit/lib/runner/log.ts';
import { CheckpointManifestSchema, CiWaitSchema, DesignHoldSchema, JobPartSchema, QuestionSchema, RunnerHealthSchema, STORED_OUTCOMES, type CheckpointManifest, type Question } from './runners.contract';

/** What the reads and writes need: the tables, and the database's functions. */
export type RunnersDb = Pick<SupabaseClient, 'from' | 'rpc'>;

const TokensColumn = z.object({ input: z.number(), output: z.number(), cacheRead: z.number(), cacheWrite: z.number() }).nullable().catch(null).optional();

const RunnerRow = z.object({
  id: z.string(),
  workspace_id: z.string(),
  owner: z.string(),
  name: z.string(),
  fleet: z.string().nullable(),
  slots: z.number(),
  repos: z.array(z.string()),
  version: z.string(),
  last_seen_at: z.string(),
  /** Its last health report (PRD 2102); one out of shape reads as none, as a runner that never sent one. */
  health: RunnerHealthSchema.nullable().catch(null),
  /** The repositories it holds back, written by runner_report_health() into runners.design_holds (PRD omni-loop-38); one out of shape reads as none. */
  design_holds: z.array(DesignHoldSchema).catch([]).optional(),
  /** Whether it registered able to run a job as an API key's GitHub App (PRD 2433). */
  github_app: z.boolean(),
  /** When it last registered: a check-in claims only for the registration it began under (bug #2593). */
  registered_at: z.string(),
});
export type RunnerRow = z.infer<typeof RunnerRow>;

const JobRow = z.object({
  id: z.string(),
  workspace_id: z.string(),
  line: z.string(),
  repo: z.string(),
  to_runner: z.string().nullable(),
  to_fleet: z.string().nullable(),
  /** Null for a job the Omni app sent (PRD 2338): then sent_by_app names the app. */
  sent_by: z.string().nullable(),
  sent_by_app: z.enum(['omni-app']).nullable(),
  sent_by_key: z.string().nullable(),
  status: z.enum(['queued', 'claimed', 'running', 'done', 'failed', 'cancelled']),
  runner_id: z.string().nullable(),
  cancel_requested: z.boolean(),
  log_tail: z.string(),
  pr_url: z.string().nullable(),
  exit_code: z.number().nullable(),
  reason: z.string().nullable(),
  /** The tokens its runner reported (PRD 2102); one out of shape, or a database without the column, reads as none. */
  tokens: TokensColumn,
  /** Its runs, one per account it ran on (PRD 2537); a list out of shape, or a database without the column, reads as none. */
  parts: z.array(JobPartSchema).nullable().catch(null).optional(),
  /** The claims its runner released once it ended (PRD 2175); one out of shape reads as none. */
  released: z.array(z.number()).nullable().catch(null).optional(),
  /** Why its runner could not release them (PRD 2175). */
  release_error: z.string().nullable().catch(null).optional(),
  /** What it ended on (PRD 2223, 2255, 2425); a value out of shape reads as none. */
  outcome: z.enum(STORED_OUTCOMES).nullable().catch(null).optional(),
  /** The pull request a bug fix proved had already fixed the bug (PRD 2425); one out of shape reads as none. */
  fixed_by: z.string().nullable().catch(null).optional(),
  /** Every pull request a bug fix opened, as links in order (PRD 2425); a list out of shape reads as none. */
  prs: z.array(z.string()).catch([]).optional(),
  /** The problems a bug fix saw and did not fix (PRD 2508), in order; a list out of shape reads as none. */
  follow_ups: z.array(z.object({ repos: z.array(z.string()), summary: z.string() })).catch([]).optional(),
  /** What a bug fix parked for CI waits on (PRD 3480), set with the outcome waiting-ci only; one out of shape reads as none. */
  ci_wait: CiWaitSchema.nullable().catch(null).optional(),
  /** Whom the app said it acted for when it queued the job (PRD 2425). */
  acting_for: z.string().nullable().catch(null).optional(),
  /** The https link its changes are pinged to, which a relaunch and a resume of it keep (PRD 2425); one out of shape reads as none. */
  notify_url: z.string().nullable().catch(null).optional(),
  /** The API key that cancelled it, and whom that key acted for (PRD 2425). */
  cancelled_by_key: z.string().nullable().catch(null).optional(),
  cancelled_for: z.string().nullable().catch(null).optional(),
  /** The PRD's slices merged out of all when it ended `stopped` (PRD 2375); one out of shape reads as none. */
  slices_merged: z.number().int().nullable().catch(null).optional(),
  slices_total: z.number().int().nullable().catch(null).optional(),
  /** The job this one continues, once its answers were in (PRD 2270); one out of shape reads as none. */
  continues: z.string().nullable().catch(null).optional(),
  /** The mission that sent it (PRD 2842); one out of shape reads as none. */
  mission_id: z.string().nullable().catch(null).optional(),
  /** The step of its mission it is (PRD 3233); one out of shape reads as none. */
  mission_key: z.string().nullable().catch(null).optional(),
  /** The job this one resumes, which its runner lost (PRD 2809); one out of shape reads as none. */
  resumes: z.string().nullable().catch(null).optional(),
  /** Which attempt of its chain it is, 1 to 3 (PRD 2809); one out of shape reads as the first. */
  attempt: z.number().int().min(1).max(3).catch(1).optional(),
  /** Before it, no runner claims it: a resume's wait (PRD 2809); one out of shape reads as none. */
  resume_after: z.string().nullable().catch(null).optional(),
  /** When the provider limit it met is over (PRD 2949); one out of shape reads as none. */
  limited_until: z.string().nullable().catch(null).optional(),
  /** How many provider limits its chain waited out, 0 to 6 (PRD 2949); one out of shape reads as 0. */
  waits: z.number().int().min(0).max(6).catch(0).optional(),
  queued_at: z.string(),
  claimed_at: z.string().nullable(),
  /** The lead job a child job belongs to (PRD omni-loop-36 s4); null for every other job, and one out of shape reads as none. */
  parent_job_id: z.string().nullable().catch(null).optional(),
  running_at: z.string().nullable(),
  ended_at: z.string().nullable(),
});
export type JobRow = z.infer<typeof JobRow>;
export type JobRowStatus = JobRow['status'];

const RUNNER_COLUMNS = 'id, workspace_id, owner, name, fleet, slots, repos, version, last_seen_at, health, design_holds, github_app, registered_at';
/** A mission's mandate, as far as a runner's job reads it: its level, none for a mission made before PRD 2896. */
const MissionMandateRow = z.object({ mandate: z.object({ level: z.string().optional() }).loose() });

const JOB_COLUMNS = 'id, workspace_id, line, repo, to_runner, to_fleet, sent_by, sent_by_app, sent_by_key, status, runner_id, cancel_requested, log_tail, pr_url, exit_code, reason, tokens, parts, released, release_error, outcome, fixed_by, prs, follow_ups, ci_wait, acting_for, notify_url, cancelled_by_key, cancelled_for, slices_merged, slices_total, mission_id, mission_key, continues, resumes, attempt, resume_after, limited_until, waits, queued_at, claimed_at, running_at, ended_at, parent_job_id';

/** A job's questions (PRD 2255), as runner_job_questions holds a row: open while `closed_at` is null; closed
 * with answers it was answered, without them dismissed. */
const QuestionsRow = z.object({
  job_id: z.string(),
  workspace_id: z.string(),
  issue: IssueNumberSchema,
  lead: z.string(),
  questions: z.array(QuestionSchema),
  answers: z.record(z.string(), z.string()).nullable(),
  closed_by: z.string().nullable(),
  // The key that closed the round and whom it said it acted for (PRD 2425): read for the page, never failing a read.
  closed_by_key: z.string().nullable().catch(null).optional(),
  closed_for: z.string().nullable().catch(null).optional(),
  closed_at: z.string().nullable(),
  resume_job: z.string().nullable(),
  asked_at: z.string(),
});
export type QuestionsRow = z.infer<typeof QuestionsRow>;

const QUESTIONS_COLUMNS = 'job_id, workspace_id, issue, lead, questions, answers, closed_by, closed_by_key, closed_for, closed_at, resume_job, asked_at';

/** A new row of questions: the job that asks, its workspace, its issue, its lead and its questions. */
type NewQuestions = { jobId: string; workspaceId: string; issue: IssueNumber; lead: string; questions: Question[] };

/** Why runner_job_answer() or runner_job_dismiss() refused, read by the code the database raised: `none` no row
 * for the job (P0002), `closed` the row is closed or the job is not waiting (55000), `stranger` the person is not a
 * member of the workspace (42501), `key` the API key may not close this job's round (42501: the job was not sent by
 * a key, or the key is revoked, of another workspace, off the repository's allow-list or not its maker's: PRD 2425),
 * `mismatch` the answers do not match the questions (22023). */
export type QuestionsRefusal = 'none' | 'closed' | 'stranger' | 'key' | 'mismatch';

/** What acting on a job's questions answered: the value, or the refusal. */
export type Acted<T> = { ok: true; value: T } | { ok: false; refusal: QuestionsRefusal };

/** What runner_job_closer_check() says when an API key may not close a round (42501): a plain permission denied is
 * neither this nor a stranger, it is a failure. */
const KEY_REFUSALS = ['an API key closes only the questions of a job an API key sent', 'this API key does not act on this job'];

/** The refusal a database error is, or null when it is anything else (a failure the controller logs). */
function refusalOf(error: { code?: string; message?: string }): QuestionsRefusal | null {
  if (error.code === 'P0002') return 'none';
  if (error.code === '55000') return 'closed';
  if (error.code === '42501' && error.message?.startsWith('not a member')) return 'stranger';
  if (error.code === '42501' && KEY_REFUSALS.some((message) => error.message?.startsWith(message))) return 'key';
  if (error.code === '22023') return 'mismatch';
  return null;
}

/** One line of a job's live log, as runner_job_lines holds it (its `at` is the database's). */
export type JobLineRow = { job_id: string; workspace_id: string; seq: number; text: string };

const JobLineRead = z.object({ seq: z.number(), text: z.string() });

/** One of a runner's samples (PRD 2102), as runner_samples holds it. */
const SampleRow = z.object({
  runner_id: z.string(),
  workspace_id: z.string(),
  at: z.string(),
  cpu: z.number().nullable(),
  mem_used: z.number().nullable(),
  mem_total: z.number().nullable(),
  disk_free: z.number().nullable(),
  tokens_5h: z.number().nullable(),
});
export type SampleRow = z.infer<typeof SampleRow>;

/** What one health report writes (bug #2557): the runner's last health with its `at`, and its sample's figures. */
interface HealthWrite {
  runner: string;
  owner: string;
  at: string;
  health: z.infer<typeof RunnerHealthSchema>;
  sample: Pick<SampleRow, 'cpu' | 'mem_used' | 'mem_total' | 'disk_free' | 'tokens_5h'>;
  lostCutoff: string;
  keptSince: string;
}
const HealthWritten = z.enum(['ok', 'missing', 'forbidden']);
type HealthWritten = z.infer<typeof HealthWritten>;

const SAMPLE_COLUMNS = 'runner_id, workspace_id, at, cpu, mem_used, mem_total, disk_free, tokens_5h';

/** A new runner's columns. */
export type NewRunner = { workspaceId: string; owner: string; name: string; slots: number; repos: string[]; version: string; seenAt: string; githubApp: boolean };

/** A new job's columns. */
export type NewJob = {
  workspaceId: string; line: string; repo: string; toRunner: string | null; toFleet: string | null; sentBy: string; sentByKey: string | null;
  /** The lead job of a child job (PRD omni-loop-36 s4), stored only when given. */
  parentJobId?: string | undefined;
};

/** What a key's start adds to a new job (PRD 2425 s8): whom it said it acts for and the link its changes are pinged to, each written only when given. */
export type KeyStart = { actingFor?: string | undefined; notifyUrl?: string | undefined };

/** A relaunch's columns (PRD 2425 s7): a new job's, the job it continues, whom the key said it acted for and the link its changes are pinged to. */
export type NewRelaunch = NewJob & { continues: string; actingFor: string | null; notifyUrl: string | null };

/** What a job's update may change. */
export type JobPatch = Partial<Pick<JobRow, 'status' | 'cancel_requested' | 'cancelled_by_key' | 'cancelled_for' | 'log_tail' | 'pr_url' | 'exit_code' | 'reason' | 'tokens' | 'parts' | 'released' | 'release_error' | 'outcome' | 'fixed_by' | 'prs' | 'follow_ups' | 'ci_wait' | 'slices_merged' | 'slices_total' | 'limited_until' | 'running_at' | 'ended_at'>>;

type Raw = { data: unknown; error: { code?: string; message?: string } | null };

async function parsed<T>(call: PromiseLike<Raw>, schema: z.ZodType<T>, what: string): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error(`${what}: ${error.message ?? error.code ?? 'the database refused'}`);
  const read = schema.safeParse(data);
  if (!read.success) throw new Error(`${what} answered out of shape`);
  return read.data;
}

/** Calls a function that acts on a job's questions: its value parsed, a refusal of the database answered by
 * its code, anything else thrown, naming the call. A function that returns one row may answer it as an object
 * or as a list of one (PostgREST), as `Placement` below. */
async function acted<T>(call: PromiseLike<Raw>, schema: z.ZodType<T>, what: string): Promise<Acted<T>> {
  const { data, error } = await call;
  if (error) {
    const refusal = refusalOf(error);
    if (refusal) return { ok: false, refusal };
    throw new Error(`${what}: ${error.message ?? error.code ?? 'the database refused'}`);
  }
  const read = z.union([schema, z.array(schema).length(1).transform((rows) => rows[0])]).safeParse(data);
  if (!read.success || read.data === undefined) throw new Error(`${what} answered out of shape`);
  return { ok: true, value: read.data };
}

/** Queues a job that carries another on (PRD 2270, 2425): `more` are its columns beyond a new job's and `continues`. Null when that
 * job was carried on already: runner_jobs.continues is unique (23505, runner_jobs_continues_key). */
async function insertContinuing(db: RunnersDb, job: NewJob & { continues: string }, more: Record<string, string | null> = {}): Promise<JobRow | null> {
  const { data, error } = await db.from('runner_jobs').insert({
    workspace_id: job.workspaceId, line: job.line, repo: job.repo, to_runner: job.toRunner, to_fleet: job.toFleet, sent_by: job.sentBy,
    sent_by_key: job.sentByKey, continues: job.continues, ...more,
  }).select(JOB_COLUMNS).single();
  if (error?.code === '23505') return null;
  return parsed(Promise.resolve({ data, error }), JobRow, 'runner_jobs');
}

/** The App an API key's job runs as, as api_key_github_app_of_job() answers (supabase/migrations/20261228090000_api_key_github_apps.sql):
 * `working` while the key is not revoked and its maker is still a member; `needs_app` while the key holds an App or the job
 * was queued while it did; `app` null once the key holds none. `ciphertext` and `iv` are the sealed private key. `repos` is
 * the key's allow-list (agent_tokens.repos, `owner/name`, lower case; an empty one means every repository of the workspace),
 * and `product_repos` the repositories of the live products that name the job's repository, in its workspace. Both are
 * required: a list the database did not send must never read as an empty allow-list, which allows everything. */
const AppOfJobRow = z.object({
  key_id: z.string(),
  workspace_id: z.string(),
  working: z.boolean(),
  needs_app: z.boolean(),
  app: z.object({ app_id: z.number().int(), slug: z.string(), bot_id: z.number().int(), ciphertext: z.string(), iv: z.string() }).nullable(),
  repos: z.array(z.string()),
  product_repos: z.array(z.string()),
}).nullable();
export type AppOfJob = NonNullable<z.infer<typeof AppOfJobRow>>;

/** What the ultra skills read of the workspace's products (PRD 2873): each live product's plan repository (null when it names none),
 * the repositories each product names (product_repositories) and the repositories the workspace still lists, every name `owner/name`. */
export type ProductPlanReads = {
  products: { id: string; plan_repository: string | null }[];
  links: { product_id: string; repository: string; role: string | null }[];
  repositories: string[];
};
const PlanProductRows = z.array(z.object({ id: z.string(), plan_repository: z.string().nullable() }));
const ProductLinkRows = z.array(z.object({ product_id: z.string(), repository: z.string(), role: z.string().nullable() }));
const ListedRows = z.array(z.object({ full_name: z.string() }));

const MemberRow = z.object({ role: z.string() }).nullable();
const AccountRow = z.object({ github_org: z.string().nullable() }).nullable();
const PlayerRow = z.object({ team: z.string().nullable(), github_login: z.string().nullable() }).nullable();
const PlacementRow = z.object({ workspace_id: z.string().nullable(), refusal: z.string().nullable() });
/** repo_workspace() has out parameters and no `setof`, so PostgREST answers its one row as an object;
 * a list is read too, as loop.repository.ts reads it. */
const Placement = z.union([PlacementRow, z.array(PlacementRow)]).transform((data) => (Array.isArray(data) ? data[0] : data));

export function runnersRepository(db: RunnersDb) {
  return {
    /** The person's place in the workspace: whether they own it, and their fleet; null for a non-member. */
    member: async (workspaceId: string, userId: string): Promise<{ owner: boolean; fleet: string | null } | null> => {
      const member = await parsed(db.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle(), MemberRow, 'workspace_members');
      if (!member) return null;
      const player = await parsed(db.from('players').select('team, github_login').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle(), PlayerRow, 'players');
      return { owner: member.role === 'owner', fleet: player?.team ?? null };
    },

    /** The workspace a repository belongs to for the person (repo_workspace()), or the database's reason why none. */
    place: async (userId: string, repo: string): Promise<{ workspaceId: string | null; refusal: string | null }> => {
      const row = await parsed(db.rpc('repo_workspace', { person: userId, repo }), Placement, 'repo_workspace()');
      return { workspaceId: row?.workspace_id ?? null, refusal: row?.refusal ?? null };
    },

    /** Whether the workspace has this fleet, not retired. */
    /** The workspace's GitHub account (`github_org`), the only one whose repositories the Omni App acts on for it; null when it has none. */
    workspaceAccount: async (workspaceId: string): Promise<string | null> =>
      (await parsed(db.from('workspaces').select('github_org').eq('id', workspaceId).maybeSingle(), AccountRow, 'workspaces'))?.github_org ?? null,

    fleetExists: async (workspaceId: string, fleet: string): Promise<boolean> =>
      (await parsed(db.from('teams').select('name').eq('workspace_id', workspaceId).eq('name', fleet).is('retired_at', null), z.array(z.unknown()), 'teams')).length > 0,

    /** The GitHub logins of these people in the workspace, by their id. */
    logins: async (workspaceId: string, userIds: string[]): Promise<Map<string, string>> => {
      if (userIds.length === 0) return new Map();
      const rows = await parsed(
        db.from('players').select('user_id, github_login').eq('workspace_id', workspaceId).in('user_id', userIds),
        z.array(z.object({ user_id: z.string(), github_login: z.string().nullable() })), 'players',
      );
      return new Map(rows.flatMap((row) => (row.github_login ? [[row.user_id, row.github_login] as const] : [])));
    },

    /** The names of these API keys of the workspace, by their id (api_key_names(): the service role may
     * not read agent_tokens itself). */
    keyNames: async (workspaceId: string, keyIds: string[]): Promise<Map<string, string>> => {
      if (keyIds.length === 0) return new Map();
      const names = await parsed(db.rpc('api_key_names', { p_workspace: workspaceId, p_keys: keyIds }), z.record(z.string(), z.string()), 'api_key_names()');
      return new Map(Object.entries(names));
    },

    /** Of these queued jobs of API keys, the ones that must run as their key's GitHub App (PRD 2482): the key holds an App, or
     * runner_job_needs_app marks the job. Only `key_id` and `job_id` are read, the two columns the service role may select, never
     * the App's sealed key; two reads whatever the number of jobs. */
    jobsNeedingApp: async (jobs: readonly { id: string; keyId: string }[]): Promise<Set<string>> => {
      if (jobs.length === 0) return new Set();
      const keyIds = [...new Set(jobs.map((job) => job.keyId))];
      const [held, marked] = await Promise.all([
        parsed(db.from('api_key_github_apps').select('key_id').in('key_id', keyIds), z.array(z.object({ key_id: z.string() })), 'api_key_github_apps'),
        parsed(db.from('runner_job_needs_app').select('job_id').in('job_id', jobs.map((job) => job.id)), z.array(z.object({ job_id: z.string() })), 'runner_job_needs_app'),
      ]);
      const holding = new Set(held.map((row) => row.key_id));
      const markedIds = new Set(marked.map((row) => row.job_id));
      return new Set(jobs.filter((job) => holding.has(job.keyId) || markedIds.has(job.id)).map((job) => job.id));
    },

    /** The GitHub App the job of an API key runs as (PRD 2433; api_key_github_app_of_job(), service role only):
     * null for a job no key sent. The sealed private key comes with it, for the server to open and nobody else. */
    appOfJob: async (jobId: string): Promise<AppOfJob | null> =>
      parsed(db.rpc('api_key_github_app_of_job', { p_job: jobId }), AppOfJobRow, 'api_key_github_app_of_job()'),

    /** Records that the key's App minted a token now (api_key_github_app_minted(), service role only). */
    appMinted: async (keyId: string): Promise<void> => {
      await parsed(db.rpc('api_key_github_app_minted', { p_key: keyId }), z.unknown(), 'api_key_github_app_minted()');
    },

    /** The workspace's live products as the ultra skills read them (PRD 2873): their plan repositories and repositories, and the
     * repositories the workspace still lists. Three reads, whatever the number of products. */
    productPlans: async (workspaceId: string): Promise<ProductPlanReads> => {
      const [products, links, listed] = await Promise.all([
        parsed(db.from('products').select('id, plan_repository').eq('workspace_id', workspaceId).is('archived_at', null), PlanProductRows, 'products'),
        parsed(db.from('product_repositories').select('product_id, repository, role').eq('workspace_id', workspaceId), ProductLinkRows, 'product_repositories'),
        parsed(db.from('repositories').select('full_name').eq('workspace_id', workspaceId).is('removed_at', null), ListedRows, 'repositories'),
      ]);
      return { products, links, repositories: listed.map((row) => row.full_name) };
    },

    runner: async (id: string): Promise<RunnerRow | null> =>
      parsed(db.from('runners').select(RUNNER_COLUMNS).eq('id', id).maybeSingle(), RunnerRow.nullable(), 'runners'),

    /** These runners, in one read; one that is gone is not in the answer. */
    runnersByIds: async (ids: readonly string[]): Promise<RunnerRow[]> => {
      if (ids.length === 0) return [];
      return parsed(db.from('runners').select(RUNNER_COLUMNS).in('id', [...ids]), z.array(RunnerRow), 'runners');
    },

    runnerNamed: async (workspaceId: string, name: string): Promise<RunnerRow | null> =>
      parsed(db.from('runners').select(RUNNER_COLUMNS).eq('workspace_id', workspaceId).eq('name', name).maybeSingle(), RunnerRow.nullable(), 'runners'),

    /** The workspace's runners, by name. */
    runners: async (workspaceId: string): Promise<RunnerRow[]> =>
      parsed(db.from('runners').select(RUNNER_COLUMNS).eq('workspace_id', workspaceId).order('name'), z.array(RunnerRow), 'runners'),

    insertRunner: async (runner: NewRunner): Promise<RunnerRow> =>
      parsed(db.from('runners').insert({
        workspace_id: runner.workspaceId, owner: runner.owner, name: runner.name, slots: runner.slots, repos: runner.repos,
        version: runner.version, last_seen_at: runner.seenAt, github_app: runner.githubApp,
      }).select(RUNNER_COLUMNS).single(), RunnerRow, 'runners'),

    updateRunner: async (id: string, patch: Partial<Pick<RunnerRow, 'fleet' | 'slots' | 'repos' | 'version' | 'last_seen_at' | 'health' | 'github_app' | 'registered_at'>>): Promise<RunnerRow> =>
      parsed(db.from('runners').update(patch).eq('id', id).select(RUNNER_COLUMNS).single(), RunnerRow, 'runners'),

    /** A runner's health report in one call (bug #2557, runner_report_health()): 'missing' or 'forbidden' for a runner that is not
     * there or someone else's, writing nothing; else the silent runners' jobs ended, the last health and check-in stored, one sample
     * added (one already held at that instant stays as it is) and the runner's samples before `keptSince` deleted. */
    reportHealth: async (report: HealthWrite): Promise<HealthWritten> =>
      parsed(db.rpc('runner_report_health', {
        p_runner: report.runner, p_owner: report.owner, p_at: report.at, p_health: report.health, p_sample: report.sample,
        p_lost_cutoff: report.lostCutoff, p_kept_since: report.keptSince,
      }), HealthWritten, 'runner_report_health()'),

    /** These runners' samples taken at `since` or after, oldest first. */
    samples: async (runnerIds: string[], since: string): Promise<SampleRow[]> => {
      if (runnerIds.length === 0) return [];
      return parsed(db.from('runner_samples').select(SAMPLE_COLUMNS).in('runner_id', runnerIds).gte('at', since).order('at'), z.array(SampleRow), 'runner_samples');
    },

    /** Ends the claimed and running jobs of every runner silent since before `cutoff`: `runner lost`. Each one of a resumable
     * skill queues its resume in the same transaction (runner_jobs_resume_lost, PRD 2809), as every `runner lost` below does. */
    markLost: async (cutoff: string): Promise<number> =>
      parsed(db.rpc('runners_mark_lost', { p_cutoff: cutoff }), z.number(), 'runners_mark_lost()'),

    /** Ends `runner lost` every job claimed before `cutoff` that its runner never reported running, at `at` (#2550): the answer
     * to its `next` never reached the runner, which polls on without it. Answers the jobs it ended. */
    loseUnstarted: async (cutoff: string, at: string): Promise<JobRow[]> =>
      parsed(
        db.from('runner_jobs').update({ status: 'failed', reason: 'runner lost', ended_at: at }).eq('status', 'claimed').lt('claimed_at', cutoff).select(JOB_COLUMNS),
        z.array(JobRow), 'runner_jobs',
      ),

    /** The repository's own skills its workspace's owner allowed on the runners, in order (PRD 2313;
     * repository_runner_skills_of(), supabase/migrations/20261222090000_repository_runner_skills.sql). */
    allowedSkills: async (workspaceId: string, repo: string): Promise<string[]> =>
      parsed(db.rpc('repository_runner_skills_of', { p_workspace: workspaceId, p_full_name: repo }), z.array(z.string()), 'repository_runner_skills_of()'),

    /** The level of mission `id` (PRD 2896 s12), `with-you` for one whose mandate names none; null when there is no such mission. */
    missionLevel: async (id: string): Promise<string | null> => {
      const row = await parsed(db.from('missions').select('mandate').eq('id', id).maybeSingle(), MissionMandateRow.nullable(), 'missions');
      return row === null ? null : row.mandate.level ?? 'with-you';
    },

    /** The fleet messages job `id` carries (PRD 3107 s3): those its mission was told that its role had not read, oldest first; the job
     * becomes their reader (commander_claim_messages(), supabase/migrations/20270128091000_commander_messaged.sql). */
    fleetMessagesFor: async (id: string): Promise<{ author: string; at: string; text: string }[]> =>
      (await parsed(db.rpc('commander_claim_messages', { p_job: id }), z.array(z.object({ author_login: z.string(), body: z.string(), created_at: z.string() })), 'commander_claim_messages()'))
        .map((row) => ({ author: row.author_login, at: row.created_at, text: row.body })),

    /** The oldest queued job the runner may run, claimed for it; null when none, or when the runner registered again since `registeredAt` (runner_claim()). */
    claim: async (runnerId: string, registeredAt: string): Promise<JobRow | null> =>
      (await parsed(db.rpc('runner_claim', { p_runner: runnerId, p_registered_at: registeredAt }), z.array(JobRow), 'runner_claim()'))[0] ?? null,

    job: async (id: string): Promise<JobRow | null> =>
      parsed(db.from('runner_jobs').select(JOB_COLUMNS).eq('id', id).maybeSingle(), JobRow.nullable(), 'runner_jobs'),

    /** The id of the newest job that carries this one on (`continues` names it), or null when none does (PRD 2425). */
    continuedBy: async (jobId: string): Promise<string | null> =>
      (await parsed(db.from('runner_jobs').select('id').eq('continues', jobId).order('queued_at', { ascending: false }).limit(1).maybeSingle(), z.object({ id: z.string() }).nullable(), 'runner_jobs'))?.id ?? null,

    insertJob: async (job: NewJob & KeyStart): Promise<JobRow> =>
      parsed(db.from('runner_jobs').insert({
        workspace_id: job.workspaceId, line: job.line, repo: job.repo, to_runner: job.toRunner, to_fleet: job.toFleet, sent_by: job.sentBy,
        sent_by_key: job.sentByKey,
        ...(job.actingFor === undefined ? {} : { acting_for: job.actingFor }),
        ...(job.notifyUrl === undefined ? {} : { notify_url: job.notifyUrl }),
        ...(job.parentJobId === undefined ? {} : { parent_job_id: job.parentJobId }),
      }).select(JOB_COLUMNS).single(), JobRow, 'runner_jobs'),

    /** Queues the job a key relaunches (PRD 2425 s7): a new job that carries the first on, with whom the key said it acted for and the
     * first job's notify_url; null when that job was carried on already (23505, runner_jobs_continues_key). */
    insertRelaunch: (job: NewRelaunch): Promise<JobRow | null> => insertContinuing(db, job, { acting_for: job.actingFor, notify_url: job.notifyUrl }),

    /** Changes the job while its status is still one of `from`; null when it moved on meanwhile. */
    updateJob: async (id: string, from: readonly JobRowStatus[], patch: JobPatch): Promise<JobRow | null> =>
      parsed(db.from('runner_jobs').update(patch).eq('id', id).in('status', [...from]).select(JOB_COLUMNS).maybeSingle(), JobRow.nullable(), 'runner_jobs'),

    /** Adds a job's lines; a line it already holds (by job and sequence number) stays as it is, so a
     * report sent twice adds nothing (`insert … on conflict (job_id, seq) do nothing`). */
    appendLines: async (rows: JobLineRow[]): Promise<void> => {
      await parsed(db.from('runner_job_lines').upsert(rows, { onConflict: 'job_id,seq', ignoreDuplicates: true }), z.unknown(), 'runner_job_lines');
    },

    /** Deletes the job's lines numbered `upTo` and below. */
    trimLines: async (jobId: string, upTo: number): Promise<void> => {
      await parsed(db.from('runner_job_lines').delete().eq('job_id', jobId).lte('seq', upTo), z.unknown(), 'runner_job_lines');
    },

    /** Deletes the lines of the workspace's ended jobs beyond its `keep` most recent (runner_job_lines_retain()); answers how many. */
    retainLines: async (workspaceId: string, keep: number): Promise<number> =>
      parsed(db.rpc('runner_job_lines_retain', { p_workspace: workspaceId, p_keep: keep }), z.number(), 'runner_job_lines_retain()'),

    /** The job's first `limit` lines numbered above `after`, in order. */
    lines: async (jobId: string, after: number, limit: number): Promise<{ seq: number; text: string }[]> =>
      parsed(db.from('runner_job_lines').select('seq, text').eq('job_id', jobId).gt('seq', after).order('seq').limit(limit), z.array(JobLineRead), 'runner_job_lines'),

    /** The smallest sequence number the job still holds, or null when it holds none. */
    firstLine: async (jobId: string): Promise<number | null> =>
      (await parsed(db.from('runner_job_lines').select('seq').eq('job_id', jobId).order('seq').limit(1), z.array(z.object({ seq: z.number() })), 'runner_job_lines'))[0]?.seq ?? null,

    /** The workspace's queued, claimed and running jobs, oldest first. */
    activeJobs: async (workspaceId: string): Promise<JobRow[]> =>
      parsed(db.from('runner_jobs').select(JOB_COLUMNS).eq('workspace_id', workspaceId).in('status', ['queued', 'claimed', 'running']).order('queued_at'), z.array(JobRow), 'runner_jobs'),

    /** The workspace's last `limit` ended jobs, newest first. */
    endedJobs: async (workspaceId: string, limit: number): Promise<JobRow[]> =>
      parsed(db.from('runner_jobs').select(JOB_COLUMNS).eq('workspace_id', workspaceId).in('status', ['done', 'failed', 'cancelled']).order('ended_at', { ascending: false }).limit(limit), z.array(JobRow), 'runner_jobs'),

    /** The workspace's jobs among these ids, newest ended first (a job still running last). */
    jobsById: async (workspaceId: string, ids: string[]): Promise<JobRow[]> => {
      if (ids.length === 0) return [];
      return parsed(db.from('runner_jobs').select(JOB_COLUMNS).eq('workspace_id', workspaceId).in('id', ids).order('ended_at', { ascending: false }), z.array(JobRow), 'runner_jobs');
    },

    /** A job's questions (PRD 2255); null when it asked none. */
    questionsOf: async (jobId: string): Promise<QuestionsRow | null> =>
      parsed(db.from('runner_job_questions').select(QUESTIONS_COLUMNS).eq('job_id', jobId).maybeSingle(), QuestionsRow.nullable(), 'runner_job_questions'),

    /** Stores the questions a job asks; null when it already asked (one row per job, so a second insert reads none). */
    insertQuestions: async (row: NewQuestions): Promise<QuestionsRow | null> => {
      const inserted = db.from('runner_job_questions').insert({
        job_id: row.jobId, workspace_id: row.workspaceId, issue: row.issue, lead: row.lead, questions: row.questions,
      }).select(QUESTIONS_COLUMNS).single();
      return parsed(Promise.resolve(inserted).then((raw) => (raw.error?.code === '23505' ? { data: null, error: null } : raw)), QuestionsRow.nullable(), 'runner_job_questions');
    },

    /** The ids of the workspace's jobs whose questions are still open, whatever the job's state. */
    openQuestionJobs: async (workspaceId: string): Promise<string[]> =>
      (await parsed(db.from('runner_job_questions').select('job_id').eq('workspace_id', workspaceId).is('closed_at', null), z.array(z.object({ job_id: z.string() })), 'runner_job_questions')).map((row) => row.job_id),

    /** Answers a job's questions for the person (runner_job_answer()): in one transaction it locks the row, queues the
     * resume job and stores the answers. Answers the resume job, or why the database refused. */
    answer: async (jobId: string, answers: Record<string, string>, by: string): Promise<Acted<JobRow>> =>
      acted(db.rpc('runner_job_answer', { p_job: jobId, p_answers: answers, p_by: by }), JobRow, 'runner_job_answer()'),

    /** Dismisses a job's questions for the person (runner_job_dismiss()). Answers the closed row, or why the database refused. */
    dismiss: async (jobId: string, by: string): Promise<Acted<QuestionsRow>> =>
      acted(db.rpc('runner_job_dismiss', { p_job: jobId, p_by: by }), QuestionsRow, 'runner_job_dismiss()'),

    /** Answers a job's questions for an API key (runner_job_answer(), PRD 2425): the same transaction as the person's,
     * closed by the key and whom it says it acted for (null when it said no one), with no person. Answers the resume
     * job, or why the database refused: a key that may not close this round is `key`. */
    answerByKey: async (jobId: string, answers: Record<string, string>, key: string, actingFor: string | null): Promise<Acted<JobRow>> =>
      acted(db.rpc('runner_job_answer', { p_job: jobId, p_answers: answers, p_key: key, p_acting_for: actingFor }), JobRow, 'runner_job_answer()'),

    /** Dismisses a job's questions for an API key (runner_job_dismiss(), PRD 2425). Answers the closed row, or why the database refused. */
    dismissByKey: async (jobId: string, key: string, actingFor: string | null): Promise<Acted<QuestionsRow>> =>
      acted(db.rpc('runner_job_dismiss', { p_job: jobId, p_key: key, p_acting_for: actingFor }), QuestionsRow, 'runner_job_dismiss()'),
  };
}

export type RunnersRepository = ReturnType<typeof runnersRepository>;

/** How many of a repository's jobs whose line may name a PRD are read: its newest, enough to hold the
 * one that waited and any queued or running beside it. */
const PRD_JOBS_READ = 50;

/** A continuation's columns (PRD 2270): a new job's, the job it continues and, when it stays a key's, the link its changes are pinged to (PRD 2425 s8). */
type NewContinuation = NewJob & { continues: string; notifyUrl?: string | undefined };

const SwitchRow = z.object({ fix_when_answered: z.boolean() }).nullable();

/** The continuation's storage (PRD 2270 s1; supabase/migrations/20261220090000_fix_when_answered.sql), a
 * port of its own beside the runners': the repository's switch, a PRD's jobs, and the continuation's
 * insert, which the unique runner_jobs.continues refuses a second time. */
export function continuationsRepository(db: RunnersDb) {
  return {
    /** Whether the repository's Fix on a runner once answered is on; null when the workspace does not list it. */
    fixWhenAnswered: async (workspaceId: string, repo: string): Promise<boolean | null> =>
      (await parsed(db.from('repositories').select('fix_when_answered').eq('workspace_id', workspaceId).eq('full_name', repo).maybeSingle(), SwitchRow, 'repositories'))?.fix_when_answered ?? null,

    /** The repository's newest jobs whose line may name the PRD (`/omni:<skill> <n>…`), newest first: a cut
     * the decision reads exactly (./continue.ts). */
    prdJobs: async (workspaceId: string, repo: string, prd: PrdNumber): Promise<JobRow[]> =>
      parsed(db.from('runner_jobs').select(JOB_COLUMNS).eq('workspace_id', workspaceId).eq('repo', repo).like('line', `/omni:% ${String(prd)}%`)
        .order('queued_at', { ascending: false }).limit(PRD_JOBS_READ), z.array(JobRow), 'runner_jobs'),

    /** Queues the continuation; null when the job was continued already (23505, runner_jobs_continues_key). */
    insertContinuation: (job: NewContinuation): Promise<JobRow | null> => insertContinuing(db, job, job.notifyUrl === undefined ? {} : { notify_url: job.notifyUrl }),

    /** The bug fixes parked for CI (PRD 3480 s3): done with the outcome `waiting-ci`, those of one pull request (a
     * touch, the repository lowercased) or every one ended since a time (the sync), oldest first, at most
     * PARKED_JOBS_READ. Whether each continues is ./continue-ci.ts's to decide. */
    parkedJobs: async (scope: { repo: string; pr: PrNumber } | { endedSince: string }): Promise<JobRow[]> => {
      const parked = db.from('runner_jobs').select(JOB_COLUMNS).eq('status', 'done').eq('outcome', WAITING_CI);
      const scoped = 'repo' in scope ? parked.eq('repo', scope.repo).eq('ci_wait->>pr', String(scope.pr)) : parked.gte('ended_at', scope.endedSince);
      return parsed(scoped.order('ended_at', { ascending: true }).limit(PARKED_JOBS_READ), z.array(JobRow), 'runner_jobs');
    },
  };
}

/** How many parked jobs one trigger reads: far more than park within the sync's look-back. */
const PARKED_JOBS_READ = 100;

export type ContinuationsRepository = ReturnType<typeof continuationsRepository>;

/** The bucket a job's save goes to (PRD 2809, s4; supabase/migrations/20270121103000_runner_checkpoints.sql). */
const CHECKPOINTS_BUCKET = 'runner-checkpoints';

/** What the checkpoints' storage needs: the table, the database's function, and the storage to sign links with. */
export type CheckpointsDb = Pick<SupabaseClient, 'from' | 'rpc' | 'storage'>;

const CHECKPOINT_COLUMNS = 'id, job_id, workspace_id, runner_id, kind, manifest, bytes, storage_path, keep_until, deleted_at';

/** A job's save as runner_checkpoints holds it (PRD 2809, s4). A manifest out of shape reads as none. */
const CheckpointRowSchema = z.object({
  id: z.string(),
  job_id: z.string(),
  workspace_id: z.string(),
  runner_id: z.string().nullable(),
  kind: z.enum(['portable', 'local']),
  manifest: CheckpointManifestSchema.nullable().catch(null),
  bytes: z.number(),
  storage_path: z.string().nullable(),
  keep_until: z.string(),
  deleted_at: z.string().nullable(),
});
export type CheckpointRow = z.infer<typeof CheckpointRowSchema>;

/** A save to record: its job and the runner that holds it, its kind, its manifest, its bytes, its bundle's path (a portable one only) and until when it is kept. */
export type CheckpointSave = { job: string; runner: string; kind: 'portable' | 'local'; manifest: CheckpointManifest; bytes: number; path: string | null; keepUntil: string };

/** Why runner_checkpoint_record() refused, in its words: `missing` no job of this runner (P0002), `malformed` a save out of shape or a bundle not uploaded (22023), `conflict` a save already in the bucket (55000). */
export type Recorded = { ok: true; value: CheckpointRow } | { ok: false; refusal: 'missing' | 'malformed' | 'conflict'; error: string };

const CHECKPOINT_REFUSALS: Partial<Record<string, 'missing' | 'malformed' | 'conflict'>> = { P0002: 'missing', '22023': 'malformed', '55000': 'conflict' };

/** What runner_checkpoint_record() answered: the row, its refusal in its words, anything else thrown, naming the call. */
async function recordedBy(call: PromiseLike<Raw>): Promise<Recorded> {
  const { data, error } = await call;
  if (error) {
    const refusal = error.code === undefined ? undefined : CHECKPOINT_REFUSALS[error.code];
    if (refusal) return { ok: false, refusal, error: error.message ?? refusal };
    throw new Error(`runner_checkpoint_record: ${error.message ?? error.code ?? 'the database refused'}`);
  }
  return { ok: true, value: await parsed(Promise.resolve({ data, error: null }), CheckpointRowSchema, 'runner_checkpoint_record') };
}

/**
 * The checkpoints' storage (PRD 2809, s4), a port of its own beside the runners': a signed upload link to the private
 * bucket, and the save recorded through runner_checkpoint_record(), whose refusals are rules of the database, answered
 * in its words; anything else throws, naming the call.
 */
export function checkpointsRepository(db: CheckpointsDb) {
  return {
    /** A signed link that uploads one object at `path`, and never replaces one already there; throws when the storage gives none. */
    signUpload: async (path: string): Promise<{ url: string }> => {
      const { data, error } = await db.storage.from(CHECKPOINTS_BUCKET).createSignedUploadUrl(path);
      // The link as it came: nothing parsed it, so an answer with none is refused.
      const link: { signedUrl: string } | null = data;
      if (error || !link) throw new Error(`${CHECKPOINTS_BUCKET}: ${error?.message ?? 'no link came back'}`);
      return { url: link.signedUrl };
    },

    /** Records the save; the database's refusal in its words. */
    record: (save: CheckpointSave): Promise<Recorded> => recordedBy(db.rpc('runner_checkpoint_record', {
      p_job: save.job, p_runner: save.runner, p_kind: save.kind, p_manifest: save.manifest, p_bytes: save.bytes, p_path: save.path ?? undefined, p_keep_until: save.keepUntil,
    })),

    /** The saves of these jobs whose bundle was not deleted (PRD 2809, s5): what a resume of their chain restores. */
    savesOf: async (jobs: readonly string[]): Promise<CheckpointRow[]> => {
      if (jobs.length === 0) return [];
      return parsed(db.from('runner_checkpoints').select(CHECKPOINT_COLUMNS).in('job_id', [...jobs]).is('deleted_at', null), z.array(CheckpointRowSchema), 'runner_checkpoints');
    },

    /** A signed link that downloads the object at `path` for `seconds`; throws when the storage gives none. */
    signDownload: async (path: string, seconds: number): Promise<{ url: string }> => {
      const { data, error } = await db.storage.from(CHECKPOINTS_BUCKET).createSignedUrl(path, seconds);
      // The link as it came: nothing parsed it, so an answer with none is refused.
      const link: { signedUrl: string } | null = data;
      if (error || !link) throw new Error(`${CHECKPOINTS_BUCKET}: ${error?.message ?? 'no link came back'}`);
      return { url: link.signedUrl };
    },
  };
}

export type CheckpointsRepository = ReturnType<typeof checkpointsRepository>;

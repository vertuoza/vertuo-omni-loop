import { describe, expect, it } from 'vitest';
import { checkRunnerLine, FLEET_SKILLS, LINE_MAX, RUNNABLE_SKILLS } from 'omni-loop/kit/lib/runner/line.ts';
import {
  AnswerRequestSchema, AskRequestSchema, checkLine, checkLineShape, CiWaitSchema, HealthReportSchema, JOB_OUTCOMES, JobCiWaitSchema, JobLinesQuerySchema, JobQuestionsSchema, JobReplySchema, JobUpdateSchema,
  GithubTokenReplySchema, KitRunnersSchema, linePrd, PARTS_MAX, PrdJobsQuerySchema, PrdJobsSchema, RegisterRequestSchema, RunnerJobSchema, RunnerReplySchema, RUNNER_SKILLS, FLEET_RUNNER_SKILLS, RunnersQuerySchema, SendRequestSchema, TargetSchema,
} from './runners.contract';

// The line check (PRD 1830 s1): a runner runs only `/omni:<skill> <args>` lines of 200 characters at
// most, skill included, whose skill is on the list and whose arguments are letters, digits, spaces and
// `._/:#-`.

describe('the line check', () => {
  it.each(RUNNER_SKILLS)('lets /omni:%s through, with its arguments', (skill) => {
    expect(checkLine(`/omni:${skill} 1830 s1 --in-wave`)).toEqual({ ok: true, kind: 'omni', skill, args: '1830 s1 --in-wave' });
  });

  it('lets the retro app\'s line /omni:retro-apply --retro <retro PR> through (PRD 2338)', () => {
    expect(checkLine('/omni:retro-apply --retro 2360')).toEqual({ ok: true, kind: 'omni', skill: 'retro-apply', args: '--retro 2360' });
  });

  it('lets the main watch\'s line /omni:rewind <n> through, and /omni:knowledge-add, which a finding\'s Approve queues (PRD 2410)', () => {
    expect(checkLine('/omni:rewind 2410')).toEqual({ ok: true, kind: 'omni', skill: 'rewind', args: '2410' });
    expect(checkLine('/omni:knowledge-add add the glossary term main watch')).toMatchObject({ ok: true, kind: 'omni', skill: 'knowledge-add' });
    expect(linePrd('/omni:rewind 2410')).toBe(2410);
  });

  it('lets /omni:rewind-apply <prd> <finding> through, which a knowledge finding\'s Approve queues, and reads its PRD (PRD 2498)', () => {
    const line = '/omni:rewind-apply 2498 3f2a9c1e-5b7d-4e8f-a1b2-c3d4e5f60718';
    expect(checkLine(line)).toEqual({ ok: true, kind: 'omni', skill: 'rewind-apply', args: '2498 3f2a9c1e-5b7d-4e8f-a1b2-c3d4e5f60718' });
    expect(linePrd(line)).toBe(2498);
  });

  it('lists exactly the skills `omni runner` runs, so the app never queues a line a runner refuses', () => {
    expect([...RUNNER_SKILLS]).toEqual([...RUNNABLE_SKILLS]);
    expect([...FLEET_RUNNER_SKILLS]).toEqual([...FLEET_SKILLS]);
  });

  it('lets the ultra skills through, and reads the PRD they name (PRD 2873)', () => {
    for (const skill of ['ultra-yolo', 'ultra-wave', 'ultra-yolo-fix']) {
      expect(checkLine(`/omni:${skill} 12`)).toEqual({ ok: true, kind: 'omni', skill, args: '12' });
      expect(linePrd(`/omni:${skill} 12`)).toBe(12);
    }
  });

  it('lets /omni:mega-bug-fix through with a plan repository issue’s URL', () => {
    expect(checkLine('/omni:mega-bug-fix https://github.com/acme/plan/issues/612')).toEqual({ ok: true, kind: 'omni', skill: 'mega-bug-fix', args: 'https://github.com/acme/plan/issues/612' });
  });

  it('lets a line with no arguments through', () => {
    expect(checkLine('/omni:wave')).toEqual({ ok: true, kind: 'omni', skill: 'wave', args: '' });
  });

  it('takes every character the list allows', () => {
    expect(checkLine('/omni:bug-fix acme/widgets#12 v1.2_3:x').ok).toBe(true);
  });

  it.each([
    ['an unlisted skill', '/omni:enforce 1400', 'not a skill a runner runs'],
    ['a conversational skill', '/omni:think-big a new idea', 'not a skill a runner runs'],
    ['the loop, which never ends', '/omni:drive 1717', 'not a skill a runner runs'],
    ['another plugin\'s skill', '/vercel:deploy prod', 'reads `/omni:<skill> <arguments>`'],
    ['no slash', 'omni:yolo 1717', 'reads `/omni:<skill> <arguments>`'],
  ])('refuses %s', (_, line, reason) => {
    const check = checkLine(line);
    expect(check.ok).toBe(false);
    expect(check.ok ? '' : check.reason).toContain(reason);
  });

  it.each([
    ['a command chained on', '/omni:yolo 1717; rm -rf ~'],
    ['a subshell', '/omni:yolo $(whoami)'],
    ['backticks', '/omni:yolo `id`'],
    ['a pipe', '/omni:yolo 1717 | sh'],
    ['a redirection', '/omni:yolo 1717 > /etc/passwd'],
    ['quotes', '/omni:yolo "1717"'],
    ['a new line', '/omni:yolo 1717\nrm -rf ~'],
    ['an ampersand', '/omni:yolo 1717 && echo'],
  ])('refuses shell characters: %s', (_, line) => {
    expect(checkLine(line).ok).toBe(false);
  });

  it('takes a line of 200 characters, the skill included, and refuses 201', () => {
    const line = `/omni:yolo ${'a'.repeat(189)}`;
    expect(line).toHaveLength(200);
    expect(checkLine(line).ok).toBe(true);
    expect(checkLine(`${line}a`)).toEqual({ ok: false, reason: 'A line is 200 characters at most, the skill included.' });
  });

  it('agrees with the runner’s own check at its limit, for every skill, so the app never queues a line a runner refuses', () => {
    // `mission` takes `--request <uuid>` only (PRD omni-loop-24): no line of 200 characters is one.
    for (const skill of RUNNER_SKILLS.filter((listed) => listed !== 'mission')) {
      const longest = `/omni:${skill} ${'a'.repeat(LINE_MAX - `/omni:${skill} `.length)}`;
      expect(longest).toHaveLength(LINE_MAX);
      expect([checkLine(longest).ok, checkRunnerLine(longest).ok], skill).toEqual([true, true]);
      expect([checkLine(`${longest}a`).ok, checkRunnerLine(`${longest}a`).ok], skill).toEqual([false, false]);
    }
  });
});

// A repository's own skills (PRD 2313): `/<name> <args>`, its name one the repository's owner allowed,
// never a fixed skill's. The app checks the line before it queues the job, the runner again before it
// runs it: one table, through both, and the same verdict.
describe('the line check, for a repository\'s own skills (PRD 2313)', () => {
  const own = (skill: string, args: string) => ({ ok: true, kind: 'repository', skill, args });
  const omni = (skill: string, args: string) => ({ ok: true, kind: 'omni', skill, args });
  const longest = `/validate-prd ${'a'.repeat(LINE_MAX - '/validate-prd '.length)}`;
  const longName = `a${'b'.repeat(63)}`;

  it.each<[string, string, readonly string[], ReturnType<typeof own> | null]>([
    ['a fixed skill', '/omni:yolo 1', [], omni('yolo', '1')],
    ['a fixed skill beside allowed ones', '/omni:yolo 1', ['validate-prd'], omni('yolo', '1')],
    ['an allowed skill', '/validate-prd 347', ['validate-prd'], own('validate-prd', '347')],
    ['an allowed skill with no arguments', '/validate-prd', ['other', 'validate-prd'], own('validate-prd', '')],
    ['an allowed skill with every character the list allows', '/validate-prd acme/widgets#12 v1.2_3:x', ['validate-prd'], own('validate-prd', 'acme/widgets#12 v1.2_3:x')],
    ['a skill nobody allowed', '/validate-prd 347', [], null],
    ['a skill allowed under another name', '/validate-prd 347', ['validate'], null],
    ['a fixed skill\'s name, even allowed', '/yolo 1', ['yolo'], null],
    ['a name with capitals and an underscore', '/Bad_Name 1', ['Bad_Name'], null],
    ['a name starting with a digit', '/1st 1', ['1st'], null],
    ['a name of 64 characters', `/${longName} 1`, [longName], own(longName, '1')],
    ['a name of 65 characters', `/${longName}b 1`, [`${longName}b`], null],
    ['a line of 200 characters', longest, ['validate-prd'], own('validate-prd', longest.slice('/validate-prd '.length))],
    ['a line of 201 characters', `${longest}a`, ['validate-prd'], null],
    ['a ; in the arguments', '/validate-prd 347; rm -rf ~', ['validate-prd'], null],
    ['a subshell in the arguments', '/validate-prd $(id)', ['validate-prd'], null],
    ['another plugin\'s skill', '/vercel:deploy prod', ['vercel', 'vercel:deploy'], null],
    ['an allowed name behind /omni:', '/omni:validate-prd 347', ['validate-prd'], null],
  ])('gives the app and the runner the same verdict on %s', (_, line, allowed, verdict) => {
    const app = checkLine(line, allowed);
    const runner = checkRunnerLine(line, allowed);
    if (verdict === null) {
      expect([app.ok, runner.ok]).toEqual([false, false]);
    } else {
      expect(app).toEqual(verdict);
      expect(runner).toEqual(verdict);
    }
  });

  it('allows no repository skill by default', () => {
    expect(checkLine('/validate-prd 347')).toMatchObject({ ok: false });
  });

  it('says why in plain words: a fixed skill\'s name, and a name nobody allowed', () => {
    expect(checkLine('/yolo 1', ['yolo'])).toEqual({ ok: false, reason: '/yolo is the loop\'s own skill: send /omni:yolo.' });
    expect(checkLine('/validate-prd 347')).toEqual({ ok: false, reason: '/validate-prd is not allowed on a runner for this repository.' });
    expect(checkLine('/Bad_Name 1')).toEqual({ ok: false, reason: 'A line reads `/omni:<skill> <arguments>` or `/<skill> <arguments>`.' });
  });

  it('reads the shape alone, every name but a fixed skill\'s counted allowed, before the repository is known', () => {
    expect(checkLineShape('/validate-prd 347')).toEqual(own('validate-prd', '347'));
    expect(checkLineShape('/omni:yolo 1')).toEqual(omni('yolo', '1'));
    for (const line of ['/yolo 1', '/Bad_Name 1', '/validate-prd 347; rm', `${longest}a`, '/omni:drive 1']) expect(checkLineShape(line).ok, line).toBe(false);
  });
});

describe('the job a runner claims (PRD 2313)', () => {
  const job = { id: '00000000-0000-4000-8000-000023130001', line: '/omni:yolo 2313', repo: 'acme/widgets', sentBy: 'olga', allowedSkills: [], sentByKey: null, github: null };

  it('carries its repository\'s allowed skills, and takes a fixed skill\'s line as before', () => {
    expect(RunnerJobSchema.parse(job)).toEqual(job);
    expect(RunnerJobSchema.parse({ ...job, allowedSkills: ['validate-prd'] })).toMatchObject({ allowedSkills: ['validate-prd'] });
  });

  it('takes a repository skill\'s line only when its allowed skills name it', () => {
    expect(RunnerJobSchema.safeParse({ ...job, line: '/validate-prd 347', allowedSkills: ['validate-prd'] }).success).toBe(true);
    expect(RunnerJobSchema.safeParse({ ...job, line: '/validate-prd 347' }).success).toBe(false);
  });

  it('refuses a job without its allowed skills, or with a name that is no skill\'s', () => {
    const without = { id: job.id, line: job.line, repo: job.repo, sentBy: job.sentBy };
    expect(RunnerJobSchema.safeParse(without).success).toBe(false);
    expect(RunnerJobSchema.safeParse({ ...job, allowedSkills: ['Bad_Name'] }).success).toBe(false);
  });
});

describe('the job an API key\'s App runs (PRD 2433)', () => {
  const job = { id: '00000000-0000-4000-8000-000024330001', line: '/omni:bug-fix 2433', repo: 'acme/widgets', sentBy: 'API key QA dashboard', allowedSkills: [], sentByKey: 'QA dashboard' };
  const github = { token: 'a-token-for-the-tests', expiresAt: '2026-10-22T11:00:00Z', login: 'acme-bugs[bot]', email: '777+acme-bugs[bot]@users.noreply.github.com' };

  it('carries the key\'s name and the App\'s token, expiry, bot login and email', () => {
    expect(RunnerJobSchema.parse({ ...job, github })).toEqual({ ...job, github });
  });

  it('carries no App for a job a person sent or a key with none, saying so with null', () => {
    expect(RunnerJobSchema.parse({ ...job, sentByKey: null, github: null })).toMatchObject({ sentByKey: null, github: null });
    expect(RunnerJobSchema.safeParse(job).success).toBe(false);
    expect(RunnerJobSchema.safeParse({ ...job, github: null }).success).toBe(true);
  });

  it('never reads an App that holds less than all four, so no job goes out half-set', () => {
    for (const field of ['token', 'expiresAt', 'login', 'email'] as const) {
      const rest = Object.fromEntries(Object.entries(github).filter(([key]) => key !== field));
      expect(RunnerJobSchema.safeParse({ ...job, github: rest }).success, field).toBe(false);
      expect(RunnerJobSchema.safeParse({ ...job, github: { ...github, [field]: '' } }).success, field).toBe(false);
    }
  });

  it('answers a refresh with the token and its expiry alone', () => {
    expect(GithubTokenReplySchema.parse({ ...github })).toEqual({ token: github.token, expiresAt: github.expiresAt });
    expect(GithubTokenReplySchema.safeParse({ token: github.token }).success).toBe(false);
  });
});

describe('the requests', () => {
  it('registers a runner with 1 to 8 slots and at least one repository', () => {
    const runner = { name: 'nimbus-agents', slots: 4, repos: ['vertuoza/vertuo-omni-loop'], version: '0.0.387' };
    expect(RegisterRequestSchema.parse(runner)).toEqual(runner);
    for (const slots of [0, 9, 1.5]) expect(RegisterRequestSchema.safeParse({ ...runner, slots }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...runner, repos: [] }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...runner, name: 'two words' }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...runner, owner: 'someone' }).success).toBe(false);
  });

  it('registers a runner that can run a job as an API key\'s GitHub App, or one that says nothing (PRD 2433)', () => {
    const runner = { name: 'nimbus-agents', slots: 4, repos: ['vertuoza/vertuo-omni-loop'], version: '0.0.530' };
    expect(RegisterRequestSchema.parse({ ...runner, githubApp: true })).toEqual({ ...runner, githubApp: true });
    expect(RegisterRequestSchema.parse({ ...runner, githubApp: false })).toEqual({ ...runner, githubApp: false });
    expect(RegisterRequestSchema.parse(runner)).toEqual(runner);
    for (const githubApp of ['true', 1, null]) expect(RegisterRequestSchema.safeParse({ ...runner, githubApp }).success).toBe(false);
  });

  it('sends to any runner, a fleet or one runner, and nowhere else', () => {
    expect(TargetSchema.parse({ kind: 'any' })).toEqual({ kind: 'any' });
    expect(TargetSchema.parse({ kind: 'fleet', fleet: 'cia' })).toEqual({ kind: 'fleet', fleet: 'cia' });
    expect(TargetSchema.safeParse({ kind: 'runner', runner: 'not-an-id' }).success).toBe(false);
    expect(TargetSchema.safeParse({ kind: 'fleet', fleet: 'cia', runner: '00000000-0000-4000-8000-000000000001' }).success).toBe(false);
    expect(SendRequestSchema.safeParse({ line: '/omni:yolo 1', repo: 'not a repo', target: { kind: 'any' } }).success).toBe(false);
  });

  it('reports a status a runner may set, with a pull request link from GitHub only', () => {
    expect(JobUpdateSchema.parse({ status: 'done', prUrl: 'https://github.com/acme/widgets/pull/12', exitCode: 0 }).status).toBe('done');
    expect(JobUpdateSchema.safeParse({ status: 'claimed' }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'queued' }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', prUrl: 'https://evil.test/acme/widgets/pull/12' }).success).toBe(false);
  });
});

describe('a report\'s live lines (PRD 1904)', () => {
  const lines = (count: number, chars = 20) => Array.from({ length: count }, () => 'x'.repeat(chars));

  it('takes from and lines together, or neither', () => {
    expect(JobUpdateSchema.parse({ status: 'running', from: 1201, lines: ['12:04:31 Bash: pnpm test'] })).toMatchObject({ from: 1201, lines: ['12:04:31 Bash: pnpm test'] });
    expect(JobUpdateSchema.parse({ status: 'running', logTail: 'tail' })).toEqual({ status: 'running', logTail: 'tail' });
    expect(JobUpdateSchema.safeParse({ status: 'running', from: 1 }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'running', lines: ['a'] }).success).toBe(false);
  });

  it('numbers the first line from 1', () => {
    for (const from of [0, -1, 1.5]) expect(JobUpdateSchema.safeParse({ status: 'running', from, lines: ['a'] }).success).toBe(false);
  });

  it('takes 2,000 lines of 600 characters, and refuses 2,001 lines or a line of 601', () => {
    expect(JobUpdateSchema.safeParse({ status: 'running', from: 1, lines: lines(2000, 600) }).success).toBe(true);
    expect(JobUpdateSchema.safeParse({ status: 'running', from: 1, lines: lines(2001) }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'running', from: 1, lines: [...lines(1), 'x'.repeat(601)] }).success).toBe(false);
  });

  it('reads the lines after a sequence number, from the first by default', () => {
    expect(JobLinesQuerySchema.parse({})).toEqual({ after: 0 });
    expect(JobLinesQuerySchema.parse({ after: '1200' })).toEqual({ after: 1200 });
    for (const after of ['-1', 'x', '1.5']) expect(JobLinesQuerySchema.safeParse({ after }).success).toBe(false);
  });
});

// A runner's health report (PRD 2102 s1): numbers only, each non-negative or null, strict; `paused` and
// `limits` come from a runner that pauses, and a runner that does not sends neither.
describe('the health report', () => {
  const report = {
    cpu: 63.5, load1: 7.9, cores: 8, memUsed: 13_958_643_712, memTotal: 17_179_869_184, diskFree: 41_875_931_136, diskTotal: 249_821_655_040,
  };

  it('takes a sample alone, and one with why the runner is paused and its limits', () => {
    expect(HealthReportSchema.parse(report)).toEqual(report);
    const paused = { ...report, paused: 'memory 91%', limits: { maxMemory: 85, minDiskGb: 10, maxLoad: 1.5 } };
    expect(HealthReportSchema.parse(paused)).toEqual(paused);
    expect(HealthReportSchema.safeParse({ ...report, paused: null, limits: { maxMemory: 100, minDiskGb: 0, maxLoad: 0.1 } }).success).toBe(true);
  });

  it('takes every figure the runner could not read as null', () => {
    const blind = { cpu: null, load1: null, cores: null, memUsed: null, memTotal: null, diskFree: null, diskTotal: null };
    expect(HealthReportSchema.safeParse(blind).success).toBe(true);
  });

  it.each([
    ['a negative figure', { memUsed: -1 }],
    ['a CPU above 100 %', { cpu: 100.1 }],
    ['bytes that are no whole number', { diskFree: 1.5 }],
    ['a figure that is no number', { load1: '7.9' }],
    ['a missing figure', { cores: undefined }],
    ['an unknown field', { hostname: 'box-1' }],
    ['a reason of 81 characters', { paused: 'x'.repeat(81) }],
    ['an empty reason', { paused: '' }],
    ['a memory limit above 100 %', { limits: { maxMemory: 101, minDiskGb: 10, maxLoad: 1.5 } }],
    ['a load limit of 0', { limits: { maxMemory: 85, minDiskGb: 10, maxLoad: 0 } }],
    ['a limit missing', { limits: { maxMemory: 85, minDiskGb: 10 } }],
    ['an unknown limit', { limits: { maxMemory: 85, minDiskGb: 10, maxLoad: 1.5, maxSwap: 2 } }],
  ])('refuses %s', (_, change) => {
    expect(HealthReportSchema.safeParse({ ...report, ...change }).success).toBe(false);
  });

  it('refuses a number JSON cannot carry', () => {
    for (const odd of [Number.POSITIVE_INFINITY, Number.NaN]) expect(HealthReportSchema.safeParse({ ...report, load1: odd }).success).toBe(false);
  });

  // The accounts (PRD 2537 s6): ids, agents and states only, optional for an older runner.
  it('takes the accounts of a runner, an id and a state each, and refuses anything else about one', () => {
    const accounts = [{ id: 'claude-1', agent: 'claude', state: 'out', resetsAt: '2026-10-27T18:00:00Z' }, { id: 'codex-1', agent: 't3', state: 'ready' }];
    expect(HealthReportSchema.parse({ ...report, accounts })).toEqual({ ...report, accounts });
    expect(HealthReportSchema.safeParse({ ...report, accounts: [] }).success).toBe(true);
    for (const bad of [{ id: 'a', agent: 'claude', state: 'asleep' }, { id: 'a', agent: 'claude', state: 'ready', secret: '/x' }, { agent: 'claude', state: 'ready' }, { id: '', agent: 'claude', state: 'ready' }]) {
      expect(HealthReportSchema.safeParse({ ...report, accounts: [bad] }).success).toBe(false);
    }
  });
});

// The tokens (PRD 2102 s4): a job's report may carry the four counts of its worktree, and a health report
// the machine's counts of the last 5 hours and of today (each null when the runner could not read it). A
// report from a runner older than this PRD carries neither and stays valid.
describe('the tokens a report carries', () => {
  const counts = { input: 81_234, output: 402_118, cacheRead: 9_120_443, cacheWrite: 611_002 };
  const sample = { cpu: 1, load1: 1, cores: 8, memUsed: 1, memTotal: 2, diskFree: 3, diskTotal: 4 };

  it('takes a job report with its tokens, and without them', () => {
    expect(JobUpdateSchema.parse({ status: 'running', tokens: counts })).toEqual({ status: 'running', tokens: counts });
    expect(JobUpdateSchema.parse({ status: 'running' })).toEqual({ status: 'running' });
    expect(JobUpdateSchema.safeParse({ status: 'done', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }).success).toBe(true);
  });

  it.each([
    ['a count missing', { input: 1, output: 1, cacheRead: 1 }],
    ['a negative count', { ...counts, output: -1 }],
    ['a count that is no whole number', { ...counts, input: 1.5 }],
    ['a count that is no number', { ...counts, cacheRead: '9' }],
    ['a count that is null', { ...counts, cacheWrite: null }],
    ['an unknown count', { ...counts, reasoning: 3 }],
  ])('refuses a job report with %s', (_, tokens) => {
    expect(JobUpdateSchema.safeParse({ status: 'running', tokens }).success).toBe(false);
  });

  it('refuses a running report whose tokens are null', () => {
    expect(JobUpdateSchema.safeParse({ status: 'running', tokens: null }).success).toBe(false);
  });

  // PRD 3001 s2 (AC-8): the report that ends a job carries the run's tokens, or null when its agent gave none.
  it.each(['done', 'failed', 'cancelled'] as const)('takes a %s report whose tokens are null: the agent gave none', (status) => {
    expect(JobUpdateSchema.parse({ status, tokens: null })).toEqual({ status, tokens: null });
    expect(JobUpdateSchema.parse({ status, tokens: counts })).toEqual({ status, tokens: counts });
  });

  it('takes a health report with the machine\'s tokens, a window it could not read as null, and none at all', () => {
    const both = { ...sample, tokens: { last5h: counts, today: { ...counts, input: 120_113 } } };
    expect(HealthReportSchema.parse(both)).toEqual(both);
    const half = { ...sample, tokens: { last5h: null, today: counts } };
    expect(HealthReportSchema.parse(half)).toEqual(half);
    expect(HealthReportSchema.parse(sample)).toEqual(sample);
  });

  it.each([
    ['a window missing', { last5h: counts }],
    ['an unknown window', { last5h: counts, today: counts, week: counts }],
    ['a count out of shape', { last5h: { ...counts, input: -1 }, today: counts }],
  ])('refuses a health report with %s', (_, tokens) => {
    expect(HealthReportSchema.safeParse({ ...sample, tokens }).success).toBe(false);
  });
});

// The released claims (PRD 2175 s2): a job's last report may say which sub-PRs its runner released, and
// why a release failed; both are optional, so a runner from before this PRD reports as it did.
describe('the claims a report says were released', () => {
  it('takes a report with the numbers released and why a release failed, with either alone, and with neither', () => {
    const full = { status: 'failed', reason: 'exit code 3', released: [1908, 1909], releaseError: 'HTTP 502' };
    expect(JobUpdateSchema.parse(full)).toEqual(full);
    expect(JobUpdateSchema.parse({ status: 'done', released: [], releaseError: null })).toEqual({ status: 'done', released: [], releaseError: null });
    expect(JobUpdateSchema.safeParse({ status: 'done', releaseError: 'gh: not signed in' }).success).toBe(true);
    expect(JobUpdateSchema.parse({ status: 'done' })).toEqual({ status: 'done' });
  });

  it('takes 50 numbers and 200 characters, the most a runner sends', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => i + 1);
    expect(JobUpdateSchema.safeParse({ status: 'done', released: fifty, releaseError: 'x'.repeat(200) }).success).toBe(true);
  });

  it.each([
    ['51 numbers', { released: Array.from({ length: 51 }, (_, i) => i + 1) }],
    ['a number that is no pull request', { released: [0] }],
    ['a number with a fraction', { released: [1.5] }],
    ['a number as text', { released: ['1908'] }],
    ['released as null', { released: null }],
    ['a reason over 200 characters', { releaseError: 'x'.repeat(201) }],
  ])('refuses a report with %s', (_, more) => {
    expect(JobUpdateSchema.safeParse({ status: 'done', ...more }).success).toBe(false);
  });
});

// The outcome (PRD 2223 s1): a done yolo job's report says what its hand-off ended on; an unknown word is refused.
describe('the outcome a report carries', () => {
  it.each(['answers', 'held', 'ready', null])('takes %s', (outcome) => {
    expect(JobUpdateSchema.parse({ status: 'done', exitCode: 0, outcome })).toEqual({ status: 'done', exitCode: 0, outcome });
  });

  it('takes a report without one, as a runner from before this PRD sends', () => {
    expect(JobUpdateSchema.parse({ status: 'done' })).toEqual({ status: 'done' });
  });

  it.each(['done', 'waiting', '', 'ANSWERS', 1])('refuses %j', (outcome) => {
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome }).success).toBe(false);
  });
});

// What a bug fix's report carries (PRD 2425 s3): the seven words its hand-off ends on, the pull request it proved had
// fixed the bug, and every pull request it opened; the server alone sets `human`, whose report word is `need-human`.
describe('the outcome, fixedBy and prs a bug fix report carries (PRD 2425)', () => {
  const PR = 'https://github.com/acme/widgets/pull/12';

  it.each(['pr-opened', 'already-fixed', 'need-human', 'needs-brainstorm', 'not-a-bug', 'stuck', 'blocked'])('takes the word %s', (outcome) => {
    expect(JobUpdateSchema.parse({ status: 'done', exitCode: 0, outcome })).toEqual({ status: 'done', exitCode: 0, outcome });
  });

  it('takes the pull request a bug fix proved had fixed it, and every pull request it opened', () => {
    const report = { status: 'done', exitCode: 0, outcome: 'already-fixed', fixedBy: PR, prs: [] };
    expect(JobUpdateSchema.parse(report)).toEqual(report);
    const opened = { status: 'failed', exitCode: 1, prs: [PR, 'https://github.com/acme/other/pull/3'] };
    expect(JobUpdateSchema.parse(opened)).toEqual(opened);
  });

  it('takes a report without them, as a runner from before this PRD sends', () => {
    expect(JobUpdateSchema.parse({ status: 'done', exitCode: 0 })).toEqual({ status: 'done', exitCode: 0 });
  });

  it('refuses the stored word human, the yolo words spelled the key\'s way and an unknown word', () => {
    for (const outcome of ['human', 'need_human', 'pr_opened', 'PR-OPENED', 'fixed']) {
      expect(JobUpdateSchema.safeParse({ status: 'done', outcome }).success, outcome).toBe(false);
    }
  });

  it('refuses a fixedBy that is no pull request link, and one that is null', () => {
    for (const fixedBy of ['https://evil.test/acme/widgets/pull/12', 'https://github.com/acme/widgets/issues/12', 12, null]) {
      expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'already-fixed', fixedBy }).success, String(fixedBy)).toBe(false);
    }
  });

  it('keeps at most 50 pull requests, each a pull request link', () => {
    const links = (count: number) => Array.from({ length: count }, (_, index) => `https://github.com/acme/widgets/pull/${String(index + 1)}`);
    expect(JobUpdateSchema.safeParse({ status: 'done', prs: links(50) }).success).toBe(true);
    expect(JobUpdateSchema.safeParse({ status: 'done', prs: links(51) }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', prs: [PR, 'https://github.com/acme/widgets/issues/1'] }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', prs: null }).success).toBe(false);
  });
});

describe('the followUps a bug fix report carries (PRD 2508)', () => {
  const one = { repos: ['demo-org/app'], summary: 'The kernel check sends company data the service rejects (4,110 times).' };

  it('takes up to five, each with one to ten owner/name repositories and a summary of one to 300 characters', () => {
    const report = { status: 'done', exitCode: 0, outcome: 'pr-opened', followUps: [one, { repos: ['demo-org/a', 'demo-org/b'], summary: 'x'.repeat(300) }] };
    expect(JobUpdateSchema.parse(report)).toEqual(report);
    const ten = Array.from({ length: 10 }, (_, index) => `demo-org/r${String(index)}`);
    expect(JobUpdateSchema.safeParse({ status: 'done', followUps: [{ repos: ten, summary: 's' }] }).success).toBe(true);
    expect(JobUpdateSchema.safeParse({ status: 'done', followUps: Array.from({ length: 5 }, () => one) }).success).toBe(true);
    expect(JobUpdateSchema.safeParse({ status: 'done', followUps: [] }).success).toBe(true);
  });

  it('takes a report without them, as a runner from before this PRD sends', () => {
    expect(JobUpdateSchema.parse({ status: 'done', exitCode: 0 })).not.toHaveProperty('followUps');
  });

  it.each([
    ['a sixth entry', { followUps: Array.from({ length: 6 }, () => one) }],
    ['no repository', { followUps: [{ repos: [], summary: 's' }] }],
    ['eleven repositories', { followUps: [{ repos: Array.from({ length: 11 }, (_, index) => `demo-org/r${String(index)}`), summary: 's' }] }],
    ['a repository that is not owner/name', { followUps: [{ repos: ['demo-org'], summary: 's' }] }],
    ['an empty summary', { followUps: [{ repos: ['demo-org/app'], summary: '' }] }],
    ['a summary over 300 characters', { followUps: [{ repos: ['demo-org/app'], summary: 'x'.repeat(301) }] }],
    ['an unknown key in an entry', { followUps: [{ ...one, extra: 1 }] }],
    ['null', { followUps: null }],
    ['a value that is no array', { followUps: 'nope' }],
  ])('refuses %s', (_name, more) => {
    expect(JobUpdateSchema.safeParse({ status: 'done', ...more }).success).toBe(false);
  });
});

// The kit's reads (PRD 2251 s1): a job names a PRD by its line's first argument; the runners and a
// PRD's jobs are read by the repository the terminal is in.
describe('the PRD a line names', () => {
  it.each([
    ['/omni:yolo 2251', 2251],
    ['/omni:yolo-fix 2251', 2251],
    ['/omni:do-work 2251 s1 --in-wave', 2251],
    ['/omni:pr-care 7 --once', 7],
    ['/validate-prd 347', 347],
  ])('reads %s as PRD %i', (line, prd) => {
    expect(linePrd(line)).toBe(prd);
  });

  it.each([
    ['no argument', '/omni:wave'],
    ['an issue link', '/omni:bug-fix https://github.com/demo-org/app/issues/1'],
    ['a word first', '/omni:yolo s1 2251'],
    ['a number glued to a word', '/omni:yolo 2251abc'],
    ['zero', '/omni:yolo 0'],
    ['a line no runner runs', '/omni:think-big 2251'],
    ['a fixed skill\'s name with no /omni:', '/yolo 2251'],
    ['a name that is no skill\'s', '/Validate_PRD 2251'],
  ])('names none for %s', (_, line) => {
    expect(linePrd(line)).toBeNull();
  });
});

describe('the kit\'s queries', () => {
  it('reads the runners by a repository, and nothing else', () => {
    expect(RunnersQuerySchema.parse({ repo: 'demo-org/app' })).toEqual({ repo: 'demo-org/app' });
    for (const query of [{}, { repo: 'app' }, { repo: 'demo-org/app', x: '1' }]) expect(RunnersQuerySchema.safeParse(query).success).toBe(false);
  });

  it('reads a PRD\'s jobs by a repository and a PRD number', () => {
    expect(PrdJobsQuerySchema.parse({ repo: 'demo-org/app', prd: '2251' })).toEqual({ repo: 'demo-org/app', prd: 2251 });
    for (const prd of ['0', '-1', '1.5', 'x', '']) expect(PrdJobsQuerySchema.safeParse({ repo: 'demo-org/app', prd }).success).toBe(false);
    expect(PrdJobsQuerySchema.safeParse({ repo: 'demo-org/app' }).success).toBe(false);
    expect(PrdJobsQuerySchema.safeParse({ prd: '2251' }).success).toBe(false);
  });
});

describe('the kit\'s answers', () => {
  const runner = { id: '00000000-0000-4000-8000-0000018301a1', name: 'nimbus-agents', fleet: null, state: 'online', used: 1, slots: 4, repos: ['demo-org/app'] };
  const job = {
    id: '00000000-0000-4000-8000-000022510001', line: '/omni:yolo 2251', repo: 'demo-org/app', status: 'done', runner: 'nimbus-agents',
    prUrl: 'https://github.com/demo-org/app/pull/7', exitCode: 0, reason: null, outcome: 'ready',
    queuedAt: '2026-10-20T12:00:00.000Z', claimedAt: '2026-10-20T12:00:02.000Z', runningAt: '2026-10-20T12:00:03.000Z', endedAt: '2026-10-20T13:00:00.000Z',
  };

  it('answers the runners with their name, fleet, state, slots used, slots and repositories, nothing more', () => {
    expect(KitRunnersSchema.parse({ runners: [{ ...runner, owner: 'someone', health: null }] })).toEqual({ runners: [runner] });
  });

  it('answers a PRD\'s jobs with their status, runner, PR link, outcome and times', () => {
    expect(PrdJobsSchema.parse({ jobs: [job] })).toEqual({ jobs: [job] });
    expect(PrdJobsSchema.parse({ jobs: [{ ...job, sentBy: 'someone', logTail: 'secret' }] })).toEqual({ jobs: [job] });
    expect(PrdJobsSchema.safeParse({ jobs: [{ ...job, outcome: 'waiting' }] }).success).toBe(false);
  });
});

// PRD 2255 s1: `human` is the server's word. A done job that ends with its questions open reads it; a runner's
// report never says it, so a job cannot read Need human with nothing to answer.
describe('the outcome human (PRD 2255)', () => {
  it('is one of the outcomes a job reads', () => {
    expect([...JOB_OUTCOMES]).toEqual(['answers', 'held', 'ready', 'human', 'stopped', 'review', 'changes', 'expired']);
    const job = { id: '00000000-0000-4000-8000-000001830201', line: '/omni:bug-fix 314', repo: 'acme/widgets', toRunner: null, toFleet: null, sentBy: '00000000-0000-4000-8000-0000018300b1', sentByLogin: 'mo', sentByKey: null, status: 'done', runner: null, cancelRequested: false, logTail: '', prUrl: null, exitCode: 0, reason: null, outcome: 'human', queuedAt: 't', claimedAt: null, runningAt: null, endedAt: 't' };
    expect(JobReplySchema.parse({ job }).job.outcome).toBe('human');
  });

  it('is refused in a runner\'s report', () => {
    expect(JobUpdateSchema.safeParse({ status: 'done', exitCode: 0, outcome: 'human' }).success).toBe(false);
  });
});

// The questions a job asks (PRD 2255 s1): `omni ask`'s file shape, 1 to 4 questions, each with a header and
// 2 to 4 options of a label and a description, beside the issue the job works on and a lead.
describe('the questions a job asks (PRD 2255)', () => {
  const option = (label: string) => ({ label, description: `What ${label} changes` });
  const question = (header: string, more: object = {}) => ({
    question: `Which fix for ${header}?`, header, options: [option('Make project nullable'), option('Design it first')], multiSelect: false, ...more,
  });
  const ask = { issue: 314, lead: 'The planning query fails for 31 tenants.', questions: [question('Planning')] };

  it('takes one question, and four', () => {
    expect(AskRequestSchema.parse(ask)).toEqual(ask);
    const four = { ...ask, questions: ['A', 'B', 'C', 'D'].map((header) => question(header)) };
    expect(AskRequestSchema.parse(four).questions).toHaveLength(4);
  });

  it.each([
    ['no question', { questions: [] }],
    ['five questions', { questions: ['A', 'B', 'C', 'D', 'E'].map((header) => question(header)) }],
    ['two questions asking the same thing', { questions: [question('A'), question('A')] }],
    ['no issue', { issue: undefined }],
    ['an issue that is no number', { issue: '314' }],
    ['an issue of 0', { issue: 0 }],
    ['no lead', { lead: '' }],
    ['a lead of 4,001 characters', { lead: 'x'.repeat(4_001) }],
    ['an unknown field', { context: { skill: 'bug-fix' } }],
  ])('refuses %s', (_, more) => {
    expect(AskRequestSchema.safeParse({ ...ask, ...more }).success).toBe(false);
  });

  it.each([
    ['no header', question('', {})],
    ['one option', question('A', { options: [option('Only')] })],
    ['five options', question('A', { options: ['a', 'b', 'c', 'd', 'e'].map(option) })],
    ['an option with no label', question('A', { options: [option('x'), { label: '', description: 'd' }] })],
    ['an option with no description field', question('A', { options: [option('x'), { label: 'y' }] })],
    ['no multiSelect', { question: 'Which?', header: 'A', options: [option('x'), option('y')] }],
    ['an unknown field on an option', question('A', { options: [option('x'), { ...option('y'), preview: 'z' }] })],
  ])('refuses a question with %s', (_, bad) => {
    expect(AskRequestSchema.safeParse({ ...ask, questions: [bad] }).success).toBe(false);
  });

  it('takes a question a person may pick several options of', () => {
    expect(AskRequestSchema.parse({ ...ask, questions: [question('A', { multiSelect: true })] }).questions[0]?.multiSelect).toBe(true);
  });

  it('reads a job\'s questions back as open, answered or dismissed, with who closed them', () => {
    const read = {
      job: '00000000-0000-4000-8000-000001830201', issue: 314, lead: ask.lead, questions: ask.questions, state: 'open',
      answers: null, by: null, byLogin: null, at: null, resume: null,
    };
    expect(JobQuestionsSchema.parse(read)).toEqual(read);
    const answered = { ...read, state: 'answered', answers: { 'Which fix for Planning?': 'Make project nullable' }, by: '00000000-0000-4000-8000-0000018300b1', byLogin: 'mo', at: 't', resume: '00000000-0000-4000-8000-000001830202' };
    expect(JobQuestionsSchema.parse(answered).state).toBe('answered');
    expect(JobQuestionsSchema.safeParse({ ...read, state: 'closed' }).success).toBe(false);
  });

  it('reads the key that closed a round by its name and whom it acted for (PRD 2425), and a read without them as before', () => {
    const read = {
      job: '00000000-0000-4000-8000-000001830201', issue: 314, lead: ask.lead, questions: ask.questions, state: 'answered',
      answers: { 'Which fix for Planning?': 'Make project nullable' }, by: null, byLogin: null, at: 't', resume: '00000000-0000-4000-8000-000001830202',
    };
    expect(JobQuestionsSchema.parse(read)).toEqual(read);
    const byKey = { ...read, byKey: 'Support bot', actingFor: 'Jane D.' };
    expect(JobQuestionsSchema.parse(byKey)).toEqual(byKey);
    expect(JobQuestionsSchema.parse({ ...read, byKey: null, actingFor: null })).toMatchObject({ byKey: null, actingFor: null });
    expect(JobQuestionsSchema.safeParse({ ...read, byKey: 7 }).success).toBe(false);
  });
});

describe('the answers (PRD 2255)', () => {
  it('takes one answer per question, of 2,000 characters at most', () => {
    expect(AnswerRequestSchema.parse({ answers: { 'Which fix?': 'Make project nullable' } })).toEqual({ answers: { 'Which fix?': 'Make project nullable' } });
    expect(AnswerRequestSchema.safeParse({ answers: { 'Which fix?': 'x'.repeat(2_000) } }).success).toBe(true);
    expect(AnswerRequestSchema.safeParse({ answers: { 'Which fix?': 'x'.repeat(2_001) } }).success).toBe(false);
  });

  it.each([
    ['no answer at all', { answers: {} }],
    ['an empty answer', { answers: { 'Which fix?': '' } }],
    ['an answer that is no text', { answers: { 'Which fix?': 3 } }],
    ['five answers', { answers: { a: '1', b: '2', c: '3', d: '4', e: '5' } }],
    ['a field beside the answers', { answers: { 'Which fix?': 'x' }, via: 'page' }],
    ['no answers field', {}],
  ])('refuses %s', (_, body) => {
    expect(AnswerRequestSchema.safeParse(body).success).toBe(false);
  });
});

// The outcome stopped and its slice count (PRD 2375 s3): a done yolo job's report may say it stopped mid-way.
describe('the outcome stopped and its slice count (PRD 2375)', () => {
  it('takes stopped with its count, and stopped without one', () => {
    const report = { status: 'done', exitCode: 0, outcome: 'stopped', slicesMerged: 0, slicesTotal: 5 };
    expect(JobUpdateSchema.parse(report)).toEqual(report);
    expect(JobUpdateSchema.safeParse({ status: 'done', exitCode: 0, outcome: 'stopped' }).success).toBe(true);
  });

  it.each([
    ['merged without total', { slicesMerged: 1 }],
    ['total without merged', { slicesTotal: 1 }],
    ['merged above total', { slicesMerged: 6, slicesTotal: 5 }],
    ['a negative count', { slicesMerged: -1, slicesTotal: 5 }],
    ['a fraction', { slicesMerged: 1.5, slicesTotal: 5 }],
  ])('refuses %s', (_, count) => {
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'stopped', ...count }).success).toBe(false);
  });

  it('reads stopped on a job, and still refuses human in a report', () => {
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'human' }).success).toBe(false);
    expect(PrdJobsSchema.safeParse({ jobs: [{ ...{ id: '00000000-0000-4000-8000-000001830201', line: '/omni:yolo 7', repo: 'acme/widgets', status: 'done', runner: null, prUrl: null, exitCode: 0, reason: null, queuedAt: 't', claimedAt: null, runningAt: null, endedAt: 't' }, outcome: 'stopped' }] }).success).toBe(true);
  });
});

// PRD 2482 s2: the board's runner carries `githubApp` and its job `needsApp`, both optional, so a board without them still parses.
describe('the board\'s GitHub App facts (PRD 2482)', () => {
  const job = { id: '00000000-0000-4000-8000-000001830201', line: '/omni:bug-fix 314', repo: 'acme/widgets', toRunner: null, toFleet: null, sentBy: '00000000-0000-4000-8000-0000018300b1', sentByLogin: 'mo', sentByKey: 'QA dashboard', status: 'queued', runner: null, cancelRequested: false, logTail: '', prUrl: null, exitCode: null, reason: null, queuedAt: 't', claimedAt: null, runningAt: null, endedAt: null };
  const runner = { id: '00000000-0000-4000-8000-0000018300c1', name: 'shared', owner: '00000000-0000-4000-8000-0000018300b1', fleet: null, slots: 1, used: 0, repos: ['acme/widgets'], version: '0.0.530', lastSeenAt: 't', state: 'online' };

  it('parses a job and a runner without the two fields, which read as absent', () => {
    expect(JobReplySchema.parse({ job }).job.needsApp).toBeUndefined();
    expect(RunnerReplySchema.parse({ runner }).runner.githubApp).toBeUndefined();
  });

  it('parses them with the fields, and refuses anything but a boolean', () => {
    expect(JobReplySchema.parse({ job: { ...job, needsApp: true } }).job.needsApp).toBe(true);
    expect(RunnerReplySchema.parse({ runner: { ...runner, githubApp: false } }).runner.githubApp).toBe(false);
    expect(JobReplySchema.safeParse({ job: { ...job, needsApp: 'yes' } }).success).toBe(false);
    expect(RunnerReplySchema.safeParse({ runner: { ...runner, githubApp: 1 } }).success).toBe(false);
  });
});

// A job's parts (PRD 2537, s3): a job report may carry one part per account the job ran on, in order; a
// report from a runner older than this PRD carries none and stays valid. A part names an account by its id
// only: no field of it can hold a secret's file or value.
describe('the parts a report carries', () => {
  const limit = {
    agent: 'claude', model: 'claude-opus-5-5', account: 'claude-1', from: '2026-10-27T13:41:02.000Z', to: '2026-10-27T14:02:11.000Z',
    tokens: { input: 912_000, output: 61_000, cacheRead: 3_100_000, cacheWrite: 240_000 }, ended: 'limit', resetsAt: '2026-10-27T18:00:00.000Z', guessed: false, note: 'runner',
  };
  const running = { agent: 'codex', model: 'gpt-5-codex', account: 'codex-1', from: '2026-10-27T14:02:15.000Z', to: null, ended: null };

  it('takes a job report with its parts, a running part last, and an old runner\'s report without them', () => {
    expect(JobUpdateSchema.parse({ status: 'running', parts: [limit, running] })).toEqual({ status: 'running', parts: [limit, running] });
    expect(JobUpdateSchema.parse({ status: 'done', parts: [{ ...running, model: null, to: '2026-10-27T14:30:00.000Z', ended: 'done' }] }).parts).toHaveLength(1);
    expect(JobUpdateSchema.parse({ status: 'running' })).toEqual({ status: 'running' });
  });

  it.each([
    ['an empty list', []],
    ['more than 20 parts', Array.from({ length: PARTS_MAX + 1 }, () => running)],
    ['an end it does not know', [{ ...running, ended: 'tired' }]],
    ['a field it does not know, a secret included', [{ ...running, secret: '/home/box/.config/omni/secrets/claude-1' }]],
    ['an account that is not an id', [{ ...running, account: 'claude 1' }]],
    ['a time that is not a time', [{ ...running, from: 'yesterday' }]],
    ['a note it does not know', [{ ...limit, note: 'person' }]],
    ['tokens out of shape', [{ ...limit, tokens: { ...limit.tokens, input: -1 } }]],
    ['no agent', [{ ...running, agent: '' }]],
  ])('refuses a job report with %s', (_, parts) => {
    expect(JobUpdateSchema.safeParse({ status: 'running', parts }).success).toBe(false);
  });

  it('refuses a job report whose parts are null', () => {
    expect(JobUpdateSchema.safeParse({ status: 'running', parts: null }).success).toBe(false);
  });
});

// The Reviewer (PRD 2871): a mission sends `/omni:review <n>` as its own job, and a build, a fix or the review reports
// its two hand-offs, `review` (the PR waits for the Reviewer) and `changes` (the Reviewer raised findings).
describe('the Reviewer\'s job and its two endings (PRD 2871)', () => {
  const ended = { id: '00000000-0000-4000-8000-000001830201', line: '/omni:review 2871', repo: 'acme/widgets', status: 'done', runner: null, prUrl: null, exitCode: 0, reason: null, queuedAt: 't', claimedAt: null, runningAt: null, endedAt: 't' };

  it('lets /omni:review <n> through, and reads its PRD', () => {
    expect(checkLine('/omni:review 2871')).toEqual({ ok: true, kind: 'omni', skill: 'review', args: '2871' });
    expect(linePrd('/omni:review 2871')).toBe(2871);
    expect(checkLine('/review 2871', ['review'])).toEqual({ ok: false, reason: '/review is the loop\'s own skill: send /omni:review.' });
  });

  it.each(['review', 'changes'])('takes a report ending %s, and reads it on a PRD\'s job', (outcome) => {
    expect(JobUpdateSchema.parse({ status: 'done', exitCode: 0, outcome })).toEqual({ status: 'done', exitCode: 0, outcome });
    expect(PrdJobsSchema.parse({ jobs: [{ ...ended, outcome }] }).jobs[0]?.outcome).toBe(outcome);
  });
});

describe('a bug fix parked for CI (PRD 3480)', () => {
  const park = { repo: 'demo-org/widgets', pr: 42, wait: 'red', reproduction: '1a2b3c4', fix: null, test: 'parses an empty basket', attempt: 0 };

  it('AC-8: takes a done report ending waiting-ci with its ciWait, a green wait naming the fix too', () => {
    const report = { status: 'done', exitCode: 0, outcome: 'waiting-ci', ciWait: park };
    expect(JobUpdateSchema.parse(report)).toEqual(report);
    const green = { ...park, wait: 'green', fix: '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432', attempt: 2 };
    expect(JobUpdateSchema.parse({ ...report, ciWait: green }).ciWait).toEqual(green);
  });

  it('AC-8: refuses a ciWait with another outcome, or none, and waiting-ci without its ciWait', () => {
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'blocked', ciWait: park }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', ciWait: park }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'waiting-ci' }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'waiting-ci', ciWait: null }).success).toBe(false);
  });

  it.each([
    ['a wait neither red nor green', { wait: 'amber' }],
    ['a repository not owner/name', { repo: 'widgets' }],
    ['a pull request of 0', { pr: 0 }],
    ['a reproduction that is no sha', { reproduction: 'HEAD' }],
    ['a fix that is no sha', { fix: 'none' }],
    ['an empty test', { test: '' }],
    ['a test of 301 characters', { test: 'x'.repeat(301) }],
    ['a negative attempt', { attempt: -1 }],
    ['a field more', { token: 'x' }],
  ])('refuses a ciWait with %s', (_, change) => {
    expect(CiWaitSchema.safeParse({ ...park, ...change }).success).toBe(false);
    expect(JobUpdateSchema.safeParse({ status: 'done', outcome: 'waiting-ci', ciWait: { ...park, ...change } }).success).toBe(false);
  });

  it('reads the park back as the route answers it: the job, its ciWait, when it parked and the minutes since', () => {
    const read = { job: '00000000-0000-4000-8000-000000000001', ciWait: park, parkedAt: '2026-12-01T10:00:00.000Z', minutes: 12 };
    expect(JobCiWaitSchema.parse(read)).toEqual(read);
    expect(JobCiWaitSchema.safeParse({ ...read, minutes: -1 }).success).toBe(false);
    expect(JobCiWaitSchema.safeParse({ ...read, ciWait: null }).success).toBe(false);
  });
});

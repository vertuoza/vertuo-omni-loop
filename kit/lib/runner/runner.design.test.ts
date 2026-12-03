// The runner's design gate in its loop (PRD omni-loop-38, s5): `runRunner()` on a fake app, a fake clock, a fake doctor and
// a fixed machine. The fake app claims as `runner_claim()` does: it hands a slot waiting on `next` the queued job of a
// repository only once a health report it answered leaves that repository out of its design holds.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunnerRefused } from './api.ts';
import type { HealthReport, JobUpdate, RunnerApi, RunnerJob } from './api.ts';
import { DESIGN_RECHECK_MS } from './design-ready.ts';
import type { DesignReads, DoctorRun } from './design-ready.ts';
import type { MachineReads } from './health.ts';
import { runRunner } from './runner.ts';
import type { RunnerOptions } from './runner.ts';

const GB = 1024 ** 3;
const T0 = Date.parse('2026-12-02T12:00:00.000Z');
const REPO = 'acme/widgets';
const TOKEN = ['ghs', 'fakeRunnerTokenForTheDesignTests0123'].join('_');
const GRANT = { token: TOKEN, expiresAt: '2026-12-02T13:00:00Z', login: 'omni-acme[bot]', email: '42+omni-acme[bot]@users.noreply.github.com' };
const JOB: RunnerJob = { id: '7', line: '/omni:yolo 7', repo: REPO, sentBy: null, sentByKey: null, github: GRANT, allowedSkills: [] };
const NPM = ['npm', 'b'.repeat(36)].join('_');

function machine(): MachineReads {
  return {
    cpus: () => [{ times: { user: 300, nice: 0, sys: 0, idle: 700, irq: 0 } }],
    loadavg: () => [0.5, 0.5, 0.5],
    cores: () => 2,
    totalmem: () => 8 * GB,
    freemem: () => 6 * GB,
    meminfo: () => null,
    statfs: () => ({ bsize: 1024, blocks: (100 * GB) / 1024, bavail: (40 * GB) / 1024 }),
  };
}

function doctorRun(verdict: 'green' | 'red'): DoctorRun {
  const lines = verdict === 'green'
    ? [{ check: 'mcp', state: 'green', detail: 'acme-ui answers initialize and tools/list · 4 tools', fix: null }]
    : [{ check: 'package', state: 'red', detail: `the registry refused ${NPM}`, fix: 'set ACME_NPM_TOKEN to a token that reads https://npm.acme.test' }];
  return { code: verdict === 'green' ? 0 : 1, stdout: JSON.stringify({ kind: 'graded', name: 'acme-ui', package: '@acme/ui-cli', verdict, lines }), stderr: '' };
}

/** A fake doctor answering `verdicts` in turn, the last one after, on a config that sets design.system when `wired`. */
function fakeDesign(verdicts: ('green' | 'red')[], wired = true) {
  const ran: number[] = [];
  const clock = { now: T0 };
  const reads: DesignReads = {
    config: () => ({ commit: 'c1', system: wired }),
    doctor: () => {
      ran.push(clock.now);
      return Promise.resolve(doctorRun(verdicts[Math.min(ran.length - 1, verdicts.length - 1)] ?? 'green'));
    },
  };
  return { reads, ran, clock };
}

/**
 * A fake app that claims as `runner_claim()` does, unless `ignoresHolds`: at each health report it answers, a slot waiting
 * on `next` gets the queued job once that report leaves its repository out. It stops the runner `after` reports past the hand-off.
 */
function claimingApp(home: string, { ignoresHolds = false, refusesHolds = false, after = 6, most = 120 } = {}) {
  const reports: HealthReport[] = [];
  const updates: JobUpdate[] = [];
  const waiting: ((job: RunnerJob | null) => void)[] = [];
  const nextsAt: number[] = [];
  let answered = 0;
  let unanswered = 0;
  let handedAt: number | null = null;
  const stop = new AbortController();
  /** Hands the queued job to a waiting slot once `report` leaves its repository out, as `runner_claim()` would. */
  const claim = (report: HealthReport): void => {
    const held = (report.designHolds ?? []).some((hold) => hold.repo === REPO);
    if (handedAt !== null || (held && !ignoresHolds) || waiting.length === 0) return;
    handedAt = reports.length;
    waiting.shift()?.(JOB);
  };
  /** Ends the handed job three reports later, and stops the runner `after` reports past the hand-off, or at `most` reports. */
  const endWhenDone = (): void => {
    const since = handedAt === null ? null : reports.length - handedAt;
    if (since === 3) writeFileSync(join(home, 'logs', 'job-7.exit'), '0\n');
    if ((since !== null && since >= after) || reports.length >= most) stop.abort();
  };
  /** Answers a report after `turns` turns of the event loop. */
  const answerAfter = (turns: number): Promise<void> => new Promise((resolve) => {
    const turn = (left: number): void => {
      if (left > 0) {
        setImmediate(() => { turn(left - 1); });
        return;
      }
      answered += 1;
      resolve();
    };
    turn(turns);
  });
  const api: RunnerApi = {
    register: () => Promise.resolve({ id: 'r1' }),
    next: (_runner, signal) => {
      nextsAt.push(reports.length);
      if (answered === 0) unanswered += 1;
      return new Promise((resolve) => {
        waiting.push(resolve);
        signal?.addEventListener('abort', () => {
          resolve(null);
        }, { once: true });
      });
    },
    update: (_job, update) => {
      updates.push(update);
      return Promise.resolve({ cancel: false });
    },
    githubToken: () => Promise.reject(new RunnerRefused('refused (404)')),
    health: (_runner, report) => {
      if (refusesHolds && report.designHolds !== undefined) return Promise.reject(new RunnerRefused('refused (400)'));
      reports.push(report);
      claim(report);
      endWhenDone();
      // The first report is answered a few turns late, so a slot that does not wait for it opens its `next` meanwhile.
      return answerAfter(reports.length === 1 ? 5 : 0);
    },
  };
  return { api, reports, updates, nextsAt, unanswered: () => unanswered, handed: () => handedAt, stop };
}

async function run(app: ReturnType<typeof claimingApp>, clock: { now: number }, home: string, over: Partial<RunnerOptions>) {
  const printed: string[] = [];
  mkdirSync(join(home, 'widgets'), { recursive: true });
  const code = await runRunner({
    name: 'box-1', slots: 1, timeoutMs: 24 * 60 * 60 * 1000, version: '0.0.764', checkouts: new Map([[REPO, join(home, 'widgets')]]), api: app.api,
    terminal: { start: () => undefined, stop: () => undefined, alive: () => true },
    exec: () => '', home, wrapper: [], env: {},
    print: (line) => printed.push(line), stop: app.stop.signal, now: () => clock.now,
    sleep: (ms, signal) => new Promise((resolve) => {
      if (signal?.aborted) {
        resolve();
        return;
      }
      if (ms === 60 * 60 * 1000) {
        signal?.addEventListener('abort', () => {
          resolve();
        }, { once: true });
        return;
      }
      clock.now += ms;
      setImmediate(resolve);
    }),
    machine: machine(), githubToken: ['/usr/bin/node', '/opt/omni.mjs', 'runner', 'github-token'],
    ...over,
  });
  return { code, printed };
}

const home = (): string => mkdtempSync(join(tmpdir(), 'omni-runner-design-'));

describe('the runner\'s design gate', () => {
  it('AC-6: holds back a repository whose doctor is red, claims none of its jobs, and names the check, its fix and the reproduce line, secrets masked', async () => {
    const design = fakeDesign(['red']);
    const dir = home();
    const app = claimingApp(dir, { most: 12 });
    const { code, printed } = await run(app, design.clock, dir, { design: design.reads });
    expect(code).toBe(0);
    expect(app.handed()).toBeNull();
    // Its first report holds it back while the doctor runs; no `next` opened before the app answered it.
    expect(app.unanswered()).toBe(0);
    expect(app.nextsAt.length).toBeGreaterThan(0);
    expect(app.reports[0]?.designHolds).toEqual([{ repo: REPO, check: 'doctor: still running', fix: 'wait for it to end · reproduce: omni design doctor --fleet' }]);
    const red = { repo: REPO, check: 'package: the registry refused [masked]', fix: 'set ACME_NPM_TOKEN to a token that reads https://npm.acme.test · reproduce: omni design doctor --fleet' };
    for (const report of app.reports.slice(1)) expect(report.designHolds).toEqual([red]);
    expect(JSON.stringify(app.reports)).not.toContain(NPM);
    expect(printed).toContain(`design hold: ${REPO} · ${red.check} · ${red.fix}`);
    // Red within ten minutes: the doctor ran once.
    expect(design.ran).toEqual([T0]);
  });

  it('AC-7: lifts the hold once the doctor turns green ten minutes later, and claims the queued job without anyone acting', async () => {
    const design = fakeDesign(['red', 'green']);
    const dir = home();
    const app = claimingApp(dir);
    const { code, printed } = await run(app, design.clock, dir, { design: design.reads });
    expect(code).toBe(0);
    expect(design.ran).toEqual([T0, T0 + DESIGN_RECHECK_MS]);
    const handed = app.handed();
    expect(handed).not.toBeNull();
    // The report that handed it was the first to leave the repository out, after the green doctor.
    expect(app.reports[(handed ?? 0) - 1]?.designHolds).toEqual([]);
    expect(app.reports[(handed ?? 0) - 2]?.designHolds?.[0]?.repo).toBe(REPO);
    expect(printed).toContain(`design ready: ${REPO}`);
    expect(printed).toContain(`job 7 claimed: /omni:yolo 7 (${REPO})`);
    expect(app.updates.at(-1)?.status).toBe('done');
  });

  it('AC-11: runs no doctor and sends no design holds for a repository whose config sets no design.system', async () => {
    const design = fakeDesign(['red'], false);
    const dir = home();
    const app = claimingApp(dir);
    const { code } = await run(app, design.clock, dir, { design: design.reads });
    expect(code).toBe(0);
    expect(design.ran).toEqual([]);
    for (const report of app.reports) expect(report).not.toHaveProperty('designHolds');
    // No repository wired: the slot opens its `next` without waiting for the app to answer.
    expect(app.unanswered()).toBe(1);
    expect(app.handed()).not.toBeNull();
    expect(app.updates.at(-1)?.status).toBe('done');
  });

  it('fails a job the app handed over before it heard of the hold, before its session starts, naming the hold', async () => {
    const design = fakeDesign(['red']);
    const dir = home();
    const app = claimingApp(dir, { ignoresHolds: true, after: 2 });
    const { code, printed } = await run(app, design.clock, dir, { design: design.reads });
    expect(code).toBe(0);
    expect(app.updates).toHaveLength(1);
    expect(app.updates[0]).toMatchObject({ status: 'failed', reason: 'design system unreachable: package: the registry refused [masked] · set ACME_NPM_TOKEN to a token that reads https://npm.acme.test · reproduce: omni design doctor --fleet' });
    expect(printed).toContain(`job 7 claimed: /omni:yolo 7 (${REPO})`);
  });

  it('sends its reports without the holds once an app refuses them, and takes jobs again', async () => {
    const design = fakeDesign(['green']);
    const dir = home();
    const app = claimingApp(dir, { refusesHolds: true });
    const { code, printed } = await run(app, design.clock, dir, { design: design.reads });
    expect(code).toBe(0);
    expect(printed).toContain('design holds not sent: the app refused them; a job of a repository held back fails instead of starting');
    for (const report of app.reports) expect(report).not.toHaveProperty('designHolds');
    expect(app.updates.at(-1)?.status).toBe('done');
  });
});

import type { Job, Runner, RunnerSample, TokenCounts } from '../runners.contract';
import { cannotRunReason, couldTake, fleetLabel, type Fleet } from './model';

// The health line of the Runners page (PRD 2102 s3), as words and numbers: pure, so each gauge, each state of the line and
// each queued reason is tested without a page. The figures are the runner's last report and its hour of samples; a figure
// it could not read is `—` with no bar, and a gauge past the runner's own limit is `over`.

type RunnerHealth = NonNullable<Runner['health']>;
type Paused = { health?: Pick<RunnerHealth, 'paused'> | null | undefined };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GIB = 1024 ** 3;

/** The class a runner's state is drawn with: its state, or `paused` while an online or busy runner's last report names a pressure. */
export const stateTone = (runner: Pick<Runner, 'state'> & Paused): string =>
  runner.state !== 'offline' && runner.health?.paused ? 'paused' : runner.state;

/** Gigabytes in the page's words: bytes divided by 1024³, one decimal under 100 GB, whole above. */
export const gbWords = (bytes: number): string => {
  const gb = bytes / GIB;
  return gb < 100 ? gb.toFixed(1) : String(Math.round(gb));
};

/** One gauge of a runner's health line: its label, its value (`—` when unread), how far its bar fills (null: no bar),
 * whether it is past the runner's own limit, the hour's sparkline points (null: none), and its title (null: none). */
export type Gauge = { key: 'cpu' | 'memory' | 'disk' | 'tokens'; label: string; value: string; fill: number | null; over: boolean; spark: string | null; title: string | null;
  /** Where the runner's own limit sits on the bar, in percent (null: it sent no limit, or the gauge has no bar); the page draws a tick there (PRD 3232). */
  limit: number | null };

/** A token figure in the page's words: whole under 1,000, `81k` under a million, then `9.1M` and `1.2B`, one decimal. */
export function tokenFigure(n: number): string {
  if (n < 1000) return String(n);
  if (Math.round(n / 1000) < 1000) return `${String(Math.round(n / 1000))}k`;
  const millions = Math.round(n / 1e5) / 10;
  return millions < 1000 ? `${millions.toFixed(1)}M` : `${(Math.round(n / 1e8) / 10).toFixed(1)}B`;
}

/** A token count's figure: the sum of its four counts, cache reads included. */
export const tokenTotal = (counts: TokenCounts): number => counts.input + counts.output + counts.cacheRead + counts.cacheWrite;

/** The four counts a figure is made of, for a title: `input 81k · output 402k · cache read 9.1M · cache write 611k`. */
export const tokenSplit = (counts: TokenCounts): string =>
  `input ${tokenFigure(counts.input)} · output ${tokenFigure(counts.output)} · cache read ${tokenFigure(counts.cacheRead)} · cache write ${tokenFigure(counts.cacheWrite)}`;

/** A job's tokens beside its status once a report carried them: `1.4M tokens`, and the split for its title; null before. */
export function jobTokensWords(job: Pick<Job, 'tokens'>): { text: string; title: string } | null {
  return job.tokens ? { text: `${tokenFigure(tokenTotal(job.tokens))} tokens`, title: tokenSplit(job.tokens) } : null;
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** The `points` of a sparkline in a 100 × 18 box from at least two readings, oldest first; null with fewer. With `max` the
 * scale runs from 0 to it, else from the least reading to the greatest. */
export function sparkPoints(values: readonly (number | null)[], max?: number): string | null {
  const read = values.filter((v): v is number => v !== null);
  if (read.length < 2) return null;
  const lo = max === undefined ? Math.min(...read) : 0;
  const span = (max ?? Math.max(...read)) - lo || 1;
  return read.map((v, i) => `${(i * 100 / (read.length - 1)).toFixed(1)},${(16 - clamp((v - lo) / span * 100) * 0.14).toFixed(1)}`).join(' ');
}

const share = (used: number | null, total: number | null): number | null => (used === null || total === null || total === 0 ? null : used / total * 100);

/** The four gauges of a runner's health line, from its last report and its hour of samples; null for a runner that never reported. */
export function gaugesOf(runner: Pick<Runner, 'health' | 'samples'>): Gauge[] | null {
  const h = runner.health;
  if (!h) return null;
  const samples = runner.samples ?? [];
  return [cpuGauge(h, samples), memoryGauge(h, samples), diskGauge(h, samples), tokensGauge(h, samples)];
}

const loadWords = (h: RunnerHealth): string =>
  h.load1 === null ? '' : ` · load ${String(Math.round(h.load1 * 10) / 10)}${h.cores === null ? '' : ` / ${String(h.cores)}`}`;

const overLoad = (h: RunnerHealth): boolean => !!h.limits && h.load1 !== null && h.cores !== null && h.load1 > h.limits.maxLoad * h.cores;

function cpuGauge(h: RunnerHealth, samples: readonly RunnerSample[]): Gauge {
  return {
    key: 'cpu', label: 'CPU', value: h.cpu === null ? '—' : `${String(Math.round(h.cpu))}%${loadWords(h)}`,
    fill: h.cpu === null ? null : clamp(h.cpu), over: overLoad(h), spark: sparkPoints(samples.map((s) => s.cpu), 100), title: null,
    limit: h.limits ? clamp(h.limits.maxLoad * 100) : null,
  };
}

function memoryGauge(h: RunnerHealth, samples: readonly RunnerSample[]): Gauge {
  const pct = share(h.memUsed, h.memTotal);
  const { memUsed, memTotal } = h;
  return {
    key: 'memory', label: 'Memory', value: pct === null || memUsed === null || memTotal === null ? '—' : `${gbWords(memUsed)} of ${gbWords(memTotal)} GB`,
    fill: pct === null ? null : clamp(pct), over: !!h.limits && pct !== null && pct > h.limits.maxMemory,
    spark: sparkPoints(samples.map((s) => share(s.memUsed, s.memTotal)), 100), title: null,
    limit: h.limits ? clamp(h.limits.maxMemory) : null,
  };
}

function diskGauge(h: RunnerHealth, samples: readonly RunnerSample[]): Gauge {
  const free = h.diskFree;
  const used = free !== null && h.diskTotal !== null && h.diskTotal > 0 ? (1 - free / h.diskTotal) * 100 : null;
  return {
    key: 'disk', label: 'Disk', value: free === null ? '—' : `${gbWords(free)} GB free${h.diskTotal === null ? '' : ` of ${gbWords(h.diskTotal)}`}`,
    fill: used === null ? null : clamp(used), over: !!h.limits && free !== null && free < h.limits.minDiskGb * GIB,
    spark: sparkPoints(samples.map((s) => s.diskFree)), title: null,
    limit: diskLimit(h),
  };
}

/** Where the disk's own limit sits on its bar: the share of the disk used when only `minDiskGb` is left free. */
function diskLimit(h: RunnerHealth): number | null {
  if (!h.limits || h.diskTotal === null || h.diskTotal <= 0) return null;
  return clamp((1 - h.limits.minDiskGb * GIB / h.diskTotal) * 100);
}

/** The machine's tokens: `10.2M in 5 h · 15.7M today`, each window `—` when the runner could not read it, the split of both in the title. */
function tokensGauge(h: RunnerHealth, samples: readonly RunnerSample[]): Gauge {
  const { last5h, today } = h.tokens ?? { last5h: null, today: null };
  const figure = (counts: TokenCounts | null) => (counts === null ? '—' : tokenFigure(tokenTotal(counts)));
  const split = (label: string, counts: TokenCounts | null) => (counts === null ? [] : [`${label}: ${tokenSplit(counts)}`]);
  const title = [...split('Last 5 h', last5h), ...split('Today', today)].join('\n');
  return {
    key: 'tokens', label: 'Tokens', value: last5h === null && today === null ? '—' : `${figure(last5h)} in 5 h · ${figure(today)} today`, fill: null, over: false,
    spark: sparkPoints(samples.map((s) => s.tokens5h)), title: title === '' ? null : title, limit: null,
  };
}

/** Under an offline runner's greyed figures, when they were taken: `as of 12 min ago`. */
export function asOfWords(runner: Pick<Runner, 'state' | 'health'>, now: Date): string | null {
  if (runner.state !== 'offline' || !runner.health) return null;
  const ms = Math.max(0, now.getTime() - Date.parse(runner.health.at));
  if (ms < MIN) return 'as of now';
  if (ms < HOUR) return `as of ${String(Math.floor(ms / MIN))} min ago`;
  if (ms < DAY) return `as of ${String(Math.floor(ms / HOUR))} h ago`;
  return `as of ${String(Math.floor(ms / DAY))} d ago`;
}

/** The line of a runner from before PRD 2102, which never reported, and the command that updates it, to copy. */
export const OLD_RUNNER_WORDS = 'Update this runner to see its health.';
export const UPDATE_COMMAND = 'omni update';

/** The line a runner card shows under its state while it holds repositories back (PRD omni-loop-38, s7): `Design system unreachable: <repo>`,
 * `<n> repositories` past one, its title one line per hold (the repository, the failing check and its fix); null when it holds none. */
export function designHoldWords(runner: Pick<Runner, 'designHolds'>): { text: string; title: string } | null {
  const holds = runner.designHolds ?? [];
  const [first] = holds;
  if (first === undefined) return null;
  return {
    text: `Design system unreachable: ${holds.length === 1 ? first.repo : `${String(holds.length)} repositories`}`,
    title: holds.map((hold) => `${hold.repo} · ${hold.check} · ${hold.fix}`).join('\n'),
  };
}

/** A time as `HH:MM`, UTC, as the rest of the page gives times. */
const clockOf = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
};

/** One account chip of a runner's row (PRD 2537): its id, its tone (the state: `ready` in the ink colour, `active` in the signal
 * colour, `out` in red) and its title, the agent and the state in words: `claude · out until 18:00 UTC`. */
export type AccountChip = { id: string; tone: 'ready' | 'active' | 'out'; title: string };

/** A runner's account chips in the file's order; none for a runner that reported no accounts. */
export function accountChips(runner: Pick<Runner, 'health'>): AccountChip[] {
  return (runner.health?.accounts ?? []).map((account) => ({
    id: account.id,
    tone: account.state,
    title: `${account.agent} · ${account.state === 'out' ? (account.resetsAt === undefined ? 'out' : `out until ${clockOf(account.resetsAt)} UTC`) : account.state}`,
  }));
}

const TOKENS_PREFIX = 'no tokens left';

/** The reset the runner waits for: the earliest `resetsAt` of its accounts, `Infinity` when it reported none. */
const resetOf = (runner: { health?: { accounts?: readonly { resetsAt?: string | undefined }[] | undefined } | null | undefined }): number =>
  Math.min(...(runner.health?.accounts ?? []).flatMap((account) => (account.resetsAt === undefined ? [] : [Date.parse(account.resetsAt)])).filter((at) => !Number.isNaN(at)), Infinity);

/** Why a queued job waits: every runner it could go to (any, its fleet's, or its one runner) is online and paused. Null when
 * some other runner could take it, or when none could. When all of them are out of tokens (PRD 2537), the earliest reset. */
export function waitingWords(
  job: Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>,
  runners: readonly (Pick<Runner, 'id' | 'name' | 'fleet' | 'state' | 'repos'> & { health?: Pick<RunnerHealth, 'paused' | 'accounts'> | null | undefined })[],
): string | null {
  if (job.status !== 'queued') return null;
  const possible = runners.filter((r) => couldTake(job, r));
  const reasons = possible.map((r) => (r.state === 'offline' ? null : r.health?.paused ?? null));
  const first = reasons[0];
  if (!first || reasons.some((reason) => !reason)) return null;
  if (reasons.every((reason) => reason?.startsWith(TOKENS_PREFIX) === true)) {
    const soonest = possible.reduce((best, r) => (resetOf(r) < resetOf(best) ? r : best));
    const reset = resetOf(soonest);
    return `Waiting: every runner out of tokens${Number.isFinite(reset) ? ` until ${clockOf(new Date(reset).toISOString())}` : ''}`;
  }
  const only = possible.length === 1 ? possible[0] : undefined;
  return only ? `Waiting: ${only.name} paused (${first})` : `Waiting: every runner paused (${first})`;
}

/** The fleet of each job using a runner's slots (PRD 3232), in the board's order: the label of its `toFleet`, `Any runner` when it went to any runner, the runner's name when it was sent to that runner. */
export function slotFleets(
  runner: Pick<Runner, 'id'>,
  jobs: readonly Pick<Job, 'status' | 'runner' | 'toRunner' | 'toFleet'>[],
  runners: readonly Pick<Runner, 'id' | 'name'>[],
  fleets: readonly Fleet[],
): string[] {
  return jobs
    .filter((job) => job.runner === runner.id && (job.status === 'claimed' || job.status === 'running'))
    .map((job) => (job.toRunner !== null ? runners.find((r) => r.id === job.toRunner)?.name ?? 'A runner' : job.toFleet !== null ? fleetLabel(job.toFleet, fleets) : 'Any runner'));
}

/** How many queued jobs read `Update the runner's kit` and could go to this runner (PRD 3232): the kit blocks those, and no others. */
export function kitBlocks(
  runner: Pick<Runner, 'id' | 'fleet' | 'repos'>,
  jobs: readonly Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>[],
  runners: readonly (Pick<Runner, 'id' | 'name' | 'fleet' | 'repos'> & { githubApp?: Runner['githubApp'] })[],
  fleets: readonly Fleet[],
): number {
  return jobs.filter((job) => couldTake(job, runner) && cannotRunReason(job, runners, fleets) === "Update the runner's kit").length;
}

/** Under the page's title (PRD 3232): `3 runners · 2 online · 1 of 3 slots in use`. A runner is online unless it is offline; only the slots of online runners count. */
export function summaryWords(runners: readonly Pick<Runner, 'state' | 'slots' | 'used'>[]): string {
  const online = runners.filter((runner) => runner.state !== 'offline');
  const slots = online.reduce((sum, runner) => sum + runner.slots, 0);
  const used = online.reduce((sum, runner) => sum + runner.used, 0);
  return `${String(runners.length)} ${runners.length === 1 ? 'runner' : 'runners'} · ${String(online.length)} online · ${String(used)} of ${String(slots)} ${slots === 1 ? 'slot' : 'slots'} in use`;
}

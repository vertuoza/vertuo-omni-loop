// The runner's design gate (PRD omni-loop-38, s5, "The runner holds a repository whose design system it cannot
// reach"). For each repository it holds whose config, at its origin's default branch after a fetch, sets
// `design.system`, the runner runs `omni design doctor --fleet --json` in its checkout. The verdict is cached per
// repository and config commit: a green one stands until the config moves, a red one is run again every 10 minutes.
//
// A repository is held back while its doctor runs (BL-GATE-1: not finished is never passed) and while it is red: the
// runner reports a design hold for it in its health report, `runner_claim()` hands it none of its jobs, and they stay
// queued. A doctor that crashed, printed no JSON the runner reads or did not finish is red with its error, never green.
// Each hold names the failing check, its fix and the line that reproduces it, every secret masked (L-GDPR-2), each text
// within the 160 characters the app takes, and 50 holds at most.
//
// Pure apart from its reads: `designReady` is handed the config read and the doctor, so a test hands it fakes and a
// fake clock; `designReads` are the real ones.
import { execFile } from 'node:child_process';
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { z } from 'zod';
import { parse } from 'yaml';
import type { ExecText } from '../context.ts';
import { messageOf } from '../narrow.ts';
import { MASK, maskSecrets } from '../openrouter.ts';

/** How long a red doctor's verdict stands before it is run again: 10 minutes, from when it started. */
export const DESIGN_RECHECK_MS = 10 * 60 * 1000;

/** The line that reproduces the doctor the runner ran. */
const DOCTOR_LINE = 'omni design doctor --fleet';

/** How long one doctor may take before it counts as not finished: its server's start is 10 s, the system's check more. */
const DOCTOR_TIMEOUT_MS = 5 * 60 * 1000;

/** The most holds a health report carries, and the most characters of each text, as the app takes them. */
const MAX_HOLDS = 50;
const MAX_TEXT = 160;

/** A repository the runner holds back: the repository, the failing check and its fix, the reproduce line at its end. */
export type DesignHold = { repo: string; check: string; fix: string };

/** A checkout's config, read at its origin's default branch: the commit that last changed it, and whether it sets design.system. */
export type DesignConfig = { commit: string; system: boolean };

/** The doctor's run: its exit code (null when it did not finish), its output and its error output. */
export type DoctorRun = { code: number | null; stdout: string; stderr: string };

/** The gate's reads. `config` fetches first and throws when it cannot read; `doctor` runs `omni design doctor --fleet --json`. */
export type DesignReads = {
  config(repo: string, checkout: string): DesignConfig;
  doctor(repo: string, checkout: string): Promise<DoctorRun>;
};

/** A doctor that ended: the config commit it ran on, when it started, and the hold it left (null when green). */
type Checked = { commit: string; at: number; hold: DesignHold | null };

/** What the gate knows: the repositories wired to a design system, their last ended doctor, and the ones running now. */
export type DesignGate = { wired: Map<string, string>; checked: Map<string, Checked>; running: Set<string> };

export function newDesignGate(): DesignGate {
  return { wired: new Map(), checked: new Map(), running: new Set() };
}

/** `text` cut to `max` characters, an ellipsis ending one that was cut. */
function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

const REPRODUCE = ` · reproduce: ${DOCTOR_LINE}`;

/** npm's own tokens, which the shared patterns do not know (the doctor masks them too). */
const NPM_TOKEN = /\bnpm_[A-Za-z0-9]{16,}/g;

/** `text` with every token-shaped string masked. */
const masked = (text: string): string => maskSecrets(text).replace(NPM_TOKEN, MASK);

/** A hold of `repo`, its texts masked and clipped, the reproduce line kept whole at the end of its fix. */
function hold(repo: string, check: string, fix: string): DesignHold {
  return { repo, check: clip(masked(check), MAX_TEXT), fix: `${clip(masked(fix), MAX_TEXT - REPRODUCE.length)}${REPRODUCE}` };
}

const BY_HAND = 'run it in the repository and read its error';

/** The doctor's `--json` output (kit/lib/design/doctor.ts, `DoctorResult`), read for what the gate needs. */
const DoctorJsonSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({
    kind: z.literal('graded'),
    verdict: z.enum(['green', 'orange', 'red']),
    lines: z.array(z.object({ check: z.string(), state: z.enum(['green', 'orange', 'red']), detail: z.string(), fix: z.string().nullable() })),
  }),
]);

/** The first line of an output that holds text. */
const firstLine = (output: string): string => output.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? '';

/** A line that states an error (`TypeError: …`, `Error [ERR_…]: …`), as against a stack's location or frame. */
const ERROR_LINE = /^(?:[A-Z]\w*)?Error\b/;

/** The error a crash's output states: its first line that reads as an error, else its first line (#3512). */
const errorLine = (output: string): string => output.split('\n').map((line) => line.trim()).find((line) => ERROR_LINE.test(line)) ?? firstLine(output);

/** A crash on a module the checkout lacks: the checkout's own install has not run. */
const NOT_INSTALLED = /ERR_MODULE_NOT_FOUND|Cannot find (?:package|module)/;
const INSTALL = 'install the runner\'s checkout of the repository, then check again';

/** The doctor's output as JSON, or null when it does not read so. */
function doctorJson(stdout: string): z.infer<typeof DoctorJsonSchema> | null {
  try {
    const read = DoctorJsonSchema.safeParse(JSON.parse(stdout));
    return read.success ? read.data : null;
  } catch {
    return null;
  }
}

/** The hold a doctor's run leaves on `repo`, whose origin's config sets design.system: null when it is green or orange. */
export function doctorHold(repo: string, run: DoctorRun): DesignHold | null {
  if (run.code === null) return hold(repo, 'doctor: did not finish', BY_HAND);
  const result = doctorJson(run.stdout);
  if (result === null) {
    const why = errorLine(run.stderr);
    if (run.code !== 0) return hold(repo, `doctor: exited ${String(run.code)}${why === '' ? '' : `: ${why}`}`, NOT_INSTALLED.test(why) ? INSTALL : BY_HAND);
    return hold(repo, 'doctor: its output does not read as the doctor\'s', BY_HAND);
  }
  // The gate runs the doctor only where origin's config sets design.system: a checkout that sets none is behind, never ready.
  if (result.kind === 'none') return hold(repo, 'doctor: the runner\'s checkout sets no design.system, though its origin does', 'pull the runner\'s checkout of the repository');
  const red = result.lines.find((line) => line.state === 'red');
  if (red !== undefined) return hold(repo, `${red.check}: ${red.detail}`, red.fix ?? BY_HAND);
  if (result.verdict === 'red') return hold(repo, 'doctor: red with no red line', BY_HAND);
  return run.code === 0 ? null : hold(repo, `doctor: exited ${String(run.code)} on a ${result.verdict} verdict`, BY_HAND);
}

/** Whether `repo`'s doctor is due at `now` on `commit`: never run, run on another commit, or red for 10 minutes. */
function due(gate: DesignGate, repo: string, commit: string, now: number): boolean {
  if (gate.running.has(repo)) return false;
  const checked = gate.checked.get(repo);
  if (checked === undefined || checked.commit !== commit) return true;
  return checked.hold !== null && now - checked.at >= DESIGN_RECHECK_MS;
}

/** The hold of a doctor that is still running and left no red one before. */
const running = (repo: string): DesignHold => hold(repo, 'doctor: still running', 'wait for it to end');

/** `repo`'s hold now: its last red one while it stands (a re-check running included), the running one, or none. */
function holdOf(gate: DesignGate, repo: string): DesignHold | null {
  if (!gate.wired.has(repo)) return null;
  const checked = gate.checked.get(repo);
  const current = checked !== undefined && checked.commit === gate.wired.get(repo) ? checked : undefined;
  if (gate.running.has(repo)) return checked?.hold ?? running(repo);
  return current === undefined ? running(repo) : current.hold;
}

/** Whether the runner holds `repo` back: its doctor runs, or is red. */
export function heldBack(gate: DesignGate, repo: string): boolean {
  return holdOf(gate, repo) !== null;
}

/** The holds a health report carries: each held-back repository, sorted, 50 at most. */
export function designHolds(gate: DesignGate): DesignHold[] {
  return [...gate.wired.keys()].sort().flatMap((repo) => {
    const each = holdOf(gate, repo);
    return each === null ? [] : [each];
  }).slice(0, MAX_HOLDS);
}

/** Whether any repository the runner holds is wired to a design system: only then does a health report carry its holds. */
export function designWired(gate: DesignGate): boolean {
  return gate.wired.size > 0;
}

/**
 * One pass of the gate at `now`: reads each checkout's config, marks every repository whose doctor is due as running
 * (before the first await, so a caller sees it held back at once), then runs their doctors one after the other. A
 * config that cannot be read keeps what the gate knew of it; one that sets no design.system unwires its repository.
 */
export async function designReady(gate: DesignGate, checkouts: ReadonlyMap<string, string>, reads: DesignReads, now: number): Promise<string[]> {
  const lines: string[] = [];
  const toRun: [string, string, string][] = [];
  for (const [repo, checkout] of checkouts) {
    let config: DesignConfig;
    try {
      config = reads.config(repo, checkout);
    } catch (error) {
      lines.push(`design: ${repo}: its config was not read (${masked(firstLine(messageOf(error)))})`);
      continue;
    }
    if (!config.system) {
      gate.wired.delete(repo);
      gate.checked.delete(repo);
      continue;
    }
    gate.wired.set(repo, config.commit);
    if (!due(gate, repo, config.commit, now)) continue;
    gate.running.add(repo);
    toRun.push([repo, checkout, config.commit]);
  }
  for (const [repo, checkout, commit] of toRun) {
    let run: DesignHold | null;
    try {
      run = doctorHold(repo, await reads.doctor(repo, checkout));
    } catch (error) {
      run = hold(repo, `doctor: could not run: ${firstLine(messageOf(error))}`, BY_HAND);
    }
    gate.running.delete(repo);
    gate.checked.set(repo, { commit, at: now, hold: run });
  }
  return lines;
}

const QUIET: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };

/** The branch a checkout's `origin` starts from: its `HEAD`, else `main`. */
function originHead(exec: ExecText, checkout: string): string {
  try {
    const head = exec('git', ['-C', checkout, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], QUIET).trim().replace(/^origin\//, '');
    return head === '' ? 'main' : head;
  } catch {
    return 'main';
  }
}

const CONFIG_FILE = '.omni-loop/config.yml';

/** Whether a config's text sets design.system: any value there, which the doctor then grades. */
function setsSystem(text: string): boolean {
  const config: unknown = parse(text);
  if (typeof config !== 'object' || config === null || !('design' in config)) return false;
  const design = config.design;
  return typeof design === 'object' && design !== null && 'system' in design && design.system !== null && design.system !== undefined;
}

/**
 * The real reads: `git fetch origin`, then the config at origin's default branch and the commit that last changed it
 * (none when the file is not there); the doctor is `<omni> design doctor --fleet --json` in the checkout, stopped after
 * 5 minutes. With no omni command known, the doctor cannot run, which counts as red.
 */
export function designReads(exec: ExecText, omni: readonly string[] | null): DesignReads {
  return {
    config(_repo, checkout) {
      exec('git', ['-C', checkout, 'fetch', 'origin'], QUIET);
      const ref = `origin/${originHead(exec, checkout)}`;
      const commit = exec('git', ['-C', checkout, 'log', '-1', '--format=%H', ref, '--', CONFIG_FILE], QUIET).trim();
      if (commit === '') return { commit: 'none', system: false };
      return { commit, system: setsSystem(exec('git', ['-C', checkout, 'show', `${ref}:${CONFIG_FILE}`], QUIET)) };
    },
    doctor(_repo, checkout) {
      if (omni === null || omni.length === 0) return Promise.reject(new Error('the omni command is unknown'));
      const [file = '', ...args] = omni;
      return new Promise((resolve) => {
        execFile(file, [...args, 'design', 'doctor', '--fleet', '--json'], { cwd: checkout, encoding: 'utf8', timeout: DOCTOR_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
          if (error === null) {
            resolve({ code: 0, stdout, stderr });
            return;
          }
          const code = typeof error.code === 'number' && !error.killed ? error.code : null;
          resolve({ code: code ?? (error.killed ? null : 1), stdout, stderr: stderr === '' ? error.message : stderr });
        });
      });
    },
  };
}

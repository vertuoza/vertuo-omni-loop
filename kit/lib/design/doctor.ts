// The design doctor (PRD omni-loop-38): whether the design system plugged into a repository works
// here, one line per check (config, package, mcp, check, fleet), each green or red with its fix, the
// fleet line orange when the fleet is off. Pure: it grades what was read (the config, the package,
// the `.mcp.json` entry, the server's probe, the system's own check) and never reads anything
// itself, so `omni design doctor` and the runner grade the same reads the same way.
//
// Not judged is never passed (BL-GATE-1): a read that crashed is red with its error, and a line whose
// read never ran (its design.system did not read, its server was never started) is red, "not
// checked", never green. Every secret is masked before a line leaves this module (L-GDPR-2).
import { isAbsolute, relative } from 'node:path';
import { z } from 'zod';
import { messageOf } from '../narrow.ts';
import { MASK, maskSecrets } from '../openrouter.ts';
import type { ManifestRead } from './manifest.ts';
import type { McpEntryRead, ProbeResult } from './probe.ts';
import { designSystemSchema } from './system.ts';

/** A read that threw: its first line, red wherever it lands. */
export type Crashed = { readonly kind: 'crashed'; readonly error: string };

/** The design section of the config: `design.enabled`, the raw `design.system` block, `design.manifest` and that manifest read. */
export interface ConfigRead {
  readonly enabled: boolean;
  readonly system: unknown;
  readonly manifestPath: string | null;
  readonly manifest: ManifestRead;
}

/** The scoped registry a package's scope is served from, and whether the token it needs is here. */
export interface RegistryRead {
  readonly scope: string;
  readonly url: string;
  /** The variable the `.npmrc` reads its token from; null when no token is needed. */
  readonly tokenVar: string | null;
  readonly tokenPresent: boolean;
}

/** The design system's package: installed or not, the line that installs it, and its registry. */
export interface PackageRead {
  readonly installed: boolean;
  readonly installLine: string;
  readonly registry: RegistryRead | null;
}

/** The system's own `check` command, run: its exit code (null when it never finished) and its output. */
export interface CheckRun {
  readonly code: number | null;
  readonly output: string;
}

/** Everything the doctor grades. A null read was never made (the step before it could not run). */
export interface DoctorReads {
  readonly root: string;
  readonly home: string;
  readonly config: ConfigRead | Crashed;
  readonly package: PackageRead | Crashed | null;
  readonly mcp: McpEntryRead | Crashed | null;
  readonly probe: ProbeResult | Crashed | null;
  readonly check: CheckRun | Crashed | null;
  /** Secrets known to the reader (a registry token), masked wherever they appear. */
  readonly secrets: readonly string[];
}

const DOCTOR_CHECKS = ['config', 'package', 'mcp', 'check', 'fleet'] as const;
export type DoctorCheck = (typeof DOCTOR_CHECKS)[number];
export type DoctorState = 'green' | 'orange' | 'red';

export interface DoctorLine {
  readonly check: DoctorCheck;
  readonly state: DoctorState;
  readonly detail: string;
  /** What to do about it; null on a green line. */
  readonly fix: string | null;
}

export type DoctorResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'graded'; readonly name: string | null; readonly package: string | null; readonly verdict: DoctorState; readonly lines: readonly DoctorLine[] };

type System = z.infer<typeof designSystemSchema>;

/** Runs a read, turning a throw into a crashed read: the doctor grades it red. */
export function attempt<T>(read: () => T): T | Crashed {
  try {
    return read();
  } catch (error) {
    return { kind: 'crashed', error: messageOf(error).split('\n')[0] ?? '' };
  }
}

const isCrashed = (read: unknown): read is Crashed => typeof read === 'object' && read !== null && 'kind' in read && read.kind === 'crashed';

const green = (check: DoctorCheck, detail: string): DoctorLine => ({ check, state: 'green', detail, fix: null });
const red = (check: DoctorCheck, detail: string, fix: string): DoctorLine => ({ check, state: 'red', detail, fix });
const crashed = (check: DoctorCheck, read: Crashed, fix: string): DoctorLine => red(check, `the read crashed: ${read.error}`, fix);
const notChecked = (check: DoctorCheck, why: string, fix: string): DoctorLine => red(check, `not checked: ${why}`, fix);

const CONFIG_FILE = '.omni-loop/config.yml';

/** `design.system.<field>: <message>` for each refusal. */
function systemRefusals(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${['design', 'system', ...issue.path.map(String)].join('.')}: ${issue.message}`);
}

function configLine(config: ConfigRead, system: System | null, refusals: readonly string[]): DoctorLine {
  if (system === null) return red('config', refusals.join('; '), `fix design.system in ${CONFIG_FILE}`);
  if (!config.enabled) return red('config', 'design craft is off', 'design.enabled: true');
  if (config.manifestPath === null) return red('config', 'design.manifest is not set', `design.manifest: ${system.manifest}`);
  const manifest = config.manifest;
  if (manifest.kind === 'none') return red('config', `${config.manifestPath} is not read`, `design.manifest: ${system.manifest}`);
  if (manifest.kind === 'refused') return red('config', `${config.manifestPath} does not read: ${manifest.refusals.join('; ')}`, `run the setup again: ${system.setup}`);
  return green('config', `design on · design.system reads · ${config.manifestPath} reads`);
}

function packageLine(read: PackageRead | Crashed | null, system: System): DoctorLine {
  const install = (line: string) => `install it: ${line}`;
  if (read === null) return notChecked('package', 'the package was not read', `run omni design doctor again`);
  if (isCrashed(read)) return crashed('package', read, `run omni design doctor again`);
  if (!read.installed) return red('package', `${system.package} is not installed`, install(read.installLine));
  const registry = read.registry;
  if (registry?.tokenVar != null && !registry.tokenPresent) {
    const scope = registry.url.includes('npm.pkg.github.com') ? ' with read:packages' : '';
    return red('package', `${registry.scope} is served by ${registry.url}, which needs a token: ${registry.tokenVar} is not set`, `set ${registry.tokenVar} to a token${scope} that reads ${registry.url}`);
  }
  return green('package', `${system.package} is installed${registry ? ` · ${registry.scope} token here` : ''}`);
}

/** True when `path` is `folder` or inside it. */
function within(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest === '' || (!rest.startsWith('..') && !isAbsolute(rest));
}

/** A path in some person's home folder, whoever's machine reads it. */
const HOME_LIKE = /^\/(?:Users|home)\/[^/]+\//;

/** Where a path in `.mcp.json` points when it is a laptop's own: a home folder, or outside the repository. */
function laptopPath(token: string, root: string, home: string): 'a home folder' | 'a place outside the repository' | null {
  if (token === '~' || token.startsWith('~/')) return 'a home folder';
  if (!isAbsolute(token) || within(root, token)) return null;
  return within(home, token) || HOME_LIKE.test(token) ? 'a home folder' : 'a place outside the repository';
}

/** The `.mcp.json` entry graded before any start: its red line (absent, remote, a laptop's path), or the line that starts it. */
function entryRead(entry: McpEntryRead | Crashed | null, reads: DoctorReads, system: System): { readonly line: DoctorLine } | { readonly started: string } {
  const setup = `run the setup again: ${system.setup}`;
  if (entry === null) return { line: notChecked('mcp', '.mcp.json was not read', setup) };
  if (isCrashed(entry)) return { line: crashed('mcp', entry, setup) };
  if (entry.kind === 'no-file') return { line: red('mcp', `.mcp.json does not exist, so ${system.mcp} is not declared`, setup) };
  if (entry.kind === 'missing') return { line: red('mcp', `.mcp.json holds no server ${system.mcp}`, setup) };
  if (entry.kind === 'no-command') return { line: red('mcp', `${system.mcp} in .mcp.json has no command to start: the doctor starts a local server only`, `give ${system.mcp} a command in .mcp.json: ${system.setup}`) };
  const tokens = [entry.command, ...entry.args];
  for (const token of tokens) {
    const where = laptopPath(token, reads.root, reads.home);
    if (where !== null) return { line: red('mcp', `.mcp.json starts ${system.mcp} from ${token}, in ${where}: it runs on this machine only`, `run the setup from the installed package, not a checkout: ${system.setup}`) };
  }
  return { started: tokens.join(' ') };
}

function mcpLine(reads: DoctorReads, system: System): DoctorLine {
  const entry = entryRead(reads.mcp, reads, system);
  return 'line' in entry ? entry.line : probeLine(reads.probe, system, entry.started);
}

/** The server's start, graded: it answered, or why not, with the line that starts it by hand. */
function probeLine(probe: ProbeResult | Crashed | null, system: System, started: string): DoctorLine {
  const byHand = `start it by hand and read its error: ${started}`;
  if (probe === null) return notChecked('mcp', `${system.mcp} was not started`, byHand);
  if (isCrashed(probe)) return crashed('mcp', probe, byHand);
  switch (probe.kind) {
    case 'answered':
      return green('mcp', `${system.mcp} answers initialize and tools/list · ${probe.tools} tools`);
    case 'timeout':
      return red('mcp', `${system.mcp} did not answer tools/list within ${Math.round(probe.ms / 1000)} s, and was stopped`, byHand);
    case 'exited':
      return red('mcp', `${system.mcp} exited${probe.code === null ? '' : ` with ${probe.code}`} before it answered${probe.stderr ? `: ${lastLine(probe.stderr)}` : ''}`, byHand);
    case 'failed':
      return red('mcp', `${system.mcp} did not start or answer: ${probe.error}`, byHand);
  }
}

/** The last line of an output that holds text, for a one-line reason. */
function lastLine(output: string): string {
  return output.split('\n').map((l) => l.trim()).filter((l) => l !== '').at(-1) ?? '';
}

function checkLine(read: CheckRun | Crashed | null, system: System): DoctorLine {
  const fix = `run ${system.check} and fix what it reports`;
  if (read === null) return notChecked('check', `${system.check} did not run`, fix);
  if (isCrashed(read)) return crashed('check', read, fix);
  if (read.code === 0) return green('check', `${system.check} exits 0`);
  if (read.code === null) return red('check', `${system.check} did not finish`, fix);
  const why = firstOf(read.output);
  return red('check', `${system.check} exits ${read.code}${why ? `: ${why}` : ''}`, fix);
}

/** The first line of an output that holds text. */
function firstOf(output: string): string {
  return output.split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '';
}

function fleetLine(system: System): DoctorLine {
  if (system.fleet === 'allow') return green('fleet', `fleet jobs load ${system.mcp}`);
  return { check: 'fleet', state: 'orange', detail: `fleet jobs will not load ${system.mcp}`, fix: 'design.system.fleet: allow' };
}

/** npm's own tokens, which the shared patterns do not know. */
const NPM_TOKEN = /\bnpm_[A-Za-z0-9]{16,}/g;

function masker(secrets: readonly string[]): (text: string) => string {
  const known = [...new Set(secrets)].filter((secret) => secret !== '').sort((a, b) => b.length - a.length);
  return (text) => maskSecrets(known.reduce((out, secret) => out.split(secret).join(MASK), text)).replace(NPM_TOKEN, MASK);
}

function verdictOf(lines: readonly DoctorLine[]): DoctorState {
  if (lines.some((l) => l.state === 'red')) return 'red';
  return lines.some((l) => l.state === 'orange') ? 'orange' : 'green';
}

/** Grades the reads: `none` when the config sets no design.system, else the five lines and their verdict. */
export function gradeDoctor(reads: DoctorReads): DoctorResult {
  const config = reads.config;
  let lines: DoctorLine[];
  let named: System | null = null;
  if (isCrashed(config)) {
    const fix = `read ${CONFIG_FILE} by hand and fix what stops it`;
    lines = [crashed('config', config, fix), ...DOCTOR_CHECKS.slice(1).map((check) => notChecked(check, 'the config was not read', fix))];
  } else {
    if (config.system === undefined || config.system === null) return { kind: 'none' };
    const parsed = designSystemSchema.safeParse(config.system);
    const refusals = parsed.success ? [] : systemRefusals(parsed.error);
    const system = parsed.success ? parsed.data : null;
    named = system;
    const first = configLine(config, system, refusals);
    if (system === null) {
      const fix = `fix design.system in ${CONFIG_FILE}`;
      lines = [first, ...DOCTOR_CHECKS.slice(1).map((check) => notChecked(check, 'design.system does not read', fix))];
    } else {
      lines = [first, packageLine(reads.package, system), mcpLine(reads, system), checkLine(reads.check, system), fleetLine(system)];
    }
  }
  const mask = masker(reads.secrets);
  const masked = lines.map((l) => ({ ...l, detail: mask(l.detail), fix: l.fix === null ? null : mask(l.fix) }));
  return { kind: 'graded', name: named?.name ?? null, package: named?.package ?? null, verdict: verdictOf(masked), lines: masked };
}

const MARK: Record<DoctorState, string> = { green: '🟢', orange: '🟠', red: '🔴' };

/** The doctor as a person reads it: a head line, then one line per check, its fix after an arrow. */
export function formatDoctor(result: DoctorResult): string[] {
  if (result.kind === 'none') return ['design system: none'];
  const head = result.name === null ? 'design system: does not read' : `design system: ${result.name} (${result.package ?? ''})`;
  return [head, ...result.lines.map((l) => `${MARK[l.state]} ${l.check}  ${l.detail}${l.fix === null ? '' : ` → ${l.fix}`}`)];
}

/** 1 when a line is red, else 0: an orange fleet line is a note, never a failure. */
export function doctorExitCode(result: DoctorResult): 0 | 1 {
  return result.kind === 'graded' && result.verdict === 'red' ? 1 : 0;
}

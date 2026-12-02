// `omni design connect <package> [--replace]` and `omni design doctor [--fleet] [--json]` (PRD
// omni-loop-38). The bin layer of the design system connector: it collects the reads the pure doctor
// grades (`kit/lib/design/doctor.ts`: the config, the package and its registry, the `.mcp.json` entry,
// the server's probe, the system's own check) and passes the command's env into the probe, then prints.
//
// - `doctor` prints one line per check, each green, orange or red with its fix; `--json` prints the
//   same as data, for the runner. It exits 1 when a line is red, else 0; with no `design.system` it
//   prints `design system: none` and exits 0. Its result is kept per configuration and day for the
//   session start's `design` line, except under `--fleet`, which is how a runner asks: the runner
//   keeps its own result per repository.
// - `connect` wires a repository: it refuses one with no config (the kit's own "not installed"),
//   prints the install line and the registry lines when the package is not installed (changing
//   nothing), reads the package's declaration, runs its `setup`, writes `design.system` with
//   `fleet: allow` and `design.enabled: true` into the config in place, and ends on the doctor. Run
//   again it changes nothing. Another system already set is a question: a person answers it with
//   `--replace`; unattended, it changes nothing and says the question is a high outbox item to record.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { designConfigKey, writeDoctorCache } from '../lib/design/cache.ts';
import { connectedConfigText, installLineOf, npmrcRegistry, registryAdvice, scopeOf, systemBlock } from '../lib/design/connect.ts';
import type { CheckRun, Crashed, DoctorReads, DoctorResult, PackageRead, RegistryRead } from '../lib/design/doctor.ts';
import { attempt, doctorExitCode, formatDoctor, gradeDoctor } from '../lib/design/doctor.ts';
import { readManifest } from '../lib/design/manifest.ts';
import type { McpEntryRead, ProbeResult } from '../lib/design/probe.ts';
import { probeServer, readMcpEntry } from '../lib/design/probe.ts';
import type { Declaration } from '../lib/design/system.ts';
import { designSystemSchema, readPackageDeclaration } from '../lib/design/system.ts';
import type { Config } from '../lib/types.ts';
import { loadContext } from '../lib/context.ts';
import { CONFIG_FILE } from '../lib/config.ts';
import { mainCheckout } from '../lib/dossier/local.ts';
import { unattendedOf } from '../lib/env/read.ts';
import { messageOf, propertyOf } from '../lib/narrow.ts';
import { parseArgs, println, usageError } from './args.ts';
import type { CommandIo } from './io.ts';

/** How long the system's own `check` and `setup` commands may run. */
const COMMAND_TIMEOUT_MS = 120_000;

type Design = Config['design'];
type System = NonNullable<Design['system']>;

/** What a failed process wrote to `stream`, as text; empty when it kept nothing. */
function streamOf(error: unknown, stream: 'stdout' | 'stderr'): string {
  const kept = propertyOf(error, stream);
  if (typeof kept === 'string') return kept;
  return Buffer.isBuffer(kept) ? kept.toString('utf8') : '';
}

/** The `package.json` of `pkg` in the nearest `node_modules` at or above `root`, or null. */
function installedManifest(root: string, pkg: string): string | null {
  for (let dir = root; ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules', pkg, 'package.json');
    if (existsSync(file)) return file;
    if (dir === parse(dir).root) return null;
  }
}

/** The repository's `.npmrc`, or an empty text. */
function npmrcOf(root: string): string {
  try {
    return readFileSync(join(root, '.npmrc'), 'utf8');
  } catch {
    return '';
  }
}

/** The registry a package's scope is served from, as the doctor grades it, and the secrets its token makes. */
function registryRead(io: CommandIo, pkg: string): { registry: RegistryRead | null; secrets: string[] } {
  const scope = scopeOf(pkg);
  const found = scope === null ? null : npmrcRegistry(npmrcOf(io.ctx.root), scope);
  if (found === null) return { registry: null, secrets: [] };
  const token = found.tokenVar === null ? undefined : io.env[found.tokenVar];
  const secrets = [token, found.literalToken].filter((secret): secret is string => secret !== undefined && secret !== null && secret !== '');
  if (found.tokenVar === null && found.tokenLine === null) return { registry: null, secrets };
  const present = found.tokenVar === null || (token ?? '') !== '';
  return { registry: { scope: found.scope, url: found.url, tokenVar: found.tokenVar, tokenPresent: present }, secrets };
}

/** The package read the doctor grades: installed or not, its install line, and the registry its scope is served from. */
function readPackage(io: CommandIo, system: System): { read: PackageRead; secrets: string[] } {
  const { root } = io.ctx;
  const { registry, secrets } = registryRead(io, system.package);
  const installLine = installLineOf(system.package, (name) => existsSync(join(root, name)));
  return { read: { installed: installedManifest(root, system.package) !== null, installLine, registry }, secrets };
}

/** Runs the system's own `check` in the repository: its exit code (null when it never finished) and its output. */
function runCheck(io: CommandIo, command: string): CheckRun {
  try {
    const out = io.exec('sh', ['-c', command], { cwd: io.ctx.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: COMMAND_TIMEOUT_MS, env: io.env });
    return { code: 0, output: out };
  } catch (error) {
    const status = propertyOf(error, 'status');
    const output = `${streamOf(error, 'stdout')}\n${streamOf(error, 'stderr')}`;
    return { code: typeof status === 'number' ? status : null, output };
  }
}

/** The line the doctor grades `not checked` when a server was never started: the entry was read and is no laptop's path. */
const notStarted = (mcp: string): string => `not checked: ${mcp} was not started`;

/** The probe of the server, started only when the first grade finds nothing wrong before the start (no laptop path, no missing entry). */
async function probeWhenSafe(io: CommandIo, system: System, first: DoctorReads, mcp: McpEntryRead | Crashed): Promise<ProbeResult | Crashed | null> {
  const graded = gradeDoctor(first);
  const mcpLine = graded.kind === 'graded' ? graded.lines.find((line) => line.check === 'mcp') : undefined;
  if (mcp.kind !== 'entry' || mcpLine?.detail !== notStarted(system.mcp)) return null;
  return probeServer(mcp, { cwd: io.ctx.root, env: io.env }).catch((error: unknown) => ({ kind: 'crashed' as const, error: messageOf(error).split('\n')[0] ?? '' }));
}

/** Collects every read the doctor grades, starting the server only when it is safe to. */
async function collectReads(io: CommandIo, design: Design): Promise<DoctorReads> {
  const { root } = io.ctx;
  const system = design.system;
  const noSecrets: string[] = [];
  const base = { root, home: homedir(), secrets: noSecrets };
  const config = attempt(() => ({ enabled: design.enabled, system, manifestPath: design.manifest ?? null, manifest: readManifest(root, design.manifest) }));
  if (system === undefined) return { ...base, config, package: null, mcp: null, probe: null, check: null };
  const pkg = attempt(() => readPackage(io, system));
  const installed = 'read' in pkg && pkg.read.installed;
  const first: DoctorReads = {
    ...base,
    secrets: 'secrets' in pkg ? pkg.secrets : [],
    config,
    package: 'read' in pkg ? pkg.read : pkg,
    mcp: attempt(() => readMcpEntry(root, system.mcp, io.env)),
    probe: null,
    check: installed ? attempt(() => runCheck(io, system.check)) : null,
  };
  return { ...first, probe: first.mcp === null ? null : await probeWhenSafe(io, system, first, first.mcp) };
}

/** The doctor's answer for the repository at `io.ctx`, its reads included. */
async function grade(io: CommandIo): Promise<DoctorResult> {
  return gradeDoctor(await collectReads(io, io.ctx.config.design));
}

/** Keeps the result for the session start, in the main checkout; never fails the command. */
function keep(io: CommandIo, design: Design, result: DoctorResult): void {
  try {
    writeDoctorCache(mainCheckout(io.ctx.root, io.exec) ?? io.ctx.root, designConfigKey(design), Date.now(), result);
  } catch {
    // The cache is a convenience: a folder that cannot be written costs the session start its line.
  }
}

const DOCTOR_USAGE = 'usage: omni design doctor [--fleet] [--json]';
const CONNECT_USAGE = 'usage: omni design connect <package> [--replace]';

/** `omni design doctor [--fleet] [--json]`. */
export async function designDoctor(args: string[], io: CommandIo): Promise<number> {
  const { positional, flags } = parseArgs('design doctor', args, { booleans: ['fleet', 'json'] });
  if (positional.length > 0) throw usageError(DOCTOR_USAGE);
  const result = await grade(io);
  if (flags.fleet === undefined) keep(io, io.ctx.config.design, result);
  const lines = flags.json === true ? [JSON.stringify(result)] : formatDoctor(result);
  for (const line of lines) println(io.stdout, line);
  return doctorExitCode(result);
}

/** The text of `file` under `root`, or null when it does not read. */
function textOf(root: string, file: string): string | null {
  try {
    return readFileSync(join(root, file), 'utf8');
  } catch {
    return null;
  }
}

/** The lines that tell a person how to install a package the repository does not hold. */
function installAdvice(io: CommandIo, pkg: string): string[] {
  const { root } = io.ctx;
  const scope = scopeOf(pkg);
  const registry = scope === null ? null : npmrcRegistry(npmrcOf(root), scope);
  return [`${pkg} is not installed. Install it, then run this again:`, `  ${installLineOf(pkg, (name) => existsSync(join(root, name)))}`, ...registryAdvice(pkg, registry)];
}

/** Runs the package's `setup` in the repository; null when it ended well, else why not. */
function runSetup(io: CommandIo, setup: string): string | null {
  try {
    io.exec('sh', ['-c', setup], { cwd: io.ctx.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: COMMAND_TIMEOUT_MS, env: io.env });
    return null;
  } catch (error) {
    const stderr = streamOf(error, 'stderr').trim();
    return (stderr.split('\n').at(-1) ?? '') || (messageOf(error).split('\n')[0] ?? 'it failed');
  }
}

/** The two lines that ask which design system to keep, or say a runner left the question for a person. */
function otherSystem(io: CommandIo, current: System, pkg: string): string[] {
  const question = `design.system is already ${current.name} (${current.package}): ${pkg} would replace it`;
  if (unattendedOf(io.env)) return [question, 'nothing changed: nobody is here to answer. Record it as a high outbox item (omni item new) for a person to answer'];
  return [question, `nothing changed. Keep ${current.name}, or run omni design connect ${pkg} --replace to use ${pkg}`];
}

/** Lines that end a command before it changes anything. */
type Stop = { readonly stop: readonly string[] };

const isStop = (value: object): value is Stop => 'stop' in value;

/** The package's declaration, or the lines that say why it has none. */
function declarationOf(io: CommandIo, pkg: string): Declaration | Stop {
  const file = installedManifest(io.ctx.root, pkg);
  if (file === null) return { stop: installAdvice(io, pkg) };
  let read: ReturnType<typeof readPackageDeclaration>;
  try {
    read = readPackageDeclaration(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    return { stop: [`${pkg}: package.json does not read: ${messageOf(error).split('\n')[0] ?? ''}`] };
  }
  if (read.kind === 'read') return read.declaration;
  return { stop: [`${pkg} does not declare a design system Omni can read:`, ...read.refusals.map((refusal) => `  ${refusal}`)] };
}

/** Runs the setup when the config or the manifest is not already as it leaves them, then writes the config; the lines that say what it did. */
function wire(io: CommandIo, declaration: Declaration, block: Record<string, string>): Stop | string[] {
  const { root } = io.ctx;
  const text = textOf(root, CONFIG_FILE);
  if (text === null) return { stop: [`${CONFIG_FILE} is missing: run omni init first`] };
  const next = connectedConfigText(text, block);
  // A repository already wired to this package, its manifest in place, runs no setup: a second run changes nothing.
  if (next !== null || readManifest(root, block.manifest).kind !== 'ok') {
    const failed = runSetup(io, declaration.setup);
    if (failed !== null) return { stop: [`${declaration.setup} failed: ${failed}`, 'nothing was written to the config'] };
  }
  if (next === null) return [];
  if (!designSystemSchema.safeParse(block).success) throw new Error('connect built a design.system the schema refuses');
  writeFileSync(join(root, CONFIG_FILE), next);
  return [`${CONFIG_FILE}: design.system is ${block.name} (${block.package}), fleet ${block.fleet}`];
}

/** `omni design connect <package> [--replace]`. */
export async function designConnect(args: string[], io: CommandIo): Promise<number> {
  const { positional, flags } = parseArgs('design connect', args, { booleans: ['replace'] });
  const pkg = positional[0];
  if (pkg === undefined || positional.length !== 1) throw usageError(CONNECT_USAGE);
  const say = (lines: readonly string[]): void => {
    for (const line of lines) println(io.stdout, line);
  };
  const declared = declarationOf(io, pkg);
  if (isStop(declared)) {
    say(declared.stop);
    return 1;
  }
  const current = io.ctx.config.design.system;
  const other = current !== undefined && current.package !== pkg;
  if (other && (unattendedOf(io.env) || flags.replace !== true)) {
    say(otherSystem(io, current, pkg));
    return 1;
  }
  const wired = wire(io, declared, systemBlock(declared, pkg, current !== undefined && !other ? current.fleet : 'allow'));
  if (isStop(wired)) {
    say(wired.stop);
    return 1;
  }
  say(wired);
  // The config may have changed on disk: the doctor reads it again.
  const after: CommandIo = wired.length === 0 ? io : { ...io, ctx: loadContext(io.ctx.root, { exec: io.exec }) };
  const result = await grade(after);
  keep(after, after.ctx.config.design, result);
  say(formatDoctor(result));
  return doctorExitCode(result);
}

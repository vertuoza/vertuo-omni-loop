// `omni outage guard --service omni|github --step "<step>" [--minutes <n>] -- <command> [args…]` (#3641) — runs
// one call a bug-fix job depends on (`gh pr create`, `git push`, `omni runner ci`, `omni proof push`…), prints
// what it printed, and tries it again while its failure reads as an outage (`../../lib/outage/outage.ts`), for
// 5 minutes by default. Exit: the call's own (0 when it passed, its code when it failed on its own), or 75 with
// a last line `outage: <service> · step <step>` when it still fails on an outage: the skill then parks the job.
import { spawnSync } from 'node:child_process';
import { guard, OUTAGE_SERVICES, outageLine, type OutageService, type Tried } from '../../lib/outage/outage.ts';
import { parseArgs, println, usageError } from '../args.ts';
import type { FreeCommand, FreeIo } from '../io.ts';

const USAGE = 'usage: omni outage guard --service omni|github --step "<step>" [--minutes <n>] -- <command> [args…]';

/** Runs the command once: its exit and both its streams, as one text. */
export type Spawn = (command: string, args: readonly string[], cwd: string, env: FreeIo['env']) => Tried;

const spawnOnce: Spawn = (command, args, cwd, env) => {
  const ran = spawnSync(command, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${ran.stdout}${ran.stderr}${ran.error ? `\n${ran.error.message}` : ''}`;
  return { exit: ran.status ?? 1, output };
};

const isService = (value: string | undefined): value is OutageService => OUTAGE_SERVICES.some((service) => service === value);

/** The flags before `--`, and the command after it. */
function argsOf(args: readonly string[]): { service: OutageService; step: string; minutes: number; command: string; rest: string[] } {
  const split = args.indexOf('--');
  if (split < 0) throw usageError(USAGE);
  const { positional, flags } = parseArgs('outage', args.slice(0, split), { values: ['service', 'step', 'minutes'] });
  const [command, ...rest] = args.slice(split + 1);
  const step = flags.step?.trim() ?? '';
  const minutes = Number(flags.minutes ?? '5');
  const service = flags.service;
  if (positional.join(' ') !== 'guard' || !isService(service) || step === '' || !(minutes > 0) || command === undefined) throw usageError(USAGE);
  return { service, step, minutes, command, rest };
}

export const outage = {
  withoutContext: true,
  async run(
    args: string[],
    { cwd, stdout, env, spawn = spawnOnce, sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), now = Date.now }: FreeIo & { spawn?: Spawn; sleep?: (ms: number) => Promise<void>; now?: () => number },
  ): Promise<number> {
    const { service, step, minutes, command, rest } = argsOf(args);
    const ended = await guard(() => spawn(command, rest, cwd, env), { minutes, sleep, now });
    if (ended.output !== '') stdout.write(ended.output.endsWith('\n') ? ended.output : `${ended.output}\n`);
    if (ended.outage) println(stdout, outageLine(service, step));
    return ended.exit;
  },
} satisfies FreeCommand;

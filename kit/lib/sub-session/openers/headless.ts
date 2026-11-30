// The headless opener (PRD omni-loop-36, s5): a `claude -p` started in the target's worktree, as the
// runner's `claude` agent starts one (unattended, one JSON event per line), the first message on its
// standard input and its output appended to a log outside every repository. It runs detached from the
// lead, which never stops it. No one types into it, so it is never taken over.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Opener } from '../opener.ts';
import { claudeOpener } from './claude.ts';
import type { ClaudeOpenerDeps } from './claude.ts';
import { KIT_VARIABLE } from './session.ts';

/** The arguments the runner's `claude` agent runs a job with: unattended, printing one JSON event per line. */
const HEADLESS_ARGS: readonly string[] = ['--dangerously-skip-permissions', '-p', '--output-format', 'stream-json', '--verbose'];

/** What the headless opener is built with, besides a Claude opener's. */
export type HeadlessDeps = ClaudeOpenerDeps & {
  /** The folder its logs are written to: the system's temporary folder unless given. */
  logs?: string | undefined;
};

/** The arguments of the headless session `sessionId`. */
export const headlessArgs = (sessionId: string): string[] => [...HEADLESS_ARGS, '--session-id', sessionId];

/** The headless opener. */
export function headlessOpener(deps: HeadlessDeps): Opener {
  const logs = deps.logs ?? join(tmpdir(), 'omni-sub-sessions');
  return claudeOpener('headless', (start, id, message) => {
    const started = deps.proc.start('claude', headlessArgs(id), { cwd: start.folder, stdin: message, env: { [KIT_VARIABLE]: start.kit }, log: join(logs, `${id}.log`) });
    return Promise.resolve('pid' in started ? null : started.refused);
  }, deps);
}

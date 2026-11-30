// The T3 opener (PRD omni-loop-36, s5): a T3 thread whose project is the target's worktree, through
// the same `t3` command line the runner's T3 adapter drives (`../../runner/agents/t3-run.ts`), so the
// developer sees it and types into it in the T3 app.
//
// - **open:** registers the worktree as a T3 project (`t3 project add <folder>`; one already is fine),
//   then starts the thread on the lead's instance and model without waiting for it
//   (`t3 thread start <folder> - --provider <instance> --model <model> --json`, the first message on
//   its standard input) and keeps the thread T3 names. A Claude instance gets the first message word
//   for word; another gets its skill line as words, as the adapter gives a job's line.
// - **transcript:** `t3 thread show <thread> --json`: the first user message is the lead's, every later
//   one a person's (`person`), the assistant's are the agent's. T3 dates no message: every line carries
//   the thread's last update, so a thread that stays silent keeps the same time.
// - It closes nothing: no thread is stopped and no project removed, since a person may be reading them.
import type { Opener } from '../opener.ts';
import { firstMessage } from '../opener.ts';
import type { TranscriptAuthor, TranscriptLine } from '../opener.ts';
import { field } from '../../ask/schema.ts';
import { lineAsWords } from '../../runner/agents/t3.ts';
import type { T3Cli } from '../../runner/agents/t3-run.ts';
import { firstLine, leadSent, startRefusal } from './session.ts';

/** What the T3 opener is built with. */
export type T3OpenerDeps = {
  cli: T3Cli;
  /** The T3 provider instance the lead's own thread runs on. */
  instance: string;
  /** Its model, as T3 takes one with an instance; `null` lets T3 pick. */
  model: string | null;
  /** Whether that instance runs Claude, which reads the skill line as it is. */
  claude: boolean;
  /** The login a message typed into the thread is from: the developer at this machine. */
  person: string;
  now?: (() => number) | undefined;
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The first message as an instance that is not Claude reads it: its skill line as words. */
const asWords = (message: string): string => message.split('\n').map((line) => (line.startsWith('/') ? lineAsWords(line) : line)).join('\n');

/** The JSON `text` holds, or `null`. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The lines of what `t3 thread show --json` printed. */
export function t3Lines(shown: unknown, person: string, now: () => number): TranscriptLine[] {
  const messages = field(shown, 'messages');
  if (!Array.isArray(messages)) return [];
  const list: unknown[] = messages;
  const stamp = Date.parse(textOf(field(field(shown, 'thread'), 'updatedAt')));
  const at = Number.isNaN(stamp) ? now() : stamp;
  let leadSeen = false;
  return list.flatMap((message): TranscriptLine[] => {
    const text = textOf(field(message, 'text'));
    if (field(message, 'role') !== 'user') return [{ at, from: { agent: true }, text }];
    const from: TranscriptAuthor = leadSeen ? { person } : { lead: true };
    leadSeen = true;
    return [{ at, from, text }];
  });
}

/** The T3 opener. */
export function t3Opener(deps: T3OpenerDeps): Opener {
  const now = deps.now ?? Date.now;
  const lines = async (thread: string, cwd: string): Promise<TranscriptLine[]> => {
    const shown = await deps.cli(['thread', 'show', thread, '--json'], { cwd });
    return shown.code === 0 ? t3Lines(parsed(shown.stdout), deps.person, now) : [];
  };
  return {
    kind: 't3',
    async open(start) {
      const refused = startRefusal(start);
      if (refused !== null) return { refused };
      const cwd = start.folder;
      const added = await deps.cli(['project', 'add', cwd], { cwd });
      if (added.code !== 0 && !/already exists/.test(added.stderr + added.stdout)) return { refused: `${start.repo}: not opened in t3: ${firstLine(added.stderr, added.stdout)}` };
      const message = deps.claude ? firstMessage(start) : asWords(firstMessage(start));
      const model = deps.model === null ? [] : ['--model', deps.model];
      const started = await deps.cli(['thread', 'start', cwd, '-', '--provider', deps.instance, ...model, '--json'], { cwd, stdin: message });
      const thread = started.code === 0 ? textOf(field(parsed(started.stdout), 'threadId')) : '';
      if (thread === '') return { refused: `${start.repo}: not opened in t3: ${firstLine(started.stderr, started.stdout)}` };
      return { id: thread, opener: 't3', folder: cwd };
    },
    transcript: (handle) => lines(handle.id, handle.folder),
    sent: async (handle, message) => leadSent(await lines(handle.id, handle.folder), deps.claude ? message : asWords(message)),
  };
}

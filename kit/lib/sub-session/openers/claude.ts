// The openers whose sub-session is a Claude session started on this machine (PRD omni-loop-36, s5):
// tmux, Warp and headless differ only in how they start it (`launch`); each gives the session its own
// id, refuses a folder outside the target's checkout before it starts anything, reads the session's
// transcript from Claude's own file, and closes nothing.
import { randomUUID } from 'node:crypto';
import type { Opener, OpenerKind, SubSessionHandle, SubSessionStart } from '../opener.ts';
import { firstMessage } from '../opener.ts';
import type { Proc } from './proc.ts';
import { claudeProjects, claudeTranscriptFile, leadSent, readClaudeTranscript, startRefusal } from './session.ts';

/** What a Claude opener is built with; each but `proc` and `person` has this machine's as its default. */
export type ClaudeOpenerDeps = {
  proc: Proc;
  /** The login a message typed into the session is from: the person at this machine. */
  person: string;
  /** Claude's projects folder (`~/.claude/projects`). */
  projects?: string | undefined;
  newId?: (() => string) | undefined;
  now?: (() => number) | undefined;
  read?: ((path: string) => string) | undefined;
};

/** Starts the session `sessionId` of `start` with `message`: `null` once started, else why not, in one line. */
export type ClaudeLaunch = (start: SubSessionStart, sessionId: string, message: string) => Promise<string | null>;

/** A Claude opener of `kind`, starting its sessions with `launch`. */
export function claudeOpener(kind: OpenerKind, launch: ClaudeLaunch, deps: ClaudeOpenerDeps): Opener {
  const projects = deps.projects ?? claudeProjects();
  const newId = deps.newId ?? randomUUID;
  const now = deps.now ?? Date.now;
  const lines = (handle: SubSessionHandle) => readClaudeTranscript(claudeTranscriptFile(projects, handle.folder, handle.id), deps.person, now, deps.read);
  return {
    kind,
    async open(start) {
      const refused = startRefusal(start);
      if (refused !== null) return { refused };
      const id = newId();
      const failed = await launch(start, id, firstMessage(start));
      return failed === null ? { id, opener: kind, folder: start.folder } : { refused: `${start.repo}: not opened in ${kind}: ${failed}` };
    },
    transcript: (handle) => Promise.resolve(lines(handle)),
    sent: (handle, message) => Promise.resolve(leadSent(lines(handle), message)),
  };
}

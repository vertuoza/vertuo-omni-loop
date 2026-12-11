// An outage, told apart from a failure (#3641). A bug-fix job that calls the Omni app or GitHub while
// one of them is down used to end `blocked`, and a person caught its ticket up by hand. The call is now
// run through `omni outage guard`: a failure whose output reads as transient (no answer, a timeout, a
// 5xx, GitHub's « Something went wrong ») is tried again, with growing pauses, for a few minutes; one
// still failing then exits OUTAGE_EXIT naming the service and the step, and the skill parks the job
// (`Waiting for outage:`) for Omni to continue once the service is back. Any other failure is the
// call's own and passes through at once, its exit code unchanged.

/** The exit of a call still failing on an outage once its minutes are spent: EX_TEMPFAIL. */
export const OUTAGE_EXIT = 75;

/** The services a job's calls depend on. */
export const OUTAGE_SERVICES = ['omni', 'github'] as const;
export type OutageService = (typeof OUTAGE_SERVICES)[number];

/** What a transient failure prints, whichever client printed it (`gh`, `git`, `omni`, Node's fetch). */
const TRANSIENT = [
  /\bunreachable\b/i,
  /\btimed? ?out\b/i,
  /\bETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|EPIPE|UND_ERR_\w+\b/,
  /\bsomething went wrong\b/i,
  /\bunexpected end of JSON input\b/i,
  /\b(HTTP|status|answered)[ :]*5\d\d\b/i,
  /\b50[234]\b[^\n]{0,40}\b(Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i,
  /\b(Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i,
  /\bfetch failed\b/i,
  /\bConnection (reset|refused|timed out)\b/i,
  /\bCould not resolve host\b/i,
  /\bthe remote end hung up unexpectedly\b/i,
];

/** Whether a failed call's output reads as an outage of the service it called rather than a failure of its own. */
export function transient(output: string): boolean {
  return TRANSIENT.some((pattern) => pattern.test(output));
}

/** The pauses between tries, in seconds: the last one repeats until the minutes are spent. */
const PAUSES_S = [10, 30, 60, 120] as const;

/** One try of the call: its exit and what it printed, both streams. */
export type Tried = { exit: number; output: string };

/** How a guarded call ended: passed, failed on its own (`exit` its own), or still on an outage (`exit` OUTAGE_EXIT). */
export type Guarded = { exit: number; output: string; tries: number; outage: boolean };

/**
 * Runs `call` until it passes, fails on its own, or has failed transiently for `minutes`: each transient
 * failure waits the next of {@link PAUSES_S} before the next try, never past the minutes. `sleep` and
 * `now` are injected (the clock of a test).
 */
export async function guard(
  call: () => Tried,
  { minutes, sleep, now }: { minutes: number; sleep: (ms: number) => Promise<void>; now: () => number },
): Promise<Guarded> {
  const deadline = now() + minutes * 60_000;
  for (let tries = 1; ; tries += 1) {
    const tried = call();
    if (tried.exit === 0) return { ...tried, tries, outage: false };
    if (!transient(tried.output)) return { ...tried, tries, outage: false };
    const pause = (PAUSES_S[Math.min(tries - 1, PAUSES_S.length - 1)] ?? 120) * 1000;
    if (now() + pause > deadline) return { exit: OUTAGE_EXIT, output: tried.output, tries, outage: true };
    await sleep(pause);
  }
}

/** The line a guarded call ends on when it is still on an outage: what the skill parks on. */
export const outageLine = (service: OutageService, step: string): string => `outage: ${service} · step ${step}`;

/** The pauses before Omni continues an outage park, by its attempt: 15 minutes, 30, then every hour. A continuation that meets the
 * outage again parks once more, its attempt one higher; the skill gives up 24 hours after the chain began. */
const OUTAGE_PAUSES_MS = [15, 30, 60].map((minutes) => minutes * 60 * 1000);

/** The pause before an outage park of attempt `attempt` (1 for the first) is continued. */
export const outagePause = (attempt: number): number => OUTAGE_PAUSES_MS[Math.min(Math.max(attempt, 1), OUTAGE_PAUSES_MS.length) - 1] ?? 60 * 60 * 1000;

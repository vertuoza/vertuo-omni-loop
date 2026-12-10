// Trying a call to the Omni app again (bug #3626). A command a skill runs on a runner (`omni runner ci`, `answers`,
// `ask`; `omni proof push`) gave up on one failed call, so a single slow reply stopped a whole bug fix. A command
// that may send its calls twice is given `appRetries()`: a call that failed for a reason that may pass (no reply,
// a timeout, a 5xx, a 429) is tried again after a short pause. Anything else (a 401 or 403, any other 4xx) is
// never tried again.
//
// The tries are counted for the whole command, not per call: two more at most, 1 s then 2 s after, so a command
// whose calls wait 10 s each ends well inside the 2 minutes a Claude Bash call is given.
import { setTimeout as delay } from 'node:timers/promises';

/** How a command waits out a pause: `setTimeout`, or a test's own, which never sleeps. */
export type Sleep = (ms: number) => Promise<void>;

/** The tries again a command has left: each `nextPause()` spends one and says how long to wait first, `undefined` once none is left. */
export type Retries = { sleep: Sleep; nextPause(): number | undefined };

/** The pauses before each try again, for the whole command: two tries again at most. */
export const APP_PAUSES_MS: readonly number[] = [1000, 2000];

/** The tries again of one command: a fresh budget, spent by every call the command makes. */
export function appRetries(sleep: Sleep = (ms) => delay(ms), pauses: readonly number[] = APP_PAUSES_MS): Retries {
  let spent = 0;
  return {
    sleep,
    nextPause() {
      const pause = pauses[spent];
      if (pause !== undefined) spent += 1;
      return pause;
    },
  };
}

/** What one try came to: its value, or what it threw. */
export type Tried<T> = { value: T } | { error: unknown };

/** Whether an HTTP status may pass on its own: 429 (too many requests), or any 5xx. */
export const passingStatus = (status: number): boolean => status === 429 || status >= 500;

/**
 * `attempt`'s value, tried again while `passing` says its outcome may pass and `retries` has a try left. The
 * last outcome is answered as it is: its value returned, or its error thrown. No `retries`: one try.
 */
export async function retrying<T>(attempt: () => Promise<T>, passing: (tried: Tried<T>) => boolean, retries: Retries | undefined): Promise<T> {
  for (;;) {
    const tried = await Promise.resolve().then(attempt).then((value): Tried<T> => ({ value }), (error: unknown): Tried<T> => ({ error }));
    const pause = retries && passing(tried) ? retries.nextPause() : undefined;
    if (pause === undefined || retries === undefined) {
      if ('error' in tried) throw tried.error;
      return tried.value;
    }
    await retries.sleep(pause);
  }
}

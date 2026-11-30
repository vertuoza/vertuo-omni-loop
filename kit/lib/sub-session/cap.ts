// The agent cap split across a wave's sub-sessions (PRD omni-loop-36): the lead gives each sub-session
// a `--cap`, so that no more than `limits.parallelSteps` slice agents run for one lead, on a laptop or
// a runner box alike. Each opened sub-session gets at least 1; with more repositories than the cap,
// the extra ones wait until a sub-session ends.

/** One opened sub-session's share of the cap. */
export type CapShare = { repo: string; cap: number };

/** The repositories opened now with their caps, in the order given, and those that wait for a free one. */
export type CapSplit = { open: CapShare[]; waiting: string[] };

/**
 * Splits `cap` across `repos` (each `owner/name`, in the wave's order): the first `cap` of them open,
 * the cap shared evenly between them, the remainder going one each to the first; the rest wait.
 * Throws when `cap` is not a positive integer.
 */
export function splitCap(repos: readonly string[], cap: number): CapSplit {
  if (!Number.isInteger(cap) || cap < 1) throw new RangeError(`the cap must be a positive integer, not ${String(cap)}`);
  const opened = repos.slice(0, cap);
  const base = Math.floor(cap / Math.max(opened.length, 1));
  const extra = cap - base * opened.length;
  return {
    open: opened.map((repo, index) => ({ repo, cap: base + (index < extra ? 1 : 0) })),
    waiting: repos.slice(cap),
  };
}

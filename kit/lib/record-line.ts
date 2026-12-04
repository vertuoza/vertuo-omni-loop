/**
 * **A record line as its readers read it** (bug #3524): the lines a job prints for the App to read back from its log
 * (`omni committee:`, `omni pm:`, `omni retro:`, `omni repair:`, `omni plan:`, `omni tech:`). One raw log line, trimmed, its
 * runner time stamp (`hh:mm:ss `) dropped, and, when the whole line is one code span, its one pair of backticks taken off: a run
 * that printed its record as `` `omni plan: {…}` `` still records it. A line that only mentions a record mid-sentence, a span
 * followed by words, or a doubled pair of backticks reads as it is, so it never starts with a record's prefix.
 *
 * Pure: no filesystem, no network, no clock.
 */

const STAMP = /^\d{2}:\d{2}:\d{2} /;
const TICK = '`';

/** The text of one log line a record reader matches its prefix against. */
export function recordText(raw: string): string {
  const line = raw.trim().replace(STAMP, '');
  if (line.length < 3 || !line.startsWith(TICK) || !line.endsWith(TICK)) return line;
  const inner = line.slice(1, -1);
  return inner.startsWith(TICK) || inner.endsWith(TICK) ? line : inner;
}

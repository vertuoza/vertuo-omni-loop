// The design doctor's last result (PRD omni-loop-38): `.omni-loop/local/design-doctor.json` in the
// main checkout, in the folder every checkout ignores (`ensureLocalDir`). It is kept per
// configuration and day: the file holds the key of the `design` section it graded and the day it
// ran, and reads back only when both are today's. A session start reads it, so it never waits
// ten seconds for a server to start; `omni design doctor` is the one command that writes it.
//
// A file that is missing, half-written, of another shape, of another configuration or of another
// day reads as `null`: the session's line then says `not checked yet`, never green (BL-GATE-1).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ensureLocalDir, LOCAL_DIR } from '../ask/local-state.ts';
import { writeJsonAt } from '../statusline/board-cache.ts';
import type { DoctorResult } from './doctor.ts';

export const DESIGN_DOCTOR_FILE = join(LOCAL_DIR, 'design-doctor.json');

const STATES = z.enum(['green', 'orange', 'red']);

const ResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(),
  z
    .object({
      kind: z.literal('graded'),
      name: z.string().nullable(),
      package: z.string().nullable(),
      verdict: STATES,
      lines: z.array(z.object({ check: z.enum(['config', 'package', 'mcp', 'check', 'fleet']), state: STATES, detail: z.string(), fix: z.string().nullable() }).strict()),
    })
    .strict(),
]);

const FileSchema = z.object({ key: z.string(), day: z.string(), result: ResultSchema }).strict();

/** The part of the config the doctor's result depends on. */
export interface DesignConfigKey {
  readonly enabled: boolean;
  readonly manifest?: string | null | undefined;
  readonly system?: unknown;
}

/** A short key for a configuration: the same design section always gives the same one. */
export function designConfigKey({ enabled, manifest, system }: DesignConfigKey): string {
  return createHash('sha256').update(JSON.stringify({ enabled, manifest: manifest ?? null, system: system ?? null })).digest('hex').slice(0, 16);
}

/** `now` (ms) as the day the cache is kept for. */
const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Keeps `result` for the configuration `key` and the day of `now`, in the checkout at `root`. */
export function writeDoctorCache(root: string, key: string, now: number, result: DoctorResult): void {
  ensureLocalDir(root);
  writeJsonAt(join(root, DESIGN_DOCTOR_FILE), { key, day: dayOf(now), result });
}

/** The last result for `key` on the day of `now`, or `null` when there is none it can read. */
export function readDoctorCache(root: string, key: string, now: number): DoctorResult | null {
  try {
    const parsed = FileSchema.safeParse(JSON.parse(readFileSync(join(root, DESIGN_DOCTOR_FILE), 'utf8')));
    return parsed.success && parsed.data.key === key && parsed.data.day === dayOf(now) ? parsed.data.result : null;
  } catch {
    return null;
  }
}

/**
 * The session start's `design` line: none when the repository sets no `design.system`, `not checked
 * yet` without a result for today's configuration, else the doctor's verdict from the cache: green,
 * or the first line that is not, with its fix.
 */
export function designSessionLines(root: string, design: DesignConfigKey, now: number): string[] {
  if (design.system === undefined || design.system === null) return [];
  const cached = readDoctorCache(root, designConfigKey(design), now);
  if (cached === null || cached.kind === 'none') return ['design: not checked yet · omni design doctor'];
  if (cached.verdict === 'green') return [`design: 🟢 ${cached.name ?? 'the design system'} works here`];
  const first = cached.lines.find((line) => line.state === cached.verdict);
  const text = first ? `${first.check}: ${first.detail}${first.fix === null ? '' : ` → ${first.fix}`}` : cached.verdict;
  return [`design: ${cached.verdict === 'red' ? '🔴' : '🟠'} ${text}`];
}

// A sub-session's result file (PRD omni-loop-36): what `/omni:ultra-wave --only <repo> --cap <k>`
// writes before it ends, and the one wave result the lead merges them into. Each slice ends merged,
// left open with its reason (the gate held it, say), or failed with its reason, beside its `out`
// folder of outbox items the lead relays. A sub-session that ends without a file fails: every slice it
// held counts as failed (`failedResult`), as a failed slice does today.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { PrdNumberSchema, ProductPrdIdSchema, SliceIdSchema } from '../ids.ts';
import type { PrdNumber, ProductPrdId, SliceId } from '../ids.ts';
import { messageOf } from '../narrow.ts';

/** The result file's name, in the folder the lead gives each sub-session. */
export const RESULT_FILE = 'result.json';

const RepoSchema = z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'repo must be owner/name');
const reasonText = z.string().trim().min(1);

const SliceResultSchema = z.discriminatedUnion('status', [
  z.object({ slice: SliceIdSchema, status: z.literal('merged'), reason: z.null(), out: z.string().nullable() }).strict(),
  z.object({ slice: SliceIdSchema, status: z.literal('open'), reason: reasonText, out: z.string().nullable() }).strict(),
  z.object({ slice: SliceIdSchema, status: z.literal('failed'), reason: reasonText, out: z.string().nullable() }).strict(),
]);

const SubSessionResultSchema = z
  .object({
    prd: z.union([PrdNumberSchema, ProductPrdIdSchema]),
    wave: z.number().int().positive(),
    repo: RepoSchema,
    slices: z.array(SliceResultSchema),
  })
  .strict();

/** One sub-session's result: its PRD, wave and repository, and each of its slices. */
export type SubSessionResult = z.infer<typeof SubSessionResultSchema>;

/** A slice of the wave result, with the repository it was built in. */
export type WaveSlice = { repo: string; slice: SliceId; reason: string | null; out: string | null };

/** The wave's one result: every repository that wrote one, and every slice by its ending. */
export type WaveResult = {
  prd: PrdNumber | ProductPrdId;
  wave: number;
  repos: string[];
  merged: WaveSlice[];
  open: WaveSlice[];
  failed: WaveSlice[];
};

/** Where the sub-session of `repo` writes its result, under the lead's scratch folder `dir`. */
export function resultPath(dir: string, repo: string): string {
  return join(dir, repo.replace('/', '__'), RESULT_FILE);
}

/** Writes `result` to `file`, checked against the schema first (it throws, writing nothing, when it breaks it). */
export function writeResult(file: string, result: SubSessionResult): void {
  const checked = SubSessionResultSchema.parse(result);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(checked, null, 2)}\n`);
}

/** The result in `file`; `missing` when there is none yet, `invalid` with why when it is not one. */
export function readResult(file: string): { result: SubSessionResult } | { missing: true } | { invalid: string } {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return { missing: true };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { invalid: `not JSON: ${messageOf(error)}` };
  }
  const parsed = SubSessionResultSchema.safeParse(value);
  if (parsed.success) return { result: parsed.data };
  return { invalid: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'result'}: ${issue.message}`).join('; ') };
}

/** The result of a sub-session that wrote none (or crashed, or fell silent): each of its slices failed, for `reason`. */
export function failedResult(
  { prd, wave, repo, slices }: { prd: PrdNumber | ProductPrdId; wave: number; repo: string; slices: readonly SliceId[] },
  reason: string,
): SubSessionResult {
  return { prd, wave, repo, slices: slices.map((slice) => ({ slice, status: 'failed', reason, out: null })) };
}

/**
 * Merges the wave's sub-session results into one, in the order given. Throws when one belongs to
 * another PRD or wave, or when a repository is given twice.
 */
export function mergeResults({ prd, wave }: { prd: PrdNumber | ProductPrdId; wave: number }, results: readonly SubSessionResult[]): WaveResult {
  const merged: WaveResult = { prd, wave, repos: [], merged: [], open: [], failed: [] };
  for (const result of results) {
    if (result.prd !== prd || result.wave !== wave) {
      throw new Error(`${result.repo}: its result is PRD ${String(result.prd)} wave ${String(result.wave)}, not PRD ${String(prd)} wave ${String(wave)}`);
    }
    if (merged.repos.includes(result.repo)) throw new Error(`${result.repo}: its result was given twice`);
    merged.repos.push(result.repo);
    for (const { slice, status, reason, out } of result.slices) merged[status].push({ repo: result.repo, slice, reason, out });
  }
  return merged;
}

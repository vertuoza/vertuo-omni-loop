import { PrdNumberSchema, type PrdNumber } from 'omni-loop/kit/lib/ids.ts';
import type { Job, Runner } from '../../runners/runners.contract';
import { cannotRunReason, cannotRunTitle, DOCTOR_COMMAND } from '../../runners/page/model';
import { jobHref } from '../../runners/send/targets';

// A mission's PRD whose queued job every runner able to take it holds back, its design system unreachable (PRD omni-loop-38, s7;
// the `runners` screen's Cannot run reason): the Operation room says so beside the heroes' now lines, with the same reason and
// title the Runners page gives the job, pure so each line is tested without a page.

/** A queued job of a mission, as the repository read it. */
export interface HeldJob {
  id: string;
  mission: string;
  /** `mission:<id>:prd:<n>:run:<n>`, which names the PRD. */
  key: string | null;
  repo: string;
  toRunner: string | null;
  toFleet: string | null;
  queuedAt: string;
}

/** A runner of the workspace, as far as the reason reads it. */
export type HeldRunner = Pick<Runner, 'id' | 'name' | 'fleet' | 'repos'> & { designHolds: NonNullable<Runner['designHolds']> };

/** One PRD held back: the reason, its title (each failing check and its fix), the linked job and the command that reproduces it. */
export interface HeldLine {
  mission: string;
  prd: PrdNumber;
  reason: string;
  title: string;
  job: { href: string; label: string };
  fix: string;
  chip: string;
}

const KEY = /^mission:[0-9a-f-]{36}:prd:([1-9][0-9]*):run:[1-9][0-9]*/;

/** The PRD a mission job's key names; null for a key of no PRD. */
function prdOfKey(key: string | null): PrdNumber | null {
  const match = key === null ? null : KEY.exec(key);
  const parsed = PrdNumberSchema.safeParse(Number(match?.[1]));
  return parsed.success ? parsed.data : null;
}

/** The held PRDs of these queued jobs, one per PRD of each mission, from its newest queued job. */
export function heldLinesOf(jobs: readonly HeldJob[], runners: readonly HeldRunner[]): HeldLine[] {
  const lines = new Map<string, HeldLine>();
  for (const job of jobs.toSorted((a, b) => b.queuedAt.localeCompare(a.queuedAt))) {
    const prd = prdOfKey(job.key);
    if (prd === null || lines.has(`${job.mission}:${String(prd)}`)) continue;
    const seen: Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'> = { status: 'queued', toRunner: job.toRunner, toFleet: job.toFleet, repo: job.repo };
    const reason = cannotRunReason(seen, runners, []);
    const title = cannotRunTitle(seen, runners);
    if (reason === null || title === null) continue;
    lines.set(`${job.mission}:${String(prd)}`, {
      mission: job.mission, prd, reason, title, job: { href: jobHref(job.id), label: `job ${job.id.slice(0, 8)}` }, fix: DOCTOR_COMMAND, chip: 'Design system unreachable',
    });
  }
  return [...lines.values()];
}

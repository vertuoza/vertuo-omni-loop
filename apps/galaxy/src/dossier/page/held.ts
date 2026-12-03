import type { Job, Runner } from '../../runners/runners.contract';
import { cannotRunReason } from '../../runners/page/model';

// What a PRD's page says of its queued jobs when every runner able to take one holds its repository back, the design system
// unreachable (PRD omni-loop-38, s7): the same reason the Runners page and the mission's room give, pure so it is tested alone.

/** A PRD's job, as far as the reason reads it. */
export type HeldJobSeen = Pick<Job, 'status' | 'toRunner' | 'toFleet' | 'repo'>;

/** A runner of the workspace, as far as the reason reads it. */
export type HeldRunnerSeen = Pick<Runner, 'id' | 'name' | 'fleet' | 'repos'> & { designHolds: NonNullable<Runner['designHolds']> };

/** The first queued job's `Design system unreachable on <runner>` reason, or null when no queued job of the PRD is held back. */
export function designHeldOf(jobs: readonly HeldJobSeen[], runners: readonly HeldRunnerSeen[]): string | null {
  for (const job of jobs) {
    const reason = cannotRunReason(job, runners, []);
    if (reason?.startsWith('Design system unreachable on ') === true) return reason;
  }
  return null;
}

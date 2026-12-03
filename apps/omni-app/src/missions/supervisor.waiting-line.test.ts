import { describe, expect, it } from 'vitest';
import { parseProductPrdId, type ProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import { waitsOnReview } from 'omni-loop/kit/lib/mission/send-back.ts';
import { withProducts } from './supervisor.ts';
import { reviewStateOf, type PlanDecision } from './tech.ts';

// Bug #3517: a mission's waiting line is kept to 300 characters, and a person sends a PM product PRD back to the PM only while the
// line names it waiting on them after its review (kit/lib/mission/send-back.ts › waitsOnReview). Five PM product PRDs whose plan
// approval went to a person used to fill the line with the first two: the three others fell past the cut and could not be sent back.

const NOW = Date.parse('2027-01-22T09:00:00Z');
const PRDS: ProductPrdId[] = ['acme-shop-11', 'acme-shop-12', 'acme-shop-13', 'acme-shop-14', 'acme-shop-15'].map(parseProductPrdId);

/** A plan job of the PM that left no record: escalated, no version named. */
const noRecord = (prd: ProductPrdId, job: string): PlanDecision => ({ kind: 'plan', prd, job, plan: null, outcome: 'escalated', why: ['no record of the plan approval'], settled: [] });

/** What PM product PRD `prd` waits on once its PM's two plan jobs left no record: the PM's plan approval went to a person. */
function escalated(prd: ProductPrdId): string {
  const state = reviewStateOf({ prd, latest: null, approval: 'none', plans: [], techs: [], decisions: [noRecord(prd, `${prd}-1`), noRecord(prd, `${prd}-2`)] });
  if (state.state !== 'waits') throw new Error(`expected ${prd} to wait on a person, got ${state.state}`);
  return state.why;
}

describe('the waiting line names every PM product PRD a person can send back (bug #3517)', () => {
  const waits = PRDS.map(escalated);
  const next = withProducts({ status: 'running', waitingOn: null, nextWakeAt: null }, { pending: true, moving: false, waits }, NOW);

  it('fits the 300 characters the database keeps', () => {
    expect(next.waitingOn?.length).toBeLessThanOrEqual(300);
  });

  it.each(PRDS)('keeps PRD %s waiting on a person after its review, so it can be sent back', (prd) => {
    expect(waitsOnReview(next.waitingOn, prd)).toBe(true);
  });
});

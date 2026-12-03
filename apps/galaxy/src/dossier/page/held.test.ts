import { describe, expect, it } from 'vitest';
import { designHeldOf, type HeldJobSeen, type HeldRunnerSeen } from './held';
import { stageView } from './stage';

// A PRD's page says why a queued job waits when every able runner holds its repository back (PRD omni-loop-38, s7; AC-8).

const HOLD = { repo: 'acme/widgets', check: 'tool server acme-ui did not answer in 10 s', fix: 'run the setup from the installed package' };
const job: HeldJobSeen = { status: 'queued', toRunner: null, toFleet: null, repo: 'acme/widgets' };
const runner = (over: Partial<HeldRunnerSeen> = {}): HeldRunnerSeen => ({ id: 'r1', name: 'atlas-01', fleet: null, repos: ['acme/widgets'], designHolds: [HOLD], ...over });

describe('designHeldOf', () => {
  it('reads the reason of a queued job every able runner holds back', () => {
    expect(designHeldOf([job], [runner()])).toBe('Design system unreachable on atlas-01');
  });

  it('reads nothing for a running job, or when one able runner is free of a hold', () => {
    expect(designHeldOf([{ ...job, status: 'running' }], [runner()])).toBeNull();
    expect(designHeldOf([job], [runner(), runner({ id: 'r2', name: 'atlas-02', designHolds: [] })])).toBeNull();
  });
});

describe('the stage view', () => {
  it('says the reason in its progress, and nothing when none is held', () => {
    expect(stageView({ prd: null, rows: [], held: 'Design system unreachable on atlas-01' }).progress).toBe('Design system unreachable on atlas-01');
    expect(stageView({ prd: null, rows: [] }).progress).toBeNull();
  });
});

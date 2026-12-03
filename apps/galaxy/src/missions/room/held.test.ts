import { parsePrd } from 'omni-loop/kit/lib/ids.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { heldLinesOf, type HeldJob, type HeldRunner } from './held';
import { RoomTab } from './RoomTab';
import { nowLines, type EventRow, type HeroLine, type RoomView } from './room';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

// A mission's PRD whose queued job every able runner holds back (PRD omni-loop-38, s7; AC-8): the room says why, as the Runners page does.

const M1 = '11111111-1111-4111-8111-111111111111';
const JOB = '33333333-3333-4333-8333-333333333333';
const HOLD = { repo: 'acme/widgets', check: 'tool server acme-ui did not answer in 10 s', fix: 'run the setup from the installed package' };
const job = (over: Partial<HeldJob> = {}): HeldJob => ({ id: JOB, mission: M1, key: `mission:${M1}:prd:7:run:1`, repo: 'acme/widgets', toRunner: null, toFleet: null, queuedAt: '2026-12-02T10:00:00Z', ...over });
const runner = (over: Partial<HeldRunner> = {}): HeldRunner => ({ id: 'r1', name: 'atlas-01', fleet: null, repos: ['acme/widgets'], designHolds: [HOLD], ...over });

describe('heldLinesOf', () => {
  it('names the runner, the failing check and its fix, and the job, for a PRD every able runner holds back (AC-8)', () => {
    expect(heldLinesOf([job()], [runner()])).toEqual([{
      mission: M1, prd: 7, reason: 'Design system unreachable on atlas-01', title: `${HOLD.check} · ${HOLD.fix}`,
      job: { href: `/app/runners#job-${JOB}`, label: 'job 33333333' }, fix: 'omni design doctor --fleet', chip: 'Design system unreachable',
    }]);
  });

  it('reads `on <n> runners` when several hold it back', () => {
    expect(heldLinesOf([job()], [runner(), runner({ id: 'r2', name: 'atlas-02' })])[0]?.reason).toBe('Design system unreachable on 2 runners');
  });

  it('says nothing when one able runner holds no design hold, or the key names no PRD', () => {
    expect(heldLinesOf([job()], [runner(), runner({ id: 'r2', name: 'atlas-02', designHolds: [] })])).toEqual([]);
    expect(heldLinesOf([job({ key: null })], [runner()])).toEqual([]);
  });
});

describe('the room', () => {
  const engineer: HeroLine = { id: 'e', name: 'engineer', role: 'engineer', skills: ['yolo', 'wave'] };
  const sent: EventRow = { id: 'x', mission: M1, at: '2026-12-02T09:00:00Z', role: 'engineer', actor: 'agent', kind: 'dispatched', prd: parsePrd(7), job: JOB, link: null, sentence: 'Sent PRD 7.' };

  it('puts the reason on the hero whose PRD is held back, and shows it with its title and the doctor to run', () => {
    const [line] = nowLines([engineer], [sent], [], [], [], heldLinesOf([job()], [runner()]));
    expect(line).toMatchObject({ state: 'waiting', words: 'Design system unreachable on atlas-01' });
    const view = { reviews: [], waiting: [], fleet: 'night', color: null, now: [line], cleanUp: '', bugs: [], stopped: [], ledger: [], missions: [], filter: { role: null, mission: null }, empty: false } as unknown as RoomView;
    const html = renderToStaticMarkup(createElement(RoomTab, { view, keep: {} }));
    expect(html).toContain('Design system unreachable on atlas-01');
    expect(html).toContain('omni design doctor --fleet');
    expect(html).toContain(`title="${HOLD.check} · ${HOLD.fix}"`);
  });
});

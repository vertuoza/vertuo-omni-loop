import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DO_WORK = readFileSync(join(import.meta.dirname, '..', 'plugin', 'skills', 'do-work', 'SKILL.md'), 'utf8');

/** The text of the `## <title>` section, up to the next `## ` heading. */
function section(title: string): string {
  const start = DO_WORK.indexOf(`\n## ${title}\n`);
  expect(start, `no "## ${title}" section`).toBeGreaterThan(-1);
  const end = DO_WORK.indexOf('\n## ', start + 1);
  return DO_WORK.slice(start, end === -1 ? undefined : end);
}

// PRD omni-loop-37, s5: a plan made with sub-sessions names on each slice the ADRs and laws it must
// keep (`- rules: …`, the first bullet under the slice's `### sN` of "done when"). The build reads
// that line before writing code and its sub-PR says how each rule was kept.
describe('do-work: the slice keeps the rules its plan names (PRD omni-loop-37)', () => {
  it('reads the rules line before writing code', () => {
    const read = section('1. Read before you build');
    expect(read).toContain('**The slice\'s rules.**');
    expect(read).toContain('`## Per slice: done when`');
    expect(read).toContain('`- rules: ADR-0012 tenant data in its schema · BR-GANTT-3 default color names`');
    expect(read).toContain('`rules: none in this repository`');
    expect(read).toContain('No rules line');
  });

  it('keeps each rule while building, a test proving it where it can', () => {
    expect(section('2. Build')).toContain('**Keep the slice\'s rules.**');
  });

  it('AC-7: the sub-PR body lists each rule under Rules kept with how it was kept', () => {
    const kept = section('Rules kept');
    expect(kept).toContain('**Rules kept**');
    expect(kept).toContain('- `<id>` <its words>: kept by the test `<its title>`');
    expect(kept).toContain('- `<id>` <its words>: <one line saying how>');
    expect(kept).toContain('- `<id>` <its words>: not kept, item `<item id>`');
    expect(kept).toContain('— Rules kept: none in this repository');
    expect(kept).toContain('no **Rules kept** section');
    const ship = section('5. Ship');
    expect(ship).toContain('the **Rules kept** section (**Rules kept**)');
  });

  it('makes a rule it cannot keep a high outbox item', () => {
    const kept = section('Rules kept');
    expect(kept).toContain('`hardToRevert: true` by rule');
    expect(kept).toContain('`bearsOn` set to its id');
    expect(kept).toContain('the **stop** outcome');
  });
});

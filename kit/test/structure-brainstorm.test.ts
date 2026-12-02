// PRD 3447, s5: `/omni:brainstorm` says how the Structure section is written and when a tech review is worth it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(new URL('../plugin/skills/brainstorm/SKILL.md', import.meta.url), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** The `## <heading>` section starting with `start`, up to the next one. */
function section(start: string) {
  const lines = skill.split('\n');
  const from = lines.findIndex((line: string) => line.startsWith(`## ${start}`));
  const to = lines.findIndex((line: string, index: number) => index > from && line.startsWith('## '));
  return flat(lines.slice(from, to < 0 ? undefined : to).join('\n'));
}

describe('the brainstorm skill and the Structure section (PRD 3447)', () => {
  it('AC-6: step 5 describes the sketch per unit, the badges, the classes table and the sketch line', () => {
    const step = section('5.');
    for (const phrase of ['**Structure** (`structure`', 'first in the block', 'data-unit="<name>"', '`new`', '`changed`', '`removed`', 'read from the file', '`add`', '`del`', '`ctx`', '`class · change · role · what it does`', 'Sketch: each slice settles its exact names.', "the repository's own pages use", 'is `na`']) {
      expect(step, phrase).toContain(phrase);
    }
    expect(step).toContain('`structure`, `db`, `api` and `behaviour` are all `na`');
    expect(step).toContain('`<service>: no technical change`');
  });

  it('AC-7: past four units per repository, a server PRD gets the recommended Tech Approval question, a pull-request PRD the tech-review line', () => {
    const step5 = section('5.');
    for (const phrase of ['per repository, never per page', 'distinct `data-unit` names', '`removed` units left out', 'Past four', 'Four or fewer changes nothing', '`OMNI_UNATTENDED`']) {
      expect(step5, phrase).toContain(phrase);
    }
    expect(section('8.')).toContain('Request a Tech Approval? Recommended: <k> <units> change in this repository.');
    const handoff = section('10.');
    expect(handoff).toContain('`<repository>: <k> <units> change. A tech review is worth it: /omni:tech-review <n>`');
    expect(handoff).toContain('just before **What is next?**');
  });
});

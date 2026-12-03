import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MEGA = readFileSync(join(import.meta.dirname, '..', 'plugin', 'skills', 'mega-brainstorm', 'SKILL.md'), 'utf8');

/** The text of the `## <title>` section, up to the next `## ` heading, whitespace folded. */
function section(title: string): string {
  const start = MEGA.indexOf(`\n## ${title}\n`);
  expect(start, `no "## ${title}" section`).toBeGreaterThan(-1);
  const end = MEGA.indexOf('\n## ', start + 1);
  return MEGA.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ');
}

// PRD 3447, s6: the units are counted per repository, and the hand-off names each repository past four.
describe('mega-brainstorm: the structure units are counted per repository (PRD 3447)', () => {
  it('AC-8: step 6 counts the distinct units on each repository\'s own blocks, never per page', () => {
    const page = section('6. The before/after page');
    expect(page).toContain('**More than four units.**');
    expect(page).toContain("on that repository's blocks of the page");
    expect(page).toContain('never per page');
    expect(page).toContain('`removed` units left out');
  });

  it('AC-8: the hand-off gains, before What is next?, one line per repository past four', () => {
    const handOff = section('10. Hand off');
    expect(handOff).toContain('**More than four units**');
    expect(handOff).toContain('one line per repository past four');
    expect(handOff).toContain('before **What is next?**');
    expect(handOff).toContain('`<repository>: <k> <units> change. A tech review is worth it: /omni:tech-review <id>`');
    expect(handOff).toContain('Four or fewer adds nothing');
  });
});

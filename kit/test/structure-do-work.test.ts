import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DO_WORK = readFileSync(join(import.meta.dirname, '..', 'plugin', 'skills', 'do-work', 'SKILL.md'), 'utf8');

/** The text of the `## <title>` section, up to the next `## ` heading. */
function section(title: string): string {
  const start = DO_WORK.indexOf(`\n## ${title}\n`);
  expect(start, `no "## ${title}" section`).toBeGreaterThan(-1);
  const end = DO_WORK.indexOf('\n## ', start + 1);
  return DO_WORK.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ');
}

// PRD 3447, s3: the slice reads the Technical tab of the PRD's page and records each departure.
describe('do-work: the slice reads the Technical tab (PRD 3447)', () => {
  it('AC-9: step 1 reads the Technical tab: Flow, Deploy order and the whole block of the slice\'s service', () => {
    const read = section('1. Read before you build');
    expect(read).toContain('**The Technical tab.**');
    expect(read).toContain('Flow');
    expect(read).toContain('Deploy order');
    expect(read).toContain('Structure, Database, API / schema, Behaviour');
    expect(read).toContain('contract blocks');
    expect(read).toContain('`node .omni-loop/bin/omni.mjs dossier get <id> before-after`');
    expect(read).toContain('what the slice starts from');
  });

  it('AC-9: a departure records one medium item, with what counts for each of the four sections', () => {
    const decide = section('3. Record the decision, keep building');
    expect(decide).toContain('**A departure from the Technical tab.**');
    expect(decide).toContain('one medium outbox item');
    expect(decide).toContain('what the page shows, what was built and why');
    expect(decide).toContain('**Structure:** a collaborator added or left out');
    expect(decide).toContain('a step moved into or out of the transaction');
    expect(decide).toContain('the order of load, decide and write changed');
    expect(decide).toContain('**Database:** a table or column not shown, not built');
    expect(decide).toContain('another type or nullability');
    expect(decide).toContain('**API / schema:** an element not listed');
    expect(decide).toContain('another signature');
    expect(decide).toContain('**Behaviour:** a changed result the section does not name');
  });

  it('AC-9: a changed name or a private helper records none, nor a section na or gap, an older page, or no page', () => {
    const decide = section('3. Record the decision, keep building');
    expect(decide).toContain('A name that differs, or a private helper, records none');
    expect(decide).toContain('`na` or `gap`');
    expect(decide).toContain('a page of an older shape, or no page, records nothing');
  });
});

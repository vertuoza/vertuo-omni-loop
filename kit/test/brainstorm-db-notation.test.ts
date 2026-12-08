// Bug #3596: the Database section's erDiagram comments are plain words. Mermaid 11.4.1 never finishes a comment
// holding a `~` followed by a long run of text, so a marker built on one hung `omni before-after render`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const skill = readFileSync(new URL('../plugin/skills/brainstorm/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');

describe('the brainstorm skill and the Database section (#3596)', () => {
  const database = skill.slice(skill.indexOf('**Database** (`db`)'), skill.indexOf('**API / schema** (`api`)'));

  it('marks each column in plain words', () => {
    for (const marker of ['`"added"`', '`"dropped"`', '`"altered, was <old>"`']) expect(database, marker).toContain(marker);
  });

  it('prescribes no symbol marker, the `~ altered` one Mermaid never finished among them', () => {
    expect(database).toContain('erDiagram');
    expect(database).not.toMatch(/`[+~-] /);
  });
});

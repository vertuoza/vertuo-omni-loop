// Bug 3541: two PRDs of one repository, built side by side on one runner, each claimed its slice `s1`
// with a body written to the same fixed scratch file. One build's `gh pr create --body-file` read the
// file the other had just written, and the sub-PR of acme-40's s1 opened saying `Part of acme-41`.
// `/omni:pr`'s Claim mode makes the claim's body file its own, writes it with the command that reads
// it, and reads the opened sub-PR's body back. Read from the skill's text.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SKILL = readFileSync(new URL('../plugin/skills/pr/SKILL.md', import.meta.url), 'utf8');

/** The part of `text` from the heading `## <name>` to the next `## `. */
function section(text: string, name: string): string {
  const start = text.indexOf(`\n## ${name}\n`);
  expect(start).toBeGreaterThan(-1);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

describe("/omni:pr's claim never opens a sub-PR with another claim's body (bug 3541)", () => {
  const claim = section(SKILL, 'Claim');

  it('writes the body to a file mktemp makes, never to a fixed name another job can write', () => {
    expect(claim).toMatch(/mktemp/);
    expect(claim).toMatch(/never a fixed name/);
  });

  it('writes the body again in the same command as every gh pr create that reads it, a retry included', () => {
    expect(claim).toMatch(/same command/);
    expect(claim).toMatch(/retry/);
  });

  it('reads the opened sub-PR\'s body back and rewrites it when it does not start with its own link line', () => {
    expect(claim).toMatch(/gh pr view <n> --json body/);
    expect(claim).toMatch(/its own PRD/);
    expect(claim).toMatch(/gh pr edit <n> --body-file/);
  });
});

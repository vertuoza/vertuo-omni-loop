// The contract of `/omni:mission` for a number Omni gives (PRD omni-loop-44, slice s4), read as text, as mission-skill-goal.test.ts
// reads it: the skill opens no GitHub issue, writes mission.md with no `mission:` line, pushes every form with
// `omni mission push --new --from <folder>` and takes the number from the push; a retry pushes the same folder. The
// brief it writes reads through the schema only as a new push.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { parseBrief, parseNewBrief } from '../lib/mission/brief.ts';

const TEXT = readFileSync(fileURLToPath(new URL('../plugin/skills/mission/SKILL.md', import.meta.url)), 'utf8');
const FLAT = TEXT.replace(/\s+/g, ' ');

/** The `## <heading>` section whose heading starts with `start`, flattened, up to the next one. */
function section(start: string): string {
  const from = TEXT.indexOf(`\n## ${start}`);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = TEXT.indexOf('\n## ', from + 1);
  return TEXT.slice(from, to < 0 ? undefined : to).replace(/\s+/g, ' ');
}

const description = (): string => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(TEXT);
  return String((parseYaml(match?.[1] ?? '') as { description?: unknown }).description);
};

/** The front matter the skill's step 3 shows, between its ```markdown fences. */
const template = (): string => {
  const match = /```markdown\r?\n(---[\s\S]*?---)\r?\n```/.exec(TEXT);
  return match?.[1] ?? '';
};

describe('the mission skill, numbered by Omni', () => {
  it('AC-9: never opens a GitHub issue', () => {
    expect(TEXT).not.toContain('gh issue create');
    expect(TEXT).not.toMatch(/Open the issue/i);
    expect(TEXT).not.toMatch(/mission's issue/);
    expect(description()).not.toMatch(/the mission's issue/);
    expect(description()).toContain('It opens no issue');
  });

  it('AC-9: pushes a new mission with --new and takes its number from the push', () => {
    const push = section('3. Push');
    expect(push).toContain('node .omni-loop/bin/omni.mjs mission push --new --from <folder>');
    expect(push).toContain('`mission M<n>`');
    expect(push).toContain('writes `mission: <n>` into `<folder>/mission.md`');
    expect(FLAT).not.toMatch(/mission push <n> --from/);
    expect(description()).toContain('omni mission push --new --from');
  });

  it('AC-9: a retry pushes the same folder, its key making it one mission', () => {
    const push = section('3. Push');
    expect(push).toContain('`omni mission push --new --from <folder>` to run again');
    expect(push).toContain('`.mission-key`');
  });

  it('AC-9: every form goes the same way, with no step of its own', () => {
    expect(TEXT).not.toMatch(/^## 5\./m);
    expect(section('`--omni-bugs`')).toContain('Then run steps 0, 2, 3 and 4 as for any mission');
    expect(section('Goal-only')).toContain('Then write the brief as step 2 says');
    expect(section('Goal-only')).toContain('Push it as step 3 says, as for any mission');
    expect(section('Inputs')).toContain('`<n>` below is the mission\'s number, the one Omni gives');
  });

  it('writes mission.md with no mission line, which the schema reads only as a new push', () => {
    const front = template();
    expect(front).not.toMatch(/^mission:/m);
    const brief = `---\ntitle: Dark mode\nfleet: crew-bots\ngoal: Quotes get a dark mode\nmeasures: []\nscope:\n  prds: [2803]\nmandate:\n  parallel: 2\n  level: alone\n---\n`;
    expect(parseNewBrief(brief).ok).toBe(true);
    expect(parseBrief(brief).ok).toBe(false);
    expect(parseNewBrief(`---\nmission: 3509\n${brief.slice(4)}`).ok).toBe(false);
  });
});

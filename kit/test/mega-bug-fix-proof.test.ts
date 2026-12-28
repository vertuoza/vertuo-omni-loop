// Bug 3661: `/omni:mega-bug-fix` proves each target on its own pull request, as `/omni:bug-fix` would there:
// the repository's own evidence where a `bug-fix.proof` hook applies, the GIF otherwise. The record's pull
// request repeats the proof of the target where the bug shows. It replaces PRD 2578's one proof for them all.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TEXT = readFileSync(new URL('../plugin/skills/mega-bug-fix/SKILL.md', import.meta.url), 'utf8');

/** The section whose `## ` heading starts with `start`, up to the next `## ` heading outside a fence. */
function section(text: string, start: string) {
  const lines = text.split('\n');
  let fenced = false;
  let from = -1;
  for (const [index, line] of lines.entries()) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    else if (!fenced && line.startsWith('## ')) {
      if (from >= 0) return lines.slice(from, index).join('\n');
      if (line.startsWith(`## ${start}`)) from = index;
    }
  }
  return from < 0 ? '' : lines.slice(from).join('\n');
}

const flat = (text: string) => text.replace(/\s+/g, ' ');

/** Each of `mentions` that `text` lacks, or lacks after the one before it. */
const gaps = (text: string, mentions: string[]) => {
  const out: string[] = [];
  const words = flat(text);
  let from = 0;
  mentions.forEach((mention: string, index: number) => {
    const at = words.indexOf(mention, from);
    if (at < 0) out.push(`${mention} after ${mentions[index - 1] ?? 'the start'}`);
    else from = at + mention.length;
  });
  return out;
};

const PROOF = section(TEXT, '7b.');

describe('/omni:mega-bug-fix proves each target on its own pull request (bug 3661)', () => {
  it('puts the proofs after the targets and before the record', () => {
    expect(gaps(TEXT, ['## 7. Each target', "## 7b. Each target's proof", '## 8. The record', '## 9. Ship the record'])).toEqual([]);
  });

  it("runs the ladder once per target, with that target's own hooks, handed every target's pull request", () => {
    expect(flat(section(TEXT, '3. Triage'))).toContain('- **Shows in:** <name>');
    expect(gaps(PROOF, [
      'one proof per target',
      "once every target's PR holds its fix",
      "once per target, in the plan's order",
      "with that target's own hooks",
      'flow show bug-fix.proof',
      "`{targets}` **every** target's repository and pull request",
    ])).toEqual([]);
  });

  it('gives each target the proof its repository asks for: its own evidence, else the GIF, never another target\'s', () => {
    expect(gaps(PROOF, [
      "the repository's own evidence",
      'the GIF of its red and green',
      "never another target's proof",
    ])).toEqual([]);
  });

  it('carries each proof on its target\'s pull request, checked before it is marked ready', () => {
    expect(TEXT).not.toMatch(/target PRs?\s+carr(?:y|ies)\s+none/);
    expect(flat(section(TEXT, '7. Each target'))).toContain('its `## Proof` is written at step 7b');
    expect(gaps(PROOF, [
      'gh pr edit <pr> --repo <slug> --body-file <body>',
      'omni.mjs bug check --body-file <body> --pr <slug>#<pr>',
      'never marked ready before',
    ])).toEqual([]);
  });

  it('repeats on the record the proof of the target where the bug shows', () => {
    expect(flat(section(TEXT, '9. Ship the record'))).toContain('with the `## Proof` of the **Shows in** target');
  });

  it("falls back to each target's CI red, then the ladder's levels, and says the screen was not filmed", () => {
    expect(gaps(PROOF, [
      '**No hook in that target**',
      "each target keeps **today's CI red**",
      'bug ci <n>',
      'level C',
      'level D',
      'GIF not produced - A: <why>; B: <why>; C: <why>',
      'reproduction test only, the screen was not filmed',
    ])).toEqual([]);
  });

  it("checks the record's body with omni bug <n> --body-file before it is marked ready, no longer exempt", () => {
    const ship = flat(section(TEXT, '9. Ship the record'));
    expect(ship).toContain('omni.mjs bug <n> --body-file <file>');
    expect(ship).toContain('no longer exempt');
    expect(ship).not.toContain('is exempt from the proof check');
  });

  it("puts each product bug's proof on its own fix pull request, checked by omni bug check --product", () => {
    const product = flat(section(TEXT, 'From a product'));
    expect(gaps(product, [
      'Each proof (step 7b) goes on its own fix PR',
      'omni.mjs bug check --product <key> <file> --body-file <body>',
      'gh pr edit <pr> --repo <slug> --body-file <body>',
    ])).toEqual([]);
  });

  it('says so in its description', () => {
    expect(/^description: (.*)$/m.exec(TEXT)?.[1] ?? '').toContain('Proves each target on its own pull request');
  });
});

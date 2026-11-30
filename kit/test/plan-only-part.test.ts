// PRD omni-loop-37, slice s4: `/omni:plan --only <owner/repo> --brief <file>` plans one repository from
// its brief inside its checkout, reads its ADRs and each slice's laws (`omni kb laws --paths`), writes
// the rules line, raises a departure or a contract question in its part, writes the part and commits,
// branches, installs and pushes nothing; its first message says so. Each point of the slice's "done
// when" is read here against the skill's SKILL.md text, and the part the skill shows is read back
// through the plan part's own schema (`kit/lib/sub-session/plan-part.ts`), so the two cannot drift.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProductPrdIdSchema } from '../lib/ids.ts';
import { answerPath, briefPath, planMessage } from '../lib/sub-session/plan-lead.ts';
import { NO_RULES, PLAN_PART_FILE, partPath, readPart } from '../lib/sub-session/plan-part.ts';

const TEXT = readFileSync(new URL('../plugin/skills/plan/SKILL.md', import.meta.url), 'utf8');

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

/** Whether `phrases` appear in `text` in that order: the first one missing, or null. */
function inOrder(text: string, phrases: string[]) {
  let at = 0;
  for (const phrase of phrases) {
    const found = text.indexOf(phrase, at);
    if (found < 0) return phrase;
    at = found + phrase.length;
  }
  return null;
}

const RAW = section(TEXT, "One repository's part");
const ONLY = flat(RAW);

/** The section's fenced JSON blocks, as written. */
function jsonBlocks(text: string): string[] {
  return [...text.matchAll(/^[ \t]*```json\n([\s\S]*?)\n[ \t]*```/gm)].map((match) => match[1] ?? '');
}

describe('/omni:plan --only <owner/repo> --brief <file> (PRD omni-loop-37)', () => {
  it('has a section for one repository, named in the description and listed before the steps', () => {
    expect(RAW).not.toBe('');
    const description = /^description: (.*)$/m.exec(TEXT)?.[1] ?? '';
    expect(description).toContain('--only <owner/repo> --brief <file>');
    expect(inOrder(flat(TEXT), ['## Step 0', "## One repository's part", '## 1. Read the PRD'])).toBeNull();
  });

  it('runs inside the lead clone of its repository, checked first, and reads the brief', () => {
    expect(ONLY).toContain('gh repo view --json nameWithOwner --jq .nameWithOwner');
    expect(ONLY).toContain('<worktrees>/targets/<name>@<prd>');
    expect(ONLY).toContain('detached');
    expect(ONLY).toContain('never the plan repository');
    expect(inOrder(ONLY, ['--brief <file>', 'the approved design', 'provides', 'needs'])).toBeNull();
  });

  it('describes the first message the lead sends: what it plans, that it commits nothing, and that the lead waits for its part', () => {
    // The lead's own message (`planMessage`, s3), with its values put back as the skill's placeholders.
    const placeholders = (text: string) =>
      text.replaceAll('shop-12', '<prd>').replaceAll('example/api', '<owner/repo>').replaceAll('cap 2', 'cap <k>').replaceAll('/b/brief.md', '<file>').replaceAll('/b/part.json', '<part>').replaceAll('/b/answer.md', '<answer>');
    const prd = ProductPrdIdSchema.parse('shop-12');
    const first = placeholders(planMessage({ prd, repo: 'example/api', cap: 2, brief: '/b/brief.md', part: '/b/part.json', exchange: null }));
    expect(RAW).toContain(first.split('\n').join('\n  '));
    const reopened = placeholders(planMessage({ prd, repo: 'example/api', cap: 2, brief: '/b/brief.md', part: '/b/part.json', exchange: { round: 1, of: 3, answer: '/b/answer.md' } })).split('\n');
    expect(ONLY).toContain(reopened[2]);
    expect(reopened[0]).toContain('· exchange 1 of 3');
    expect(ONLY).toContain('· exchange <round> of <attempts>');
    expect(ONLY).toContain('commit, branch, install and push nothing; the lead waits for my part at <part>');
  });

  it('reads the ADRs and each slice\'s laws, and writes the rules line', () => {
    expect(inOrder(ONLY, ['paths.adr', 'node .omni-loop/bin/omni.mjs kb laws --paths <files>', 'rules'])).toBeNull();
    expect(ONLY).toContain('- rules: ADR-0012 tenant data in its schema · BR-GANTT-3 default color names');
    expect(ONLY).toContain(`- rules: ${NO_RULES}`);
    expect(ONLY).toContain(`"${NO_RULES}"`);
  });

  it('raises a departure from an ADR or a law, and a contract question, in its part, never silently', () => {
    expect(ONLY).toContain('depart');
    expect(ONLY).toContain('a question in the part');
    expect(ONLY).toContain('"contract": null');
  });

  it('writes its part where the lead reads it, and commits, branches, installs and pushes nothing', () => {
    expect(partPath('<dir>', 'owner/name')).toBe(join('<dir>', 'owner__name', PLAN_PART_FILE));
    // The part goes beside the brief, the lead's answer too, in the folder `omni plan merge --parts` reads.
    const dir = '<briefs>';
    expect(partPath(dir, 'owner/name')).toBe(join(dirname(briefPath(dir, 'owner/name')), PLAN_PART_FILE));
    expect(dirname(answerPath(dir, 'owner/name'))).toBe(dirname(briefPath(dir, 'owner/name')));
    expect(ONLY).toContain(`<briefs>/<owner>__<name>/${PLAN_PART_FILE}`);
    expect(ONLY).toContain('`brief.md` in this repository');
    expect(ONLY).toContain('`answer.md` beside the brief');
    expect(ONLY).toContain('omni session plan <prd> --briefs <dir> --reopen <owner/repo>');
    expect(ONLY).toContain('omni plan merge --parts');
    expect(ONLY).toContain('commits, branches, installs and pushes nothing');
    for (const none of ['no worktree', 'no feature branch', 'no pull request', 'no `omni plan check`', 'no dossier push']) expect(ONLY).toContain(none);
  });

  it('shows a part that the plan part schema reads as a part', () => {
    const blocks = jsonBlocks(RAW);
    expect(blocks).toHaveLength(1);
    const dir = mkdtempSync(join(tmpdir(), 'plan-only-part-'));
    try {
      const file = join(dir, PLAN_PART_FILE);
      writeFileSync(file, blocks[0] ?? '');
      const read = readPart(file);
      expect(read).toHaveProperty('part');
      if (!('part' in read)) return;
      // Every field the schema holds is named in the prose, so the planner knows what to fill.
      const fields = [...Object.keys(read.part), ...Object.keys(read.part.slices[0] ?? {})];
      for (const field of fields) expect(ONLY).toContain(`\`${field}\``);
      expect(read.part.slices.map((slice) => slice.rules)).toContain(NO_RULES);
      expect(read.part.questions.some((question) => question.contract === null)).toBe(true);
      expect(read.part.questions.some((question) => question.contract !== null)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

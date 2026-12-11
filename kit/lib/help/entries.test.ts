// The help table's guard (PRD 315, D4): the help text is written by hand, so this test holds it to
// the CLI's command table and the plugin's skill folders. A command or a skill with no entry of its
// kind fails, and so does an entry naming one that does not exist. Each rule runs on the live table,
// then on a fixture built to break it.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMAND_TABLE } from '../../bin/commands/index.ts';
import { STAGE_ORDER, STAGE_WORDS } from '../status/format.ts';
import { ENTRIES, PRINCIPLES, SKILL_GROUPS, STAGES } from './entries.ts';
import { renderEntry } from './render.ts';
import { isOneOf, propertyOf } from '../narrow.ts';
import { assertDefined } from '../../test/assert.ts';

/** An entry as the guard reads it: the live table's, or a fixture broken on purpose, field by field. */
type Fixture = Record<string, unknown>;

const SKILLS_DIR = fileURLToPath(new URL('../../plugin/skills', import.meta.url));
const skillFolders = () => readdirSync(SKILLS_DIR, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const KINDS = ['command', 'skill'];
const WHO = ['you', 'skills'];
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const oneLine = (value: unknown): value is string => isText(value) && !value.includes('\n');
const GROUP_IDS = SKILL_GROUPS.map((group) => group.id);
const DOCS_FIELDS = ['group', 'when', 'example'];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every way a skill entry fails its docs fields (PRD 580), or a command entry carries one. */
function docsViolations(entry: Fixture, what: string): string[] {
  if (entry.kind === 'command') {
    const carried = DOCS_FIELDS.filter((field) => entry[field] !== undefined);
    return carried.length ? [`${what}: a command has no ${carried.join(', ')}`] : [];
  }
  const out = [];
  if (!isOneOf(GROUP_IDS, entry.group)) out.push(`${what}: group "${String(entry.group)}" is not one of SKILL_GROUPS`);
  if (!oneLine(entry.when) || !entry.when.startsWith('Use it when ')) out.push(`${what}: its when is not one line starting "Use it when"`);
  const type = propertyOf(entry.example, 'type');
  const typed = new RegExp(`^/omni:${escape(String(entry.name))}(\\s|$)`);
  if (!oneLine(type) || !typed.test(type)) out.push(`${what}: its example type is not one line starting /omni:${String(entry.name)}`);
  if (!oneLine(propertyOf(entry.example, 'result'))) out.push(`${what}: its example result is not one line`);
  return out;
}

/** Every way one entry's own fields fail, whatever the table holds. */
function fieldViolations(entry: Fixture, what: string): string[] {
  const out: string[] = [];
  if (!isOneOf(WHO, entry.who)) out.push(`${what}: who is "${String(entry.who)}", not you or skills`);
  if (!Array.isArray(entry.usage) || entry.usage.length === 0 || !entry.usage.every(oneLine)) out.push(`${what}: no usage`);
  if (!oneLine(entry.summary)) out.push(`${what}: its summary is not one line`);
  if (!isText(entry.detail)) out.push(`${what}: no detail`);
  return out;
}

/** Every way an entry fails the row rules: a skill for you needs its label, one run by the skills has no row. */
function rowViolations(entry: Fixture, what: string): string[] {
  const out: string[] = [];
  if (entry.kind === 'skill' && entry.who === 'you' && !oneLine(entry.label)) out.push(`${what}: a skill for you needs its label`);
  if (entry.who === 'skills' && (entry.label !== undefined || entry.also !== undefined)) out.push(`${what}: run by the skills, it has no row`);
  return out;
}

/** Every command or skill with no entry, or with more than one. */
function countViolations(known: Record<string, Set<string>>, seen: Record<string, Map<string, number>>): string[] {
  const out: string[] = [];
  for (const kind of KINDS) {
    const knownOfKind = known[kind];
    const seenOfKind = seen[kind];
    assertDefined(knownOfKind, `the known ${kind}s`);
    assertDefined(seenOfKind, `the ${kind}s seen`);
    for (const name of knownOfKind) {
      const count = seenOfKind.get(name) ?? 0;
      if (count === 0) out.push(`${kind} ${name}: no entry`);
      if (count > 1) out.push(`${kind} ${name}: ${count} entries`);
    }
  }
  return out;
}

/** Every way `entries` fails the command table and the skill folders, as one line each. */
function entryViolations(entries: readonly Fixture[], { commands, skills }: { commands: string[]; skills: string[] }): string[] {
  const out: string[] = [];
  const known: Record<string, Set<string>> = { command: new Set(commands), skill: new Set(skills) };
  const seen: Record<string, Map<string, number>> = { command: new Map(), skill: new Map() };
  for (const entry of entries) {
    const name = String(entry.name);
    const what = `${String(entry.kind)} ${name}`;
    if (!isOneOf(KINDS, entry.kind)) {
      out.push(`${name}: kind "${String(entry.kind)}" is neither command nor skill`);
      continue;
    }
    const seenOfKind = seen[entry.kind];
    const knownOfKind = known[entry.kind];
    assertDefined(seenOfKind, `the ${entry.kind}s seen`);
    assertDefined(knownOfKind, `the known ${entry.kind}s`);
    seenOfKind.set(name, (seenOfKind.get(name) ?? 0) + 1);
    if (!knownOfKind.has(name)) out.push(`${what}: no such ${entry.kind}`);
    out.push(...fieldViolations(entry, what), ...rowViolations(entry, what), ...docsViolations(entry, what));
  }
  return [...out, ...countViolations(known, seen)];
}

const EXAMPLE = { type: '/omni:s', result: 'does s' };
const anyText: unknown = expect.any(String);
const entry = (over: Fixture): Fixture => ({ name: 'x', kind: 'command', who: 'you', usage: ['omni x'], summary: 'does x', detail: 'Does x.', ...over });

describe('the help table in this repository', () => {
  it('has one entry per command and per skill, and none for anything else', () => {
    expect(entryViolations(ENTRIES, { commands: Object.keys(COMMAND_TABLE), skills: skillFolders() })).toEqual([]);
  });

  it('holds the 76 commands and the 46 skills', () => {
    expect(Object.keys(COMMAND_TABLE)).toHaveLength(76);
    expect(skillFolders()).toHaveLength(46);
    expect(ENTRIES.filter((e) => e.kind === 'command')).toHaveLength(76);
    expect(ENTRIES.filter((e) => e.kind === 'skill')).toHaveLength(46);
  });

  it('lists /omni:enforce for you under Every day, after /omni:prove, with when and an example (PRD 1342)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const enforce = skills.find((e) => e.name === 'enforce');
    assertDefined(enforce, 'enforce');
    expect(enforce).toMatchObject({ who: 'you', usage: ['/omni:enforce <n>'], label: '/omni:enforce <n>', group: 'everyday' });
    expect(skills.indexOf(enforce)).toBe(skills.findIndex((e) => e.name === 'prove') + 1);
    expect(enforce.when).toMatch(/^Use it when\b/);
    expect(enforce.example).toEqual({ type: '/omni:enforce 1400', result: anyText });
    for (const words of [/\blaw issue\b/, /pending #<n>/, /\bred\b/, /\bgreen\b/, /\{defaultBranch\}/, /never merges/]) {
      expect(enforce.detail, String(words)).toMatch(words);
    }
  });

  it('lists the add and edit sub-commands of omni constituents (PRD 2268)', () => {
    const command = ENTRIES.find((e) => e.kind === 'command' && e.name === 'constituents');
    assertDefined(command, 'constituents');
    expect(command.usage.join('\n')).toMatch(/omni constituents add --statement .* --never /);
    expect(command.usage.join('\n')).toMatch(/omni constituents edit statement\|never#<n> --text /);
    for (const words of [/\badd and edit\b/, /workspace owner/, /--json/]) expect(command.detail, String(words)).toMatch(words);
  });

  it('names omni roadmap prereqs and omni roadmap tick, with what each does (PRD 1218)', () => {
    const command = ENTRIES.find((e) => e.kind === 'command' && e.name === 'roadmap');
    assertDefined(command, 'roadmap');
    expect(command.usage).toEqual([
      'omni roadmap check [<n>]', 'omni roadmap push <n>', 'omni roadmap answer <n> <question> "<answer>"',
      'omni roadmap prereqs <n> [--fix] [--json]', 'omni roadmap tick <n> <id>',
    ]);
    for (const words of [/\bprereqs runs\b/, /grouped by category/, /waits on you/, /--fix/, /machine/, /\btick posts\b/, /person row/]) {
      expect(command.detail, String(words)).toMatch(words);
    }
  });

  it('lists /omni:roadmap after /omni:mega-brainstorm and /omni:mega-roadmap after it, each with its drive line (PRD 1162)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const cases = [
      { name: 'roadmap', after: 'mega-brainstorm', group: 'start', drive: '/loop /omni:drive --roadmap <n>', other: '/omni:mega-roadmap line' },
      { name: 'mega-roadmap', after: 'roadmap', group: 'multi-repo', drive: '/loop /omni:mega-drive --roadmap <n>', other: '/omni:roadmap line' },
    ];
    for (const { name, after, group, drive, other } of cases) {
      const skill = skills.find((e) => e.name === name);
      assertDefined(skill, name);
      expect(skill).toMatchObject({ who: 'you', usage: [`/omni:${name} <source>`], label: `/omni:${name}`, group });
      expect(skills.indexOf(skill)).toBe(skills.findIndex((e) => e.name === after) + 1);
      expect(skill.when).toMatch(/^Use it when\b/);
      const typed: unknown = expect.stringMatching(new RegExp(`^/omni:${name} `));
      expect(skill.example).toEqual({ type: typed, result: anyText });
      for (const words of [/\bone map\b/, /\bone phase-0 PR\b/, /\bno plan\b/, new RegExp(drive.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')), new RegExp(other)]) {
        expect(skill.detail, `${name}: ${String(words)}`).toMatch(words);
      }
    }
  });

  it('lists /omni:mega-drive for you under Several repositories, after /omni:drive, with --roadmap, when and an example (PRD 1162)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const mega = skills.find((e) => e.name === 'mega-drive');
    assertDefined(mega, 'mega');
    expect(mega).toMatchObject({
      who: 'you', usage: ['/loop /omni:mega-drive [<n>…]', '/loop /omni:mega-drive --roadmap <n>'], label: '/omni:mega-drive', group: 'multi-repo',
    });
    expect(skills.indexOf(mega)).toBe(skills.findIndex((e) => e.name === 'drive') + 1);
    expect(mega.when).toMatch(/^Use it when\b/);
    expect(mega.example).toEqual({ type: '/omni:mega-drive', result: anyText });
    for (const words of [/\bplan repository\b/, /\/omni:drive line/, /\/omni:ultra-wave\b/, /\/omni:mega-pr-care --once\b/, /--roadmap <n>/, /never merges into any default branch/]) {
      expect(mega.detail).toMatch(words);
    }
  });

  it('gives /omni:drive --roadmap and the /omni:mega-drive line, and /omni:mega-pr-care --once (PRD 1162)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const drive = skills.find((e) => e.name === 'drive');
    assertDefined(drive, 'drive');
    expect(drive.usage).toEqual(['/loop /omni:drive [<n>…]', '/loop /omni:drive --roadmap <n>']);
    expect(drive.detail).toMatch(/--roadmap <n>/);
    expect(drive.detail).toMatch(/\/omni:mega-drive line/);
    const care = skills.find((e) => e.name === 'mega-pr-care');
    assertDefined(care, 'care');
    expect(care.detail).toMatch(/--once runs one round and returns, for \/omni:mega-drive/);
  });

  it('lists /omni:mega-bug-fix for you under Several repositories, after /omni:mega-pr-care, with when and an example (PRD 1118)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const mega = skills.find((e) => e.name === 'mega-bug-fix');
    assertDefined(mega, 'mega');
    expect(mega).toMatchObject({ who: 'you', usage: ['/omni:mega-bug-fix <line or n> [--prd <prd>]'], label: '/omni:mega-bug-fix', group: 'multi-repo' });
    expect(skills.indexOf(mega)).toBe(skills.findIndex((e) => e.name === 'mega-pr-care') + 1);
    expect(mega.when).toMatch(/^Use it when\b/);
    expect(mega.example).toEqual({ type: '/omni:mega-bug-fix the total is wrong on the invoice screen', result: anyText });
    expect(mega.detail).toMatch(/\bplan repository\b/);
    expect(mega.detail).toMatch(/\/omni:bug-fix\b/);
    expect(mega.detail).toMatch(/\/omni:mega-brainstorm\b/);
    expect(mega.detail).toMatch(/never merges/);
  });

  it('lists /omni:mega-pr-care for you under Several repositories, after /omni:ultra-yolo, with when and an example (PRD 1118)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const mega = skills.find((e) => e.name === 'mega-pr-care');
    assertDefined(mega, 'mega');
    expect(mega).toMatchObject({ who: 'you', usage: ['/omni:mega-pr-care <n> [--once]'], label: '/omni:mega-pr-care <n>', group: 'multi-repo' });
    expect(skills.indexOf(mega)).toBe(skills.findIndex((e) => e.name === 'ultra-yolo') + 1);
    expect(mega.when).toMatch(/^Use it when\b/);
    expect(mega.example).toEqual({ type: '/omni:mega-pr-care 1200', result: anyText });
    expect(mega.detail).toMatch(/\bplan repository\b/);
    expect(mega.detail).toMatch(/\/omni:pr-care\b/);
    expect(mega.detail).toMatch(/never merges/);
  });

  it('names omni care list beside omni care state (PRD 1118)', () => {
    const care = ENTRIES.find((e) => e.kind === 'command' && e.name === 'care');
    assertDefined(care, 'care');
    expect(care.usage).toContain('omni care list <prd> [--json]');
    expect(care.usage.indexOf('omni care list <prd> [--json]')).toBe(care.usage.findIndex((u) => u.startsWith('omni care state')) + 1);
  });

  it('lists /omni:pr-care for you under Build it, after /omni:pr, with when to use it and an example (PRD 790)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const prCare = skills.find((e) => e.name === 'pr-care');
    assertDefined(prCare, 'prCare');
    expect(prCare).toMatchObject({ who: 'you', usage: ['/omni:pr-care <n> [--once]'], label: '/omni:pr-care <n>', group: 'build' });
    expect(skills.indexOf(prCare)).toBe(skills.findIndex((e) => e.name === 'pr') + 1);
    expect(prCare.when).toMatch(/^Use it when\b/);
    expect(prCare.example).toEqual({ type: '/omni:pr-care 790', result: anyText });
    expect(prCare.detail).toMatch(/\bfeature PR\b/);
    expect(prCare.detail).toMatch(/\breview\b/);
    expect(prCare.detail).toMatch(/never merges/);
  });

  it('lists /omni:review for you under Build it, after /omni:pr-care, and omni help review prints it beside the command (PRD 2871)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const review = skills.find((e) => e.name === 'review');
    assertDefined(review, 'review');
    expect(review).toMatchObject({ who: 'you', usage: ['/omni:review <n>'], label: '/omni:review <n>', group: 'build' });
    expect(skills.indexOf(review)).toBe(skills.findIndex((e) => e.name === 'pr-care') + 1);
    expect(review.when).toMatch(/^Use it when\b/);
    expect(review.example).toEqual({ type: '/omni:review 2871', result: anyText });
    const words = review.detail.replace(/\s+/g, ' ');
    for (const phrase of [/COMMENT/, /five findings/, /verification pass/, /round 2/i, /only on its own pass/, /never approves/, /never merges/, /writes no code/]) {
      expect(words, String(phrase)).toMatch(phrase);
    }
    const config = { paths: { delivery: '.omni-loop/delivery' }, repo: { remote: 'origin', defaultBranch: 'main' } };
    const help = renderEntry('review', config) ?? '';
    expect(help).toContain('omni review post <prd>');
    expect(help).toContain('/omni:review <n>');
    expect(renderEntry('/omni:review', config)).not.toContain('omni review post');
  });

  it('lists /omni:think-big for you, first under Start a change, right before /omni:brainstorm (PRD 686)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const thinkBig = skills.find((e) => e.name === 'think-big');
    assertDefined(thinkBig, 'thinkBig');
    expect(thinkBig).toMatchObject({ who: 'you', usage: ['/omni:think-big <brief or n>'], label: '/omni:think-big', group: 'start' });
    expect(skills.indexOf(thinkBig)).toBe(skills.findIndex((e) => e.name === 'brainstorm') - 1);
    expect(thinkBig.detail).toMatch(/\bvast idea\b/);
    expect(thinkBig.detail).toMatch(/\bconcept PR\b/);
    expect(thinkBig.detail).toMatch(/\/omni:brainstorm --concept <n> <area>/);
    expect(thinkBig.detail).toMatch(/\/omni:visual-fix\b/);
    expect(thinkBig.detail).toMatch(/\bnever merges\b/);
  });

  it("gives /omni:brainstorm's usage --concept <n> <area>, and names /omni:think-big on the idea stage's line (PRD 686)", () => {
    const brainstorm = ENTRIES.find((e) => e.name === 'brainstorm' && e.kind === 'skill');
    assertDefined(brainstorm, 'brainstorm');
    expect(brainstorm.usage).toEqual(['/omni:brainstorm', '/omni:brainstorm --concept <n> <area>']);
    expect(brainstorm.label).toBe('/omni:brainstorm');
    const idea = STAGES.find((stage) => stage.name === 'idea');
    assertDefined(idea, 'idea');
    expect(idea.line).toMatch(/\/omni:brainstorm\b/);
    expect(idea.line).toMatch(/\/omni:think-big\b/);
  });

  it('says /omni:think-big runs /omni:dossier-open, as /omni:brainstorm does (PRD 686)', () => {
    const dossierOpen = ENTRIES.find((e) => e.name === 'dossier-open' && e.kind === 'skill');
    assertDefined(dossierOpen, 'dossierOpen');
    expect(dossierOpen.detail).toMatch(/\/omni:brainstorm\b.*\/omni:think-big\b/);
  });

  it('says /omni:think-big and /omni:brainstorm --concept send the concept to its page under Work › Concepts (PRD 1272)', () => {
    const entry = (name: string, kind: string) => {
      const found = ENTRIES.find((e) => e.name === name && e.kind === kind);
      assertDefined(found, name);
      return found;
    };
    expect(entry('think-big', 'skill').detail).toMatch(/\bConcepts\b/);
    expect(entry('brainstorm', 'skill').detail).toMatch(/--concept\b.*\bpushes the concept again\b/);
    const push = entry('dossier-push', 'skill');
    expect(push.usage).toEqual(['/omni:dossier-push <n> [--kind visual|bug|concept]']);
    // The docs page lists a skill as a runner from the names this text gives: think-big's own entry says it pushes.
    expect(push.detail).toMatch(/--kind concept\b.*\bWork › Concepts\b/);
    const dossier = entry('dossier', 'command');
    expect(dossier.usage).toContain('omni dossier push <n> [--kind visual|bug|concept]');
    expect(dossier.usage).toContain('omni dossier link <n> [--kind visual|bug|concept]');
    expect(dossier.detail).toMatch(/--kind concept\b.*\bconcept\b/);
  });

  it('lists omni concept for skills, after omni bug, with its usage and what it checks (PRD 686)', () => {
    const commands = ENTRIES.filter((e) => e.kind === 'command');
    const concept = commands.find((e) => e.name === 'concept');
    assertDefined(concept, 'concept');
    expect(concept).toMatchObject({ who: 'skills', usage: ['omni concept <n> [--base <ref>]'] });
    expect(commands.indexOf(concept)).toBe(commands.findIndex((e) => e.name === 'bug') + 1);
    expect(concept.detail).toMatch(/\bconcept\.md\b/);
    expect(concept.detail).toMatch(/\bboard-r<k>\.html\b/);
    expect(concept.detail).toMatch(/\bloads nothing from the network\b/);
    expect(concept.detail).toMatch(/\bno file outside\b/);
  });

  it('lists omni bug for skills, with its usage (PRD 556)', () => {
    const bug = ENTRIES.find((e) => e.name === 'bug' && e.kind === 'command');
    assertDefined(bug, 'bug');
    expect(bug).toMatchObject({ who: 'skills', usage: ['omni bug <n> [--base <ref>] [--body-file <file>]', 'omni bug film <n> --before <file> --after <file> [--out <dir>]', 'omni bug open-fixes <n> [<file>...] [--keys <KEY>,...]', 'omni bug ci <n> --pr <pr> --reproduction <sha> --fix <sha>', '  --test <name> --out <dir> [--wait <minutes>]', 'omni bug check --product <key> <file> --body-file <body> --pr <owner/repo>#<n>'] });
    expect(bug.detail).toMatch(/--pr <owner\/repo>#<n>/);
    expect(bug.detail).toMatch(/omni bug open-fixes is step 3's search for an open fix/);
    expect(bug.detail).toMatch(/not judged: <why>/);
    expect(bug.detail).toMatch(/omni bug ci is level B/);
    expect(bug.detail).toMatch(/\/omni:bug-fix\b/);
  });

  it('says what PRD 2100 changed: the body check, the GIF drawn with no ffmpeg, the clip links and the runner\'s plugin', () => {
    const detail = (name: string) => {
      const entry = ENTRIES.find((e) => e.name === name && e.kind === 'command');
      assertDefined(entry, name);
      return entry.detail;
    };
    const bug = detail('bug');
    for (const words of [/--body-file/, /open pull request of the current branch/, /GIF not produced - <reason>/, /not a draft/, /## Fixes\s+section is checked for its proof/, /with no ffmpeg/, /640×360/, /same bytes every run/, /could not write <path>/, /level C reason is not red not proven here/]) {
      expect(bug, String(words)).toMatch(words);
    }
    expect(detail('proof')).toMatch(/one stable link per clip, before first/);
    for (const words of [/keeps the Omni plugin current/, /older than the omni the job's repository\s+pins/, /not installed fails it/, /At start and once an hour/]) {
      expect(detail('runner'), String(words)).toMatch(words);
    }
    const bugFix = ENTRIES.find((e) => e.name === 'bug-fix' && e.kind === 'skill');
    assertDefined(bugFix, 'bugFix');
    expect(bugFix.detail).toMatch(/omni bug <n> --body-file/);
    expect(bugFix.detail).toMatch(/merged PR that\s+fixed the bug/);
  });

  it('lists /omni:bug-fix for you, after /omni:visual-fix, with its usage and when to use it (PRD 556)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const bugFix = skills.find((e) => e.name === 'bug-fix');
    assertDefined(bugFix, 'bugFix');
    expect(bugFix).toMatchObject({ who: 'you', usage: ['/omni:bug-fix <line or n>'], label: '/omni:bug-fix' });
    expect(skills.indexOf(bugFix)).toBe(skills.findIndex((e) => e.name === 'visual-fix') + 1);
    expect(bugFix.detail).toMatch(/\bbug\b/);
    expect(bugFix.detail).toMatch(/\/omni:brainstorm\b/);
    expect(bugFix.detail).toMatch(/never merges/);
  });

  it('lists /omni:visual-fix for you, with its usage and when to use it (PRD 541)', () => {
    const visualFix = ENTRIES.find((e) => e.name === 'visual-fix' && e.kind === 'skill');
    assertDefined(visualFix, 'visualFix');
    expect(visualFix).toMatchObject({ who: 'you', usage: ['/omni:visual-fix <line or n>'], label: '/omni:visual-fix' });
    expect(visualFix.detail).toMatch(/\bsmall visual change\b/);
    expect(visualFix.detail).toMatch(/\/omni:brainstorm\b/);
  });

  it('has /omni:mega-invade for you, with --sync, after /omni:invade (PRD 522)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const mega = skills.find((e) => e.name === 'mega-invade');
    assertDefined(mega, 'mega');
    expect(mega).toMatchObject({ who: 'you', usage: ['/omni:mega-invade [--sync]'], label: '/omni:mega-invade' });
    expect(skills.indexOf(mega)).toBe(skills.findIndex((e) => e.name === 'invade') + 1);
    expect(mega.detail).toMatch(/\bplan repository\b/);
    expect(mega.detail).toMatch(/\bomni targets\b/);
    expect(mega.detail).toMatch(/--sync/);
  });

  it('has /omni:mega-brainstorm for you, after /omni:brainstorm, naming the plan repository and ultra-yolo (PRD 549)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    const mega = skills.find((e) => e.name === 'mega-brainstorm');
    assertDefined(mega, 'mega');
    expect(mega).toMatchObject({ who: 'you', usage: ['/omni:mega-brainstorm'], label: '/omni:mega-brainstorm' });
    expect(skills.indexOf(mega)).toBe(skills.findIndex((e) => e.name === 'brainstorm') + 1);
    expect(mega.detail).toMatch(/\bplan repository\b/);
    expect(mega.detail).toMatch(/\/omni:mega-invade\b/);
    expect(mega.detail).toMatch(/\/omni:ultra-yolo\b/);
    expect(mega.detail).toMatch(/\bnever writes in a target\b/);
  });

  it('has /omni:ultra-yolo, ultra-yolo-fix and ultra-wave for you, each after its twin (PRD 563)', () => {
    const skills = ENTRIES.filter((e) => e.kind === 'skill');
    // The fix's label drops its <n>, as /omni:do-work's does, to fit the overview's label column.
    for (const [name, twin, usage, label] of [
      ['ultra-yolo', 'yolo', '/omni:ultra-yolo <n>', '/omni:ultra-yolo <n>'],
      ['ultra-yolo-fix', 'yolo-fix', '/omni:ultra-yolo-fix <n>', '/omni:ultra-yolo-fix'],
      ['ultra-wave', 'wave', '/omni:ultra-wave <n>', '/omni:ultra-wave <n>'],
    ]) {
      const ultra = skills.find((e) => e.name === name);
      assertDefined(ultra, 'ultra');
      expect(ultra, name).toMatchObject({ who: 'you', label });
      expect(ultra.usage[0], name).toBe(usage);
      expect(skills.indexOf(ultra), name).toBe(skills.findIndex((e) => e.name === twin) + 1);
      expect(ultra.detail, name).toMatch(/\bplan repository\b/);
      expect(ultra.detail, name).toMatch(/\bnever merges into any default branch\b/);
    }
  });

  it('names sub-sessions: the flag, the openers, the take-over rule and omni session opener (PRD omni-loop-36)', () => {
    const named = (name: string) => {
      const found = ENTRIES.find((e) => e.name === name);
      assertDefined(found, name);
      return found;
    };
    const session = named('session');
    expect(session.usage).toEqual(expect.arrayContaining(['omni session flag [--product <key>]', 'omni session wave <prd> --wave <w> [--plan <file>]', 'omni session opener [<t3|warp|tmux|headless> | --clear]']));
    expect(session.detail).toMatch(/sub-sessions: on \(product\)/);
    expect(session.detail).toMatch(/sub-sessions: off · <why>/);
    for (const opener of ['T3 thread', 'Warp tab', 'tmux window', 'headless', 'child job']) expect(session.detail).toContain(opener);
    expect(session.detail).toMatch(/taken over by <login>/);
    expect(session.detail).toMatch(/no time limit/);
    expect(session.detail).toMatch(/kept on this machine, never committed/);
    expect(named('ultra-wave').usage).toContain('/omni:ultra-wave <n> --only <owner/repo> --cap <k>');
    expect(named('ultra-wave').detail).toMatch(/result file/);
    expect(named('ultra-yolo').detail).toMatch(/sub-session/);
    expect(named('ultra-yolo').detail).toMatch(/off, it builds as before/);
    expect(named('runner').usage).toContain("omni runner send '<line>' --parent <job> [--repo <owner/repo>]");
    expect(named('runner').detail).toMatch(/--parent <job>/);
  });

  it('groups the skills by what you want to do, in the spec\'s order, with its titles (PRD 580)', () => {
    expect(SKILL_GROUPS).toEqual([
      { id: 'start', title: 'Start a change' },
      { id: 'build', title: 'Build it' },
      { id: 'setup', title: 'Set up a repository' },
      { id: 'multi-repo', title: 'Several repositories' },
      { id: 'everyday', title: 'Every day' },
      { id: 'run-by-skills', title: 'Run by other skills' },
    ]);
    expect(Object.isFrozen(SKILL_GROUPS)).toBe(true);
    const byGroup = Object.fromEntries(GROUP_IDS.map((id) => [id, ENTRIES.filter((e) => e.kind === 'skill' && e.group === id).map((e) => e.name).sort()]));
    expect(byGroup).toEqual({
      start: ['brainstorm', 'bug-fix', 'mission', 'roadmap', 'think-big', 'visual-fix'],
      build: ['do-work', 'drive', 'plan', 'pr', 'pr-care', 'review', 'wave', 'yolo', 'yolo-fix', 'yolo-runner'],
      setup: ['invade'],
      'multi-repo': ['mega-brainstorm', 'mega-bug-fix', 'mega-drive', 'mega-invade', 'mega-pr-care', 'mega-roadmap', 'ultra-wave', 'ultra-yolo', 'ultra-yolo-fix'],
      everyday: ['ask', 'dashboard', 'enforce', 'help', 'knowledge-add', 'pitch', 'pixel-perfect', 'prove', 'retro-apply', 'rewind', 'rewind-apply', 'status', 'tech-review', 'validate-e2e'],
      'run-by-skills': ['committee', 'dossier-open', 'dossier-push', 'mission-retro', 'qa', 'repair'],
    });
  });

  it('explains /omni:rewind, the runner job the main watch queues, and names the runner skills it lets run (PRD 2410)', () => {
    const rewind = ENTRIES.find((e) => e.name === 'rewind' && e.kind === 'skill');
    assertDefined(rewind, 'rewind');
    expect(rewind).toMatchObject({ who: 'you', usage: ['/omni:rewind <n>'], group: 'everyday' });
    const words = rewind.detail.replace(/\s+/g, ' ');
    for (const phrase of [/omni rewind facts/, /seven checks/, /omni rewind push/, /writes nothing to the repository/, /never merges/]) expect(words, String(phrase)).toMatch(phrase);
    const runner = ENTRIES.find((e) => e.name === 'runner' && e.kind === 'command');
    assertDefined(runner, 'runner');
    expect(runner.detail.replace(/\s+/g, ' ')).toMatch(/prove, retro-apply, rewind, knowledge-add, rewind-apply and mission-retro run\./);
  });

  it('explains /omni:tech-review, which gives no approval and no runner runs (PRD 2608)', () => {
    const review = ENTRIES.find((e) => e.name === 'tech-review' && e.kind === 'skill');
    assertDefined(review, 'tech-review');
    expect(review).toMatchObject({ who: 'you', usage: ['/omni:tech-review <n>'], group: 'everyday' });
    const words = review.detail.replace(/\s+/g, ' ');
    for (const phrase of [/OMNI_UNATTENDED/, /one question at a time/, /### Tech review/, /omni plan check/, /gives no approval/, /never merges/, /A runner never runs it/]) expect(words, String(phrase)).toMatch(phrase);
  });

  it('explains /omni:rewind-apply,the runner job a knowledge finding\'s Approve queues (PRD 2498)', () => {
    const apply = ENTRIES.find((e) => e.name === 'rewind-apply' && e.kind === 'skill');
    assertDefined(apply, 'rewind-apply');
    expect(apply).toMatchObject({ who: 'you', usage: ['/omni:rewind-apply <prd> <finding>'], group: 'everyday' });
    const words = apply.detail.replace(/\s+/g, ' ');
    for (const phrase of [/omni rewind facts/, /\(rewind of PRD <prd>\)/, /Proposed: rewind <date>/, /omni rewind outcome/, /never a locked law/, /never the kit/, /never merges/]) {
      expect(words, String(phrase)).toMatch(phrase);
    }
  });

  it('names the seven stages of the loop in order, in the kit\'s stage words, each with one line, and three principles', () => {
    expect(STAGES.map((stage) => stage.name)).toEqual(['idea', 'PRD', 'inbox', 'building', 'outbox', 'shipped', 'retro']);
    expect(STAGES.map((stage) => stage.name)).toEqual(STAGE_ORDER.map((stage: string) => STAGE_WORDS[stage as keyof typeof STAGE_WORDS]));
    for (const stage of STAGES) expect(oneLine(stage.line), stage.name).toBe(true);
    expect(PRINCIPLES).toHaveLength(3);
  });

  it('shows omni item new --out and omni item relay (PRD 563)', () => {
    const item = ENTRIES.find((e) => e.name === 'item' && e.kind === 'command');
    assertDefined(item, 'item');
    expect(item.usage.join(' ')).toMatch(/--out <dir>/);
    expect(item.usage).toContain('omni item relay <dir> --prd <n>');
    expect(item.detail).toMatch(/\bnever adopts\b/);
    expect(item.detail).toMatch(/\brelay moves\b/);
  });

  it('shows omni item new --excuses, an exact path and never a folder or a pattern (PRD 2898)', () => {
    const item = ENTRIES.find((e) => e.name === 'item' && e.kind === 'command');
    assertDefined(item, 'item');
    expect(item.usage.join(' ')).toMatch(/--excuses <path>/);
    const words = item.detail.replace(/\s+/g, ' ');
    expect(words).toMatch(/--excuses, once per path, names an exact file/);
    expect(words).toMatch(/a folder or a pattern is refused/);
  });

  it('describes the ask verbs any agent runs, and the heartbeat\'s switch (PRD 1831)', () => {
    const find = (name: string) => {
      const entry = ENTRIES.find((e) => e.name === name && e.kind === 'command');
      assertDefined(entry, name);
      return entry;
    };
    const ask = find('ask');
    expect(ask.usage).toEqual([
      'omni ask on|off|status',
      'omni ask question --file <q.json> [--wait <seconds>]',
      'omni ask wait <round> [--wait <seconds>]',
      'omni ask answer <round> --file <a.json>',
      'omni ask hook <pre|post|prompt|end>',
    ]);
    const words = ask.detail.replace(/\s+/g, ' ');
    for (const phrase of [
      /question asks the person on the page/, /\{ round, answers, shots \}/, /exits 3/, /in its own chat/, /exits 4 with round <id>/,
      /110 seconds by default, 10 to 540/, /wait resumes/, /answer sends/, /via the terminal/, /OMNI_ASK=on/, /OMNI_ASK=off/,
    ]) expect(words, String(phrase)).toMatch(phrase);
    const heartbeat = find('heartbeat');
    expect(heartbeat.usage).toEqual(['omni heartbeat [--end]']);
    expect(heartbeat.detail.replace(/\s+/g, ' ')).toMatch(/any omni command run in a session/);
    expect(heartbeat.detail).toMatch(/OMNI_HEARTBEAT=off/);
  });

  it('lists every verb of omni dossier, link included (PRD 413)', () => {
    const dossier = ENTRIES.find((e) => e.name === 'dossier' && e.kind === 'command');
    assertDefined(dossier, 'dossier');
    expect(dossier.usage).toEqual([
      'omni dossier open "<title>"', 'omni dossier push <n> [--kind visual|bug|concept]', 'omni dossier link <n> [--kind visual|bug|concept]', 'omni dossier status',
      'omni dossier push --product <key> --new [--from <dir>] [--title "<title>"]', 'omni dossier push <key>-<n> [--from <dir>]', 'omni dossier get <key>-<n> <kind>', 'omni dossier get <key>-R<n> roadmap',
    ]);
    expect(dossier.detail).toMatch(/\blink prints PRD n's page\b/);
  });

  it('names a product PRD\'s verbs on omni dossier and omni prd (PRD 1548)', () => {
    const find = (name: string) => ENTRIES.find((e) => e.name === name && e.kind === 'command');
    expect(find('dossier')?.detail).toMatch(/get <key>-<n> <kind> writes the latest/);
    expect(find('prd')?.usage).toEqual(['omni prd <n>', 'omni prd <key>-<n> [--show <kind> | --json]']);
    expect(find('prd')?.detail).toMatch(/mobile, 12-mobile and Mobile-12 are refused by name/);
  });

  it('names --kind on dossier push, /omni:dossier-push and both fix skills (PRD 627)', () => {
    const find = (name: string, kind: string) => {
      const entry = ENTRIES.find((e) => e.name === name && e.kind === kind);
      assertDefined(entry, `the ${kind} ${name}`);
      return entry;
    };
    expect(find('dossier', 'command').detail).toMatch(/--kind visual or --kind bug\b.*\bissue n's fix\b/);
    expect(find('dossier-push', 'skill').usage).toEqual(['/omni:dossier-push <n> [--kind visual|bug|concept]']);
    expect(find('dossier-push', 'skill').detail).toMatch(/\/omni:visual-fix\b.*\/omni:bug-fix\b.*--kind/);
    expect(find('visual-fix', 'skill').detail).toMatch(/\/omni:dossier-push <n> --kind visual\b/);
    expect(find('visual-fix', 'skill').detail).toMatch(/\bevery round of variations\b/);
    expect(find('bug-fix', 'skill').detail).toMatch(/\/omni:dossier-push <n> --kind bug\b/);
  });

  it('says omni visual checks the rounds of variations (PRD 627)', () => {
    const visual = ENTRIES.find((e) => e.name === 'visual' && e.kind === 'command');
    assertDefined(visual, 'visual');
    expect(visual.detail).toMatch(/\bvariations-r<k>\.html\b/);
    expect(visual.detail).toMatch(/\bno other file\b/);
  });

  it('is frozen, down to each entry and its usage', () => {
    expect(Object.isFrozen(ENTRIES)).toBe(true);
    for (const e of ENTRIES) {
      expect(Object.isFrozen(e), e.name).toBe(true);
      expect(Object.isFrozen(e.usage), e.name).toBe(true);
    }
  });
});

const skill = (over: Fixture): Fixture => entry({ kind: 'skill', usage: ['/omni:s'], label: '/omni:s', group: 'build', when: 'Use it when s.', example: EXAMPLE, ...over });

describe('the help table guard catches what it is for', () => {
  const live = { commands: ['x', 'y'], skills: ['s'] };
  const good: [Fixture, Fixture, Fixture] = [entry({ name: 'x' }), entry({ name: 'y', who: 'skills' }), skill({ name: 's' })];

  it('passes a table that matches', () => {
    expect(entryViolations(good, live)).toEqual([]);
  });

  it('flags a command and a skill with no entry of their kind', () => {
    const table = [entry({ name: 'x' }), entry({ name: 's', usage: ['omni s'] })];
    expect(entryViolations(table, live)).toEqual(['command s: no such command', 'command y: no entry', 'skill s: no entry']);
  });

  it('flags an entry naming a command or a skill that does not exist, and one named twice', () => {
    const table = [...good, entry({ name: 'teleport' }), skill({ name: 'gone', example: { type: '/omni:gone', result: 'r' } }), entry({ name: 'x' })];
    expect(entryViolations(table, live)).toEqual(['command teleport: no such command', 'skill gone: no such skill', 'command x: 2 entries']);
  });

  it('flags an entry without a usage, a one-line summary or a detail, and one of no kind', () => {
    const table = [
      entry({ name: 'x', usage: [] }),
      entry({ name: 'y', summary: 'two\nlines', detail: ' ', who: 'nobody' }),
      skill({ name: 's', label: undefined }),
      entry({ name: 'z', kind: 'tool' }),
    ];
    expect(entryViolations(table, live)).toEqual([
      'command x: no usage',
      'command y: who is "nobody", not you or skills',
      'command y: its summary is not one line',
      'command y: no detail',
      'skill s: a skill for you needs its label',
      'z: kind "tool" is neither command nor skill',
    ]);
  });

  it('flags an entry run by the skills that carries a row of the overview', () => {
    const table = [good[0], entry({ name: 'y', who: 'skills', label: 'omni y' }), good[2]];
    expect(entryViolations(table, live)).toEqual(['command y: run by the skills, it has no row']);
  });

  it('flags a skill entry missing its group, its when line or its example (PRD 580)', () => {
    for (const [field, message] of [
      ['group', 'skill s: group "undefined" is not one of SKILL_GROUPS'],
      ['when', 'skill s: its when is not one line starting "Use it when"'],
      ['example', 'skill s: its example type is not one line starting /omni:s'],
    ] as [string, string][]) {
      const table = [good[0], good[1], skill({ name: 's', [field]: undefined })];
      expect(entryViolations(table, live), field).toContain(message);
    }
  });

  it('flags a group outside SKILL_GROUPS, a when not starting "Use it when" and a when on two lines', () => {
    expect(entryViolations([good[0], good[1], skill({ name: 's', group: 'misc' })], live)).toEqual(['skill s: group "misc" is not one of SKILL_GROUPS']);
    const message = 'skill s: its when is not one line starting "Use it when"';
    expect(entryViolations([good[0], good[1], skill({ name: 's', when: 'When you need s.' })], live)).toEqual([message]);
    expect(entryViolations([good[0], good[1], skill({ name: 's', when: 'Use it when\nyou need s.' })], live)).toEqual([message]);
  });

  it('flags an example typed as another skill, and a result not on one line', () => {
    const typedAs = (type: string) => entryViolations([good[0], good[1], skill({ name: 's', example: { type, result: 'r' } })], live);
    expect(typedAs('/omni:yolo 7')).toEqual(['skill s: its example type is not one line starting /omni:s']);
    expect(typedAs('/omni:s-fix 7')).toEqual(['skill s: its example type is not one line starting /omni:s']);
    expect(typedAs('/omni:s 7')).toEqual([]);
    expect(entryViolations([good[0], good[1], skill({ name: 's', example: { type: '/omni:s', result: 'two\nlines' } })], live)).toEqual([
      'skill s: its example result is not one line',
    ]);
  });

  it('flags a command entry carrying a group, a when line or an example', () => {
    const table = [entry({ name: 'x', group: 'build', when: 'Use it when x.', example: EXAMPLE }), good[1], good[2]];
    expect(entryViolations(table, live)).toEqual(['command x: a command has no group, when, example']);
  });
});

describe('the e2e entry', () => {
  it('names heals, hold, confirm and reject', () => {
    const entry = ENTRIES.find((e) => e.kind === 'command' && e.name === 'e2e');
    for (const sub of ['heals', 'hold', 'confirm', 'reject']) expect(entry?.usage.join('\n')).toContain(`omni e2e ${sub} <prd>`);
  });
});

describe('the ready help (PRD 2898)', () => {
  it('lists omni ready with its five checks and its exit code', () => {
    const entry = ENTRIES.find((e) => e.kind === 'command' && e.name === 'ready');
    expect(entry?.usage).toEqual(['omni ready <prd> [--json]']);
    expect(entry?.detail).toContain('Exit 0 only on 5 of 5');
  });
});

describe('the e2e status help (PRD 1737)', () => {
  it('says status adds level and flow and refuses a critical test with no known flow', () => {
    const entry = ENTRIES.find((e) => e.kind === 'command' && e.name === 'e2e');
    const detail = entry && 'detail' in entry ? entry.detail : '';
    for (const word of ['level', 'flow', 'critical', 'critical-flows.md']) expect(detail).toContain(word);
  });
});

describe('the e2e field', () => {
  const detail = (kind: string, name: string) => {
    const entry = ENTRIES.find((e) => e.kind === kind && e.name === name);
    return entry && 'detail' in entry ? entry.detail : '';
  };
  it('is named by the check and yolo entries and the validate-e2e entry', () => {
    expect(detail('command', 'check')).toContain('e2e: validate');
    expect(detail('skill', 'yolo')).toContain('e2e: validate');
    expect(detail('skill', 'yolo')).not.toContain('/omni:validate-e2e');
    expect(detail('skill', 'validate-e2e')).toContain('e2e: validate');
  });
});

describe('omni help kb lists the knowledge writes (PRD 2268, s2)', () => {
  it('names legal and glossary add and edit, and the exit codes', () => {
    const entry = ENTRIES.find((e) => e.kind === 'command' && e.name === 'kb');
    assertDefined(entry, 'kb');
    for (const sub of ['legal add', 'legal edit', 'glossary add', 'glossary edit']) expect(entry.usage.join('\n')).toContain(`omni kb ${sub}`);
    expect(entry.detail).toContain('proposed');
    expect(entry.detail).toContain('exits 1');
  });
});

describe('omni help runner (PRD 1904)', () => {
  it('describes the stream-json run and the live log it sends', () => {
    const runner = ENTRIES.find((entry) => entry.kind === 'command' && entry.name === 'runner');
    assertDefined(runner, 'runner');
    for (const words of ['stream-json', '~/logs/job-<id>.log', '~/logs/job-<id>.jsonl', '2,000 lines and 256 KB', 'Terminal panel']) {
      expect(runner.detail).toContain(words);
    }
  });
});

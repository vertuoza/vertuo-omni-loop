// The ultra skills on a runner's own check (PRD 2873 s1): `/omni:ultra-yolo`, `/omni:ultra-wave` and `/omni:ultra-yolo-fix` pass it
// and name their PRD, so `omni runner follow` follows their job. Kept apart from ./line.test.ts, which proves N-PRODUCT-19.
import { describe, expect, it } from 'vitest';
import { checkRunnerLine, PM_SKILLS, prdOfRunnerLine, RUNNABLE_SKILLS } from './line.ts';

const ULTRA = ['ultra-yolo', 'ultra-wave', 'ultra-yolo-fix'] as const;

describe('the ultra skills on a runner', () => {
  it.each(ULTRA)('/omni:%s is a skill a runner runs, and never a repository\'s own', (skill) => {
    expect(RUNNABLE_SKILLS).toContain(skill);
    expect(checkRunnerLine(`/omni:${skill} 12`)).toEqual({ ok: true, kind: 'omni', skill, args: '12' });
    expect(checkRunnerLine(`/${skill} 12`, [skill])).toEqual({ ok: false, reason: `/${skill} is the loop's own skill: send /omni:${skill}` });
  });

  it('names the PRD an ultra line names first, and none for a product PRD\'s id', () => {
    expect(prdOfRunnerLine('/omni:ultra-yolo 12')).toBe(12);
    expect(prdOfRunnerLine('/omni:ultra-wave 12 3')).toBe(12);
    expect(prdOfRunnerLine('/omni:ultra-yolo-fix 12')).toBe(12);
    expect(prdOfRunnerLine('/omni:ultra-yolo mobile-12')).toBeNull();
  });
});

// A sub-session's line (PRD omni-loop-36 s3): `--only <owner/repo>` and `--cap <k>` run one repository's part of a wave, on
// `/omni:ultra-wave` only.
describe('--only and --cap on a runner', () => {
  const SUB = '/omni:ultra-wave omni-loop-36 --only vertuoza/vertuo-omni-loop --cap 2';

  it('accepts them on /omni:ultra-wave, together or alone, beside --base-of', () => {
    expect(checkRunnerLine(SUB)).toEqual({ ok: true, kind: 'omni', skill: 'ultra-wave', args: 'omni-loop-36 --only vertuoza/vertuo-omni-loop --cap 2' });
    expect(checkRunnerLine('/omni:ultra-wave 12 --cap 4 --only demo-org/api.v2').ok).toBe(true);
    expect(checkRunnerLine('/omni:ultra-wave 12 --only demo-org/api').ok).toBe(true);
    expect(checkRunnerLine('/omni:ultra-wave shop-30 --only demo-org/shop --cap 1 --base-of demo-org/shop=mission/7-checkout').ok).toBe(true);
  });

  it.each(['ultra-yolo', 'ultra-yolo-fix', 'wave', 'yolo', 'do-work'])('refuses either on /omni:%s', (skill) => {
    for (const args of ['12 --only demo-org/api', '12 --cap 2']) {
      expect(checkRunnerLine(`/omni:${skill} ${args}`)).toEqual({ ok: false, reason: '--only and --cap run on /omni:ultra-wave only' });
    }
  });

  it.each([
    ['a repository with no owner', '12 --only api --cap 2'],
    ['a repository with a second slash', '12 --only demo-org/api/x'],
    ['--only with no value', '12 --cap 2 --only'],
    ['--only given twice', '12 --only demo-org/api --only demo-org/web'],
  ])('refuses a malformed --only: %s', (_, args) => {
    expect(checkRunnerLine(`/omni:ultra-wave ${args}`)).toEqual({ ok: false, reason: '--only takes one repository, as <owner>/<name>' });
  });

  it.each([['zero', '0'], ['a negative', '-1'], ['a fraction', '1.5'], ['a word', 'two'], ['a leading zero', '02'], ['nothing', '']])('refuses a cap that is not a positive integer: %s', (_, cap) => {
    expect(checkRunnerLine(`/omni:ultra-wave 12 --only demo-org/api --cap ${cap}`.trimEnd())).toEqual({ ok: false, reason: '--cap takes one positive whole number' });
  });

  it('refuses --cap given twice', () => {
    expect(checkRunnerLine('/omni:ultra-wave 12 --cap 1 --cap 2')).toEqual({ ok: false, reason: '--cap takes one positive whole number' });
  });

  it('leaves a mission PM skill\'s own --cap as it was, and still refuses --only there', () => {
    for (const skill of PM_SKILLS) {
      expect(checkRunnerLine(`/omni:${skill} --mission 12 --cap 2 --product omni-loop`).ok).toBe(true);
      expect(checkRunnerLine(`/omni:${skill} --mission 12 --only demo-org/api`)).toEqual({ ok: false, reason: '--only and --cap run on /omni:ultra-wave only' });
    }
  });

  it('leaves a line that names neither as it was, and a word that only starts like one', () => {
    expect(checkRunnerLine('/omni:wave 12 3').ok).toBe(true);
    expect(checkRunnerLine('/omni:yolo 12 --capture').ok).toBe(true);
  });
});

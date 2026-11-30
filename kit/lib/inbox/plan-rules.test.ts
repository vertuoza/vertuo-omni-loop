import { describe, expect, it } from 'vitest';
import type { Slice } from '../types.ts';
import { plannedWithSubSessions, ruleIds, rulesLines, rulesViolations } from './plan-rules.ts';

const slice = (id: string, repo: string | null = null) => ({ id, repo }) as Slice;

describe('plan-rules (PRD omni-loop-37)', () => {
  it('reads the planned line, bare, in a list or in backticks, and nothing else', () => {
    expect(plannedWithSubSessions('# Plan\n\nplanned: sub-sessions\n')).toBe(true);
    expect(plannedWithSubSessions('- `planned: sub-sessions`')).toBe(true);
    expect(plannedWithSubSessions('the plan was not planned: sub-sessions by hand')).toBe(false);
    expect(plannedWithSubSessions('# Plan\n')).toBe(false);
  });

  it("reads each slice's first rules line inside its own section only", () => {
    const markdown = ['- rules: ADR-0001 outside', '### s1 — the first', '- rules: ADR-0002', '- rules: ADR-0003', '### s2', '- done', '## Other', '- rules: ADR-0004'].join('\n');
    expect([...rulesLines(markdown)]).toEqual([['s1', 'ADR-0002']]);
  });

  it('reads every kind of id once, in order', () => {
    expect(ruleIds('ADR-0012 a · BR-GANTT-3 b · N-PRODUCT-15 · BL-QUOTES-1 · X-A-B-2 · N3 · ADR-0012 again · ADR-12')).toEqual([
      'ADR-0012',
      'BR-GANTT-3',
      'N-PRODUCT-15',
      'BL-QUOTES-1',
      'X-A-B-2',
      'N3',
    ]);
  });

  const planned = (lines: string[]) => ['planned: sub-sessions', '', ...lines].join('\n');

  it('with no rule book, asks for a line on every slice and judges its form, never its ids', () => {
    const markdown = planned(['### s1', '- rules: ADR-9999', '### s2', '- rules: none in this repository', '### s3', '- rules: some prose', '### s4']);
    expect(rulesViolations(markdown, [slice('s1'), slice('s2'), slice('s3'), slice('s4')])).toEqual([
      'rules: s3 names no ADR or law id — name the ones it keeps, or write "none in this repository".',
      'rules: s4 has no "- rules:" line — a plan made with sub-sessions names the ADRs and laws each slice keeps where its repository holds some.',
    ]);
  });

  it('refuses "none in this repository" where the repository holds rules, naming it, and grades each repository against its own book', () => {
    const books = new Map([
      ['api', { holds: true, ids: new Set(['ADR-0001']) }],
      ['web', { holds: false, ids: new Set<string>() }],
    ]);
    const markdown = planned(['### s1', '- rules: none in this repository', '### s2', '- rules: none in this repository', '### s3', '- rules: ADR-0001']);
    expect(rulesViolations(markdown, [slice('s1', 'api'), slice('s2', 'web'), slice('s3', 'web')], books)).toEqual([
      'rules: s1 reads "none in this repository", and api holds ADRs or laws — name the ones it keeps.',
      'rules: s3 names ADR-0001, which web does not hold.',
    ]);
  });

  it('grades nothing in a plan without the planned line', () => {
    expect(rulesViolations('### s1\n', [slice('s1')])).toEqual([]);
  });
});

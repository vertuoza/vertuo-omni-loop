import { describe, expect, it } from 'vitest';
import { openFixFaults, openFixHits, readOpenPulls, ticketKeys } from './open-fixes.ts';
import type { OpenPull } from './open-fixes.ts';
import { parseIssue } from '../ids.ts';

const pull = (number: number, over: Partial<OpenPull> = {}): OpenPull => ({ number, title: `Change ${number}`, body: '', head: `feat/c-${number}`, files: [], ...over });
const faults = (pulls: OpenPull[], over: Partial<Parameters<typeof openFixFaults>[0]> = {}) =>
  openFixFaults({ body: '- **Open pull requests:** none', issue: parseIssue(12), keys: [], changed: ['src/cart.ts'], opened: { kind: 'read', pulls }, ...over });

describe('ticketKeys (PRD 3606)', () => {
  it('reads each <LETTERS>-<digits> key once, whole', () => {
    expect(ticketKeys('PAY-77 and PAY-77, then ab-1, XYZ-9a, A-2')).toEqual(['PAY-77', 'A-2']);
  });

  it('reads none from a text with no key', () => {
    expect(ticketKeys('saving twice duplicates the row')).toEqual([]);
  });
});

describe('readOpenPulls (PRD 3606)', () => {
  it('reads the list, a null body as empty', () => {
    const read = readOpenPulls(() => JSON.stringify([{ number: 3, title: 'T', body: null, headRefName: 'h', files: [{ path: 'a.ts' }] }]));
    expect(read).toEqual({ kind: 'read', pulls: [{ number: 3, title: 'T', body: '', head: 'h', files: ['a.ts'] }] });
  });

  it('is unread, with a reason, when gh throws, answers text, or answers a non-list', () => {
    expect(readOpenPulls(() => { throw Object.assign(new Error('x'), { stderr: 'gh: not logged in\nmore' }); })).toEqual({ kind: 'unread', why: 'gh failed: gh: not logged in' });
    expect(readOpenPulls(() => 'oops')).toEqual({ kind: 'unread', why: 'gh failed: its answer was not JSON' });
    expect(readOpenPulls(() => '{}')).toEqual({ kind: 'unread', why: 'gh failed: its answer was not a list of pull requests' });
  });

  it('is unread when the read is as long as the limit', () => {
    const many = Array.from({ length: 1000 }, (_unused, index) => ({ number: index + 1 }));
    expect(readOpenPulls(() => JSON.stringify(many))).toEqual({ kind: 'unread', why: 'more than 999 open pull requests: one read returns at most 1000' });
  });
});

describe('openFixFaults (PRD 3606)', () => {
  it('passes when no open pull request is on the defect', () => {
    expect(faults([pull(1, { files: ['docs/a.md'] })])).toEqual([]);
  });

  it('names a pull request that changes a file of the fix, and says which', () => {
    expect(faults([pull(2, { files: ['src/cart.ts'] })])).toEqual([
      '**Open pull requests** does not name #2 (Change 2), an open pull request that changes src/cart.ts: read it, then stop on stop rule 9 or say on the line why it is not the same defect',
    ]);
  });

  it('prefers the issue, then the key, then the file, as the reason', () => {
    const hit = pull(3, { title: 'PAY-5 (#12)', files: ['src/cart.ts'] });
    expect(faults([hit], { keys: ['PAY-5'] })[0]).toContain('names this issue');
    expect(faults([pull(3, { title: 'PAY-5', files: ['src/cart.ts'] })], { keys: ['PAY-5'] })[0]).toContain('names PAY-5');
  });

  it('does not read #12 inside #123 or a longer key', () => {
    expect(faults([pull(4, { body: 'see #123 and PAY-55' })], { keys: ['PAY-5'] })).toEqual([]);
  });

  it('accepts a hit named as #<m> or by its URL, and refuses one the line names only by another number', () => {
    const hit = pull(5, { files: ['src/cart.ts'] });
    expect(faults([hit], { body: '- **Open pull requests:** #5 is another defect' })).toEqual([]);
    expect(faults([hit], { body: '- **Open pull requests:** https://example.test/acme/widgets/pull/5' })).toEqual([]);
    expect(faults([hit], { body: '- **Open pull requests:** #55 is another defect' })).toHaveLength(1);
  });

  it('leaves out the pull request being graded and any whose head is the current branch', () => {
    const own = pull(6, { body: 'Closes #12', files: ['src/cart.ts'] });
    expect(faults([own], { pull: 6 })).toEqual([]);
    expect(faults([own], { branch: 'feat/c-6' })).toEqual([]);
    expect(faults([own], { branch: 'feat/other' })).toHaveLength(1);
  });

  it('is not judged when the read failed', () => {
    expect(faults([], { opened: { kind: 'unread', why: 'gh failed: boom' } })).toEqual(['**Open pull requests** was not judged: gh failed: boom']);
  });
});

describe('openFixHits (#3627)', () => {
  const hits = (pulls: OpenPull[], over: Partial<Parameters<typeof openFixHits>[0]> = {}) =>
    openFixHits({ issue: parseIssue(12), keys: ['PAY-5'], changed: ['src/cart.ts'], pulls, ...over });

  it('gives each open pull request on the defect with its number, its title and why, in the order read', () => {
    expect(hits([pull(1, { files: ['docs/a.md'] }), pull(2, { files: ['src/cart.ts'] }), pull(3, { body: 'Closes #12' }), pull(4, { title: 'PAY-5' })])).toEqual([
      { number: 2, title: 'Change 2', why: 'changes src/cart.ts' },
      { number: 3, title: 'Change 3', why: 'names this issue' },
      { number: 4, title: 'PAY-5', why: 'names PAY-5' },
    ]);
  });

  it('finds none when no pull request is on the defect', () => {
    expect(hits([pull(1, { body: 'see #123 and PAY-55', files: ['src/cart.test.ts'] })])).toEqual([]);
  });

  it('leaves out the pull request being graded and any whose head is the current branch', () => {
    const own = pull(6, { body: 'Closes #12' });
    expect(hits([own], { pull: 6 })).toEqual([]);
    expect(hits([own], { branch: 'feat/c-6' })).toEqual([]);
    expect(hits([own], { branch: '' })).toHaveLength(1);
  });
});

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { firstMessage, folderRefusal, NO_OPENER_ENV, OPENER_KINDS, PERSONAL_OPENERS, parseOpenerKind, pickOpener, takenOverBy } from './opener.ts';
import type { Opener, OpenerEnv, SubSessionStart, TranscriptLine } from './opener.ts';

const env = (over: Partial<OpenerEnv>): OpenerEnv => ({ ...NO_OPENER_ENV, ...over });

describe('pickOpener', () => {
  it('AC-4: follows where the lead runs: a runner job, a T3 thread, Warp, tmux, else headless', () => {
    expect(pickOpener(env({ job: 'job-7' }), null)).toBe('runner');
    expect(pickOpener(env({ t3Thread: 'thread-1' }), null)).toBe('t3');
    expect(pickOpener(env({ termProgram: 'WarpTerminal' }), null)).toBe('warp');
    expect(pickOpener(env({ tmux: '/tmp/tmux-501/default,1,0' }), null)).toBe('tmux');
    expect(pickOpener(NO_OPENER_ENV, null)).toBe('headless');
  });

  it('takes a runner job before a T3 thread, a T3 thread before Warp, and Warp before tmux', () => {
    const all = env({ job: 'job-7', t3Thread: 'thread-1', termProgram: 'WarpTerminal', tmux: 'x' });
    expect(pickOpener(all, null)).toBe('runner');
    expect(pickOpener({ ...all, job: null }, null)).toBe('t3');
    expect(pickOpener({ ...all, job: null, t3Thread: null }, null)).toBe('warp');
    expect(pickOpener({ ...all, job: null, t3Thread: null, termProgram: 'iTerm.app' }, null)).toBe('tmux');
  });

  it('reads a blank value as unset, and another terminal program as not Warp', () => {
    expect(pickOpener(env({ job: '  ', t3Thread: '', tmux: ' ' }), null)).toBe('headless');
    expect(pickOpener(env({ termProgram: 'Apple_Terminal' }), null)).toBe('headless');
    expect(pickOpener(env({ termProgram: ' WarpTerminal ' }), null)).toBe('warp');
  });

  it('lets the personal setting win over every place, a runner job included', () => {
    for (const opener of PERSONAL_OPENERS) {
      expect(pickOpener(env({ job: 'job-7', t3Thread: 't', termProgram: 'WarpTerminal', tmux: 'x' }), opener)).toBe(opener);
      expect(pickOpener(NO_OPENER_ENV, opener)).toBe(opener);
    }
  });
});

describe('parseOpenerKind', () => {
  it('reads the four a person may set, trimmed and in any case, and refuses the rest', () => {
    expect(parseOpenerKind('t3')).toBe('t3');
    expect(parseOpenerKind(' Warp ')).toBe('warp');
    expect(parseOpenerKind('TMUX')).toBe('tmux');
    expect(parseOpenerKind('headless')).toBe('headless');
    expect(parseOpenerKind('runner')).toBeNull();
    expect(parseOpenerKind('iterm')).toBeNull();
    expect(parseOpenerKind('')).toBeNull();
  });

  it('names five openers, the runner being the one a person never sets', () => {
    expect(OPENER_KINDS).toEqual(['runner', 't3', 'warp', 'tmux', 'headless']);
    expect(PERSONAL_OPENERS).toEqual(['t3', 'warp', 'tmux', 'headless']);
  });
});

const start: SubSessionStart = {
  prd: parseProductPrdId('omni-loop-36'),
  wave: 2,
  repo: 'demo-org/backend',
  slices: [parseSliceId('s3'), parseSliceId('s4')],
  cap: 2,
  folder: '/work/targets/backend@omni-loop-36',
  checkout: '/work/targets/backend@omni-loop-36',
  kit: '/work/plan/.omni-loop/bin/omni.mjs',
};

describe('firstMessage', () => {
  it('says the PRD, the wave, the repository, its slices, its cap, and that the lead waits', () => {
    expect(firstMessage(start)).toBe(
      'PRD omni-loop-36 · wave 2 · demo-org/backend · slices s3, s4 · cap 2\n' +
        '/omni:ultra-wave omni-loop-36 --only demo-org/backend --cap 2\n' +
        'the lead waits for my result; type here to take over',
    );
  });
});

describe('folderRefusal', () => {
  const checkout = '/work/targets/backend@omni-loop-36';

  it('lets the checkout itself and any folder inside it open', () => {
    expect(folderRefusal('demo-org/backend', checkout, checkout)).toBeNull();
    expect(folderRefusal('demo-org/backend', join(checkout, 'packages', 'api'), checkout)).toBeNull();
    expect(folderRefusal('demo-org/backend', `${checkout}/`, checkout)).toBeNull();
    expect(folderRefusal('demo-org/backend', join(checkout, '..notes'), checkout)).toBeNull();
  });

  it('refuses the plan repository, a parent folder and a sibling whose name only starts the same', () => {
    const line = (folder: string): string => `demo-org/backend: not opened: ${folder} is not inside demo-org/backend's checkout`;
    expect(folderRefusal('demo-org/backend', '/work/plan', checkout)).toBe(line('/work/plan'));
    expect(folderRefusal('demo-org/backend', '/work/targets', checkout)).toBe(line('/work/targets'));
    expect(folderRefusal('demo-org/backend', `${checkout}--s3`, checkout)).toBe(line(`${checkout}--s3`));
    expect(folderRefusal('demo-org/backend', join(checkout, '..', 'web'), checkout)).toBe(line(join(checkout, '..', 'web')));
  });
});

describe('takenOverBy', () => {
  const lines: TranscriptLine[] = [
    { at: 1, from: { lead: true }, text: 'PRD omni-loop-36 · wave 2' },
    { at: 2, from: { agent: true }, text: 'claiming s3' },
  ];

  it('reads no take-over while only the lead and the agent wrote', () => {
    expect(takenOverBy(lines)).toBeNull();
  });

  it('names the first person who wrote a message the lead did not send', () => {
    expect(takenOverBy([...lines, { at: 3, from: { person: 'dev-a' }, text: 'wait' }, { at: 4, from: { person: 'dev-b' }, text: 'no' }])).toBe('dev-a');
  });
});

describe('the Opener port', () => {
  it('opens, reads a transcript and checks a send, and has nothing to close', async () => {
    const opened: SubSessionStart[] = [];
    const fake: Opener = {
      kind: 'headless',
      open: (request) => {
        opened.push(request);
        return Promise.resolve({ id: 'session-1', opener: 'headless', folder: request.folder });
      },
      transcript: () => Promise.resolve([{ at: 1, from: { lead: true }, text: firstMessage(start) }]),
      sent: (_handle, message) => Promise.resolve(message === firstMessage(start)),
    };
    const handle = await fake.open(start);
    expect('refused' in handle).toBe(false);
    if ('refused' in handle) return;
    expect(await fake.transcript(handle)).toHaveLength(1);
    expect(await fake.sent(handle, firstMessage(start))).toBe(true);
    expect(opened).toEqual([start]);
    expect('close' in fake).toBe(false);
  });
});

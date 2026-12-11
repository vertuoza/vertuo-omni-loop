import { describe, expect, it } from 'vitest';
import type { FreeIo } from '../io.ts';
import { outage, type Spawn } from './outage.ts';

const io = (spawn: Spawn) => {
  let printed = '';
  let at = 0;
  const run = (args: string[]) =>
    outage.run(args, {
      cwd: '/repo', stdout: { write: (text: string) => (printed += text) }, stderr: { write: () => true },
      exec: () => '', env: {}, vars: {} as FreeIo['vars'],
      spawn, sleep: (ms: number) => { at += ms; return Promise.resolve(); }, now: () => at,
    });
  return { run, printed: () => printed };
};

describe('omni outage guard', () => {
  it('ends 75 with the outage line once gh pr create still fails on GitHub', async () => {
    const seen: string[][] = [];
    const cli = io((command, args) => {
      seen.push([command, ...args]);
      return { exit: 1, output: 'GraphQL: Something went wrong while executing your query.' };
    });
    const exit = await cli.run(['guard', '--service', 'github', '--step', 'open the draft', '--', 'gh', 'pr', 'create', '--draft']);
    expect(exit).toBe(75);
    expect(seen[0]).toEqual(['gh', 'pr', 'create', '--draft']);
    expect(cli.printed().trimEnd().split('\n').at(-1)).toBe('outage: github · step open the draft');
  });

  it('exits as the call did when it fails on its own', async () => {
    const cli = io(() => ({ exit: 1, output: 'HTTP 422: Validation Failed' }));
    expect(await cli.run(['guard', '--service', 'github', '--step', 'open the draft', '--', 'gh', 'pr', 'create'])).toBe(1);
    expect(cli.printed()).not.toContain('outage:');
  });

  it('refuses a call without its service, its step or its command', async () => {
    const cli = io(() => ({ exit: 0, output: '' }));
    await expect(cli.run(['guard', '--step', 'x', '--', 'gh'])).rejects.toThrow(/usage/);
    await expect(cli.run(['guard', '--service', 'jira', '--step', 'x', '--', 'gh'])).rejects.toThrow(/usage/);
    await expect(cli.run(['guard', '--service', 'omni', '--step', 'x'])).rejects.toThrow(/usage/);
  });
});

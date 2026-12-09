// Bug #3620: a hosted runner failed jobs once the repositories pinned an omni newer than the plugin installed
// on the box, and was restarted by hand mid-job to catch up. Its kit clone now gives each job the plugin of
// the omni its repository pins, and says when origin/main carries a newer release. A real git clone in a
// temporary folder stands in for the box's; nothing here reaches the network.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ExecText } from '../context.ts';
import { kitCheckoutOf, newerRelease, pinnedPlugin } from './kit-checkout.ts';

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Commits the kit at `version`, its plugin and its package carrying it, and tags it `v<version>` unless told not to. */
function release(dir: string, version: string, { tag = true }: { tag?: boolean } = {}): void {
  mkdirSync(join(dir, 'kit', 'plugin', '.claude-plugin'), { recursive: true });
  mkdirSync(join(dir, 'kit', 'plugin', 'skills', 'bug-fix'), { recursive: true });
  writeFileSync(join(dir, 'kit', 'plugin', '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'omni', version })}\n`);
  writeFileSync(join(dir, 'kit', 'plugin', 'skills', 'bug-fix', 'SKILL.md'), `bug-fix of v${version}\n`);
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'omni-loop', version })}\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', `chore(release): v${version}`);
  if (tag) git(dir, 'tag', `v${version}`);
}

/** The kit's origin at `version`, and the runner's clone of it. */
function kit(version = '0.0.10'): { origin: string; clone: string } {
  const origin = mkdtempSync(join(tmpdir(), 'omni-kit-origin-'));
  git(origin, 'init', '-q', '-b', 'main');
  release(origin, version);
  const clone = join(mkdtempSync(join(tmpdir(), 'omni-kit-clone-')), 'kit');
  git(tmpdir(), 'clone', '-q', origin, clone);
  return { origin, clone };
}

/** The real `execFileSync`, counting each call. */
function counted(): { exec: ExecText; calls: string[] } {
  const calls: string[] = [];
  const exec: ExecText = (file, args, options) => {
    calls.push(`${file} ${args.join(' ')}`);
    return execFileSync(file, args, options);
  };
  return { exec, calls };
}

const cache = (): string => join(mkdtempSync(join(tmpdir(), 'omni-plugin-cache-')), 'plugins');

describe('the plugin of the omni a repository pins', () => {
  it('is kit/plugin at the tag of that version, outside the clone', () => {
    const { clone } = kit('0.0.10');
    const into = cache();
    const got = pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.10' });
    expect(got).toEqual({ dir: join(into, 'v0.0.10', 'kit', 'plugin') });
    expect(readFileSync(join(into, 'v0.0.10', 'kit', 'plugin', 'skills', 'bug-fix', 'SKILL.md'), 'utf8')).toBe('bug-fix of v0.0.10\n');
  });

  it('is an older version than the clone stands at, read from its tag', () => {
    const { origin } = kit('0.0.10');
    release(origin, '0.0.11');
    const clone = join(mkdtempSync(join(tmpdir(), 'omni-kit-clone-')), 'kit');
    git(tmpdir(), 'clone', '-q', origin, clone);
    const into = cache();
    expect(pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.10' })).toEqual({ dir: join(into, 'v0.0.10', 'kit', 'plugin') });
    expect(readFileSync(join(into, 'v0.0.10', 'kit', 'plugin', 'skills', 'bug-fix', 'SKILL.md'), 'utf8')).toBe('bug-fix of v0.0.10\n');
  });

  it('is reused by every later job of that version: no git call', () => {
    const { clone } = kit('0.0.10');
    const into = cache();
    pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.10' });
    const again = counted();
    expect(pinnedPlugin({ exec: again.exec, kit: clone, cache: into, version: '0.0.10' })).toEqual({ dir: join(into, 'v0.0.10', 'kit', 'plugin') });
    expect(again.calls).toEqual([]);
  });

  it('fetches the tags once when the clone does not have the tag yet', () => {
    const { origin, clone } = kit('0.0.10');
    release(origin, '0.0.11');
    const into = cache();
    const run = counted();
    expect(pinnedPlugin({ exec: run.exec, kit: clone, cache: into, version: '0.0.11' })).toEqual({ dir: join(into, 'v0.0.11', 'kit', 'plugin') });
    expect(run.calls.filter((call) => call.startsWith('git fetch'))).toEqual(['git fetch --quiet --tags origin']);
  });

  it('removes the versions no job used for 7 days once it extracts a new one, and keeps those used since', () => {
    const { origin, clone } = kit('0.0.10');
    release(origin, '0.0.11');
    release(origin, '0.0.12');
    const into = cache();
    const day = 24 * 60 * 60 * 1000;
    const t0 = Date.parse('2026-12-01T00:00:00Z');
    pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.10', now: t0 });
    pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.11', now: t0 });
    pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.11', now: t0 + 6 * day });
    mkdirSync(join(into, 'notes'));
    utimesSync(join(into, 'notes'), t0 / 1000, t0 / 1000);
    pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.12', now: t0 + 8 * day });
    expect(existsSync(join(into, 'v0.0.10'))).toBe(false);
    expect(existsSync(join(into, 'v0.0.11'))).toBe(true);
    expect(existsSync(join(into, 'v0.0.12'))).toBe(true);
    expect(existsSync(join(into, 'notes'))).toBe(true);
  });

  it('says why when no tag carries the version, and keeps nothing', () => {
    const { clone } = kit('0.0.10');
    const into = cache();
    expect(pinnedPlugin({ exec: counted().exec, kit: clone, cache: into, version: '0.0.99' })).toEqual({ why: "the runner's kit has no tag v0.0.99" });
    expect(existsSync(join(into, 'v0.0.99'))).toBe(false);
  });

  it('says why when the tag carries another version of the plugin', () => {
    const { origin, clone } = kit('0.0.10');
    git(origin, 'tag', 'v0.0.12');
    expect(pinnedPlugin({ exec: counted().exec, kit: clone, cache: cache(), version: '0.0.12' })).toEqual({ why: 'kit/plugin at v0.0.12 is not omni v0.0.12' });
  });

  it('says why when the archive cannot be extracted', () => {
    const { clone } = kit('0.0.10');
    const { exec } = counted();
    const noTar: ExecText = (file, args, options) => {
      if (file === 'tar') throw new Error('tar: not found');
      return exec(file, args, options);
    };
    expect(pinnedPlugin({ exec: noTar, kit: clone, cache: cache(), version: '0.0.10' })).toEqual({ why: 'kit/plugin at v0.0.10 could not be extracted' });
  });
});

describe('a newer release on origin/main', () => {
  it('is its version once origin/main carries a newer omni than the running one', () => {
    const { origin, clone } = kit('0.0.10');
    release(origin, '0.0.11');
    expect(newerRelease({ exec: counted().exec, kit: clone, running: '0.0.10' })).toEqual({ version: '0.0.11' });
  });

  it('is none while origin/main carries the running omni, or an older one, or the version is unknown', () => {
    const { clone } = kit('0.0.10');
    expect(newerRelease({ exec: counted().exec, kit: clone, running: '0.0.10' })).toBeNull();
    expect(newerRelease({ exec: counted().exec, kit: clone, running: '0.0.12' })).toBeNull();
    expect(newerRelease({ exec: counted().exec, kit: clone, running: null })).toBeNull();
  });

  it('is none when the fetch fails: a later sweep tries again', () => {
    const { origin, clone } = kit('0.0.10');
    release(origin, '0.0.11');
    git(clone, 'remote', 'set-url', 'origin', join(tmpdir(), 'omni-no-such-origin'));
    expect(newerRelease({ exec: counted().exec, kit: clone, running: '0.0.10' })).toBeNull();
  });

  it('is held back when the clone has local changes, or commits origin/main lacks: a pull would fail', () => {
    const changed = kit('0.0.10');
    release(changed.origin, '0.0.11');
    writeFileSync(join(changed.clone, 'package.json'), '{"name":"omni-loop","version":"0.0.10","x":1}\n');
    expect(newerRelease({ exec: counted().exec, kit: changed.clone, running: '0.0.10' })).toEqual({ version: '0.0.11', held: 'the kit checkout has local changes' });

    const ahead = kit('0.0.10');
    release(ahead.origin, '0.0.11');
    writeFileSync(join(ahead.clone, 'local.txt'), 'mine\n');
    git(ahead.clone, 'add', 'local.txt');
    git(ahead.clone, 'commit', '-q', '-m', 'local');
    expect(newerRelease({ exec: counted().exec, kit: ahead.clone, running: '0.0.10' })).toEqual({ version: '0.0.11', held: 'the kit checkout has commits origin/main lacks' });
  });

  it('is not held back by an untracked file', () => {
    const { origin, clone } = kit('0.0.10');
    release(origin, '0.0.11');
    writeFileSync(join(clone, 'notes.txt'), 'scratch\n');
    expect(newerRelease({ exec: counted().exec, kit: clone, running: '0.0.10' })).toEqual({ version: '0.0.11' });
  });
});

describe('the kit clone the runner runs from', () => {
  it('is the root of the clone its script lies in', () => {
    const { clone } = kit('0.0.10');
    mkdirSync(join(clone, '.omni-loop', 'bin'), { recursive: true });
    expect(kitCheckoutOf(join(clone, '.omni-loop', 'bin', 'omni.mjs'), counted().exec)).toBe(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: clone, encoding: 'utf8' }).trim());
  });

  it('is none for a script in a repository that does not carry the omni plugin, or in no repository', () => {
    const other = mkdtempSync(join(tmpdir(), 'omni-other-'));
    git(other, 'init', '-q');
    mkdirSync(join(other, '.omni-loop', 'bin'), { recursive: true });
    expect(kitCheckoutOf(join(other, '.omni-loop', 'bin', 'omni.mjs'), counted().exec)).toBeNull();
    expect(kitCheckoutOf(join(mkdtempSync(join(tmpdir(), 'omni-none-')), 'omni.mjs'), counted().exec)).toBeNull();
  });
});

// The runner's own kit checkout (bug #3620): the clone of the kit the runner runs from, when it runs from
// one, as a hosted box runs `.omni-loop/bin/omni.mjs` of its clone. Two things come from it:
//
// - The Omni plugin of the omni a job's repository pins. `kit/plugin` at the tag `v<pinned>` is extracted
//   once into a folder per version, outside every worktree, and the job runs it through `--plugin-dir`:
//   whatever plugin is installed on the machine, a job reads the skills its repository's omni was
//   released with. A tag missing even after `git fetch --tags`, or an archive that does not extract,
//   answers why, and the job keeps the installed plugin (`plugin.ts`). Each use marks its version's
//   folder; a new extraction removes the folders no job used for 7 days, far past a job's timeout.
// - Whether `origin/main` carries a newer release than the running omni, which the runner drains and
//   exits on (`runner.ts`). A checkout that `git pull --ff-only` would not move (local commits, local
//   changes) holds the update back with its reason, rather than exit into a pull that fails.
//
// Nothing here throws, and nothing moves the checkout's own branch or files.
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ExecText } from '../context.ts';
import { propertyOf } from '../narrow.ts';
import { compareVersions, parseVersion } from '../version/version.ts';
import { checkoutPlugin } from './plugin.ts';

/** How long a `git fetch` of the kit may take. */
const FETCH_BUDGET_MS = 60_000;

/** How long a version's plugin is kept once no job used it. */
const KEEP_UNUSED_MS = 7 * 24 * 60 * 60 * 1000;

/** The branch whose head carries the latest release. */
const RELEASE_BRANCH = 'main';

const QUIET: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };

const git = (exec: ExecText, kit: string, args: readonly string[], timeout?: number): string =>
  exec('git', args, { cwd: kit, ...QUIET, ...(timeout === undefined ? {} : { timeout }) });

/** Whether `run` ends without throwing. */
function succeeds(run: () => unknown): boolean {
  try {
    run();
    return true;
  } catch {
    return false;
  }
}

/** The root of the kit checkout `script` lies in, `null` when it lies in none, or in a repository that does not carry the Omni plugin. */
export function kitCheckoutOf(script: string, exec: ExecText): string | null {
  try {
    const top = git(exec, dirname(script), ['rev-parse', '--show-toplevel']).trim();
    return top !== '' && checkoutPlugin(top) !== null ? top : null;
  } catch {
    return null;
  }
}

/** Removes the versions under `cache` no job used for `KEEP_UNUSED_MS`; a folder that cannot be read or removed stays. */
function pruneUnused(cache: string, now: number): void {
  let names: string[];
  try {
    names = readdirSync(cache);
  } catch {
    return;
  }
  for (const name of names.filter((each) => /^v\d+\.\d+\.\d+$/.test(each))) {
    try {
      if (now - statSync(join(cache, name)).mtimeMs > KEEP_UNUSED_MS) rmSync(join(cache, name), { recursive: true, force: true });
    } catch {
      // Left for the next extraction.
    }
  }
}

/** The plugin of one omni version: its folder, or why it could not be had. */
export type PinnedPlugin = { readonly dir: string } | { readonly why: string };

const hasTag = (exec: ExecText, kit: string, tag: string): boolean =>
  succeeds(() => git(exec, kit, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]));

/**
 * The Omni plugin of `version`, from the tag `v<version>` of `kit`, kept under `cache` and reused by every
 * later job of that version. Fetches the tags once when the tag is not there yet.
 */
export function pinnedPlugin({ exec, kit, cache, version, now = Date.now() }: { exec: ExecText; kit: string; cache: string; version: string; now?: number }): PinnedPlugin {
  const tag = `v${version}`;
  const root = join(cache, tag);
  const kept = checkoutPlugin(root);
  if (kept?.version === version) {
    try {
      utimesSync(root, now / 1000, now / 1000);
    } catch {
      // An unmarked folder is only pruned sooner.
    }
    return { dir: kept.dir };
  }
  if (!hasTag(exec, kit, tag) && !(succeeds(() => git(exec, kit, ['fetch', '--quiet', '--tags', 'origin'], FETCH_BUDGET_MS)) && hasTag(exec, kit, tag))) {
    return { why: `the runner's kit has no tag ${tag}` };
  }
  const part = `${root}.${String(process.pid)}.part`;
  try {
    rmSync(part, { recursive: true, force: true });
    mkdirSync(part, { recursive: true });
    const tar = join(part, 'plugin.tar');
    git(exec, kit, ['archive', '--format=tar', '-o', tar, tag, 'kit/plugin']);
    exec('tar', ['-xf', tar, '-C', part], QUIET);
    rmSync(tar);
    if (checkoutPlugin(part)?.version !== version) return { why: `kit/plugin at ${tag} is not omni v${version}` };
    rmSync(root, { recursive: true, force: true });
    renameSync(part, root);
    utimesSync(root, now / 1000, now / 1000);
    pruneUnused(cache, now);
    return { dir: join(root, 'kit', 'plugin') };
  } catch {
    return { why: `kit/plugin at ${tag} could not be extracted` };
  } finally {
    rmSync(part, { recursive: true, force: true });
  }
}

/** A newer release on `origin/main`: its version, ready to pull, or held back with the reason; `null` for none. */
export type NewerRelease = { readonly version: string; readonly held?: string } | null;

/** The omni version `origin/main` carries, `null` when it cannot be read. */
function releasedVersion(exec: ExecText, kit: string): string | null {
  try {
    return parseVersion(propertyOf(JSON.parse(git(exec, kit, ['show', `origin/${RELEASE_BRANCH}:package.json`])), 'version'));
  } catch {
    return null;
  }
}

/** Whether `origin/main` carries a newer omni than `running`, after fetching it; a fetch that fails is a later try. */
export function newerRelease({ exec, kit, running }: { exec: ExecText; kit: string; running: string | null }): NewerRelease {
  if (running === null) return null;
  if (!succeeds(() => git(exec, kit, ['fetch', '--quiet', 'origin', RELEASE_BRANCH], FETCH_BUDGET_MS))) return null;
  const version = releasedVersion(exec, kit);
  if (version === null || compareVersions(version, running) <= 0) return null;
  if (!succeeds(() => git(exec, kit, ['merge-base', '--is-ancestor', 'HEAD', `origin/${RELEASE_BRANCH}`]))) return { version, held: `the kit checkout has commits origin/${RELEASE_BRANCH} lacks` };
  const changes = (() => {
    try {
      return git(exec, kit, ['status', '--porcelain', '--untracked-files=no']).trim();
    } catch {
      return 'unread';
    }
  })();
  return changes === '' ? { version } : { version, held: 'the kit checkout has local changes' };
}

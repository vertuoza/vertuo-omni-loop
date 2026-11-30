// The person's own opener (PRD omni-loop-36): `omni session opener <t3|warp|tmux|headless>` keeps it
// on their machine, in `~/.config/omni/sub-session.json` beside the sign-in, never in a repository,
// so one setting serves every checkout and nothing of it is ever committed. It wins over the opener
// the lead would pick from where it runs (`pickOpener`). A file that is missing, half-written or not
// the right shape reads as no setting: the lead then picks as if none were set.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { PERSONAL_OPENERS } from './opener.ts';
import type { PersonalOpener } from './opener.ts';

const FILE = ['.config', 'omni', 'sub-session.json'];

const SettingSchema = z.object({ opener: z.enum(PERSONAL_OPENERS) });

/** Where the setting is kept under `home`. */
export const settingFile = (home: string = homedir()): string => join(home, ...FILE);

/** The opener the person set on this machine, or `null` when none is (or the file is not one). */
export function readOpenerSetting({ home }: { home?: string | undefined } = {}): PersonalOpener | null {
  try {
    const parsed = SettingSchema.safeParse(JSON.parse(readFileSync(settingFile(home), 'utf8')));
    return parsed.success ? parsed.data.opener : null;
  } catch {
    return null;
  }
}

/** Keeps `opener` as the person's own, on this machine only. */
export function writeOpenerSetting(opener: PersonalOpener, { home }: { home?: string | undefined } = {}): void {
  const file = settingFile(home);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(SettingSchema.parse({ opener }), null, 2)}\n`);
}

/** Forgets the person's opener, so the lead picks from where it runs again; `true` when one was set. */
export function clearOpenerSetting({ home }: { home?: string | undefined } = {}): boolean {
  const had = readOpenerSetting({ home }) !== null;
  rmSync(settingFile(home), { force: true });
  return had;
}

// The two files `omni mission push --new --from <dir>` keeps in the folder (PRD omni-loop-44, s2).
//
// `.mission-key` holds the one-time key of the push: written before the first send and read on a
// retry, so the same folder pushed twice with `--new` is one mission, even when a reply was lost.
// Once Omni answers with the mission's number, `mission.md` gets its `mission: <n>` line, so
// `omni mission push <n> --from <dir>` updates the mission later.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MISSION_RECORD } from './brief.ts';
import type { IssueNumber } from '../ids.ts';

/** The key file's name, in the mission's folder. */
const MISSION_KEY = '.mission-key';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The folder's one-time key: the one it holds when it holds a uuid, else a fresh one, written before it is returned. */
export function missionKey(dir: string): string {
  const path = join(dir, MISSION_KEY);
  const kept = existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
  if (UUID.test(kept)) return kept;
  const key = randomUUID();
  writeFileSync(path, `${key}\n`);
  return key;
}

/** Writes `mission: <n>` as the first line of mission.md's front matter. */
export function writeNumber(dir: string, mission: IssueNumber): void {
  const path = join(dir, MISSION_RECORD);
  const record = readFileSync(path, 'utf8');
  writeFileSync(path, record.replace(/^---\r?\n/, (fence) => `${fence}mission: ${String(mission)}\n`));
}

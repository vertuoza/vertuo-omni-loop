import { z } from 'zod';
import type { MissionBriefReader } from './missions.repository';

// The Brief link's rule (PRD omni-loop-44): a mission is named by its uuid, the one its row on the Missions
// tab gives; anything else is no mission anyone has. Who may read it is the database's to decide (the reader
// reads as the signed-in person), so a mission of another workspace reads as none, exactly like an unknown one.

/** Mission `id`'s latest mission.html as `reader` may read it, or null: no such mission, not theirs, or no brief yet. */
export function latestBrief(reader: Pick<MissionBriefReader, 'latest'>, id: string): Promise<string | null> {
  return z.uuid().safeParse(id).success ? reader.latest(id) : Promise.resolve(null);
}

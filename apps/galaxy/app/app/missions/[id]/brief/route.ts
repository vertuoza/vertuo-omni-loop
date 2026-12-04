import type { NextRequest } from 'next/server';
import { serveMissionBrief } from '../../../../../src/missions/brief.controller';
import { briefDeps } from '../../../../../src/missions/brief.live';

// /app/missions/<id>/brief (PRD omni-loop-44): the Missions tab's Brief link. The mission's latest
// mission.html, sandboxed, to a signed-in member of its workspace; not found to anyone else
// (src/missions/brief.controller.ts).

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return serveMissionBrief(id, briefDeps());
}

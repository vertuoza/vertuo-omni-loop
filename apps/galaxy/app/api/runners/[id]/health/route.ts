import { runnersDeps } from '../../../../../src/runners/runners.live';
import { reportHealth } from '../../../../../src/runners/runners.controller';

// POST /api/runners/<id>/health {cpu, load1, cores, memUsed, memTotal, diskFree, diskTotal, paused?, limits?, designHolds?}
// → 200 {at}: a runner's machine, every 15 s, with the kit's sign-in (src/runners/runners.controller.ts,
// PRD 2102 s1). `designHolds` (PRD omni-loop-38), the repositories the runner holds back with their failing design
// check and its fix, is stored in runners.design_holds, which runner_claim() reads; a report without it clears them.
export const maxDuration = 30;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return reportHealth(request, (await params).id, runnersDeps());
}

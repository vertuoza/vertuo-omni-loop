// Performance is a feature: a command answers in 0.25 seconds, on a project that has been used for a while.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { project, SUM } from './project.mjs';

const BUDGET = 0.25;

for (const kept of [false, true]) test(`every quick command answers within ${BUDGET} s${kept ? ', with the notes kept on a branch' : ''}`, (t) => {
  // Frozen data: 2,000 files, 300 pieces of work landed, 500 memory entries.
  const files = { ...SUM };
  for (let i = 0; i < 2000; i++) files[`src/part-${i % 40}/file-${i}.js`] = `export const n = ${i};\n`;
  const p = project(t, files, { cloud: kept });
  if (kept) p.hub();
  p.init();
  const day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString();
  for (const dir of ['work', 'memory']) mkdirSync(join(p.root, '.omni', dir), { recursive: true });
  for (let i = 0; i < 300; i++) {
    writeFileSync(join(p.root, `.omni/work/old-${i}.json`), JSON.stringify({ id: `old-${i}`, idea: `Old idea ${i}`, done: 'x', branch: `omni/old-${i}`, into: 'main', started: day(i), ended: day(i + 0.5), state: 'merged', steps: [], proofs: [], verdicts: [] }));
  }
  for (let i = 0; i < 500; i++) writeFileSync(join(p.root, `.omni/memory/decision-${i}.md`), `kind: decision\nat: ${day(i)}\nby: supervisor\n\nDecision ${i}.\n`);
  const open = p.build('Open work', { 'a.txt': 'a' }).id;
  if (kept) p.omni('keep', 'yes', 'x');

  const times = ([run, before = () => {}]) => {
    const all = Array.from({ length: 9 }, (_, i) => { before(i); const from = performance.now(); const { code, out } = run(i); assert.equal(code, 0, out); return (performance.now() - from) / 1000; });
    return all.sort((a, b) => a - b)[4];
  };
  // Each command, and what must be there before it, which is not timed.
  const said = [], asked = [], last = (out) => out.split('\n')[0].split(': ')[1];
  const ready = (i) => { p.build(`Ready ${i}`, { [`ready-${i}.txt`]: 'x' }); p.omni('prove', `ready-${i}`); p.check(`ready-${i}`); };
  const quick = {
    start: [() => p.omni('start')],
    status: [() => p.omni('status')],
    remember: [(i) => { const run = p.omni('remember', 'decision', `Decision number ${i}`); said.push(last(run.out)); return run; }],
    forget: [(i) => p.omni('forget', said[i])],
    set: [() => p.omni('set', 'build', 'none')],
    handover: [() => p.omni('handover', 'carry on')],
    ask: [(i) => { const run = p.omni('ask', `Question ${i}?`, '--advice', 'yes'); asked.push(last(run.out)); return run; }],
    answer: [(i) => p.omni('answer', asked[i], 'yes', 'yes')],
    idea: [(i) => p.omni('idea', `Idea ${i}`, '--done', 'x')],
    drop: [(i) => p.omni('drop', `idea-${i}`)],
    built: [() => p.omni('built', open)],
    check: [() => p.omni('check', open)],
    verdict: [() => p.omni('verdict', open, 'pass', '--saw', 'x'), () => p.omni('check', open)],
    merge: [(i) => p.omni('merge', `ready-${i}`), ready],
  };
  if (kept) for (const name of ['start', 'handover', 'idea', 'drop', 'built', 'merge']) delete quick[name]; // these ask GitHub
  const slow = [];
  for (const [name, run] of Object.entries(quick)) {
    const s = times(run);
    t.diagnostic(`${name}: ${s.toFixed(3)} s`);
    if (s > BUDGET) slow.push(`${name} takes ${s.toFixed(3)} s`);
  }
  assert.deepEqual(slow, []);
});

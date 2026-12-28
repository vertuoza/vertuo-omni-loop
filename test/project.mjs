// A throwaway project to try the tool on, with its own git settings: nothing of the machine's leaks in.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../omni.mjs', import.meta.url));
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
for (const name of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(name)) delete env[name];

export function project(t, files = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omni-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (command, args, cwd = root) => {
    const r = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
    return { code: r.status, out: `${r.stdout}${r.stderr}`.trim() };
  };
  const git = (...args) => run('git', args).out;
  const put = (all, cwd = root) => { for (const [file, content] of Object.entries(all)) { mkdirSync(dirname(join(cwd, file)), { recursive: true }); writeFileSync(join(cwd, file), content); } };
  git('init', '-q', '-b', 'main');
  put(files);
  if (Object.keys(files).length) { git('add', '-A'); git('commit', '-qm', 'start'); }
  const omni = (...args) => run(process.execPath, [TOOL, ...args]);
  const init = (...more) => omni('init', '--ask-before', 'data deleted for good', ...more);
  /** Opens a piece of work and commits `files` on it, as a builder would. */
  const build = (idea, change) => {
    const id = /Work: (\S+)/.exec(omni('idea', idea, '--done', 'the test passes').out)[1], copy = join(root, '.omni/copies', id);
    put(change, copy);
    run('git', ['add', '-A'], copy);
    run('git', ['commit', '-qm', idea], copy);
    omni('built', id);
    return { id, copy };
  };
  const check = (id, result = 'pass', ...more) => { omni('check', id); return omni('verdict', id, result, '--saw', 'ran it', ...more); };
  return { root, run, git, put, omni, init, build, check };
}
/** A project whose test passes while `sum.js` adds up. */
export const SUM = {
  'package.json': '{"type":"module","scripts":{"test":"node test.js"}}',
  'sum.js': 'export const sum = (a, b) => a + b;\n',
  'test.js': "import { sum } from './sum.js';\nif (sum(1, 2) !== 3) { console.error('sum is broken'); process.exit(1); }\n",
};

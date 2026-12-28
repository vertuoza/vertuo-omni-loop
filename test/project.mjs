// A throwaway project to try the tool on, with its own git settings: nothing of the machine's leaks in.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../omni.mjs', import.meta.url));
const FAKE = fileURLToPath(new URL('bin', import.meta.url));
const env = { ...process.env, PATH: `${FAKE}${delimiter}${process.env.PATH}`, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
for (const name of Object.keys(env)) if (/^(GIT_(DIR|WORK_TREE|INDEX_FILE)|CLAUDE_CODE_REMOTE)$/.test(name)) delete env[name];

/** A sending may still be ending there: then what is there is read again. */
function deleteAll(dir) {
  for (const from = Date.now(); ;) try { rmSync(dir, { recursive: true, force: true }); return; } catch (error) { if (error.code !== 'ENOTEMPTY' || Date.now() - from > 10_000) throw error; }
}

/** `more.cloud`: a machine that is thrown away. `more.from`: another machine on the same project. */
export function project(t, files = {}, { cloud = false, from } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'omni-test-'))), hubDir = `${from ?? root}-hub`;
  t.after(() => [root, `${root}-hub`].forEach((dir) => deleteAll(dir)));
  const mine = { ...env, HUB: hubDir, ...(cloud ? { CLAUDE_CODE_REMOTE: 'true' } : {}) };
  const run = (command, args, cwd = root) => {
    const r = spawnSync(command, args, { cwd, env: mine, encoding: 'utf8' });
    return { code: r.status, out: `${r.stdout}${r.stderr}`.trim() };
  };
  const git = (...args) => run('git', args).out;
  const put = (all, cwd = root) => { for (const [file, content] of Object.entries(all)) { mkdirSync(dirname(join(cwd, file)), { recursive: true }); writeFileSync(join(cwd, file), content); } };
  if (from) { const url = 'https://github.com/acme/shop.git'; git('clone', '-q', join(hubDir, 'git'), '.'); git('remote', 'set-url', 'origin', url); git('config', `url.${join(hubDir, 'git')}.insteadOf`, url); }
  else git('init', '-q', '-b', 'main');
  put(files);
  if (Object.keys(files).length) { git('add', '-A'); git('commit', '-qm', 'start'); }
  const omni = (...args) => run(process.execPath, [TOOL, ...args]);
  /** The same, while the test goes on: what a test needs to hold a command between two steps. */
  const omniBeside = (args, more = {}) => new Promise((done) => {
    const child = spawn(process.execPath, [TOOL, ...args], { cwd: root, env: { ...mine, ...more } });
    let out = '';
    for (const from of [child.stdout, child.stderr]) from.on('data', (part) => { out += part; });
    child.on('close', (code) => done({ code, out: out.trim() }));
  });
  const init = (...more) => omni('init', '--ask-before', 'data deleted for good', ...more);
  /** Opens a piece of work and commits `files` on it, as a builder would. */
  const build = (idea, change) => {
    const id = /Work: (\S+)/.exec(omni('idea', idea, '--done', 'the test passes').out)[1], copy = join(root, '.omni/copies', id);
    put(change, copy);
    run('git', ['add', '-A'], copy);
    run('git', ['commit', '-qm', idea], copy);
    const built = omni('built', id);
    if (built.code !== 0 && !/nothing is committed/.test(built.out)) throw new Error(`built: ${built.out}`); // else a later step fails, and hides why
    return { id, copy };
  };
  const check = (id, result = 'pass', ...more) => { omni('check', id); return omni('verdict', id, result, '--saw', 'ran it', ...more); };
  /** Puts the project on a GitHub played by `bin/gh`. What it returns reads, and changes, what that GitHub says. */
  const hub = (says = {}) => {
    const dir = `${root}-hub`, file = join(dir, 'state.json'), url = 'https://github.com/acme/shop.git';
    mkdirSync(dir);
    git('clone', '-q', '--bare', root, join(dir, 'git'));
    git('remote', 'add', 'origin', url);
    git('config', `url.${join(dir, 'git')}.insteadOf`, url);
    const state = (change = {}) => { const all = { ...JSON.parse(readFileSync(file, 'utf8')), ...change }; writeFileSync(file, JSON.stringify(all)); return all; };
    writeFileSync(file, JSON.stringify({ push: true, mergeable: 'clean', methods: ['squash', 'merge'], checks: [{ ci: 'success' }], mainChecks: {}, pulls: [], calls: [], ...says }));
    return { state, git: (...args) => run('git', args, join(dir, 'git')).out };
  };
  return { root, run, git, put, omni, omniBeside, init, build, check, hub };
}
/** A project whose test passes while `sum.js` adds up. */
export const SUM = {
  'package.json': '{"type":"module","scripts":{"test":"node test.js"}}',
  'sum.js': 'export const sum = (a, b) => a + b;\n',
  'test.js': "import { sum } from './sum.js';\nif (sum(1, 2) !== 3) { console.error('sum is broken'); process.exit(1); }\n",
};

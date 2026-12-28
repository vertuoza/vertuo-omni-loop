#!/usr/bin/env node
// Omni Loop: the supervisor's hands. One file, no dependency, no server. `node omni.mjs help` lists the commands.
// Everything it keeps is in the project's `.omni/` folder, as plain files hidden from git on this machine only.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const HELP = `omni <command>, run from inside the project

  scan [--try]                        what the project is, with the proof; --try runs its commands in a separate copy
  init --ask-before <text>...         write the settings, once the person confirmed the list
       [--build c] [--test c] [--setup c] [--risky path]...
  set <build|test|setup> <command>    change one command; "none" when there is none
  start                               all a new session needs to carry on
  status                              the same, for the person
  idea "<idea>" --done "<how we know>"   open a piece of work: its branch, its copy, its clock
  built <work> [--title t] [--body b] [--no-secret "<the person's words>"]
                                      the builder is done: ready to prove; on GitHub, pushes it and opens its pull request
  prove <work>                        run setup, build and test on exactly what would land
  check <work>                        a separate copy for the checker, and what it must read
  verdict <work> <pass|fail> --saw "<what was run and seen>" [--risk "<why no decision is needed>"]
  merge <work>                        land it, when the proof is there; on GitHub, waits for the project's own checks first
  drop <work>                         give a piece of work up
  ask "<question>" --advice "<advice>" [--work <work>]     a decision only a person can take
  answer <question> <yes|no> "<their words>"   yes: it may land as it is; no: not before it changed
  remember <decision|correction> "<text>" [--why "<why>"] [--by person]
  forget <entry>
  handover "<what the next session must know>"
  remove --yes                        take Omni Loop out of the project`;

class Refused extends Error {}
const refuse = (text) => { throw new Refused(text); };

// ---- small things

const now = () => new Date().toISOString();
const seconds = (from, to) => (Date.parse(to) - Date.parse(from)) / 1000;
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
/** Written whole or not at all: the terminal may close at any moment. */
function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  renameSync(`${file}.new`, file);
}
const length = (s) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
/** In the time zone of the person's own machine. */
const hour = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const slug = (words) => words.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 5).join('-').slice(0, 40) || 'work';

const pause = (s) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);

function git(args, { cwd = process.cwd(), may = false } = {}) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0 && !may) refuse(`git ${args[0]} failed: ${(run.stderr || run.stdout || String(run.error)).trim()}`);
  return run.status === 0 ? run.stdout.trim() : null;
}

/** `--name value`, repeatable; what is left is positional. */
function parse(args, known) {
  const flags = {}, rest = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) { rest.push(args[i]); continue; }
    const name = args[i].slice(2);
    if (!(name in known)) refuse(`no option --${name} here. See: omni help`);
    if (known[name] === false) { flags[name] = true; continue; }
    if (args[i + 1] === undefined) refuse(`--${name} needs a value`);
    if (Array.isArray(known[name])) (flags[name] ??= []).push(args[++i]);
    else flags[name] = args[++i];
  }
  return { flags, rest };
}

// ---- the project and its `.omni` folder

/** The main checkout, even when run from a copy: `.omni` lives there only. */
function project() {
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { may: true });
  if (!common) refuse('this folder is not a git repository yet. Run: git init');
  return dirname(common);
}
const at = (root, ...parts) => join(root, '.omni', ...parts);
const settingsOf = (root) => (existsSync(at(root, 'settings.json')) ? read(at(root, 'settings.json')) : refuse('Omni Loop is not set up here. Run: omni scan, then omni init'));
const recordFile = (root, id) => at(root, 'work', `${id}.json`);
const list = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => !f.endsWith('.new')).sort() : []);
const works = (root) => list(at(root, 'work')).map((f) => read(at(root, 'work', f))).sort((a, b) => a.started.localeCompare(b.started));
const save = (root, work) => write(recordFile(root, work.id), work);
function workOf(root, id, open = true) {
  if (!id || !/^[a-z0-9-]+$/.test(id) || !existsSync(recordFile(root, id))) refuse(`no work called ${id ?? '(nothing)'}. See: omni status`);
  const work = read(recordFile(root, id));
  if (open && work.ended) refuse(`${id} is ${work.state} already`);
  return work;
}

// A memory entry is one small text file, so that git can merge what several people wrote.
const KINDS = ['decision', 'correction', 'question'];
const SECRET = /\bgh[pousr]_\w{20,}|\bgithub_pat_\w+|\bAKIA[0-9A-Z]{16}\b|\bsk-[\w-]{20,}|\bsk_live_\w{16,}|\bxox[abprs]-[\w-]{10,}|\bAIza[\w-]{35}|\bglpat-[\w-]{20,}|\bnpm_\w{36}|-----BEGIN [A-Z ]*PRIVATE KEY|:\/\/[^/\s:]+:[^/\s@]+@/;
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$|dist$)[^/]+)?|id_(rsa|dsa|ecdsa|ed25519))$/;
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
function entry(file, root) {
  const [head, ...body] = text(at(root, 'memory', file)).split('\n\n');
  const fields = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  return { id: file.replace(/\.md$/, ''), ...fields, text: body.join('\n\n').trim() };
}
const memory = (root) => list(at(root, 'memory')).map((f) => entry(f, root)).sort((a, b) => a.at.localeCompare(b.at));
function writeEntry(root, { id, text: words, ...fields }) {
  const all = Object.entries(fields).filter(([, v]) => v !== undefined);
  if ([words, ...all.map(([, v]) => v)].some((v) => SECRET.test(v))) refuse('this looks like a password or a key: it never goes in the memory');
  write(at(root, 'memory', `${id}.md`), `${all.map(([k, v]) => `${k}: ${oneLine(v)}`).join('\n')}\n\n${words.trim()}\n`);
}
function remember(root, kind, words, fields = {}) {
  if (!words?.trim()) refuse(`say the ${kind}`);
  const base = `${kind}-${slug(words)}`;
  let id = base;
  for (let n = 2; existsSync(at(root, 'memory', `${id}.md`)); n++) id = `${base}-${n}`;
  writeEntry(root, { id, kind, at: now(), ...fields, text: words });
  return id;
}

// ---- the scan

const script = (root, file) => { try { return read(join(root, file)); } catch { return null; } };
/** The first kind of project that has a file here wins. "null" means not known, never a guess. */
function commands(root) {
  const has = (f) => existsSync(join(root, f));
  const pkg = script(root, 'package.json');
  if (pkg) {
    const [pm, setup] = has('pnpm-lock.yaml') ? ['pnpm', 'pnpm install --frozen-lockfile'] : has('yarn.lock') ? ['yarn', 'yarn install --immutable']
      : has('bun.lock') || has('bun.lockb') ? ['bun', 'bun install --frozen-lockfile'] : ['npm', has('package-lock.json') ? 'npm ci' : null];
    const s = pkg.scripts ?? {};
    const real = s.test && !/no test specified/.test(s.test);
    return { from: 'package.json', setup, build: s.build ? `${pm} run build` : null, test: real ? `${pm} run test` : null };
  }
  if (has('Cargo.toml')) return { from: 'Cargo.toml', setup: null, build: 'cargo build', test: 'cargo test' };
  if (has('go.mod')) return { from: 'go.mod', setup: null, build: 'go build ./...', test: 'go test ./...' };
  if (has('Makefile')) {
    const target = (t) => (new RegExp(`^${t}:`, 'm').test(text(join(root, 'Makefile'))) ? `make ${t}` : null);
    return { from: 'Makefile', setup: null, build: target('build'), test: target('test') };
  }
  if (/\[tool\.pytest|pytest/.test(text(join(root, 'pyproject.toml'))) || has('pytest.ini')) return { from: 'pyproject.toml or pytest.ini', setup: null, build: null, test: 'python3 -m pytest' };
  return { from: null, setup: null, build: null, test: null };
}

const RISKS = [
  [/^(.*\/)?(migrations?|schema\.prisma|schema\.sql)(\/|$)/i, 'stored data deleted or rewritten'],
  [/^(.*\/)?(auth|authentication|login|sign-?in|permissions?|security)(\/|$)/i, 'who can sign in or see what changed'],
  [/^(.*\/)?(payments?|billing|checkout|invoices?)(\/|$)/i, 'money taken, paid or priced differently'],
  [/^(.*\/)?(openapi\.(ya?ml|json)|contracts?|proto)(\/|$)/i, 'a public contract changed'],
  [/^(.*\/)?(deploy|deployment|infra|terraform|k8s|helm)(\/|$)/i, 'how it is deployed changed'],
];
function scan(root) {
  const files = git(['ls-files', '-z'], { cwd: root }).split('\0').filter(Boolean);
  const risky = new Map();
  for (const file of files) for (const [pattern, ask] of RISKS) {
    const found = pattern.exec(file);
    if (found) risky.set(file.slice(0, found[0].length), ask);
  }
  const places = [...risky].filter(([p]) => ![...risky.keys()].some((q) => q !== p && q.endsWith('/') && p.startsWith(q)));
  const remote = git(['remote', 'get-url', 'origin'], { cwd: root, may: true });
  return {
    files: files.length,
    commands: commands(root),
    rules: files.filter((f) => /^(CLAUDE|AGENTS|CONTRIBUTING|CONSTITUTION)\.md$|^\.cursorrules$/.test(f)),
    risky: places,
    lands: { branch: defaultBranch(root), remote: remote ? 'yes' : null, lastTitles: (git(['log', '-5', '--format=%s'], { cwd: root, may: true }) || '').split('\n').filter(Boolean) },
    askBefore: [...new Set([...places.map(([, ask]) => ask), 'data deleted for good', 'what the product does, for whom or by which rule changed'])],
  };
}
function defaultBranch(root) {
  const remote = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd: root, may: true });
  if (remote) return remote.replace(/^origin\//, '');
  for (const b of ['main', 'master']) if (git(['rev-parse', '--verify', '-q', `refs/heads/${b}`], { cwd: root, may: true })) return b;
  return git(['symbolic-ref', '--short', 'HEAD'], { cwd: root, may: true }) ?? refuse('no branch is checked out here');
}

/** Runs the commands in order in `cwd`, and stops at the first that fails. An hour is the limit of each. */
function runAll(steps, cwd) {
  const runs = [];
  for (const [name, command] of steps) {
    if (!command) continue;
    const from = now();
    const run = spawnSync(command, { cwd, shell: true, encoding: 'utf8', timeout: 3_600_000, maxBuffer: 1 << 28, env: { ...process.env, CI: '1' } });
    const ok = run.status === 0;
    runs.push({ name, command, ok, seconds: Math.round(seconds(from, now()) * 10) / 10, end: `${run.stdout ?? ''}${run.stderr ?? ''}${run.error ? run.error.message : ''}`.trim().split('\n').slice(-15).join('\n') });
    if (!ok) break;
  }
  return runs;
}
/** A copy outside the project, so that nothing left beside the code can help it pass. */
function inCopy(root, commit, job) {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'omni-'))), 'copy');
  try {
    git(['worktree', 'add', '-q', '--detach', dir, commit], { cwd: root });
    return job(dir);
  } finally {
    git(['worktree', 'remove', '--force', dir], { cwd: root, may: true });
    rmSync(dirname(dir), { recursive: true, force: true });
    git(['worktree', 'prune'], { cwd: root, may: true });
  }
}
const showRuns = (runs) => runs.map((r) => `${r.ok ? 'ok    ' : 'FAILED'} ${r.name}: ${r.command} (${length(r.seconds)})${r.ok ? '' : `\n${r.end}`}`);

// ---- GitHub, through its own command line, `gh`, signed in as the person

/** "owner/name" and the host, from the address as it is written in the settings of git. */
function addressOf(root) {
  const url = git(['config', '--get', 'remote.origin.url'], { cwd: root, may: true }) ?? refuse('the remote of this project is not called origin: landing there is not built yet');
  const [, host, repo] = /^(?:\w+:\/\/)?(?:[^@/]*@)?([^/:]+)(?::\d+(?=\/))?[:/](?:.*\/)?([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url) ?? refuse('the address of origin is not one of GitHub: landing there is not built yet');
  return { host, repo };
}
/** One request. Reading is tried three times when the network fails; writing never is. */
function hub({ host, repo }, method, path, body) {
  const args = ['api', '-X', method, ...(host.includes('.') && host !== 'github.com' ? ['--hostname', host] : []), `repos/${repo}${path}`, ...(body ? ['--input', '-'] : [])];
  for (let left = method === 'GET' ? 3 : 1; ; pause(2)) {
    const run = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, input: body && JSON.stringify(body) });
    if (run.error?.code === 'ENOENT') refuse('landing on GitHub needs its command line, gh, signed in: https://cli.github.com');
    let data = null;
    try { data = JSON.parse(run.stdout); } catch { /* nothing, or not JSON */ }
    if (run.status === 0) return { ok: true, data };
    const status = Number(/HTTP (\d+)/.exec(run.stderr)?.[1] ?? 0);
    if (--left > 0 && (status === 0 || status >= 500)) continue;
    return { ok: false, status, message: [data?.message, ...(data?.errors ?? []).map((e) => e.message ?? e)].filter(Boolean).join(' ') || run.stderr.trim() };
  }
}
const must = (answer, what) => (answer.ok ? answer.data : refuse(`GitHub did not ${what}: ${answer.message}`));
const fetchBase = (root, work) => work.github && git(['fetch', '-q', 'origin', `+refs/heads/${work.into}:refs/remotes/origin/${work.into}`], { cwd: root });
/**
 * Takes our branch off GitHub, and says so when it stays. Only the commit we know: what someone else pushed there is never lost.
 * Some machines, those of a cloud session among them, may push but not delete: then GitHub is asked directly.
 */
function deletePushed(root, work) {
  if (!work.pushed) return [];
  const ref = `refs/heads/${work.branch}`, there = () => git(['ls-remote', 'origin', ref], { cwd: root, may: true })?.split('\t')[0];
  if (git(['push', '-q', `--force-with-lease=${work.branch}:${work.pushed.head}`, 'origin', `:${ref}`], { cwd: root, may: true }) !== null) return [];
  const now = there();
  if (now === '') return [];
  if (now === work.pushed.head && hub(work.github, 'DELETE', `/git/${ref}`).ok) return [];
  return [now && now !== work.pushed.head ? `Its branch ${work.branch} stays on GitHub: someone else pushed to it.` : `Its branch ${work.branch} stays on GitHub: this machine may not delete it.`];
}

/** What looks like a password or a key in what the branch would send: each commit, its message, and the lines it adds. */
function secretsIn(root, work) {
  const found = new Map();
  const add = (commit, file, what) => { const id = createHash('sha256').update(`${file}\n${what}`).digest('hex').slice(0, 16); if (!found.has(id)) found.set(id, `${file}, in commit ${commit}`); };
  const log = git(['-c', 'core.quotepath=false', 'log', '-p', '--cc', '--text', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '--format=%x00%h%n%B', `${baseRef(work)}..${work.branch}`], { cwd: root });
  let commit, file, inside; // inside the changed lines of a file, or in what git writes above them
  for (const line of log.split('\n')) {
    if (line.startsWith('\0')) { commit = line.slice(1); file = 'the message'; inside = false; }
    else if (/^diff --(git|cc) /.test(line)) { file = null; inside = false; }
    else if (!inside && line.startsWith('+++ ')) { file = line.slice(4).replace(/^b\//, '').replace(/\t$/, ''); if (SECRET_FILE.test(file)) add(commit, file, ''); }
    else if (file && line.startsWith('@@')) inside = true;
    else if (file === 'the message' || (inside && /^ *\+/.test(line))) { const what = SECRET.exec(line)?.[0]; if (what) add(commit, file, what); }
  }
  return found;
}
/** The project's own checks on a commit: which still run, and which are red. */
function checksOf(github, sha) {
  const runs = [], states = must(hub(github, 'GET', `/commits/${sha}/status?per_page=100`), 'show the checks').statuses;
  for (let page = 1, total = 1; runs.length < total; page++) {
    const { total_count, check_runs } = must(hub(github, 'GET', `/commits/${sha}/check-runs?per_page=100&page=${page}`), 'show the checks');
    if (!check_runs.length) break;
    total = total_count;
    runs.push(...check_runs);
  }
  return {
    all: runs.length + states.length,
    running: [...runs.filter((r) => r.status !== 'completed').map((r) => r.name), ...states.filter((s) => s.state === 'pending').map((s) => s.context)],
    red: [...runs.filter((r) => r.status === 'completed' && !['success', 'neutral', 'skipped'].includes(r.conclusion)).map((r) => r.name), ...states.filter((s) => ['failure', 'error'].includes(s.state)).map((s) => s.context)],
  };
}
const LIMIT = 3600; // seconds we wait for the project's own checks
const YOUNG = 30; // seconds GitHub may take to start its own checks
const OUTSIDE = 120; // seconds for those of another service, which we know of because the main branch had some

/** Waits for the project's own checks, then says what still stops the pull request, or that it has landed already. */
function pullReady(root, work) {
  const from = Date.now(), { github, pull } = work, head = headOf(root, work);
  const hasChecks = Boolean(git(['ls-tree', '--name-only', head, '.github/workflows/'], { cwd: root }));
  for (let wait = 1; ; wait = Math.min(wait * 2, 15), pause(wait)) {
    const now = must(hub(github, 'GET', `/pulls/${pull.number}`), 'show the pull request');
    if (now.merged) return { landed: now.merge_commit_sha };
    if (now.state === 'closed') refuse(`the pull request was closed on GitHub without landing. Ask the person why, then: omni drop ${work.id}`);
    if (now.head.sha !== head) refuse('someone else pushed to its branch on GitHub: bring their commits into the copy, then built, prove and check again');
    if (now.mergeable_state === 'dirty') refuse(`it conflicts with ${work.into}: repair it in the copy, then built, prove and check again`);
    const checks = checksOf(github, head), age = (Date.now() - Date.parse(work.pushed.at)) / 1000;
    const toCome = !checks.all && ((age < YOUNG && hasChecks) || (age < OUTSIDE && checksOf(github, baseOf(root, work)).all > 0));
    const waiting = checks.running.length || toCome || now.mergeable_state === 'unknown' || (age < YOUNG && now.mergeable_state === 'blocked');
    if (checks.red.length) {
      // Red on the main branch too: this change is not the cause.
      const before = checksOf(github, baseOf(root, work)).red, ours = checks.red.filter((name) => !before.includes(name));
      if (ours.length) refuse(`the project's own checks are red: ${ours.join(', ')}. Repair it, then built, prove and check again.\n${pull.url}/checks`);
    }
    if (waiting) {
      if ((Date.now() - from) / 1000 > LIMIT) refuse(`the project's own checks still run after ${length(LIMIT)}: ${checks.running.join(', ') || 'GitHub does not say which'}. Later: omni merge ${work.id}`);
      continue;
    }
    if (now.mergeable_state === 'behind') refuse(`the project wants the last ${work.into} in the branch: merge origin/${work.into} into it in the copy, then built, prove and check again`);
    if (now.mergeable_state === 'blocked') stopped(root, work, 'the project asks for something more before it lands, usually a review by a person');
    return { alreadyRed: checks.red };
  }
}
/** A protection of the project: never gone around. The person sees it in `omni status`. */
function stopped(root, work, why) {
  save(root, { ...work, waits: `${why}: ${work.pull.url}` });
  refuse(`${why}. Tell the person: ${work.pull.url}\nOnce it is done: omni merge ${work.id}`);
}
/** The way the project lands its changes, then the others: GitHub refuses those the project does not allow. */
function landPull(root, work) {
  const tip = git(['rev-list', '--parents', '-1', baseOf(root, work)], { cwd: root }).split(' ');
  for (const merge_method of tip.length > 2 ? ['merge', 'squash', 'rebase'] : ['squash', 'merge', 'rebase']) {
    const answer = hub(work.github, 'PUT', `/pulls/${work.pull.number}/merge`, { sha: headOf(root, work), merge_method });
    if (answer.ok) return answer.data.sha;
    if (!/not allowed on this repository/i.test(answer.message)) stopped(root, work, `GitHub did not let it land (${oneLine(answer.message)})`);
  }
  return stopped(root, work, 'the project allows no way of merging that we know');
}

// ---- what a piece of work still misses

const headOf = (root, work) => git(['rev-parse', `refs/heads/${work.branch}`], { cwd: root });
const baseRef = (work) => (work.github ? `refs/remotes/origin/${work.into}` : `refs/heads/${work.into}`);
const baseOf = (root, work) => git(['rev-parse', baseRef(work)], { cwd: root });
function riskyFiles(root, work, settings) {
  const files = git(['diff', '-z', '--name-only', '--no-renames', `${baseRef(work)}...${work.branch}`], { cwd: root }).split('\0').filter(Boolean); // -z: else git writes "é" as a code
  return files.filter((f) => settings.riskyPlaces.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p || f.startsWith(`${p}/`))));
}
const openQuestions = (root, id) => memory(root).filter((e) => e.kind === 'question' && !e.answered && (id === undefined || e.work === id));
/**
 * What the person said about this work. A no holds until the content changed, or until that very question got a yes.
 * A yes covers the risky files that were there when it was given; a later no takes back those that were there then.
 */
function answersOf(root, work) {
  const all = memory(root).filter((e) => e.kind === 'question' && e.work === work.id && e.answered).sort((a, b) => a.answered.localeCompare(b.answered));
  const same = (a, b) => oneLine(a.text).toLowerCase() === oneLine(b.text).toLowerCase(), covered = new Set();
  for (const e of all) for (const f of JSON.parse(e.covers ?? '[]')) if (e.said === 'yes') covered.add(f); else covered.delete(f);
  const noes = all.filter((e, i) => e.said === 'no' && !all.slice(i + 1).some((later) => later.said === 'yes' && same(e, later)));
  const tree = noes.length ? treeOf(root, work.branch) : null;
  return { covered, refused: noes.filter((e) => e.tree === tree) };
}
/** The risky files of the change that no yes covers. */
function notCovered(root, work, settings) {
  const { covered } = answersOf(root, work);
  return riskyFiles(root, work, settings).filter((f) => !covered.has(f));
}
const treeOf = (root, commit) => git(['rev-parse', `${commit}^{tree}`], { cwd: root, may: true });
/** A risky place that lands on the checker's word alone: always shown to the person. */
function letThrough(root, work, settings) {
  const why = work.verdicts.at(-1)?.risk, risky = why ? notCovered(root, work, settings) : [];
  return risky.length ? `${risky.join(', ')}: ${why}` : undefined;
}
function missing(root, work, settings) {
  const out = [], head = headOf(root, work), base = baseOf(root, work);
  const proof = work.proofs.at(-1), verdict = work.verdicts.at(-1);
  if (head === git(['merge-base', head, base], { cwd: root })) return ['nothing is committed on its branch yet'];
  if (work.github && work.pushed?.head !== head) out.push(`its last commit is not on GitHub: omni built ${work.id}`);
  if (!proof || proof.head !== head) out.push(`its last commit is not proven: omni prove ${work.id}`);
  else if (!proof.ok) out.push('the proof failed: repair, then prove again');
  else if (proof.base !== base) out.push(`${work.into} moved since the proof: omni prove ${work.id}`);
  if (!verdict || verdict.head !== head) out.push(`its last commit is not checked: omni check ${work.id}`);
  else if (verdict.result === 'fail') out.push('the checker said fail: repair, then prove and check again');
  else {
    const risky = notCovered(root, work, settings);
    if (risky.length && !verdict.risk) out.push(`it touches ${risky.join(', ')}: ask the person, or have the checker say why no decision is needed (--risk)`);
  }
  for (const refused of answersOf(root, work).refused) out.push(`the person said no: ${refused.text} Answer: ${refused.answer} Change it, then prove and check again, or: omni drop ${work.id}`);
  for (const q of openQuestions(root, work.id)) out.push(`it waits for an answer: ${q.text}`);
  return out;
}

// ---- time

/** Idea to merged, without the time a person took to answer. */
function took(root, work, entries = memory(root)) {
  const waits = entries.filter((e) => e.kind === 'question' && e.work === work.id).map((e) => [e.at, e.answered ?? work.ended ?? now()]).sort();
  let waited = 0, end = '';
  for (const [a, b] of waits) { const from = a > end ? a : end; if (b > from) { waited += seconds(from, b); end = b; } }
  return { work: Math.max(0, seconds(work.started, work.ended ?? now()) - waited), waited };
}
const BUDGET = 3600;
const median = (n) => { const s = [...n].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
function begin(work, step) { finish(work); work.steps.push({ step, start: now() }); work.state = step; }
function finish(work) { const last = work.steps.at(-1); if (last && !last.stop) last.stop = now(); }

function clean(root, work) {
  for (const dir of [work.id, `${work.id}-check`]) {
    if (existsSync(at(root, 'copies', dir))) git(['worktree', 'remove', '--force', at(root, 'copies', dir)], { cwd: root, may: true });
    rmSync(at(root, 'copies', dir), { recursive: true, force: true });
  }
  git(['worktree', 'prune'], { cwd: root, may: true });
  git(['branch', '-D', work.branch], { cwd: root, may: true });
  for (const ref of [`refs/omni/${work.id}`, `refs/remotes/origin/${work.branch}`]) git(['update-ref', '-d', ref], { cwd: root, may: true });
}

const NOT_ASKED = 'A risky place, let through on the checker\'s reason:';
const shown = (passed) => (passed ? `\n  ${NOT_ASKED} ${passed}` : '');
const excludeFile = (root) => git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], { cwd: root });
const HIDDEN = '/.omni/';

function landed(root, work, commit, passed) {
  finish(work);
  Object.assign(work, { state: 'merged', ended: now(), merged: commit, let: passed });
  save(root, work);
  clean(root, work);
  const { work: spent } = took(root, work);
  const joins = git(['rev-list', '--parents', '-1', commit], { cwd: root }).split(' ').length > 2;
  return [`Merged: ${work.idea}`, `Time: ${length(spent)}. Target: 1 hour, ${spent <= BUDGET ? 'met' : 'MISSED'}. Full test runs: ${work.proofs.length}.`, ...(passed ? [`${NOT_ASKED} ${passed}`] : []), `To undo: git revert ${joins ? '-m 1 ' : ''}${commit.slice(0, 10)}`];
}

function mergeOnGitHub(root, work, settings, complete) {
  const notes = [];
  if (!work.pull) complete(); // says what is missing
  // A person may have landed it on GitHub already: then there is nothing left to ask.
  const seen = must(hub(work.github, 'GET', `/pulls/${work.pull.number}`), 'show the pull request');
  let passed, commit = seen.merged ? seen.merge_commit_sha : null;
  if (commit) notes.push('A person landed it on GitHub.');
  else {
    complete();
    const { landed: byPerson, alreadyRed = [] } = pullReady(root, work);
    if (byPerson) { commit = byPerson; notes.push('A person landed it on GitHub.'); }
    else {
      complete(); // the wait may have been long: is it still what was proven?
      passed = letThrough(root, work, settings);
      commit = landPull(root, work);
      if (alreadyRed.length) notes.push(`Red on ${work.into} before this change too: ${alreadyRed.join(', ')}.`);
    }
  }
  fetchBase(root, work);
  const proof = work.proofs.at(-1);
  if (!proof?.lands || treeOf(root, commit) !== treeOf(root, proof.lands)) notes.push(`What landed is not exactly what was proven: something else came in with it. Run the tests on ${work.into} now.`);
  notes.push(...deletePushed(root, work));
  if (git(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root, may: true }) === work.into && git(['merge', '-q', '--ff-only', baseRef(work)], { cwd: root, may: true }) === null) notes.push('The person has changes of their own in the project folder: it was left as it is, without this change.');
  return [...landed(root, work, commit, passed), ...notes];
}

// ---- the commands

const COMMANDS = {
  scan(args) {
    const { flags } = parse(args, { try: false });
    const root = project(), found = scan(root), c = found.commands, out = [];
    const from = c.from ? `, from ${c.from}` : '';
    out.push(`Files: ${found.files}`);
    for (const k of ['setup', 'build', 'test']) out.push(`${k}: ${c[k] ? c[k] + from : 'not known'}`);
    out.push(`Lands on: ${found.lands.branch}${found.lands.remote ? ', by pull request on its remote' : ', on this machine only'}`);
    if (found.lands.lastTitles.length) out.push(`Last changes: ${found.lands.lastTitles.join(' | ')}`);
    out.push(`Rules already written: ${found.rules.join(', ') || 'none found'}`);
    out.push('Risky places:', ...(found.risky.length ? found.risky.map(([p, ask]) => `- ${p}: ${ask}`) : ['- none found']));
    out.push('Ask a person before (to confirm):', ...found.askBefore.map((a) => `- ${a}`));
    if (flags.try) {
      if (!git(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root, may: true })) out.push('Tried: nothing, there is no commit yet');
      else {
        const runs = inCopy(root, 'HEAD', (dir) => runAll([['setup', c.setup], ['build', c.build], ['test', c.test]], dir));
        out.push('Tried in a separate copy:', ...(runs.length ? showRuns(runs) : ['nothing to run']));
      }
    }
    return out;
  },

  init(args) {
    const { flags } = parse(args, { 'ask-before': [], build: '', test: '', setup: '', risky: [] });
    const root = project();
    if (existsSync(at(root, 'settings.json'))) refuse('Omni Loop is set up here already: change .omni/settings.json');
    if (existsSync(at(root))) refuse('there is a .omni folder already, and it is not ours: nothing was written');
    if (!flags['ask-before']?.length) refuse('say what the person confirmed: --ask-before "<text>", once for each');
    const found = scan(root), pick = (k) => (flags[k] === undefined ? found.commands[k] : flags[k] === 'none' ? null : flags[k]);
    const file = excludeFile(root), before = text(file);
    if (!before.split('\n').includes(HIDDEN)) write(file, `${before}${before && !before.endsWith('\n') ? '\n' : ''}${HIDDEN}\n`);
    write(at(root, 'settings.json'), { decides: ['you'], askBefore: flags['ask-before'], setup: pick('setup'), build: pick('build'), test: pick('test'), riskyPlaces: flags.risky ?? found.risky.map(([p]) => p) });
    return ['Set up. The settings are in .omni/settings.json. The folder stays on this machine: git does not see it.'];
  },

  set(args) {
    const root = project(), settings = settingsOf(root), [key, command] = args;
    if (!['build', 'test', 'setup'].includes(key) || !command) refuse('say which: omni set <build|test|setup> "<command>"');
    write(at(root, 'settings.json'), { ...settings, [key]: command === 'none' ? null : command });
    return [`${key}: ${command}`];
  },

  start() {
    const root = project(), settings = settingsOf(root), entries = memory(root), all = works(root), open = all.filter((w) => !w.ended);
    const some = (kind) => entries.filter((e) => e.kind === kind);
    const lines = (found, show) => (found.length ? found.map(show) : ['- none']);
    return [
      '# Handover', text(at(root, 'handover.md')).trim() || 'none',
      '', '# Ask a person before', ...settings.askBefore.map((a) => `- ${a}`),
      '', '# Commands', ...['setup', 'build', 'test'].map((k) => `- ${k}: ${settings[k] ?? 'not known'}`),
      '', '# Corrections: always follow these', ...lines(some('correction'), (e) => `- ${e.text} [${e.id}]`),
      '', '# Last decisions', ...lines(some('decision').slice(-15), (e) => `- ${e.text} (${e.by}, ${hour(e.at)}) [${e.id}]${e.why ? ` Because: ${e.why}` : ''}`),
      '', '# Questions open', ...lines(openQuestions(root), (e) => `- ${e.text} Advice: ${e.advice}${e.work ? ` For: ${e.work}` : ''} [${e.id}]`),
      '', '# Work open', ...lines(open, (w) => `- ${w.id}: ${w.idea} Done when: ${w.done} Step: ${w.state}, since ${hour(w.steps.at(-1).start)}. Copy: ${at(root, 'copies', w.id)}\n  Missing: ${missing(root, w, settings).join('; ') || `nothing: omni merge ${w.id}`}`),
    ];
  },

  status() {
    const root = project();
    const settings = settingsOf(root), entries = memory(root), all = works(root), open = all.filter((w) => !w.ended), landed = all.filter((w) => w.state === 'merged');
    const questions = openQuestions(root), waits = open.filter((w) => w.waits), out = [];
    if (questions.length || waits.length) out.push('Needs you:', ...questions.map((q) => `- ${q.text} My advice: ${q.advice}`), ...waits.map((w) => `- ${w.idea}: ${w.waits}`));
    else out.push('You have nothing to do.');
    if (open.length) out.push('Running:', ...open.map((w) => `- ${w.idea} (${w.state}, for ${length(took(root, w, entries).work)})${shown(letThrough(root, w, settings))}`));
    if (landed.length) {
      const last = landed.sort((a, b) => a.ended.localeCompare(b.ended)).slice(-5), middle = median(last.map((w) => took(root, w, entries).work));
      out.push('Landed:', ...last.map((w) => `- ${w.idea} (${hour(w.ended)}, in ${length(took(root, w, entries).work)})${shown(w.let)}`));
      out.push(`Time from idea to merged: ${length(middle)}, the middle of the last ${last.length}. Target: 1 hour, ${middle <= BUDGET ? 'met' : 'MISSED'}.`);
    }
    return out;
  },

  idea(args) {
    const { flags, rest: [idea] } = parse(args, { done: '' });
    const root = project();
    settingsOf(root);
    if (!idea?.trim() || !flags.done?.trim()) refuse('say the idea, and how we will know it is done: omni idea "<idea>" --done "<how we know>"');
    if (SECRET.test(`${idea}\n${flags.done}`)) refuse('this looks like a password or a key: say the idea without it. It would be in the name of the branch');
    let into, github;
    if (git(['remote'], { cwd: root })) {
      github = addressOf(root);
      const repo = must(hub(github, 'GET', ''), 'show this project. Nothing was started');
      if (!repo.permissions?.push) refuse('this account may not push to this project on GitHub. Nothing was started');
      into = repo.default_branch;
      fetchBase(root, { github, into });
    } else if (!git(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root, may: true })) git(['commit', '-q', '--allow-empty', '-m', 'First commit'], { cwd: root });
    const base = slug(idea);
    let id = base;
    for (let n = 2; existsSync(recordFile(root, id)) || git(['rev-parse', '-q', '--verify', `refs/heads/omni/${id}`], { cwd: root, may: true }); n++) id = `${base}-${n}`;
    into ??= defaultBranch(root);
    const work = { id, idea: oneLine(idea), done: oneLine(flags.done), branch: `omni/${id}`, into, github, started: now(), state: 'build', steps: [], proofs: [], verdicts: [] };
    git(['worktree', 'add', '-q', '--no-track', '-b', work.branch, at(root, 'copies', id), baseRef(work)], { cwd: root });
    begin(work, 'build');
    save(root, work);
    return [`Work: ${id}`, `Copy: ${at(root, 'copies', id)}`, `Branch: ${work.branch}`];
  },

  built(args) {
    const { flags, rest: [id] } = parse(args, { title: '', body: '', 'no-secret': '' });
    const { 'no-secret': notSecret, ...words } = flags, root = project(), settings = settingsOf(root), work = workOf(root, id), copy = at(root, 'copies', id);
    const left = git(['status', '--porcelain'], { cwd: copy });
    if (left) refuse(`not everything is committed in the copy:\n${left}`);
    if (headOf(root, work) === git(['merge-base', work.branch, baseRef(work)], { cwd: root })) refuse('nothing is committed on its branch yet');
    // Every commit is read: a file added then taken out again would still leave with the branch.
    const ours = git(['log', '--cc', '--format=', '--name-only', `${baseRef(work)}..${work.branch}`, '--', '.omni'], { cwd: root });
    if (ours) refuse(`the .omni folder never leaves this machine. Take it out of every commit of the branch: ${[...new Set(ours.split('\n'))].join(', ')}`);
    if (work.github) {
      const head = headOf(root, work), path = '/pulls', said = work.pull ? words : { title: work.idea, body: `${work.idea}\n\nDone when: ${work.done}`, ...words };
      if (SECRET.test(Object.values(said).join('\n'))) refuse('this looks like a password or a key: it never goes in a pull request. Give a --title and a --body without it');
      // What is pushed cannot be taken back. Read again each time: a repair may have brought one in.
      const known = settings.notSecret ?? [], secrets = [...secretsIn(root, work)].filter(([id]) => !known.includes(id));
      if (secrets.length && !notSecret?.trim()) refuse(`this looks like a password or a key, and what is pushed cannot be taken back. Nothing was sent:\n${secrets.map(([, where]) => `- ${where}`).join('\n')}\nTake it out of every commit, not only the last. If it is no secret, ask the person, then: omni built ${id} --no-secret "<their words>"`);
      if (secrets.length) {
        remember(root, 'decision', `Not a secret: ${secrets.map(([, where]) => where).join('; ')}. Answer: ${notSecret}`, { by: 'person', work: id });
        write(at(root, 'settings.json'), { ...settings, notSecret: [...known, ...secrets.map(([id]) => id)] });
      }
      if (work.pushed?.head !== head) git(['push', '-q', 'origin', `refs/heads/${work.branch}`], { cwd: root });
      if (work.pushed?.head !== head) work.pushed = { head, at: now() };
      if (work.pull) { if (words.title || words.body) must(hub(work.github, 'PATCH', `${path}/${work.pull.number}`, said), 'change the pull request'); }
      else {
        // Opened now, so that the project's own checks run beside ours.
        const opened = hub(work.github, 'POST', path, { ...said, head: work.branch, base: work.into });
        const [there] = opened.ok ? [opened.data] : hub(work.github, 'GET', `${path}?state=open&head=${work.github.repo.split('/')[0]}:${work.branch}`).data ?? [];
        const pull = there ?? must(opened, 'open the pull request');
        work.pull = { number: pull.number, url: pull.html_url };
      }
      delete work.waits;
    }
    begin(work, 'prove and check');
    save(root, work);
    return [`Ready to prove and check: ${git(['rev-parse', '--short', work.branch], { cwd: root })}`, ...(work.pull ? [`Pull request: ${work.pull.url}`] : [])];
  },

  prove([id]) {
    const root = project(), settings = settingsOf(root), work = workOf(root, id);
    if (!settings.test) refuse('no test command is known, so nothing can be proven. The change must bring a test and a way to run it, then: omni set test "<command>"');
    fetchBase(root, work);
    const head = headOf(root, work), base = baseOf(root, work);
    if (head === git(['merge-base', head, base], { cwd: root })) refuse('nothing is committed on its branch yet');
    const start = now();
    const result = inCopy(root, base, (dir) => {
      const joined = git(['merge', '-q', '--no-ff', '-m', work.idea, head], { cwd: dir, may: true });
      if (joined === null) return { runs: [{ name: 'join', command: `merge into ${work.into}`, ok: false, seconds: 0, end: `It conflicts with ${work.into}. Merge ${baseRef(work).replace(/^refs\/(heads|remotes)\//, '')} into ${work.branch} in the copy, and prove again.` }] };
      const lands = git(['rev-parse', 'HEAD'], { cwd: dir });
      git(['update-ref', `refs/omni/${id}`, lands], { cwd: root });
      return { lands, runs: runAll([['setup', settings.setup], ['build', settings.build], ['test', settings.test]], dir) };
    });
    const proof = { head, base, lands: result.lands ?? null, ok: result.runs.every((r) => r.ok), start, stop: now(), runs: result.runs };
    const latest = workOf(root, id); // the checker may have written its verdict meanwhile
    latest.proofs.push(proof);
    save(root, latest);
    return { lines: [`${proof.ok ? 'PROVEN' : 'NOT PROVEN'}: ${work.idea}`, ...showRuns(result.runs)], code: proof.ok ? 0 : 1 };
  },

  check([id]) {
    const root = project(), settings = settingsOf(root), work = workOf(root, id), dir = at(root, 'copies', `${id}-check`);
    if (existsSync(dir)) git(['worktree', 'remove', '--force', dir], { cwd: root, may: true });
    rmSync(dir, { recursive: true, force: true });
    git(['worktree', 'prune'], { cwd: root });
    git(['worktree', 'add', '-q', '--detach', dir, headOf(root, work)], { cwd: root });
    const risky = riskyFiles(root, work, settings);
    return [
      `Asked: ${work.idea}`, `Done when: ${work.done}`, `Your copy: ${dir}`, `The change: git diff ${baseRef(work).replace(/^refs\/(heads|remotes)\//, '')}...HEAD`,
      ...['setup', 'build', 'test'].filter((k) => settings[k]).map((k) => `${k}: ${settings[k]}`),
      'Ask a person before:', ...settings.askBefore.map((a) => `- ${a}`),
      ...(risky.length ? ['Risky places it touches:', ...risky.map((f) => `- ${f}`)] : []),
    ];
  },

  verdict(args) {
    const { flags, rest: [id, result] } = parse(args, { saw: '', risk: '' });
    const root = project(), work = workOf(root, id), dir = at(root, 'copies', `${id}-check`);
    if (!['pass', 'fail'].includes(result)) refuse('say pass or fail');
    if (!flags.saw?.trim()) refuse('say what you ran and what you saw: --saw "<what>"');
    if (!existsSync(dir)) refuse(`nobody is checking it. First: omni check ${id}`);
    const head = git(['rev-parse', 'HEAD'], { cwd: dir });
    if (head !== headOf(root, work)) refuse(`the branch moved while you checked. Again: omni check ${id}`);
    work.verdicts.push({ head, result, saw: oneLine(flags.saw), risk: flags.risk ? oneLine(flags.risk) : null, at: now() });
    if (result === 'fail') begin(work, 'build');
    save(root, work);
    git(['worktree', 'remove', '--force', dir], { cwd: root, may: true });
    return [`Written: ${result}`];
  },

  merge([id]) {
    const root = project(), settings = settingsOf(root), work = workOf(root, id);
    const complete = () => { fetchBase(root, work); const gaps = missing(root, work, settings); if (gaps.length) refuse(`not yet:\n${gaps.map((g) => `- ${g}`).join('\n')}`); };
    if (work.github) return mergeOnGitHub(root, work, settings, complete);
    complete();
    const passed = letThrough(root, work, settings); // read before it lands: after, there is no difference left
    const { lands, base } = work.proofs.at(-1); // what lands is the very commit that was proven
    if (git(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root, may: true }) === work.into) git(['merge', '-q', '--ff-only', lands], { cwd: root });
    else git(['update-ref', `refs/heads/${work.into}`, lands, base], { cwd: root });
    return landed(root, work, lands, passed);
  },

  drop([id]) {
    const root = project(), work = workOf(root, id), head = headOf(root, work);
    if (work.pull) must(hub(work.github, 'PATCH', `/pulls/${work.pull.number}`, { state: 'closed' }), 'close the pull request');
    const stays = deletePushed(root, work);
    finish(work);
    Object.assign(work, { state: 'dropped', ended: now(), head });
    save(root, work);
    clean(root, work);
    return [`Dropped: ${work.idea}`, `Its last commit was ${head.slice(0, 10)}`, ...(work.pull ? [`Closed: ${work.pull.url}`] : []), ...stays];
  },

  ask(args) {
    const { flags, rest: [question] } = parse(args, { advice: '', work: '' });
    const root = project();
    settingsOf(root);
    if (!flags.advice?.trim()) refuse('a question comes with its advice: --advice "<what you would do, and why>"');
    if (flags.work) workOf(root, flags.work);
    return [`Question: ${remember(root, 'question', question, { work: flags.work, advice: flags.advice })}`];
  },

  answer([id, said, words]) {
    const root = project(), found = memory(root).find((e) => e.id === id && e.kind === 'question');
    if (!found) refuse(`no question called ${id ?? '(nothing)'}`);
    if (found.answered) refuse('it is answered already');
    if (!['yes', 'no'].includes(said)) refuse('say yes or no, then their words: yes when it may land as it is, no when it may not');
    if (!words?.trim()) refuse('say the answer, in their own words');
    const work = found.work && workOf(root, found.work, false);
    remember(root, 'decision', `${found.text} Answer: ${words}`, { by: 'person', work: found.work });
    writeEntry(root, { ...found, answered: now(), said, answer: words, ...(work && !work.ended ? { tree: treeOf(root, work.branch), covers: JSON.stringify(riskyFiles(root, work, settingsOf(root))) } : {}) });
    return ['Written, with the decision.'];
  },

  remember(args) {
    const { flags, rest: [kind, words] } = parse(args, { why: '', by: '' });
    const root = project();
    settingsOf(root);
    if (!['decision', 'correction'].includes(kind)) refuse('say decision or correction');
    if (flags.by && flags.by !== 'person') refuse('--by takes "person", for their own words. Leave it out for yours');
    return [`Written: ${remember(root, kind, words, { by: flags.by ?? (kind === 'correction' ? 'person' : 'supervisor'), why: flags.why })}`];
  },

  forget([id]) {
    const root = project();
    if (!memory(root).some((e) => e.id === id)) refuse(`nothing called ${id ?? '(nothing)'} in the memory`);
    rmSync(at(root, 'memory', `${id}.md`));
    return [`Forgotten: ${id}`];
  },

  handover([words]) {
    const root = project();
    settingsOf(root);
    if (!words?.trim()) refuse('say what the next session must know');
    if (SECRET.test(words)) refuse('this looks like a password or a key: it never goes in the memory');
    write(at(root, 'handover.md'), `${words.trim()}\n`);
    return ['Written.'];
  },

  remove(args) {
    const { flags } = parse(args, { yes: false });
    const root = project();
    settingsOf(root); // never a folder that is not ours
    const all = works(root), open = all.filter((w) => !w.ended), pulls = open.filter((w) => w.pull).map((w) => `- ${w.pull.url}`);
    const stay = pulls.length ? `\nThese pull requests stay open on GitHub:\n${pulls.join('\n')}` : '';
    if (!flags.yes) refuse(`this deletes the .omni folder: ${memory(root).length} memory entries, ${all.length} records of work${open.length ? `, and work not merged:\n${open.map((w) => `- ${w.idea}`).join('\n')}` : ''}\nYour own files and what was merged stay.${stay}\nTo do it: omni remove --yes`);
    for (const work of open) clean(root, work);
    // The copy of a proof whose terminal was closed is still there.
    for (const [, dir] of git(['worktree', 'list', '--porcelain'], { cwd: root }).matchAll(/^worktree (.*[\\/]omni-[^\\/]+[\\/]copy)$/gm)) rmSync(dirname(dir), { recursive: true, force: true });
    rmSync(at(root), { recursive: true, force: true });
    git(['worktree', 'prune'], { cwd: root });
    const file = excludeFile(root);
    const rest = text(file).split('\n').filter((l) => l !== HIDDEN).join('\n');
    if (rest) write(file, rest);
    else rmSync(file, { force: true });
    return [`Removed. Your files and what was merged are untouched.${stay}`];
  },

  help: () => [HELP],
};

try {
  const [name = 'help', ...args] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, name)) refuse(`no command ${name}. See: omni help`);
  const result = COMMANDS[name](args);
  const { lines, code } = Array.isArray(result) ? { lines: result, code: 0 } : result;
  console.log(lines.join('\n'));
  process.exitCode = code;
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  console.error(`Refused: ${error.message}`);
  process.exitCode = 2;
}

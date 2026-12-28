#!/usr/bin/env node
// Omni Loop: the supervisor's hands. One file, no dependency, no server. `node omni.mjs help` lists the commands.
// Everything it keeps is in the project's `.omni/` folder, as plain files hidden from git on this machine only.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

const HELP = `omni <command>, run from inside the project

  scan [--try]                        what the project is, with the proof; --try runs its commands in a separate copy
  init --ask-before <text>...         write the settings, once the person confirmed the list
       [--build c] [--test c] [--setup c] [--risky path]...
  set <build|test|setup> <command>    change one command; "none" when there is none
  start [--wait] [--carry-on]         all a new session needs to carry on; --wait until another session is silent, --carry-on without waiting
  status                              the same, for the person
  idea "<idea>" --done "<how we know>"   open a piece of work: its branch, its copy, its clock
  built <work> [--title t] [--body b] [--no-secret "<the person's words>"]
                                      the builder is done: ready to prove; on GitHub, pushes it and opens its pull request
  prove <work>                        run setup, build and test on exactly what would land
  check <work>                        a separate copy for the checker, and what it must read
  verdict <work> <pass|fail> --saw "<what was run and seen>" [--risk "<why no decision is needed>"]
          [--respects "<answer>: <how the change respects that no>"]...
  merge <work>                        land it, when the proof is there; on GitHub, waits for the project's own checks first
  drop <work>                         give a piece of work up
  ask "<question>" --advice "<advice>" [--work <work>]     a decision only a person can take
  answer <question> <yes|no> "<their words>"   yes: it may land as it is; no: not before it changed. Again: takes the first one back
  answers                             each no of the person that stands
  remember <decision|correction> "<text>" [--why "<why>"] [--by person]
  forget <entry>
  handover "<what the next session must know>"
  keep <yes|no> "<their words>"       keep the notes and unfinished work on a branch of the project too, for a machine that is thrown away
  save [--no-secret "<the person's words>"]  send them now
  remove --yes                        take Omni Loop out of the project`;

class Refused extends Error {}
const refuse = (text) => { throw new Refused(text); };

// ---- small things

const now = () => new Date().toISOString();
const seconds = (from, to) => (Date.parse(to) - Date.parse(from)) / 1000;
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** Null when it is not there, or was just taken away by another command. */
const readIf = (file, as = 'utf8') => { try { return readFileSync(file, as); } catch (error) { if (error.code !== 'ENOENT') throw error; return null; } };
const text = (file) => readIf(file) ?? '';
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

function git(args, { cwd = process.cwd(), may = false, env = {}, why = false, input } = {}) {
  const run = spawnSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', ...env } });
  if (why) return { ok: run.status === 0, why: oneLine((run.stderr || String(run.error ?? '')).replace(/^(remote|To|hint):?.*$/gm, '')).slice(0, 300) };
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
/** Read and written in one go: another command may change them too. */
const change = (root, to) => write(at(root, 'settings.json'), to(settingsOf(root)));
const recordFile = (root, id) => at(root, 'work', `${id}.json`);
const list = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => !f.endsWith('.new')).sort() : []);
const works = (root) => list(at(root, 'work')).map((f) => read(at(root, 'work', f))).sort((a, b) => a.started.localeCompare(b.started));
const asRead = new WeakMap();
/** Never over what another command, or another machine, wrote since it was read. */
function save(root, work) {
  const file = recordFile(root, work.id), before = asRead.get(work);
  if (before !== undefined && text(file) !== before) refuse(`${work.id} changed while this ran: nothing was written. Run the same again`);
  write(file, work);
  asRead.set(work, text(file));
}
function workOf(root, id, open = true) {
  if (!id || !/^[a-z0-9-]+$/.test(id) || !existsSync(recordFile(root, id))) refuse(`no work called ${id ?? '(nothing)'}. See: omni status`);
  const before = text(recordFile(root, id)), work = JSON.parse(before);
  asRead.set(work, before);
  if (open && work.ended) refuse(`${id} is ${work.state} already`);
  if (open && !isMine(root, work)) refuse(`another session carries on with ${id} since ${hour(work.taken ?? work.started)}. Stop the work on it here, and its agents. What was made here and not sent stays in its copy. omni start takes it back once that session gives no sign any more`);
  return work;
}

/** What was written in it meanwhile. */
function again(root, work) { const before = text(recordFile(root, work.id)); Object.assign(work, JSON.parse(before)); asRead.set(work, before); }

// A memory entry is one small text file, so that git can merge what several people wrote.
const KINDS = ['decision', 'correction', 'question'];
const SECRET = /(?<![A-Za-z0-9])(?:gh[pousr]_\w{20,}|github_pat_\w+|AKIA[0-9A-Z]{16}\b|sk-[\w-]{20,}|sk_live_\w{16,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{35}|glpat-[\w-]{20,}|npm_\w{36})|-----BEGIN [A-Z ]*PRIVATE KEY|:\/\/[^/\s:@]*:[^/\s@]+@/;
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$|dist$)[^/]+)?|id_(rsa|dsa|ecdsa|ed25519))$/;
const masked = (words) => words.replace(new RegExp(SECRET, 'g'), '(a key)');
const digest = (words, size) => createHash('sha256').update(words).digest('hex').slice(0, size);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
function entry(file, root) {
  const [head, ...body] = text(at(root, 'memory', file)).split('\n\n');
  const fields = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  return { id: file.replace(/\.md$/, ''), ...fields, text: body.join('\n\n').trim() };
}
const memory = (root) => list(at(root, 'memory')).map((f) => entry(f, root)).filter((e) => e.at).sort((a, b) => a.at.localeCompare(b.at));
function writeEntry(root, { id, text: words, ...fields }) {
  const all = Object.entries(fields).filter(([, v]) => v !== undefined);
  if ([words, ...all.map(([, v]) => v)].some((v) => SECRET.test(v))) refuse('this looks like a password or a key: it never goes in the memory');
  write(at(root, 'memory', `${id}.md`), `${all.map(([k, v]) => `${k}: ${oneLine(v)}`).join('\n')}\n\n${words.trim()}\n`);
}
/** Two machines cannot see each other's names: there, the whole text makes the name, and not only its first words. */
const nameFor = (words, more = '') => `${slug(words)}${thrownAway() ? `-${digest(`${oneLine(words).toLowerCase()}\n${more}`, 6)}` : ''}`;
/** Never a name that was used: an answer keeps the one of its question. */
function freeName(root, base) {
  const taken = new Set([...list(at(root, 'memory')), ...list(at(root, 'answers'))].map((f) => f.split('.')[0]));
  for (let n = 1, id = base; ; id = `${base}-${++n}`) if (!taken.has(id)) return id;
}
function remember(root, kind, words, fields = {}) {
  if (!words?.trim()) refuse(`say the ${kind}`);
  const id = freeName(root, `${kind}-${nameFor(words)}`);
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
    return { from: 'package.json', setup, build: s.build ? `${pm} run build` : null, test: real ? `${pm} run test` : nodeTests(root) };
  }
  if (has('Cargo.toml')) return { from: 'Cargo.toml', setup: null, build: 'cargo build', test: 'cargo test' };
  if (has('go.mod')) return { from: 'go.mod', setup: null, build: 'go build ./...', test: 'go test ./...' };
  if (has('Makefile')) {
    const target = (t) => (new RegExp(`^${t}:`, 'm').test(text(join(root, 'Makefile'))) ? `make ${t}` : null);
    return { from: 'Makefile', setup: null, build: target('build'), test: target('test') };
  }
  if (/\[tool\.pytest|pytest/.test(text(join(root, 'pyproject.toml'))) || has('pytest.ini')) return { from: 'pyproject.toml or pytest.ini', setup: null, build: null, test: 'python3 -m pytest' };
  const test = nodeTests(root);
  return { from: test && 'its test files', setup: null, build: null, test };
}
/** Tests written for node itself need no script to run. */
function nodeTests(root) {
  const files = (git(['ls-files', '-z', '--', '*.js', '*.mjs', '*.cjs'], { cwd: root, may: true }) ?? '').split('\0').filter((f) => /(^|\/)(test\/.+|test|test-[^/]+|[^/]+[._-]test)\.[cm]?js$/.test(f));
  return files.slice(0, 50).some((f) => /['"]node:test['"]/.test(text(join(root, f)))) ? 'node --test' : null;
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
    runs.push({ name, command: masked(command), ok, seconds: Math.round(seconds(from, now()) * 10) / 10, end: masked(`${run.stdout ?? ''}${run.stderr ?? ''}${run.error ? run.error.message : ''}`.trim().split('\n').slice(-15).join('\n')) });
    if (!ok) break;
  }
  return runs;
}
/** One copy of ours, and only that one: the person may have copies of their own. */
function dropCopy(root, dir) {
  rmSync(dir, { recursive: true, force: true });
  git(['worktree', 'remove', '-f', '-f', dir], { cwd: root, may: true });
}
/** A copy outside the project, so that nothing left beside the code can help it pass. */
function inCopy(root, commit, job) {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'omni-'))), 'copy');
  // Written down first: if the terminal closes now, `remove` knows that this folder is ours.
  const note = existsSync(at(root, 'settings.json')) && at(root, 'running', basename(dirname(dir)));
  if (note) write(note, dir);
  try {
    git(['worktree', 'add', '-q', '--detach', dir, commit], { cwd: root });
    return job(dir);
  } finally {
    dropCopy(root, dir);
    rmSync(dirname(dir), { recursive: true, force: true });
    if (note) rmSync(note, { force: true });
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
  const seen = git(['rev-parse', '-q', '--verify', `refs/remotes/origin/${work.branch}`], { cwd: root, may: true });
  const sent = work.pushed?.head, known = seen && isIn(root, seen, headRef(work)) && !(sent && isIn(root, seen, sent)) ? seen : sent ?? (seen && isIn(root, seen, headRef(work)) ? seen : null);
  if (!known) return [];
  const ref = `refs/heads/${work.branch}`, there = () => git(['ls-remote', 'origin', ref], { cwd: root, may: true })?.split('\t')[0];
  if (git(['push', '-q', `--force-with-lease=${work.branch}:${known}`, 'origin', `:${ref}`], { cwd: root, may: true }) !== null) return [];
  const now = there();
  if (now === '') return [];
  if (now === known && hub(work.github, 'DELETE', `/git/${ref}`).ok) return [];
  return [now && now !== known ? `Its branch ${work.branch} stays on GitHub: someone else pushed to it.` : `Its branch ${work.branch} stays on GitHub: this machine may not delete it.`];
}

/** What waits its turn may still write there: then what is there is read again. Node's own retries do not. */
function deleteAll(dir) {
  for (const from = Date.now(); ; pause(0.02)) {
    try { rmSync(dir, { recursive: true, force: true }); return; } catch (error) { if (error.code !== 'ENOTEMPTY' || Date.now() - from > 10_000) throw error; }
  }
}
/** The end of a piece of work, once nothing is being sent: a sending on its way would bring its branch back. */
function inTurn(root, job) {
  let begun = false;
  const begin = () => { begun = true; return job(); };
  try { return keeps(root) ? alone(root, begin) : begin(); } catch (error) { if (begun || !(error instanceof Refused) || !keeps(root)) throw error; return job(); }
}

/**
 * Reads all that the branch would send, commit by commit: a file added then taken out again still leaves with it.
 * Says what looks like a password or a key, and which files of `.omni` are in it. A file of secrets counts line by line.
 */
function readBranch(root, work) {
  const secrets = new Map(), ours = new Set(), range = `${baseRef(work)}..${headRef(work)}`;
  const log = (...args) => git(['-c', 'core.quotepath=false', '-c', 'log.showRoot=true', '-c', 'i18n.logOutputEncoding=UTF-8', 'log', '--no-color', '--no-show-signature', ...args, range], { cwd: root });
  const add = (commit, file, what) => { const id = digest(`${file}\n${what}`, 16); if (!secrets.has(id)) secrets.set(id, `${masked(file)}, in commit ${commit}`); };
  const look = (commit, file, line) => { for (const [what] of line.replaceAll('\0', '').matchAll(new RegExp(SECRET, 'g'))) add(commit, file, what); };
  let commit, file = null, inside; // inside the changed lines of a file, or in what git writes above them
  for (const one of log('-z', '--format=%h%n%an %ae %cn %ce%n%B').split('\0')) look(one.split('\n')[0], 'the message', one);
  for (const line of log('-p', '--cc', '--text', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none', '--src-prefix=a/', '--dst-prefix=b/', '--format=%x01%h').split('\n')) {
    if (line[0] === '\x01') { commit = line.slice(1); file = null; inside = false; }
    else if (/^diff --(git|cc) /.test(line)) { // an empty file has nothing but this line
      file = null; inside = false;
      look(commit, 'the name of a file', line);
      const own = /^diff --(?:git .* "?b\/|cc "?)(\.omni(?:\/.*?)?)"?$/.exec(line)?.[1];
      if (own) ours.add(own);
    }
    else if (!inside && line.startsWith('+++ ')) {
      file = line.slice(4).replace(/\t$/, '').replace(/^"(.*)"$/, '$1').replace(/^b\//, '');
    } else if (file && line.startsWith('@@')) inside = true;
    else if (inside && /^ *\+/.test(line)) SECRET_FILE.test(file) ? add(commit, file, line) : look(commit, file, line);
  }
  return { secrets, ours: [...ours] };
}
const isIn = (root, commit, ref) => git(['merge-base', '--is-ancestor', commit, ref], { cwd: root, may: true }) !== null;
/** What the person did not say yet to be no secret, in what the branch would send. */
function unknownSecrets(root, work, settings, { secrets } = readBranch(root, work)) {
  return [...secrets].filter(([id]) => !(settings.notSecret ?? []).includes(id));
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
  const why = (r) => { const said = r.output?.annotations_count && hub(github, 'GET', `/check-runs/${r.id}/annotations?per_page=1`).data?.[0]?.message; return said ? `${r.name} (${oneLine(said).slice(0, 200)})` : r.name; };
  return {
    why: (names) => names.map((name) => { const run = runs.find((r) => r.name === name); return run ? why(run) : name; }).join(', '),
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
      if (ours.length) refuse(`the project's own checks are red: ${checks.why(ours)}. Repair it, then built, prove and check again.\n${pull.url}/checks`);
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
  save(root, { ...workOf(root, work.id), waits: `${why}: ${work.pull.url}` });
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

/** Always the full name: `omni/x` alone could be a tag, or something of ours. */
const headRef = (work) => `refs/heads/${work.branch}`;
const headOf = (root, work) => git(['rev-parse', headRef(work)], { cwd: root });
const baseRef = (work) => (work.github ? `refs/remotes/origin/${work.into}` : `refs/heads/${work.into}`);
const baseOf = (root, work) => git(['rev-parse', baseRef(work)], { cwd: root });
/** The change, file by file: what git holds for each one now, and what it held before. */
function changeOf(root, work) {
  const tip = work.head ?? headRef(work), base = git(['merge-base', tip, baseRef(work)], { cwd: root, may: true }), files = Object.create(null); // a file may be called __proto__
  const raw = base && git(['diff', '--raw', '-z', '--no-abbrev', '--no-renames', '--ignore-submodules=none', base, tip], { cwd: root, may: true });
  const parts = (raw || '').split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) { const [, mode, was, now] = parts[i].split(' '); files[parts[i + 1]] = { mode, now, was }; }
  return files;
}
const placeOf = (file) => { for (const [pattern] of RISKS) { const found = pattern.exec(file); if (found) return file.slice(0, found[0].length); } return null; };
/** In a place the person confirmed, or in one that looks risky and was not there yet when they did. */
function riskyIn(files, settings) {
  const inside = (f, p) => { const [file, place] = [f, p].map((x) => x.toLowerCase()); return file === place.replace(/\/$/, '') || file.startsWith(place.replace(/\/?$/, '/')); };
  return files.filter((f) => { const place = placeOf(f); return settings.riskyPlaces.some((p) => inside(f, p)) || (place && !(settings.seenPlaces ?? []).includes(place)); });
}
const openQuestions = (root, id) => memory(root).filter((e) => e.kind === 'question' && !e.answered && (id === undefined || e.work === id));

// ---- what the person said

/** Each answer is a file of its own, which nothing changes. The last one given to a question is the one that stands. */
const answersIn = (root) => list(at(root, 'answers')).map((f) => read(at(root, 'answers', f))).sort((a, b) => a.at.localeCompare(b.at) || a.n - b.n);
const standing = (root) => [...new Map(answersIn(root).map((a) => [a.id, a])).values()];
/**
 * The change, beside every answer that stands. An answer is about the exact content there was when the question was asked, and nothing is guessed:
 * - refused: all that got a no is here as it was. It does not land;
 * - near: a no that was given in this work, touches the same files, came before the change was committed, or whose work was dropped.
 *   The checker says how it is respected;
 * - again: a risky file that is not what the person said yes to, from what it was to what it becomes. They are asked again;
 * - risky: a risky file nobody asked about.
 */
function judge(root, work, settings) {
  const files = changeOf(root, work), names = Object.keys(files), all = standing(root);
  const same = (a, f) => files[f] && a.change[f]?.now === files[f].now && a.change[f].mode === files[f].mode;
  const kept = new Set(names.map((f) => files[f].now).filter((id) => !/^0+$/.test(id))); // the same content under another name
  const noes = all.filter((a) => a.said === 'no'), yeses = all.filter((a) => a.said === 'yes').sort((a, b) => a.at.localeCompare(b.at));
  const dropped = new Set(noes.length ? works(root).filter((w) => w.state === 'dropped').map((w) => w.id) : []);
  const refused = noes.filter((a) => { const of = Object.keys(a.change); return !a.early && of.length && of.every((f) => same(a, f)) && (a.work !== work.id || of.length === names.length); });
  const near = noes.filter((a) => { const of = Object.entries(a.change); return !refused.includes(a) && (a.work === work.id || a.early || !of.length || dropped.has(a.work) || of.some(([f, { now }]) => files[f] || kept.has(now))); });
  const risky = riskyIn(names, settings).filter((f) => !yeses.some((a) => same(a, f) && a.change[f].was === files[f].was));
  const again = risky.map((f) => ({ file: f, now: files[f], yes: yeses.findLast((a) => a.work === work.id && Object.hasOwn(a.change, f)) })).filter((a) => a.yes);
  return { refused, near, again, risky: risky.filter((f) => !again.some((a) => a.file === f)) };
}
/** True when the change they said yes to is the same, and only the main branch brought something else into the file. */
function onlyMainMoved(root, { file, now, yes }) {
  const then = yes.change[file], dir = mkdtempSync(join(tmpdir(), 'omni-'));
  const bytes = (...args) => { const run = spawnSync('git', args, { cwd: root, maxBuffer: 1 << 28 }); return run.status === 0 ? run.stdout : null; };
  const blob = (id) => (/^0+$/.test(id) ? Buffer.alloc(0) : bytes('cat-file', 'blob', id));
  try {
    if (then.was === now.was || then.mode !== now.mode) return false;
    const all = { theirs: blob(then.now), before: blob(then.was), main: blob(now.was) }, there = blob(now.now);
    if (!there || Object.values(all).includes(null)) return false;
    for (const [name, content] of Object.entries(all)) writeFileSync(join(dir, name), content);
    return bytes('merge-file', '-p', ...Object.keys(all).map((name) => join(dir, name)))?.equals(there) ?? false;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** The checker's sentence is about one answer, not about a later one to the same question. */
const nameOf = (a) => `${a.id}.${a.n}`;
const theirNo = (a) => `"${a.answer}" (their no to: ${a.question})`;
const treeOf = (root, commit) => git(['rev-parse', `${commit}^{tree}`], { cwd: root, may: true });
/** What lands on the checker's word: always shown to the person, their own words first. */
function letThrough(root, work, settings) {
  const { risk, respects = {} } = work.verdicts.at(-1) ?? {};
  if (!risk && !Object.keys(respects).length) return [];
  const { risky, near } = judge(root, work, settings), out = near.filter((a) => respects[nameOf(a)]).map((a) => `${theirNo(a)}: ${respects[nameOf(a)]}`);
  if (risky.length && risk) out.push(`A risky place, let through on the checker's reason: ${risky.join(', ')}: ${risk}`);
  return out;
}
function missing(root, work, settings) {
  const { refused, near, again, risky } = judge(root, work, settings);
  const out = [], head = headOf(root, work), base = baseOf(root, work);
  const proof = work.proofs.at(-1), verdict = work.verdicts.at(-1);
  if (head === git(['merge-base', head, base], { cwd: root })) return ['nothing is committed on its branch yet'];
  if (work.both) out.push(`two machines worked on it at the same time: look at both versions of ${work.branch}, here and on GitHub, bring them together in the copy, then omni built ${work.id}`);
  if (work.github && work.pushed?.head !== head) out.push(`${refOf(root, `refs/remotes/origin/${work.branch}`) !== head ? 'its last commit is not on GitHub' : work.pull ? 'its last commit is not said to be ready' : 'it has no pull request yet'}: omni built ${work.id}`);
  if (!proof || proof.head !== head) out.push(`its last commit is not proven: omni prove ${work.id}`);
  else if (proof.ok && proof.lands && treeOf(root, proof.lands) === null) out.push(`its proof stayed on another machine: omni prove ${work.id}`);
  else if (!proof.ok) out.push('the proof failed: repair, then prove again');
  else if (JSON.stringify(proof.commands) !== JSON.stringify(commandsOf(settings))) out.push(`the commands changed since the proof: omni prove ${work.id}`);
  else if (proof.base !== base) out.push(`${work.into} moved since the proof: omni prove ${work.id}`);
  if (!verdict || verdict.head !== head) out.push(`its last commit is not checked: omni check ${work.id}`);
  else if (verdict.result === 'fail') out.push('the checker said fail: repair, then prove and check again');
  else {
    if (risky.length && !verdict.risk) out.push(`it touches ${risky.join(', ')}: ask the person, or have the checker say why no decision is needed (--risk)`);
    for (const a of near) if (!verdict.respects?.[nameOf(a)]) out.push(`the checker must say how it respects ${theirNo(a)}: omni check ${work.id}, then --respects "${nameOf(a)}: <how>"`);
  }
  for (const a of refused) out.push(`the person said no to exactly this: ${theirNo(a)}. Change it, then prove and check again, or: omni drop ${work.id}`);
  for (const a of again) out.push(`${a.file} is not what the person said yes to any more: ask again with omni ask, --work ${work.id}`);
  for (const q of openQuestions(root, work.id)) out.push(`it waits for an answer: ${q.text}`);
  return out;
}

// ---- a machine that is thrown away: the notes and the unfinished work, on branches of the project. Nothing here runs before the person said yes

const NOTES = 'omni-memory', BASE = 'refs/omni-notes/base', THEIRS = 'refs/omni-notes/theirs';
/** The one place that knows such machines. */
const thrownAway = () => process.env.CLAUDE_CODE_REMOTE === 'true';
const keeps = (root) => existsSync(at(root, 'settings.json')) && settingsOf(root).keep === 'yes';
/** What is about this machine only: beside git's own files, never in the notes. */
const local = (root, name = '') => join(root, '.git', 'omni-loop', name);
const refOf = (root, ref) => git(['rev-parse', '-q', '--verify', ref], { cwd: root, may: true });
const IN_NOTES = /^(settings\.json|handover\.md|(memory|answers|asked|work)\/[^/]+)$/;
/** The branch of the notes on GitHub: its last commit, whether it is empty, and whether what was sent from here was taken out, even if others wrote it anew since. Null when GitHub did not answer: never the same as no branch. */
function look(root) {
  const there = git(['ls-remote', 'origin', `refs/heads/${NOTES}`], { cwd: root, may: true });
  if (there === null) return null;
  if (there === '') return { tip: null, empty: true, out: true };
  if (refOf(root, THEIRS) !== there.split('\t')[0] && git(['fetch', '-q', '--no-tags', 'origin', `+refs/heads/${NOTES}:${THEIRS}`], { cwd: root, may: true }) === null) return null;
  const tip = refOf(root, THEIRS), base = refOf(root, BASE), empty = !refOf(root, `${THEIRS}:settings.json`);
  return { tip, empty, out: empty || Boolean(base && (!isIn(root, base, tip) || git(['log', '--grep=^Taken out$', '--format=%h', `${base}..${tip}`], { cwd: root }))) };
}
const SILENT = 'GitHub did not answer';
/** The last commit there that was sent from here, and that we do not know of: a sending that was cut after GitHub took it. */
const oursThere = (root, base, tip) => git(['log', '-1', `--grep=^machine: ${machineOf(root)}$`, '--format=%H', ...(base ? [`${base}..${tip}`] : ['--no-walk', tip])], { cwd: root });
/** The branch was deleted or emptied, here, elsewhere or by hand: their yes is taken back, and the notes stay here until they say it again. */
function takenBack(root) {
  change(root, (s) => ({ ...s, keep: 'ask' }));
  forgetSent(root);
  return askAgain(root);
}
/** Said at each command until it is answered: the first to run one may be a builder. */
const askAgain = (root) => (existsSync(at(root, 'settings.json')) && settingsOf(root).keep === 'ask' ? [`The branch ${NOTES} was taken out on GitHub. Nothing is sent any more: the notes are on this machine only, and are lost with it. Ask the person whether to keep them there again, then: omni keep <yes|no> "<their words>"`] : []);
function forgetSent(root) {
  for (const ref of [BASE, THEIRS]) git(['update-ref', '-d', ref], { cwd: root, may: true });
  for (const name of ['why', 'changed']) rmSync(local(root, name), { force: true });
}
/** What to ask, once, and only on such a machine. */
function askKeep(root) {
  if (!thrownAway() || ['yes', 'no'].includes(settingsOf(root).keep) || !git(['remote', 'get-url', 'origin'], { cwd: root, may: true })) return [];
  let repo;
  try { repo = hub(addressOf(root), 'GET', '').data; } catch (error) { if (!(error instanceof Refused)) throw error; }
  const who = repo?.private ? 'Those who can read the project can read them. My advice: yes.'
    : repo ? 'This project is public: everyone could read what we decide. My advice: no.' : 'I could not see who can read the project: if it is public, everyone could read what we decide.';
  return ['# Ask the person this first', `This machine will be thrown away, and my notes with it: decisions, corrections, unfinished work. Shall I keep them on a branch of your project, ${NOTES}? ${who}`, 'Then: omni keep <yes|no> "<their words>"', ''];
}
/** Still at work: not only a process with that number, but the one that began then. */
function atWork(holder) {
  const [pid, began] = holder.split(' ');
  try { process.kill(Number(pid) || 2 ** 30, 0); } catch (error) { return error.code === 'EPERM'; }
  const [state, start] = beganAt(pid);
  return state !== 'Z' && (!began || !start || began === start);
}
const beganAt = (pid) => { try { const all = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1).split(' '); return [all[0], all[19]]; } catch { return []; } };
/** One at a time, also between the commands and what they left running behind. */
function alone(root, job) {
  const lock = local(root, 'lock'), mine = `${lock}.${process.pid}`, taking = `${lock}.taking`;
  mkdirSync(dirname(lock), { recursive: true });
  writeFileSync(mine, `${process.pid} ${beganAt(process.pid)[1] ?? ''}`);
  try {
    for (const from = Date.now(); ; pause(0.1)) {
      try { linkSync(mine, lock); break; } catch (error) { // there at once with its number in it, or not at all
        if (error.code === 'ENOENT') refuse('Omni Loop was taken out meanwhile');
        if (error.code !== 'EEXIST') throw error;
      }
      const holder = readIf(lock);
      if (holder !== null && !atWork(holder)) {
        // Read again, with nobody else taking it: it may be another's by now.
        try { mkdirSync(taking); } catch { try { if (Date.now() - statSync(taking).mtimeMs > 10_000) rmdirSync(taking); } catch { /* it is done */ } continue; }
        try { if (readIf(lock) === holder) rmSync(lock, { force: true }); } finally { rmdirSync(taking); }
        continue;
      }
      if (Date.now() - from > 60_000) refuse(`another command still sends the notes. If none does, delete ${lock}`);
    }
    try { return job(); } finally { rmSync(lock, { force: true }); }
  } finally { rmSync(mine, { force: true }); }
}
/** The notes as git holds them, without ever checking them out. */
function treeOfNotes(root) {
  const env = { GIT_INDEX_FILE: local(root, 'index') }, cwd = at(root), where = [`--git-dir=${join(root, '.git')}`, `--work-tree=${cwd}`, '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false'];
  rmSync(local(root, 'index'), { force: true });
  mkdirSync(cwd, { recursive: true }); // a new machine has none yet
  const files = ['settings.json', 'handover.md'].filter((f) => existsSync(at(root, f))), dirs = ['memory', 'answers', 'asked', 'work'].flatMap((d) => list(at(root, d)).map((f) => `${d}/${f}`));
  git([...where, 'update-index', '--add', '--remove', '-z', '--stdin'], { cwd, env, input: [...files, ...dirs].filter((f) => IN_NOTES.test(f)).join('\0') });
  return git([...where, 'write-tree'], { cwd, env });
}
/** The name git gives to a file as it is now, of the same kind as `like`. */
function blobOf(file, like) {
  const bytes = readIf(file, null);
  return bytes === null ? undefined : createHash(like.length > 40 ? 'sha256' : 'sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}
const filesOf = (root, tree) => new Map((tree ? git(['ls-tree', '-r', '-z', tree], { cwd: root }) : '').split('\0').filter(Boolean).map((l) => [l.slice(l.indexOf('\t') + 1), l.split(/[ \t]/)[2]]));
const machineOf = (root) => { if (!existsSync(local(root, 'machine'))) write(local(root, 'machine'), randomUUID().slice(0, 8)); return text(local(root, 'machine')); };
/** What looks like a key in the notes that would leave, and in which file. */
function keysInNotes(root, base, tree) {
  const found = new Map(), known = settingsOf(root).notSecret ?? [];
  let file;
  for (const line of git(['diff', '--text', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', base ?? git(['mktree'], { cwd: root, input: '' }), tree], { cwd: root }).split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(6);
    else if (line[0] === '+') for (const [what] of line.matchAll(new RegExp(SECRET, 'g'))) if (!known.includes(digest(`notes\n${what}`, 16))) found.set(digest(`notes\n${what}`, 16), file);
  }
  return found;
}
/** Sends the notes. Never by force: what another machine wrote in between is joined first. Gives back why it did not pass, or nothing. `sure`: also looks whether what was sent is still there. */
function sendNotes(root, sure, sign = false) {
  for (let tries = 0; tries < 3; tries++) {
    const base = refOf(root, BASE), tree = treeOfNotes(root), same = base && !sign && tree === treeOf(root, base);
    if (same && !sure) return null;
    let pushed, parent = base;
    if (!same) {
      const keys = new Set(keysInNotes(root, base, tree).values());
      if (keys.size) return `this looks like a password or a key: ${[...keys].join(', ')}. Take it out (a command: omni set), or, if the person says that it is none: omni save --no-secret "<their words>"`;
      if (!base) {
        const before = look(root);
        if (!before) return SILENT;
        if (!before.empty && oursThere(root, null, before.tip) !== before.tip) return 'behind';
        parent = before.tip;
      }
      const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', 'Notes', '-m', `machine: ${machineOf(root)}`], { cwd: root });
      pushed = git(['push', '-q', '--no-follow-tags', `--force-with-lease=${NOTES}:${parent ?? ''}`, 'origin', `${commit}:refs/heads/${NOTES}`], { cwd: root, may: true, why: true });
      if (pushed.ok) { git(['update-ref', BASE, commit], { cwd: root }); return null; }
    }
    const there = look(root);
    if (!there) return SILENT;
    if (there.tip === parent) return same ? null : `the push was refused: ${pushed.why}`;
    if (there.out && base) return 'gone';
    if (there.out || oursThere(root, base, there.tip) !== there.tip) return 'behind';
    git(['update-ref', BASE, there.tip], { cwd: root });
  }
  return 'it kept changing';
}
/**
 * One session at a time holds a piece of work: its name is in the record, and the record is on GitHub, where only one of two sendings passes.
 * So a new session need not know whether the old one is gone. If that one wakes, it finds the other's name: at its next push, note or merge.
 */
const QUIET = 300, SIGN = 120;
const isMine = (root, work) => !work.by || work.by === machineOf(root) || !keeps(root);
/** How long ago the session that holds it gave a sign: each sending of the notes is one. */
function silence(root, work) {
  const last = refOf(root, BASE) && git(['log', '-1', `--grep=^machine: ${work.by}$`, '--format=%ct', BASE], { cwd: root });
  return last ? Date.now() / 1000 - last : Infinity;
}
/** Takes what nobody holds, or whose session is silent. Gives back what was taken from another. */
function claim(root, all = false, free = false) {
  const taken = [];
  for (const { id } of works(root).filter((w) => !w.ended && (!w.by || !isMine(root, w)))) {
    const work = workOf(root, id, false), from = work.by && silence(root, work);
    if (work.by && (free || (!all && from < QUIET))) continue;
    save(root, Object.assign(work, { by: machineOf(root), taken: now() }));
    if (from) taken.push({ id, idea: work.idea, from });
  }
  return taken;
}
/** Before what cannot be taken back: does this session still hold it? Asked to GitHub, not to what was known here. */
function hold(root, id) {
  if (!keeps(root)) return;
  const there = alone(root, () => look(root));
  if (!there) refuse(`${SILENT}. Run the same again`);
  if (there.out || there.tip !== refOf(root, BASE)) { const news = joinNotes(root); if (news.length) console.log(news.join('\n')); }
  return workOf(root, id); // refuses when it does not
}
const held = (root, id) => { workOf(root, id); return hold(root, id) ?? workOf(root, id); };
/** Sends the commits of the open work that are nowhere else, after the same search for keys as before any push. */
function sendWork(root) {
  const settings = settingsOf(root), out = [];
  for (const work of works(root).filter((w) => !w.ended && w.github)) {
    const head = refOf(root, headRef(work)), base = refOf(root, baseRef(work)), sent = refOf(root, `refs/remotes/origin/${work.branch}`);
    if (!head || !base || isIn(root, head, base) || (sent && isIn(root, head, sent))) continue;
    if (!isMine(root, work)) { out.push(`${work.id} is carried on by another session: what was made here since is not sent. Stop the work on it here`); continue; }
    // Another session may have taken it since: the notes say so.
    const there = look(root);
    if (!there) { out.push(SILENT); continue; }
    if (there.out || there.tip !== refOf(root, BASE)) { if (refOf(root, BASE)) return ['behind']; }
    const found = readBranch(root, work);
    if (found.ours.length || unknownSecrets(root, work, settings, found).length) { out.push(`the commits of ${work.id} hold what looks like a key, or our own folder: omni built ${work.id} says where`); continue; }
    const pushed = git(['push', '-q', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${head}:refs/heads/${work.branch}`], { cwd: root, may: true, why: true });
    if (pushed.ok) git(['update-ref', `refs/remotes/origin/${work.branch}`, head], { cwd: root }); // a clone of one branch does not follow the others by itself
    else out.push(`the commits of ${work.id} did not pass: ${pushed.why}`);
  }
  return out;
}
/** Sends everything, and writes down what did not pass, for the next command to say. */
const sendAll = (root, sure = false, sign = false) => alone(root, () => {
  if (!keeps(root)) return []; // they said no while this one waited
  const notes = sendNotes(root, sure, sign), why = notes === 'gone' ? [notes] : [...(notes ? [notes] : []), ...sendWork(root)];
  if (why.length) write(local(root, 'why'), why.join('; '));
  else for (const name of ['why', 'changed']) rmSync(local(root, name), { force: true });
  return why;
});
/** What the last sending met, and what only a command with nothing beside it may do about it. */
function meet(root, why) {
  if (why.startsWith('gone')) return takenBack(root);
  return why.startsWith('behind') ? [...joinNotes(root), ...inTurn(root, () => bringCopies(root))] : [];
}
/** Waits until it is sent, and takes in first what another machine wrote. */
function sendNow(root) {
  const news = [];
  let why = [];
  try {
    why = sendAll(root, true);
    for (let tries = 0; /^(behind|gone)$/.test(why[0]) && tries < 3; tries++) { news.push(...meet(root, why[0])); why = sendAll(root, true); }
  } catch (error) { if (!(error instanceof Refused)) throw error; write(local(root, 'why'), error.message); why = [error.message]; }
  return { news, why };
}
const beside = (root, ...args) => spawn(process.execPath, [process.argv[1], 'save', ...args], { cwd: root, detached: true, stdio: 'ignore' }).unref();
/** The last thing done here: a command, or a file changed in a copy. Now, while a long command runs. */
function lastWork(root) {
  const long = list(local(root)).filter((f) => f.startsWith('long.')), dead = long.filter((f) => !atWork(readIf(local(root, f)) ?? ''));
  for (const f of dead) rmSync(local(root, f), { force: true });
  if (long.length > dead.length) return Date.now();
  const time = (file) => { try { return statSync(file).mtimeMs; } catch { return 0; } };
  const files = works(root).filter((w) => !w.ended && isMine(root, w)).flatMap(({ id }) => {
    const copy = at(root, 'copies', id), changed = git(['status', '--porcelain', '-z', '--no-renames'], { cwd: copy, may: true }) ?? '';
    return [Number(git(['log', '-1', '--format=%ct', 'HEAD'], { cwd: copy, may: true })) * 1000, ...changed.split('\0').filter(Boolean).map((l) => time(join(copy, l.slice(3))))];
  });
  return Math.max(time(local(root, 'used')), ...files);
}
/** Beside the commands, as long as there is work here: a sign for the other sessions, when nothing else was sent. */
function giveSigns(root, every) {
  if (atWork(readIf(local(root, 'signs')) ?? '')) return;
  write(local(root, 'signs'), `${process.pid} ${beganAt(process.pid)[1] ?? ''}`);
  for (;;) {
    for (const from = Date.now(); Date.now() - from < every * 1000; pause(1)) if (!keeps(root)) return;
    const mine = works(root).some((w) => !w.ended && w.by === machineOf(root));
    if (!mine || Date.now() - lastWork(root) > 5 * every * 1000) return;
    if (silence(root, { by: machineOf(root) }) >= every) try { sendAll(root, false, true); } catch (error) { if (!(error instanceof Refused)) throw error; }
  }
}
const sendLater = (root) => beside(root, '--later');
/** What is on this machine only. Silent while the last sending is still on its way. */
function notSent(root) {
  const changed = text(local(root, 'changed')), why = text(local(root, 'why'));
  if (!why && !(changed && seconds(changed, now()) > 60)) return [];
  return [`Your notes since ${hour(changed || now())} are on this machine only: ${why.startsWith('behind') ? 'another machine wrote too' : why || 'they were not sent yet'}. What is not sent is lost with the machine. Again: omni save`];
}
const withUnread = (root, words) => { const other = text(local(root, 'unread')); return `${words.trim()}\n${other ? `\nFrom another machine:\n${other}` : ''}`; };
/** Takes in what another machine wrote. Each entry is a file, so that nearly nothing meets; what does is never thrown away in silence. */
const joinNotes = (root) => alone(root, () => {
  const there = look(root), after = there?.tip, out = [];
  let before = refOf(root, BASE);
  if (!there) return [`${SILENT}: what another machine wrote since is not here.`];
  if (there.out) return before ? takenBack(root) : [];
  if (before === after) return out;
  if (existsSync(at(root, 'settings.json'))) before = oursThere(root, before, after) || before;
  const [was, theirs] = [before, after].map((t) => filesOf(root, t)), me = machineOf(root);
  const content = (id) => git(['cat-file', 'blob', id], { cwd: root });
  // The settings last: without them, a start that was cut begins again.
  for (const file of [...new Set([...was.keys(), ...theirs.keys()])].sort((a, b) => (a === 'settings.json') - (b === 'settings.json'))) {
    // What is here is read now, not before: another command may just have changed it.
    const [b, t] = [was, theirs].map((m) => m.get(file)), o = blobOf(at(root, file), after);
    if (!IN_NOTES.test(file) || t === b || t === o) continue;
    if (file === 'handover.md' && t) write(local(root, 'unread'), `${content(t)}\n`); // until a session starts, and so reads it
    if (file.startsWith('work/') && o && t) {
      const [m, now] = [JSON.parse(text(at(root, file))), JSON.parse(content(t))];
      if (m.by === me && !m.ended && now.by !== me) out.push(`${m.idea}: another session ${now.ended ? 'finished' : 'carries on with'} it. Stop the work on it here, and its agents. What was made here and not sent stays in ${at(root, 'copies', m.id)}`);
    }
    if (o === b) { t ? write(at(root, file), `${content(t)}\n`) : rmSync(at(root, file), { force: true }); continue; }
    if (!t) continue; // they took it out, and it changed here: it stays
    if (!o) { write(at(root, file), `${content(t)}\n`); continue; }
    const mine = text(at(root, file)), other = `${content(t)}\n`, id = file.replace(/^.*\/|\.\w+$/g, '');
    if (file === 'handover.md') write(at(root, file), withUnread(root, mine));
    else if (file.startsWith('answers/')) {
      // Two answers to one question: both stay, and the later one stands.
      const both = [JSON.parse(mine), JSON.parse(other)].sort((x, y) => x.at.localeCompare(y.at));
      const last = Math.max(...[...list(at(root, 'answers')).map((f) => `answers/${f}`), ...theirs.keys()].map((f) => (f.startsWith(`answers/${both[0].id}.`) ? Number(f.split('.').at(-2)) : 0)));
      write(at(root, file), both[0]);
      write(at(root, 'answers', `${both[0].id}.${last + 1}.json`), { ...both[1], n: last + 1 });
    } else if (file.startsWith('memory/') && !file.startsWith('memory/question-')) { write(at(root, 'memory', `${freeName(root, id)}.md`), mine); write(at(root, file), other); }
    else if (file.startsWith('work/')) {
      const [m, now] = [JSON.parse(mine), JSON.parse(other)];
      // The one who holds it writes its record. Without a common past, the last to take it does.
      if ((m.by || now.by) && (b || m.started === now.started)) { if (b ? now.by !== me : m.by !== me || (now.by !== me && (now.taken ?? '') > (m.taken ?? ''))) write(at(root, file), other); continue; }
      write(at(root, file), { ...now, both: true, by: me });
      out.push(`${id} was worked on on two machines at the same time. It stops until the two are brought together.`);
    }
    else if (file === 'settings.json') {
      const [m, o2] = [JSON.parse(mine), JSON.parse(other)];
      write(at(root, file), { ...o2, askBefore: [...new Set([...o2.askBefore, ...m.askBefore])], riskyPlaces: [...new Set([...o2.riskyPlaces, ...m.riskyPlaces])], notSecret: [...new Set([...(o2.notSecret ?? []), ...(m.notSecret ?? [])])] });
      out.push('The settings changed on two machines: the commands of the other one are kept. See them in omni start.');
    }
  }
  git(['update-ref', BASE, after], { cwd: root });
  return out;
});
/** The copy of each open work, made again from what was sent, or brought up to it. */
function bringCopies(root) {
  const out = [];
  for (const work of works(root).filter((w) => !w.ended)) {
    const copy = at(root, 'copies', work.id), there = `refs/remotes/origin/${work.branch}`;
    try {
      if (work.github) fetchBase(root, work);
      const known = work.github ? git(['ls-remote', 'origin', headRef(work)], { cwd: root, may: true }) : '';
      if (known === null || (known && git(['fetch', '-q', '--no-tags', 'origin', `+${headRef(work)}:${there}`], { cwd: root, may: true }) === null)) refuse(SILENT);
      const sent = known && refOf(root, there);
      if (!existsSync(copy)) {
        if (!refOf(root, headRef(work))) git(['branch', '--no-track', work.branch, sent || baseRef(work)], { cwd: root });
        // Cut while it was made: git keeps it locked.
        git(['worktree', 'unlock', `${copy}.new`], { cwd: root, may: true });
        rmSync(`${copy}.new`, { recursive: true, force: true });
        git(['worktree', 'prune', '--expire=now'], { cwd: root, may: true });
        git(['worktree', 'add', '-q', `${copy}.new`, work.branch], { cwd: root });
        git(['worktree', 'move', `${copy}.new`, copy], { cwd: root });
        out.push(sent ? `The copy of ${work.id} was made again from what was sent.` : `The copy of ${work.id} is empty: nothing of it was sent before its machine went.`);
      } else if (sent && !isIn(root, sent, headRef(work)) && git(['merge', '-q', '--ff-only', '--no-autostash', sent], { cwd: copy, may: true }) === null) out.push(`${work.branch} on GitHub holds commits that are not in the copy here, and could not be added.`);
    } catch (error) { if (!(error instanceof Refused)) throw error; out.push(`${work.id}: ${existsSync(copy) ? 'its copy could not be brought up to date' : 'its copy could not be made'}: ${error.message}. Then: omni start`); }
  }
  return out;
}
/** True when notes wait on the branch of the project, for a machine that has none. Null when it could not be seen. */
function elsewhere(root) {
  if (!thrownAway() || !git(['remote', 'get-url', 'origin'], { cwd: root, may: true })) return false;
  const there = look(root);
  if (there?.out) git(['update-ref', '-d', THEIRS], { cwd: root, may: true });
  return there && !there.out;
}
/** At the start of a session: what other machines left. On one that has no notes yet, only where they were asked for. */
function takeIn(root, { 'carry-on': all, wait } = {}) {
  const out = [];
  if (!existsSync(at(root, 'settings.json'))) {
    const there = elsewhere(root);
    if (there === null) refuse(`${SILENT}, so I cannot see whether this project has notes already. Run omni start again`);
    if (!there) return out;
    if (git(['ls-files', '--', '.omni'], { cwd: root })) refuse('there is a .omni folder already, and it is not ours: nothing was written');
    hide(root);
    out.push('These notes come from the branch of the project.');
  } else if (!keeps(root)) return out;
  out.push(...joinNotes(root));
  if (!keeps(root)) return out;
  const mine = (id) => isMine(root, workOf(root, id, false));
  let busy;
  for (const from = Date.now(); ; out.push(...joinNotes(root))) {
    if (!keeps(root)) return out;
    let taken = claim(root, all), news = taken.length ? sendNow(root).news : [];
    // The person said so: a note that the other one sent just before does not win.
    for (let tries = 0; all && tries < 3 && keeps(root) && taken.some(({ id }) => !mine(id)); tries++) { taken = claim(root, all); news = sendNow(root).news; }
    out.push(...news);
    if (!keeps(root)) return out;
    out.push(...taken.filter(({ id }) => mine(id)).map(({ idea, from: s }) => `${idea}: this session carries on with it. The one before gave ${s === Infinity ? 'no sign' : `its last sign ${length(s)} ago`}, and is refused if it wakes.`));
    busy = works(root).filter((w) => !w.ended && !isMine(root, w)).map((w) => ({ ...w, quiet: silence(root, w) }));
    if (!wait || !busy.length || Date.now() - from > 1_800_000) break;
    pause(Math.min(60, Math.max(1, QUIET - Math.max(...busy.map((w) => w.quiet)))));
  }
  if (busy.length) out.push(...busy.map((w) => `${w.idea}: another session gave a sign of work on it ${length(Math.max(0, w.quiet))} ago. Leave it alone for now, and take any other idea.`),
    'Run omni start --wait in the background: it ends when that session is silent, and carries on by itself. Tell the person, in one line: "Another session was just at work on this. I carry on by myself in a few minutes; if you closed it, say: carry on." If they do: omni start --carry-on');
  out.push(...inTurn(root, () => bringCopies(root)));
  rmSync(local(root, 'unread'), { force: true });
  sendLater(root);
  return out;
}
/** Deletes the branch of the notes, and says when it stays: emptied then, so that no later session takes them in. */
function deleteNotes(root, again) {
  const ref = `refs/heads/${NOTES}`, before = look(root);
  if (!before) return [`${SILENT}: the branch ${NOTES} stays there, with the notes, and a later session would take them in. ${again}`];
  let stays = before.tip;
  if (stays && git(['push', '-q', 'origin', `:${ref}`], { cwd: root, may: true }) === null) { try { hub(addressOf(root), 'DELETE', `/git/${ref}`); } catch (error) { if (!(error instanceof Refused)) throw error; } }
  if (stays) { const after = look(root); stays = after ? after.tip : stays; }
  let emptied = before.empty;
  if (stays && !emptied) {
    const empty = git(['commit-tree', git(['mktree'], { cwd: root, input: '' }), '-p', stays, '-m', 'Taken out'], { cwd: root, may: true });
    emptied = empty && git(['push', '-q', 'origin', `${empty}:${ref}`], { cwd: root, may: true }) !== null;
  }
  if (!stays || emptied) forgetSent(root);
  return stays ? [`The branch ${NOTES} stays on GitHub: this machine may not delete it. ${emptied ? 'It is empty now, but its history still holds the notes' : 'It still holds the notes'}. Delete it there.`] : [];
}

// ---- time

/** Idea to merged, without the time a person took to answer. */
function took(root, work, entries = memory(root)) {
  const open = entries.filter((e) => e.kind === 'question' && e.work === work.id).map((e) => [e.at, e.answered ?? work.ended ?? now()]);
  const waits = [...open, ...answersIn(root).filter((a) => a.work === work.id).map((a) => [a.asked, a.at])].sort();
  let waited = 0, end = '';
  for (const [a, b] of waits) { const from = a > end ? a : end; if (b > from) { waited += seconds(from, b); end = b; } }
  return { work: Math.max(0, seconds(work.started, work.ended ?? now()) - waited), waited };
}
const BUDGET = 3600;
const median = (n) => { const s = [...n].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
function begin(work, step) { finish(work); work.steps.push({ step, start: now() }); work.state = step; }
function finish(work) { const last = work.steps.at(-1); if (last && !last.stop) last.stop = now(); }

function clean(root, work) {
  for (const dir of [work.id, `${work.id}-check`]) dropCopy(root, at(root, 'copies', dir));
  git(['branch', '-D', work.branch], { cwd: root, may: true });
  for (const ref of [`refs/omni-loop/${work.id}`, `refs/remotes/origin/${work.branch}`]) git(['update-ref', '-d', ref], { cwd: root, may: true });
}

const shown = (passed) => (passed ?? []).map((line) => `\n  ${line}`).join('');
const excludeFile = (root) => git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], { cwd: root });
/** Empty: what the person had made ready for their own commit stays ready. */
const firstCommit = (root) => git(['update-ref', 'HEAD', git(['commit-tree', git(['mktree'], { cwd: root }), '-m', 'First commit'], { cwd: root })], { cwd: root });
const HIDDEN = '/.omni/';
/** True when the line is ours, so that `remove` takes out no other. */
function hide(root) {
  const file = excludeFile(root), before = text(file), ours = !before.split('\n').includes(HIDDEN);
  if (ours) write(file, `${before}${before && !before.endsWith('\n') ? '\n' : ''}${HIDDEN}\n`);
  return ours;
}
/** "./migrations/**" and "/migrations" are the place "migrations". */
const clearPlace = (p) => p.trim().replace(/^(\.?\/)+/, '').replace(/\/?\*+$/, '/');
const commandsOf = ({ setup, build, test }) => [setup, build, test].map((c) => c && masked(c));

function landed(root, work, commit, passed, keep = false) {
  again(root, work);
  finish(work);
  Object.assign(work, { state: 'merged', ended: now(), merged: commit, let: passed, ...(keep ? { kept: headOf(root, work) } : {}) });
  save(root, work);
  if (!keep) clean(root, work);
  const { work: spent } = took(root, work);
  const joins = git(['rev-list', '--parents', '-1', commit], { cwd: root }).split(' ').length > 2;
  return [`Merged: ${work.idea}`, `Time: ${length(spent)}. Target: 1 hour, ${spent <= BUDGET ? 'met' : 'MISSED'}. Full test runs: ${work.proofs.length}.`, ...passed, `To undo: git revert ${joins ? '-m 1 ' : ''}${commit.slice(0, 10)}`];
}

/** Each no that stands, so that none piles up unseen. One that came back often is a rule of the project. */
function standingNoes(root) {
  const given = works(root).flatMap((w) => w.verdicts.flatMap((v) => Object.keys(v.respects ?? {})));
  const lines = standing(root).filter((a) => a.said === 'no').map((a) => {
    const often = given.filter((name) => name === nameOf(a)).length;
    return `- ${theirNo(a)}, ${hour(a.at)} [${a.id}]${often >= OFTEN ? ` Given to the checker ${often} times: it is a rule. Propose to write it in the project's own file.` : ''}`;
  });
  return lines.length ? [...lines, 'Taken back by the person only: omni answer <answer> yes "<their words>"'] : ['- none'];
}
const OFTEN = 5;
/** The folder where a branch is checked out: moving the branch without its files would undo the change at the next commit there. */
function folderOn(root, branch) {
  const found = git(['worktree', 'list', '--porcelain', '-z'], { cwd: root }).split('\0\0').find((w) => w.split('\0').includes(`branch refs/heads/${branch}`));
  return found && found.slice('worktree '.length).split('\0')[0];
}
function nothingLeft(root, work) {
  const cwd = at(root, 'copies', work.id), left = git(['status', '--porcelain'], { cwd, may: true }), inCopy = git(['rev-parse', 'HEAD'], { cwd, may: true });
  if (inCopy && !git(['branch', '--contains', inCopy, '--list', work.branch], { cwd: root, may: true })) refuse(`the copy holds commits that are not on its branch, and landing would lose them. In ${cwd}: git branch -f ${work.branch} HEAD, then built, prove and check`);
  if (left) refuse(`the copy holds work that is not committed, and landing would delete it:\n${left}`);
}
function mergeOnGitHub(root, work, settings, complete) {
  const notes = [];
  if (!work.pull) complete(); // says what is missing
  // A person may have landed it on GitHub already: then there is nothing left to ask.
  const seen = must(hub(work.github, 'GET', `/pulls/${work.pull.number}`), 'show the pull request');
  nothingLeft(root, work);
  let passed = [], commit = seen.merged ? seen.merge_commit_sha : null;
  if (commit) notes.push('A person landed it on GitHub.');
  else {
    complete();
    const { landed: byPerson, alreadyRed = [] } = pullReady(root, work);
    if (byPerson) { commit = byPerson; notes.push('A person landed it on GitHub.'); }
    else {
      hold(root, work.id);
      complete(); // the wait may have been long: is it still what was proven?
      passed = letThrough(root, work, settings);
      commit = landPull(root, work);
      if (alreadyRed.length) notes.push(`Red on ${work.into} before this change too: ${alreadyRed.join(', ')}.`);
    }
  }
  fetchBase(root, work);
  const later = headOf(root, work) !== must(hub(work.github, 'GET', `/pulls/${work.pull.number}`), 'show the pull request').head.sha;
  if (later) notes.push(`What was made after that is not in it. It is kept on this machine, on the branch ${work.branch}: open a new piece of work for it.`);
  const proof = work.proofs.at(-1);
  if (!proof?.lands || treeOf(root, commit) !== treeOf(root, proof.lands)) notes.push(`What landed is not exactly what was proven: something else came in with it. Run the tests on ${work.into} now.`);
  const folder = folderOn(root, work.into);
  if (folder && git(['merge', '-q', '--ff-only', '--no-autostash', '--no-overwrite-ignore', baseRef(work)], { cwd: folder, may: true }) === null) notes.push('The person has changes of their own in the project folder: it was left as it is, without this change.');
  return inTurn(root, () => { const stays = deletePushed(root, work); return [...landed(root, work, commit, passed, later), ...notes, ...stays]; });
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
    if (elsewhere(root)) refuse('this project has notes already, on its branch. Run: omni start');
    if (existsSync(at(root))) refuse('there is a .omni folder already, and it is not ours: nothing was written');
    if (!flags['ask-before']?.length) refuse('say what the person confirmed: --ask-before "<text>", once for each');
    const found = scan(root), pick = (k) => (flags[k] === undefined ? found.commands[k] : flags[k] === 'none' ? null : flags[k]);
    const hidden = hide(root);
    write(at(root, 'settings.json'), { decides: ['you'], askBefore: flags['ask-before'], setup: pick('setup'), build: pick('build'), test: pick('test'), riskyPlaces: (flags.risky ?? found.risky.map(([p]) => p)).map(clearPlace), seenPlaces: found.risky.map(([p]) => p), hidden });
    const files = git(['ls-files', '-z'], { cwd: root }).split('\0'), empty = (flags.risky ?? []).map(clearPlace).filter((p) => !riskyIn(files, { riskyPlaces: [p], seenPlaces: found.risky.map(([q]) => q) }).length);
    if (empty.length) return ['Set up.', `No file is in these risky places yet, check how they are written: ${empty.join(', ')}`];
    return ['Set up. The settings are in .omni/settings.json. The folder stays on this machine: git does not see it.', ...askKeep(root)];
  },

  set(args) {
    const root = project(), [key, command] = args;
    settingsOf(root);
    if (!['build', 'test', 'setup'].includes(key) || !command) refuse('say which: omni set <build|test|setup> "<command>"');
    change(root, (s) => ({ ...s, [key]: command === 'none' ? null : command }));
    return [`${key}: ${command}`];
  },

  start(args) {
    const { flags } = parse(args, { 'carry-on': false, wait: false }), root = project(), news = takeIn(root, flags), settings = settingsOf(root), entries = memory(root), all = works(root), open = all.filter((w) => !w.ended);
    const some = (kind) => entries.filter((e) => e.kind === kind);
    const lines = (found, show) => (found.length ? found.map(show) : ['- none']);
    return [
      ...askKeep(root), ...(news.length ? ['# First', ...news, ''] : []), '# Handover', text(at(root, 'handover.md')).trim() || 'none',
      '', '# Ask a person before', ...settings.askBefore.map((a) => `- ${a}`),
      '', '# Commands', ...['setup', 'build', 'test'].map((k) => `- ${k}: ${settings[k] ?? 'not known'}`),
      '', '# Corrections: always follow these', ...lines(some('correction'), (e) => `- ${e.text} [${e.id}]`),
      '', '# Last decisions', ...lines(some('decision').slice(-15), (e) => `- ${e.text} (${e.by}, ${hour(e.at)}) [${e.id}]${e.why ? ` Because: ${e.why}` : ''}`),
      '', '# Answers that stand', ...standingNoes(root),
      '', '# Questions open', ...lines(openQuestions(root), (e) => `- ${e.text} Advice: ${e.advice}${e.work ? ` For: ${e.work}` : ''} [${e.id}]`),
      '', '# Work open', ...lines(open, (w) => `- ${w.id}: ${w.idea} Done when: ${w.done} Step: ${w.state}, since ${hour(w.steps.at(-1).start)}. Copy: ${at(root, 'copies', w.id)}\n  Missing: ${!isMine(root, w) ? 'nothing here: another session has it' : !refOf(root, headRef(w)) ? 'its copy: omni start' : missing(root, w, settings).join('; ') || `nothing: omni merge ${w.id}`}`),
    ];
  },

  status() {
    const root = project();
    const settings = settingsOf(root), entries = memory(root), all = works(root), open = all.filter((w) => !w.ended), landed = all.filter((w) => w.state === 'merged');
    const questions = openQuestions(root), waits = open.filter((w) => w.waits), out = [];
    if (questions.length || waits.length) out.push('Needs you:', ...questions.map((q) => `- ${q.first ? `${q.first} ` : ''}${q.text} My advice: ${q.advice}`), ...waits.map((w) => `- ${w.idea}: ${w.waits}`));
    else out.push('You have nothing to do.');
    if (open.length) out.push('Running:', ...open.map((w) => `- ${w.idea} (${w.state}, for ${length(took(root, w, entries).work)})${shown(letThrough(root, w, settings))}`));
    if (landed.length) {
      const last = landed.sort((a, b) => a.ended.localeCompare(b.ended)).slice(-5), middle = median(last.map((w) => took(root, w, entries).work));
      out.push('Landed:', ...last.map((w) => `- ${w.idea} (${hour(w.ended)}, in ${length(took(root, w, entries).work)})${shown(w.let)}`));
      out.push(`Time from idea to merged: ${length(middle)}, the middle of the last ${last.length}. Target: 1 hour, ${middle <= BUDGET ? 'met' : 'MISSED'}.`);
    }
    return out;
  },

  answers() { const root = project(); settingsOf(root); return standingNoes(root); },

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
      if (git(['ls-remote', 'origin'], { cwd: root }) === '') {
        if (git(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root, may: true })) refuse('the project is still empty on GitHub: send your first commits there. Nothing was started');
        firstCommit(root);
        git(['push', '-q', 'origin', `HEAD:refs/heads/${into}`], { cwd: root });
      }
      fetchBase(root, { github, into });
    } else if (!git(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root, may: true })) firstCommit(root);
    const base = nameFor(idea);
    let id = base;
    for (let n = 2; existsSync(recordFile(root, id)) || git(['rev-parse', '-q', '--verify', `refs/heads/omni/${id}`], { cwd: root, may: true }); n++) id = `${base}-${n}`;
    into ??= defaultBranch(root);
    const work = { id, idea: oneLine(idea), done: oneLine(flags.done), branch: `omni/${id}`, into, github, started: now(), state: 'build', steps: [], proofs: [], verdicts: [], ...(keeps(root) ? { by: machineOf(root) } : {}) };
    git(['worktree', 'add', '-q', '--no-track', '-b', work.branch, at(root, 'copies', id), baseRef(work)], { cwd: root });
    begin(work, 'build');
    save(root, work);
    return [`Work: ${id}`, `Copy: ${at(root, 'copies', id)}`, `Branch: ${work.branch}`, ...(keeps(root) ? [`The builder runs this after each commit: node "${process.argv[1]}" save`] : [])];
  },

  built(args) {
    const { flags, rest: [id] } = parse(args, { title: '', body: '', 'no-secret': '' });
    const { 'no-secret': notSecret, ...words } = flags, root = project(), settings = settingsOf(root), work = workOf(root, id), copy = at(root, 'copies', id);
    const left = git(['status', '--porcelain'], { cwd: copy });
    if (left) refuse(`not everything is committed in the copy:\n${left}`);
    fetchBase(root, work);
    if (headOf(root, work) === git(['merge-base', headRef(work), baseRef(work)], { cwd: root })) refuse('nothing is committed on its branch yet');
    const found = readBranch(root, work), { ours } = found;
    if (ours.length) refuse(`the .omni folder never leaves this machine. Take it out of every commit of the branch: ${ours.join(', ')}`);
    if (work.github) {
      const head = headOf(root, work), path = '/pulls', said = work.pull ? words : { title: work.idea, body: `${work.idea}\n\nDone when: ${work.done}`, ...words };
      if (SECRET.test(Object.values(said).join('\n'))) refuse('this looks like a password or a key: it never goes in a pull request. Give a --title and a --body without it');
      // What is pushed cannot be taken back. Read again each time: a repair may have brought one in.
      const secrets = unknownSecrets(root, work, settings, found);
      if (secrets.length && !notSecret?.trim()) refuse(`this looks like a password or a key, and what is pushed cannot be taken back. Nothing was sent:\n${[...new Set(secrets.map(([, where]) => where))].map((where) => { const n = secrets.filter(([, w]) => w === where).length; return `- ${where}${n > 1 ? `: ${n} of them` : ''}`; }).join('\n')}\nTake it out of every commit, not only the last. If it is no secret, ask the person, then: omni built ${id} --no-secret "<their words>"`);
      if (secrets.length) {
        remember(root, 'decision', `Not a secret: ${secrets.map(([, where]) => where).join('; ')}. Answer: ${notSecret}`, { by: 'person', work: id });
        change(root, (s) => ({ ...s, notSecret: [...(s.notSecret ?? []), ...secrets.map(([id]) => id)] }));
      }
      hold(root, id); // as late as can be
      if (work.pushed?.head !== head) inTurn(root, () => git(['push', '-q', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${head}:refs/heads/${work.branch}`], { cwd: root })); // it may be on its way already
      if (work.pushed?.head !== head || !work.pull) work.pushed = { head, at: now() };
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
    delete work.both;
    begin(work, 'prove and check');
    save(root, work);
    return [`Ready to prove and check: ${git(['rev-parse', '--short', headRef(work)], { cwd: root })}`, ...(work.pull ? [`Pull request: ${work.pull.url}`] : [])];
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
      if (joined === null && !git(['ls-files', '-u'], { cwd: dir })) refuse('the change could not be joined to the main branch, and it is not a conflict: a hook or the signature of commits stopped it. Try: git merge, in a copy');
      if (joined === null) return { runs: [{ name: 'join', command: `merge into ${work.into}`, ok: false, seconds: 0, end: `It conflicts with ${work.into}. Merge ${baseRef(work).replace(/^refs\/(heads|remotes)\//, '')} into ${work.branch} in the copy, and prove again.` }] };
      const lands = git(['rev-parse', 'HEAD'], { cwd: dir });
      git(['update-ref', `refs/omni-loop/${id}`, lands], { cwd: root });
      return { lands, runs: runAll([['setup', settings.setup], ['build', settings.build], ['test', settings.test]], dir) };
    });
    const proof = { commands: commandsOf(settings), head, base, lands: result.lands ?? null, ok: result.runs.every((r) => r.ok), start, stop: now(), runs: result.runs };
    const latest = workOf(root, id); // the checker may have written its verdict meanwhile
    latest.proofs.push(proof);
    save(root, latest);
    return { lines: [`${proof.ok ? 'PROVEN' : 'NOT PROVEN'}: ${work.idea}`, ...showRuns(result.runs)], code: proof.ok ? 0 : 1 };
  },

  check([id]) {
    const root = project(), settings = settingsOf(root), work = workOf(root, id), dir = at(root, 'copies', `${id}-check`);
    dropCopy(root, dir);
    git(['worktree', 'add', '-q', '--detach', dir, headOf(root, work)], { cwd: root });
    const { risky, again, near } = judge(root, work, settings), touched = [...risky, ...again.map((a) => a.file)], yes = standing(root).filter((a) => a.said === 'yes' && a.work === id);
    return [
      `Asked: ${work.idea}`, `Done when: ${work.done}`, `Your copy: ${dir}`, `The change: git diff ${baseRef(work).replace(/^refs\/(heads|remotes)\//, '')}...HEAD`,
      ...['setup', 'build', 'test'].filter((k) => settings[k]).map((k) => `${k}: ${settings[k]}`),
      'Ask a person before:', ...settings.askBefore.map((a) => `- ${a}`),
      ...(touched.length ? ['Risky places it touches:', ...touched.map((f) => `- ${f}`)] : []),
      ...(yes.length ? ['The person said yes:', ...yes.map((a) => `- "${a.answer}" (to: ${a.question})`)] : []),
      ...(near.length ? ['The person said no. For each one, say how the change respects it, or fail it:', ...near.map((a) => `- [${nameOf(a)}] ${theirNo(a)}${Object.keys(a.change).length ? ` It was about: ${Object.keys(a.change).join(', ')}` : ''}`)] : []),
    ];
  },

  verdict(args) {
    const { flags, rest: [id, result] } = parse(args, { saw: '', risk: '', respects: [] });
    const root = project(), work = workOf(root, id), dir = at(root, 'copies', `${id}-check`);
    if (!['pass', 'fail'].includes(result)) refuse('say pass or fail');
    if (!flags.saw?.trim()) refuse('say what you ran and what you saw: --saw "<what>"');
    if (SECRET.test(`${flags.saw} ${flags.risk ?? ''} ${flags.respects ?? ''}`)) refuse('this looks like a password or a key: say it without');
    const respects = Object.fromEntries((flags.respects ?? []).map((said) => {
      const [, answer, how] = /^([\w.-]+): *(\S.*)$/s.exec(said) ?? [];
      if (!standing(root).some((a) => nameOf(a) === answer && a.said === 'no')) refuse(`--respects takes "<answer>: <how>", with an answer that omni check printed. Not: ${said}`);
      return [answer, oneLine(how)];
    }));
    if (!existsSync(dir)) refuse(`nobody is checking it. First: omni check ${id}`);
    const head = git(['rev-parse', 'HEAD'], { cwd: dir });
    if (head !== headOf(root, work)) refuse(`the branch moved while you checked. Again: omni check ${id}`);
    work.verdicts.push({ head, result, saw: oneLine(flags.saw), risk: flags.risk ? oneLine(flags.risk) : null, respects, at: now() });
    if (result === 'fail') begin(work, 'build');
    save(root, work);
    dropCopy(root, dir);
    return [`Written: ${result}`];
  },

  merge([id]) {
    const root = project(), settings = settingsOf(root), work = held(root, id);
    const complete = () => { Object.assign(work, workOf(root, id)); fetchBase(root, work); const gaps = missing(root, work, settings); if (gaps.length) refuse(`not yet:\n${gaps.map((g) => `- ${g}`).join('\n')}`); };
    if (work.github) return mergeOnGitHub(root, work, settings, complete);
    complete();
    const passed = letThrough(root, work, settings); // read before it lands: after, there is no difference left
    const { lands, base } = work.proofs.at(-1); // what lands is the very commit that was proven
    nothingLeft(root, work);
    const folder = folderOn(root, work.into);
    if (folder) git(['merge', '-q', '--ff-only', '--no-autostash', '--no-overwrite-ignore', lands], { cwd: folder });
    else git(['update-ref', `refs/heads/${work.into}`, lands, base], { cwd: root });
    return landed(root, work, lands, passed);
  },

  drop([id]) {
    const root = project(), before = workOf(root, id, false), copy = at(root, 'copies', id);
    // Cut in the middle the last time: the record says so already, and the rest is done now.
    if (before.state === 'dropped' && refOf(root, headRef(before))) { const stays = inTurn(root, () => deletePushed(root, before)); clean(root, before); return [`Dropped: ${before.idea}`, `To bring it back, within two weeks: git branch <name> ${before.head.slice(0, 10)}`, ...stays]; }
    const work = held(root, id);
    if (git(['status', '--porcelain'], { cwd: copy, may: true })) { git(['add', '-A'], { cwd: copy }); git(['commit', '-q', '--no-verify', '--no-gpg-sign', '-m', 'Not finished'], { cwd: copy }); }
    const head = headOf(root, work), beside = git(['rev-parse', 'HEAD'], { cwd: copy, may: true });
    const back = [head, ...(beside && beside !== head ? [beside] : [])].map((commit) => `git branch <name> ${commit.slice(0, 10)}`).join(', and: ');
    if (work.pull) must(hub(work.github, 'PATCH', `/pulls/${work.pull.number}`, { state: 'closed' }), 'close the pull request');
    const stays = inTurn(root, () => {
      again(root, work);
      finish(work);
      Object.assign(work, { state: 'dropped', ended: now(), head });
      save(root, work);
      return deletePushed(root, work);
    });
    clean(root, work);
    return [`Dropped: ${work.idea}`, `To bring it back, within two weeks: ${back}`, ...(work.pull ? [`Closed: ${work.pull.url}`] : []), ...stays];
  },

  ask(args) {
    const { flags, rest: [question] } = parse(args, { advice: '', work: '' });
    const root = project();
    settingsOf(root);
    if (!flags.advice?.trim()) refuse('a question comes with its advice: --advice "<what you would do, and why>"');
    if (!question?.trim()) refuse('say the question');
    const again = flags.work ? judge(root, workOf(root, flags.work), settingsOf(root)).again : [];
    const [moved, changed] = [true, false].map((only) => again.filter((a) => onlyMainMoved(root, a) === only));
    const first = moved.length ? `Your yes still covers the same change: only the main branch moved in ${moved.map((a) => a.file).join(', ')}.` : undefined;
    // The same words for the same work are the same question: its new answer takes the place of the first.
    const before = [...answersIn(root).map((a) => ({ id: a.id, text: a.question, work: a.work })), ...openQuestions(root)].find((q) => q.work === flags.work && oneLine(q.text).toLowerCase() === oneLine(question).toLowerCase());
    const id = before?.id ?? freeName(root, `question-${nameFor(question, flags.work)}`);
    // The answer will be about what there is now, whatever is committed while the person thinks.
    const work = flags.work && workOf(root, flags.work), copy = work && at(root, 'copies', work.id);
    write(at(root, 'asked', `${id}.json`), { change: work ? changeOf(root, work) : {}, early: Boolean(work && git(['status', '--porcelain'], { cwd: copy, may: true })) });
    writeEntry(root, { id, kind: 'question', at: now(), work: flags.work, advice: flags.advice, first, text: question });
    return [`Question: ${id}`, ...(moved.length ? [`Ask it so: ${first} ${question.trim()}`] : []), ...changed.map((a) => `Say what changed since their yes: git diff ${a.yes.change[a.file].now.slice(0, 12)} ${a.now.now.slice(0, 12)} (${a.file})`)];
  },

  answer([id, said, words]) {
    const root = project(), given = answersIn(root).filter((a) => a.id === id), last = given.at(-1);
    const open = openQuestions(root).find((e) => e.id === id), about = open ? { question: oneLine(open.text), asked: open.at, work: open.work } : last;
    if (!about) refuse(`no question called ${id ?? '(nothing)'}`);
    if (!['yes', 'no'].includes(said)) refuse('say yes or no, then their words: yes when it may land as it is, no when it may not');
    if (!words?.trim()) refuse('say the answer, in their own words');
    remember(root, 'decision', `${about.question} Answer: ${words}`, { by: 'person', work: about.work });
    const file = at(root, 'asked', `${id}.json`), { change = {}, early = false } = open && existsSync(file) ? read(file) : last ?? {}, n = Math.max(0, ...given.map((a) => a.n)) + 1;
    write(at(root, 'answers', `${id}.${n}.json`), { id, n, said, answer: oneLine(words), question: about.question, work: about.work, asked: open ? open.at : now(), at: now(), change, early });
    rmSync(file, { force: true });
    rmSync(at(root, 'memory', `${id}.md`), { force: true });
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
    rmSync(at(root, 'asked', `${id}.json`), { force: true });
    return [`Forgotten: ${id}`, ...(keeps(root) ? [`Its text stays readable in the history of the branch ${NOTES}. To be rid of it, delete that branch on GitHub, then say yes again when I ask: it is written anew, without its history. Another session that is open still has the entry: forget it there too.`] : [])];
  },

  handover([words]) {
    const root = project();
    settingsOf(root);
    if (!words?.trim()) refuse('say what the next session must know');
    if (SECRET.test(words)) refuse('this looks like a password or a key: it never goes in the memory');
    write(at(root, 'handover.md'), withUnread(root, words));
    return ['Written.'];
  },

  keep([said, words]) {
    const root = project(), settings = settingsOf(root);
    if (!['yes', 'no'].includes(said) || !words?.trim()) refuse('say yes or no, then their words: omni keep <yes|no> "<their words>"');
    if (!git(['remote', 'get-url', 'origin'], { cwd: root, may: true })) refuse('this project has no remote called origin to keep them on');
    if (said === 'yes' && !thrownAway()) refuse('this machine stays, and the notes with it: there is nothing to keep elsewhere');
    if (said === 'yes' && refOf(root, BASE) && look(root)?.out) forgetSent(root); // this yes is newer than that
    const kept = settings.keep === 'yes' || refOf(root, BASE);
    change(root, (s) => ({ ...s, keep: said }));
    remember(root, 'decision', `Notes kept on a branch of the project: ${said}. Answer: ${words}`, { by: 'person' });
    if (said === 'no') {
      const open = works(root).filter((w) => !w.ended && refOf(root, `refs/remotes/origin/${w.branch}`)).map((w) => w.branch);
      return ['Written. The notes stay on this machine, and are lost with it.', ...(kept ? alone(root, () => deleteNotes(root, 'Run the same again, or delete it on GitHub.')) : []), ...(kept && open.length ? [`The unfinished work that was sent stays on GitHub: ${open.join(', ')}`] : [])];
    }
    claim(root, false, true); // only what no session holds
    const { news, why } = sendNow(root);
    return [...news, ...(!keeps(root) ? [] : [why.length ? `Written, but not all could be sent: ${why.join('; ')}` : `Written. The notes are on the branch ${NOTES}, and each change follows.`])];
  },

  save(args) {
    const { flags } = parse(args, { later: false, signs: '', 'no-secret': '' }), root = project();
    if (!keeps(root)) return ['The notes of this project stay on this machine: nothing to send.'];
    if (flags.later) { sendAll(root); return []; }
    if (flags.signs) { giveSigns(root, Number(flags.signs)); return []; }
    if (flags['no-secret']?.trim()) {
      const keys = keysInNotes(root, refOf(root, BASE), alone(root, () => treeOfNotes(root)));
      if (keys.size) remember(root, 'decision', `Not a secret: ${[...new Set(keys.values())].join(', ')}. Answer: ${flags['no-secret']}`, { by: 'person' });
      change(root, (s) => ({ ...s, notSecret: [...(s.notSecret ?? []), ...keys.keys()] }));
    }
    const { news, why } = sendNow(root);
    return { lines: [...news, why.length ? `Not sent: ${why.join('; ')}` : keeps(root) ? 'Sent.' : 'Not sent.'], code: why.length || !keeps(root) ? 1 : 0 };
  },

  remove(args) {
    const { flags } = parse(args, { yes: false });
    const root = project();
    settingsOf(root); // never a folder that is not ours
    const all = works(root), kept = (w) => w.kept && git(['rev-parse', '-q', '--verify', headRef(w)], { cwd: root, may: true }) === w.kept; // else that branch is the person's own by now
    const open = all.filter((w) => !w.ended || kept(w)), pulls = open.filter((w) => w.pull && !w.ended).map((w) => `- ${w.pull.url}`);
    const stay = pulls.length ? `\nThese pull requests stay open on GitHub:\n${pulls.join('\n')}` : '';
    if (!flags.yes) refuse(`this deletes the .omni folder: ${memory(root).length} memory entries, ${all.length} records of work${open.length ? `, and work not merged:\n${open.map((w) => `- ${w.idea}`).join('\n')}` : ''}\nYour own files and what was merged stay.${keeps(root) || refOf(root, BASE) ? `\nThe branch ${NOTES} on GitHub goes too.` : ''}${stay}\nTo do it: omni remove --yes`);
    const sent = keeps(root) || refOf(root, BASE);
    // The no first: a sending that waits its turn must find it.
    // After the branch was taken out, what is there now is another session's: only our branches go.
    const left = sent || settingsOf(root).keep === 'ask' ? alone(root, () => [...(change(root, (s) => ({ ...s, keep: 'no' })), sent ? deleteNotes(root, 'Delete it on GitHub.') : []), ...open.filter((w) => !w.pull).flatMap((w) => deletePushed(root, w))]).map((l) => `\n${l}`).join('') : '';
    forgetSent(root);
    for (const work of open) clean(root, work);
    for (const { id } of all) git(['update-ref', '-d', `refs/omni/${id}`], { cwd: root, may: true }); // where the first version kept its proofs
    // The copy of a proof whose terminal was closed is still there.
    for (const note of list(at(root, 'running'))) { const dir = text(at(root, 'running', note)); if (basename(dir) !== 'copy' || !basename(dirname(dir)).startsWith('omni-')) continue; dropCopy(root, dir); rmSync(dirname(dir), { recursive: true, force: true }); }
    const hidden = settingsOf(root).hidden;
    for (const dir of [at(root), local(root)]) deleteAll(dir);
    try { rmdirSync(git(['rev-parse', '--path-format=absolute', '--git-path', 'refs/omni-loop'], { cwd: root })); } catch { /* git took it away, or it was never there */ }
    if (hidden === false) return [`Removed. Your files and what was merged are untouched.${stay}${left}`];
    const file = excludeFile(root);
    const rest = text(file).split('\n').filter((l) => l !== HIDDEN).join('\n');
    if (rest) write(file, rest);
    else rmSync(file, { force: true });
    return [`Removed. Your files and what was merged are untouched.${stay}${left}`];
  },

  help: () => [HELP],
};

/** The commands that change the notes, and those of them that wait until these are sent: the end of a piece of work, and of a session. */
const CHANGES = { set: false, idea: false, built: false, prove: false, verdict: false, ask: false, answer: false, remember: false, forget: false, merge: true, drop: true, handover: true };

try {
  const [name = 'help', ...args] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, name)) refuse(`no command ${name}. See: omni help`);
  const root = CHANGES[name] !== undefined || name === 'status' ? project() : null;
  const met = root && keeps(root) ? meet(root, text(local(root, 'why'))) : [];
  if (met.length) console.log(met.join('\n'));
  if (name in CHANGES && keeps(root)) {
    write(local(root, 'used'), now());
    if (!atWork(readIf(local(root, 'signs')) ?? '')) beside(root, '--signs', String(SIGN));
    const long = local(root, `long.${process.pid}`);
    if (['prove', 'merge'].includes(name)) { write(long, `${process.pid} ${beganAt(process.pid)[1] ?? ''}`); process.on('exit', () => rmSync(long, { force: true })); }
  }
  const result = COMMANDS[name](args);
  const { lines, code } = Array.isArray(result) ? { lines: result, code: 0 } : result;
  if (root && name !== 'remove' && !met.length && !lines.includes(askAgain(root)[0])) lines.push(...askAgain(root));
  if (root && keeps(root)) {
    if (name in CHANGES) { if (!existsSync(local(root, 'changed'))) write(local(root, 'changed'), now()); if (CHANGES[name]) lines.push(...sendNow(root).news); else sendLater(root); }
    lines.push(...notSent(root));
  }
  console.log(lines.join('\n'));
  process.exitCode = code;
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  console.error(`Refused: ${error.message}`);
  process.exitCode = 2;
}

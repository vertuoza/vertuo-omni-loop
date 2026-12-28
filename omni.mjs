#!/usr/bin/env node
// Omni Loop: the supervisor's hands. One file, no dependency, no server. `node omni.mjs help` lists the commands.
// Everything it keeps is in the project's `.omni/` folder, as plain files hidden from git on this machine only.
import { spawnSync } from 'node:child_process';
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
  built <work>                        the builder is done: its commits are ready to prove
  prove <work>                        run setup, build and test on exactly what would land
  check <work>                        a separate copy for the checker, and what it must read
  verdict <work> <pass|fail> --saw "<what was run and seen>" [--risk "<why no decision is needed>"]
  merge <work>                        land it, when the proof is there
  drop <work>                         give a piece of work up
  ask "<question>" --advice "<advice>" [--work <work>]     a decision only a person can take
  answer <question> "<their words>"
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
const SECRET = /\bgh[pousr]_\w{20,}|\bgithub_pat_\w+|\bAKIA[0-9A-Z]{16}\b|\bsk-[\w-]{20,}|-----BEGIN |:\/\/[^/\s:]+:[^/\s@]+@/;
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
  const files = (git(['ls-files'], { cwd: root }) || '').split('\n').filter(Boolean);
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

// ---- what a piece of work still misses

const headOf = (root, work) => git(['rev-parse', `refs/heads/${work.branch}`], { cwd: root });
const baseOf = (root, work) => git(['rev-parse', `refs/heads/${work.into}`], { cwd: root });
function riskyFiles(root, work, settings) {
  const files = (git(['diff', '--name-only', '--no-renames', `${work.into}...${work.branch}`], { cwd: root }) || '').split('\n').filter(Boolean);
  return files.filter((f) => settings.riskyPlaces.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p || f.startsWith(`${p}/`))));
}
const openQuestions = (root, id) => memory(root).filter((e) => e.kind === 'question' && !e.answered && (id === undefined || e.work === id));
function missing(root, work, settings) {
  const out = [], head = headOf(root, work), base = baseOf(root, work);
  const proof = work.proofs.at(-1), verdict = work.verdicts.at(-1);
  if (head === git(['merge-base', head, base], { cwd: root })) return ['nothing is committed on its branch yet'];
  if (!proof || proof.head !== head) out.push(`its last commit is not proven: omni prove ${work.id}`);
  else if (!proof.ok) out.push('the proof failed: repair, then prove again');
  else if (proof.base !== base) out.push(`${work.into} moved since the proof: omni prove ${work.id}`);
  if (!verdict || verdict.head !== head) out.push(`its last commit is not checked: omni check ${work.id}`);
  else if (verdict.result === 'fail') out.push('the checker said fail: repair, then prove and check again');
  else {
    const risky = riskyFiles(root, work, settings);
    const answered = memory(root).some((e) => e.kind === 'question' && e.work === work.id && e.answered);
    if (risky.length && !answered && !verdict.risk) out.push(`it touches ${risky.join(', ')}: ask the person, or have the checker say why no decision is needed (--risk)`);
  }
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
  git(['update-ref', '-d', `refs/omni/${work.id}`], { cwd: root, may: true });
}

const excludeFile = (root) => git(['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'], { cwd: root });
const HIDDEN = '/.omni/';

// ---- the commands

const COMMANDS = {
  scan(args) {
    const { flags } = parse(args, { try: false });
    const root = project(), found = scan(root), c = found.commands, out = [];
    const from = c.from ? `, from ${c.from}` : '';
    out.push(`Files: ${found.files}`);
    for (const k of ['setup', 'build', 'test']) out.push(`${k}: ${c[k] ? c[k] + from : 'not known'}`);
    out.push(`Lands on: ${found.lands.branch}${found.lands.remote ? ', and has a remote' : ', on this machine only'}`);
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
    settingsOf(root);
    const entries = memory(root), all = works(root), open = all.filter((w) => !w.ended), landed = all.filter((w) => w.state === 'merged');
    const questions = openQuestions(root), out = [];
    if (questions.length) out.push('Needs you:', ...questions.map((q) => `- ${q.text} My advice: ${q.advice}`));
    else out.push('You have nothing to do.');
    if (open.length) out.push('Running:', ...open.map((w) => `- ${w.idea} (${w.state}, for ${length(took(root, w, entries).work)})`));
    if (landed.length) {
      const last = landed.sort((a, b) => a.ended.localeCompare(b.ended)).slice(-5), middle = median(last.map((w) => took(root, w, entries).work));
      out.push('Landed:', ...last.map((w) => `- ${w.idea} (${hour(w.ended)}, in ${length(took(root, w, entries).work)})`));
      out.push(`Time from idea to merged: ${length(middle)}, the middle of the last ${last.length}. Target: 1 hour, ${middle <= BUDGET ? 'met' : 'MISSED'}.`);
    }
    return out;
  },

  idea(args) {
    const { flags, rest: [idea] } = parse(args, { done: '' });
    const root = project();
    settingsOf(root);
    if (!idea?.trim() || !flags.done?.trim()) refuse('say the idea, and how we will know it is done: omni idea "<idea>" --done "<how we know>"');
    if (git(['remote'], { cwd: root })) refuse('this project has a remote, and landing through a remote is not built yet. Nothing was started');
    if (!git(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root, may: true })) git(['commit', '-q', '--allow-empty', '-m', 'First commit'], { cwd: root });
    const base = slug(idea);
    let id = base;
    for (let n = 2; existsSync(recordFile(root, id)) || git(['rev-parse', '-q', '--verify', `refs/heads/omni/${id}`], { cwd: root, may: true }); n++) id = `${base}-${n}`;
    const into = defaultBranch(root), work = { id, idea: oneLine(idea), done: oneLine(flags.done), branch: `omni/${id}`, into, started: now(), state: 'build', steps: [], proofs: [], verdicts: [] };
    git(['worktree', 'add', '-q', '-b', work.branch, at(root, 'copies', id), into], { cwd: root });
    begin(work, 'build');
    save(root, work);
    return [`Work: ${id}`, `Copy: ${at(root, 'copies', id)}`, `Branch: ${work.branch}`];
  },

  built([id]) {
    const root = project(), work = workOf(root, id), copy = at(root, 'copies', id);
    const left = git(['status', '--porcelain'], { cwd: copy });
    if (left) refuse(`not everything is committed in the copy:\n${left}`);
    if (headOf(root, work) === git(['merge-base', work.branch, work.into], { cwd: root })) refuse('nothing is committed on its branch yet');
    begin(work, 'prove and check');
    save(root, work);
    return [`Ready to prove and check: ${git(['rev-parse', '--short', work.branch], { cwd: root })}`];
  },

  prove([id]) {
    const root = project(), settings = settingsOf(root), work = workOf(root, id);
    if (!settings.test) refuse('no test command is known, so nothing can be proven. The change must bring a test and a way to run it, then: omni set test "<command>"');
    const head = headOf(root, work), base = baseOf(root, work);
    if (head === git(['merge-base', head, base], { cwd: root })) refuse('nothing is committed on its branch yet');
    const start = now();
    const result = inCopy(root, base, (dir) => {
      const joined = git(['merge', '-q', '--no-ff', '-m', work.idea, head], { cwd: dir, may: true });
      if (joined === null) return { runs: [{ name: 'join', command: `merge into ${work.into}`, ok: false, seconds: 0, end: `It conflicts with ${work.into}. Merge ${work.into} into ${work.branch} in the copy, and prove again.` }] };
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
      `Asked: ${work.idea}`, `Done when: ${work.done}`, `Your copy: ${dir}`, `The change: git diff ${work.into}...HEAD`,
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
    const root = project(), settings = settingsOf(root), work = workOf(root, id), gaps = missing(root, work, settings);
    if (gaps.length) refuse(`not yet:\n${gaps.map((g) => `- ${g}`).join('\n')}`);
    const { lands, base } = work.proofs.at(-1); // what lands is the very commit that was proven
    if (git(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root, may: true }) === work.into) git(['merge', '-q', '--ff-only', lands], { cwd: root });
    else git(['update-ref', `refs/heads/${work.into}`, lands, base], { cwd: root });
    finish(work);
    Object.assign(work, { state: 'merged', ended: now(), merged: lands });
    save(root, work);
    clean(root, work);
    const { work: spent } = took(root, work);
    return [`Merged: ${work.idea}`, `Time: ${length(spent)}. Target: 1 hour, ${spent <= BUDGET ? 'met' : 'MISSED'}. Full test runs: ${work.proofs.length}.`, `To undo: git revert -m 1 ${lands.slice(0, 10)}`];
  },

  drop([id]) {
    const root = project(), work = workOf(root, id), head = headOf(root, work);
    finish(work);
    Object.assign(work, { state: 'dropped', ended: now(), head });
    save(root, work);
    clean(root, work);
    return [`Dropped: ${work.idea}`, `Its last commit was ${head.slice(0, 10)}`];
  },

  ask(args) {
    const { flags, rest: [question] } = parse(args, { advice: '', work: '' });
    const root = project();
    settingsOf(root);
    if (!flags.advice?.trim()) refuse('a question comes with its advice: --advice "<what you would do, and why>"');
    if (flags.work) workOf(root, flags.work);
    return [`Question: ${remember(root, 'question', question, { work: flags.work, advice: flags.advice })}`];
  },

  answer([id, words]) {
    const root = project(), found = memory(root).find((e) => e.id === id && e.kind === 'question');
    if (!found) refuse(`no question called ${id ?? '(nothing)'}`);
    if (found.answered) refuse('it is answered already');
    if (!words?.trim()) refuse('say the answer, in their own words');
    remember(root, 'decision', `${found.text} Answer: ${words}`, { by: 'person', work: found.work });
    writeEntry(root, { ...found, answered: now(), answer: words });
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
    const all = works(root), open = all.filter((w) => !w.ended);
    if (!flags.yes) refuse(`this deletes the .omni folder: ${memory(root).length} memory entries, ${all.length} records of work${open.length ? `, and work not merged:\n${open.map((w) => `- ${w.idea}`).join('\n')}` : ''}\nYour own files and what was merged stay. To do it: omni remove --yes`);
    for (const work of open) clean(root, work);
    // The copy of a proof whose terminal was closed is still there.
    for (const [, dir] of git(['worktree', 'list', '--porcelain'], { cwd: root }).matchAll(/^worktree (.*[\\/]omni-[^\\/]+[\\/]copy)$/gm)) rmSync(dirname(dir), { recursive: true, force: true });
    rmSync(at(root), { recursive: true, force: true });
    git(['worktree', 'prune'], { cwd: root });
    const file = excludeFile(root);
    const rest = text(file).split('\n').filter((l) => l !== HIDDEN).join('\n');
    if (rest) write(file, rest);
    else rmSync(file, { force: true });
    return ['Removed. Your files and what was merged are untouched.'];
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

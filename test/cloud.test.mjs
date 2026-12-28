// A machine that is thrown away: what the person agreed to keep is on a branch of the project, and a new machine carries on from it.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { project, SUM } from './project.mjs';

const NOTES = 'omni-memory';
/** A cloud session on a project of the played GitHub, whose person said yes. */
function cloud(t, says) {
  const p = project(t, SUM, { cloud: true }), hub = p.hub(says);
  p.init();
  assert.match(p.omni('keep', 'yes', 'keep them').out, /The notes are on the branch omni-memory/);
  const another = () => project(t, {}, { cloud: true, from: p.root });
  return { p, hub, another };
}
const ask = (p, words, ...more) => /Question: (\S+)/.exec(p.omni('ask', words, '--advice', 'x', ...more).out)[1];
const idea = (p, words) => /Work: (\S+)/.exec(p.omni('idea', words, '--done', 'x').out)[1];
/** GitHub does not answer this machine any more, until it is given back. */
function offline(p) {
  const key = `url.${p.git('config', '--get-regexp', '^url\\..*insteadof$').split(' ')[0].slice(4, -10)}.insteadOf`;
  p.git('config', '--unset', key);
  p.git('config', 'url./nowhere/.insteadOf', 'https://github.com/');
  return () => { p.git('config', '--unset', 'url./nowhere/.insteadOf'); p.git('config', key, 'https://github.com/acme/shop.git'); };
}
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
/** Until something is there: never a guess of how long it takes. */
async function until(there) { for (let n = 0; n < 400; n++) { if (there()) return; await wait(25); } assert.fail('it never came'); }
const commit = (p, copy, files) => { p.put(files, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'x'], copy); };

test('a machine goes, and a new one carries on with a decision, a correction and the unfinished work', (t) => {
  const { p, hub, another } = cloud(t);
  p.omni('remember', 'decision', 'Prices are in euros');
  p.omni('remember', 'correction', 'Say it in French');
  const { id, copy } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('prove', id);
  const question = ask(p, 'Round up?', '--work', id);
  p.omni('answer', question, 'no', 'never');
  commit(p, copy, { 'more.js': '2\n' });
  assert.equal(p.omni('save').out, 'Sent.');
  rmSync(p.root, { recursive: true, force: true });

  const q = another(), { code, out } = q.omni('start');
  assert.equal(code, 0, out);
  for (const known of [/Prices are in euros/, /Say it in French/, /"never" \(their no to: Round up\?\)/, /add-a-product-\w+: Add a product/, /proof stayed on another machine|not proven/]) assert.match(out, known);
  assert.doesNotMatch(out, /Ask the person this first/, 'the question is asked once');
  assert.equal(readFileSync(join(q.root, '.omni/copies', id, 'more.js'), 'utf8'), '2\n');
  assert.equal(q.git('status', '--porcelain'), '', 'the project itself shows nothing');
  q.omni('built', id); q.omni('prove', id);
  q.check(id, 'pass', '--respects', `${question}.1: Nothing is rounded.`);
  assert.equal(q.omni('merge', id).code, 0);
  assert.equal(hub.git('show', 'main:more.js'), '2');
});

test('the notes never mix with the code', (t) => {
  const { p, hub } = cloud(t);
  p.build('Add a product', { 'product.js': '1\n' });
  p.omni('handover', 'carry on');
  const files = hub.git('ls-tree', '-r', '--name-only', NOTES).split('\n');
  assert.ok(files.includes('handover.md') && files.some((f) => /^work\/add-a-product-\w+\.json$/.test(f)));
  assert.deepEqual(files.filter((f) => !/^(settings\.json|handover\.md|(memory|answers|asked|work)\/)/.test(f)), []);
  assert.equal(hub.git('merge-base', 'main', NOTES), '', 'no common history');
  assert.doesNotMatch(hub.git('ls-tree', '-r', '--name-only', hub.git('for-each-ref', '--format=%(refname:short)', 'refs/heads/omni/')), /\.omni/);
});

test('on a machine that stays, nothing is asked and nothing is sent', (t) => {
  const p = project(t, SUM), hub = p.hub();
  assert.doesNotMatch(p.init().out + p.omni('start').out, /thrown away|omni-memory/);
  p.omni('handover', 'carry on');
  assert.match(p.omni('save').out, /nothing to send/);
  assert.equal(hub.git('branch', '--list', NOTES), '');
});

test('before the answer nothing leaves, and a public project gets the advice no', (t) => {
  for (const [says, advice] of [[{ public: true }, /everyone could read what we decide\. My advice: no/], [{}, /My advice: yes/]]) {
    const p = project(t, SUM, { cloud: true }), hub = p.hub(says);
    assert.match(p.init().out, advice);
    assert.match(p.omni('start').out, advice);
    p.omni('handover', 'carry on');
    assert.equal(hub.git('branch', '--list', NOTES), '');
    assert.equal(p.omni('keep', 'no', 'no thanks').code, 0);
    assert.doesNotMatch(p.omni('start').out, /Ask the person this first/);
    p.omni('handover', 'carry on');
    assert.equal(hub.git('branch', '--list', NOTES), '');
  }
});

test('two machines: nothing is overwritten, and the second is warned at its start', (t) => {
  const { p, hub, another } = cloud(t), q = another();
  assert.match(q.omni('start').out, /Another machine was at work on this project \d+ min ago\. Before anything runs, ask the person/);
  p.omni('remember', 'decision', 'Same words', '--why', 'one');
  q.omni('remember', 'decision', 'Same words', '--why', 'two');
  p.omni('handover', 'from the first');
  assert.equal(q.omni('handover', 'from the second').code, 0);
  assert.match(hub.git('show', `${NOTES}:handover.md`), /from the second\n\nFrom another machine:\nfrom the first/);
  assert.match(p.omni('start').out, /from the second/);
  const all = hub.git('grep', '-h', '^why:', NOTES);
  assert.match(all, /one/); assert.match(all, /two/);
});

test('the same work on two machines stops, and says so', (t) => {
  const { p, another } = cloud(t), { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('save');
  const q = another();
  q.omni('start');
  p.omni('prove', id); p.omni('save');
  q.omni('check', id); q.omni('verdict', id, 'pass', '--saw', 'x');
  assert.match(q.omni('handover', 'x').out, /worked on on two machines at the same time/);
  assert.match(q.omni('merge', id).out, /bring them together/);
});

test('two answers to one question both stay, and the later one stands', (t) => {
  const { p, hub, another } = cloud(t), question = ask(p, 'Round up?');
  p.omni('save');
  const q = another();
  q.omni('start');
  p.omni('answer', question, 'yes', 'go'); p.omni('save');
  q.omni('answer', question, 'no', 'never'); q.omni('handover', 'x');
  assert.match(hub.git('ls-tree', '-r', '--name-only', NOTES), /answers\/question-round-up-\w+\.1\.json\nanswers\/question-round-up-\w+\.2\.json/);
  p.omni('handover', 'y');
  for (const one of [p, q]) assert.match(one.omni('answers').out, /"never"/);
});

test('when the notes do not pass, the next command says since when, and what is lost', (t) => {
  const { p, hub } = cloud(t), hook = join(`${p.root}-hub`, 'git/hooks/pre-receive');
  writeFileSync(hook, '#!/bin/sh\necho "not on this branch" >&2\nexit 1\n'); chmodSync(hook, 0o755);
  assert.match(p.omni('handover', 'x').out, /Your notes since .* are on this machine only: the push was refused: .*lost with the machine/);
  assert.match(p.omni('status').out, /on this machine only/);
  rmSync(hook);
  assert.equal(p.omni('save').out, 'Sent.');
  assert.doesNotMatch(p.omni('status').out, /on this machine only/);
  assert.equal(hub.git('show', `${NOTES}:handover.md`), 'x');
});

test('no key leaves with the notes, or with a commit that is saved', (t) => {
  const key = `AKIA${'G'.repeat(16)}`, { p, hub } = cloud(t);
  p.omni('set', 'test', `echo ${key.slice(0, 10)}""${key.slice(10)}; exit 1`);
  const { id, copy } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('prove', id);
  assert.equal(p.omni('save').out, 'Sent.');
  assert.match(hub.git('show', `${NOTES}:work/${id}.json`), /\(a key\)/, 'the output of a test hides it');
  commit(p, copy, { 'k.js': key });
  assert.equal(p.omni('save').code, 1);
  assert.match(p.omni('status').out, /hold what looks like a key/);
  assert.equal(hub.git('show', `omni/${id}:k.js`).includes(key), false);
  p.put({ '.omni/handover.md': key });
  assert.equal(p.omni('save').code, 1);
  assert.equal(hub.git('log', '-p', '--all').includes(key), false);
});

test('what is forgotten can be taken out of the history, by deleting the branch', (t) => {
  const { p, hub } = cloud(t);
  p.omni('remember', 'decision', 'A thing to forget');
  p.omni('save');
  assert.match(p.omni('forget', /decision-a-thing-to-forget-\w+/.exec(p.omni('start').out)[0]).out, /delete that branch on GitHub/);
  hub.git('branch', '-D', NOTES);
  assert.match(p.omni('handover', 'x').out, /was taken out on GitHub.*Ask the person/);
  assert.equal(hub.git('branch', '--list', NOTES), '', 'it is not written again by itself');
  assert.match(p.omni('start').out, /Ask the person this first/);
  p.omni('keep', 'yes', 'again');
  assert.equal(hub.git('rev-list', '--count', NOTES), '1');
  assert.equal(hub.git('log', '-p', NOTES).includes('A thing to forget'), false);
});

test('taken out, the branches go too, or the one that stays is named', (t) => {
  for (const denied of [false, true]) {
    const { p, hub, another } = cloud(t);
    const before = p.git('for-each-ref', 'refs/omni-notes', 'refs/omni-loop');
    assert.notEqual(before, '');
    const id = /Work: (\S+)/.exec(p.omni('idea', 'Add', '--done', 'x').out)[1];
    commit(p, join(p.root, '.omni/copies', id), { 'a.js': '1\n' });
    p.omni('save');
    assert.match(hub.git('branch', '--list', 'omni/*'), /omni\/add/);
    if (denied) hub.git('config', 'receive.denyDeletes', 'true');
    const { code, out } = p.omni('remove', '--yes');
    assert.equal(code, 0, out);
    assert.equal(/The branch omni-memory stays on GitHub: .* It is empty now/.test(out), denied);
    assert.equal(hub.git('branch', '--list', 'omni*') === '', !denied);
    assert.equal(p.git('for-each-ref', 'refs/omni-notes', 'refs/omni-loop'), '');
    assert.equal(existsSync(join(p.root, '.omni')), false);
    const next = another();
    assert.match(next.omni('start').out, /not set up here/, 'a later session does not take them in');
    assert.equal(next.init().code, 0);
    assert.match(next.omni('keep', 'yes', 'again').out, /The notes are on the branch/);
  }
});

test('yes, no, yes again: nothing is lost here, and another machine stops too', (t) => {
  for (const denied of [false, true]) {
    const { p, hub, another } = cloud(t);
    p.omni('answer', ask(p, 'Round up?'), 'no', 'never');
    p.omni('save');
    const q = another();
    q.omni('start');
    if (denied) hub.git('config', 'receive.denyDeletes', 'true');
    p.omni('keep', 'no', 'stop');
    const { out } = q.omni('handover', 'written on the other');
    assert.match(out, /was taken out on GitHub\. Nothing is sent any more/);
    assert.match(q.omni('start').out, /written on the other[\s\S]*"never"/);
    if (denied) assert.equal(hub.git('ls-tree', '-r', '--name-only', NOTES), '');
    else assert.equal(hub.git('branch', '--list', NOTES), '');
    assert.match(p.omni('keep', 'yes', 'on again').out, /The notes are on the branch/);
    assert.match(p.omni('start').out, /"never"/);
    assert.match(hub.git('ls-tree', '-r', '--name-only', NOTES), /answers\//);
  }
});

test('without an answer from GitHub, a no is not said done, and is done the next time', (t) => {
  const { p, hub } = cloud(t), back = offline(p);
  assert.match(p.omni('keep', 'no', 'stop').out, /GitHub did not answer: the branch omni-memory stays there/);
  back();
  p.omni('keep', 'no', 'stop');
  assert.equal(hub.git('branch', '--list', NOTES), '');
  const { p: r } = cloud(t);
  offline(r);
  assert.match(r.omni('remove', '--yes').out, /GitHub did not answer: the branch omni-memory stays there/);
});

test('a no is the end, also for a sending that was waiting its turn', async (t) => {
  const { p, hub } = cloud(t), lock = join(p.root, '.git/omni-loop/lock'), settings = join(p.root, '.omni/settings.json');
  const sent = hub.git('rev-parse', NOTES);
  writeFileSync(lock, String(process.pid)); // another sending is on its way
  p.omni('remember', 'decision', 'One');
  await wait(500);
  writeFileSync(settings, readFileSync(settings, 'utf8').replace('"keep": "yes"', '"keep": "no"'));
  rmSync(lock);
  await wait(1000);
  assert.equal(hub.git('rev-parse', NOTES), sent);
  writeFileSync(lock, '999999999'); // left by a command that was killed
  const from = Date.now();
  p.omni('keep', 'no', 'stop');
  assert.ok(Date.now() - from < 5000, 'nobody waits for it');
  assert.equal(hub.git('branch', '--list', NOTES), '');
});

test('a first start that was cut, or that GitHub did not answer, begins again', (t) => {
  const { p, another } = cloud(t);
  p.omni('remember', 'decision', 'Prices are in euros');
  const { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('save');
  const q = another(), back = offline(q);
  const silent = q.omni('start');
  assert.equal(silent.code, 2);
  assert.match(silent.out, /GitHub did not answer, so I cannot see whether this project has notes/);
  back();
  q.put({ '.omni/memory/decision-half.md': 'kind: decision\nat: 2026-01-01T00:00:00.000Z\n\nhalf\n' }); // killed while it took them in
  assert.match(q.init().out, /has notes already/);
  assert.match(q.omni('start').out, /Prices are in euros/);
  assert.equal(readFileSync(join(q.root, '.omni/copies', id, 'product.js'), 'utf8'), '1\n');
  offline(q);
  const later = q.omni('start');
  assert.equal(later.code, 0, 'a machine that has its notes starts without GitHub');
  assert.match(later.out, /GitHub did not answer/);
});

test('questions and ideas that begin with the same words stay apart', (t) => {
  const { p, another } = cloud(t), q = another();
  q.omni('start');
  const [orders, invoices] = [ask(p, 'Should we delete the old orders?'), ask(q, 'Should we delete the old invoices?')];
  assert.notEqual(orders, invoices);
  p.omni('answer', orders, 'no', 'keep the orders'); p.omni('save');
  q.omni('answer', invoices, 'yes', 'fine'); q.omni('save');
  assert.notEqual(idea(p, 'Add a small button to the header'), idea(q, 'Add a small button to the footer'));
  p.omni('save'); q.omni('save');
  for (const one of [p, q]) { const { out } = one.omni('start'); for (const known of [/keep the orders/, /to the header/, /to the footer/]) assert.match(out, known); }
});

test('the last answer stands, whatever the order in which the machines sent theirs', (t) => {
  const { p, another } = cloud(t), question = ask(p, 'Round up?');
  p.omni('save');
  const q = another();
  q.omni('start');
  p.omni('answer', question, 'yes', 'go');
  q.omni('answer', question, 'yes', 'sure');
  p.omni('answer', question, 'no', 'never');
  p.omni('save'); q.omni('save'); p.omni('save');
  for (const one of [p, q]) assert.match(one.omni('answers').out, /"never"/);
});

test('a sending that was cut after GitHub took it is our own, not another machine', (t) => {
  const { p } = cloud(t), { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('save');
  const before = p.git('rev-parse', 'refs/omni-notes/base');
  p.omni('prove', id); p.omni('save');
  p.git('update-ref', 'refs/omni-notes/base', before);
  p.check(id, 'pass');
  assert.equal(p.omni('save').out, 'Sent.');
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
});

test('a command that looks like a key does not stop the notes for good', (t) => {
  const { p, hub } = cloud(t), url = ['postgres:', '//me:me', '@localhost/test'].join('');
  p.omni('set', 'test', `DB=${url} true`);
  const { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('prove', id);
  assert.match(p.omni('save').out, /Not sent: this looks like a password or a key: settings\.json.*omni save --no-secret/);
  p.omni('set', 'test', 'true');
  assert.equal(p.omni('save').out, 'Sent.', 'once it is out of the command, nothing else holds it');
  p.omni('set', 'test', `DB=${url} true`);
  assert.equal(p.omni('save', '--no-secret', 'only on my machine').out, 'Sent.');
  assert.match(hub.git('show', `${NOTES}:settings.json`), /localhost/);
});

test('only the notes leave, and never from a machine that stays', (t) => {
  const { p, hub } = cloud(t);
  p.put({ '.omni/private.txt': 'x', '.omni/memory/sub/x.txt': 'x' });
  p.omni('handover', 'x');
  assert.doesNotMatch(hub.git('ls-tree', '-r', '--name-only', NOTES), /x\.txt|private/);
  const r = project(t, SUM);
  r.hub(); r.init();
  assert.equal(r.omni('keep', 'yes', 'x').code, 2);
});

test('the branch was taken out and written anew: a machine still open loses nothing', (t) => {
  for (const how of ['deleted', 'emptied']) {
    const { p, hub, another } = cloud(t), q = another();
    q.omni('start');
    q.omni('answer', ask(q, 'Round up?'), 'no', 'never');
    const { id } = q.build('Add a product', { 'product.js': '1\n' });
    q.omni('save');
    if (how === 'emptied') hub.git('config', 'receive.denyDeletes', 'true');
    p.omni('keep', 'no', 'stop'); p.omni('keep', 'yes', 'on again');
    assert.match(q.omni('save').out, /was taken out on GitHub.*Ask the person/);
    assert.match(q.omni('status').out, /Ask the person/, 'said until it is answered');
    q.omni('keep', 'yes', 'yes, both');
    for (const one of [p, q]) { const { out } = one.omni('start'); assert.match(out, /"never"/); assert.match(out, new RegExp(id)); assert.doesNotMatch(out, /was taken out/); }
  }
});

test('taken out is the end, also for a sending that waits, and after a no that did not reach GitHub', async (t) => {
  const { p, hub } = cloud(t), hook = join(`${p.root}-hub`, 'git/hooks/pre-receive');
  for (const n of ['one', 'two', 'three', 'four']) p.build(n, { [`${n}.js`]: '1\n' });
  p.omni('save');
  writeFileSync(hook, '#!/bin/sh\nsleep 0.3\n'); chmodSync(hook, 0o755);
  for (const words of ['One', 'Two', 'Three', 'Four']) p.omni('remember', 'decision', words);
  assert.match(p.omni('remove', '--yes').out, /^Removed/);
  await new Promise((done) => { setTimeout(done, 2000); });
  assert.equal(hub.git('branch', '--list', NOTES), '');
  assert.equal(existsSync(join(p.root, '.omni')), false);

  const { p: r, hub: rhub } = cloud(t), back = offline(r);
  r.omni('keep', 'no', 'stop');
  back();
  r.omni('remove', '--yes');
  assert.equal(rhub.git('branch', '--list', NOTES), '');
});

test('a copy that was cut while it was made is made again, whole', (t) => {
  const { p, another } = cloud(t), { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('save');
  const q = another(), copy = join(q.root, '.omni/copies', id);
  q.omni('start');
  q.git('worktree', 'move', copy, `${copy}.new`);
  q.git('worktree', 'lock', `${copy}.new`); // as git leaves it
  rmSync(join(`${copy}.new`, 'product.js'));
  assert.match(q.omni('start').out, /was made again/);
  assert.equal(q.run('git', ['status', '--porcelain'], copy).out, '');
  assert.equal(existsSync(`${copy}.new`), false);
});

test('our own cut sending, then another machine: only what both changed is a conflict', (t) => {
  const { p, another } = cloud(t), { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('save');
  const before = p.git('rev-parse', 'refs/omni-notes/base'), q = another();
  p.omni('prove', id); p.omni('save');
  q.omni('start'); q.omni('remember', 'decision', 'From the other'); q.omni('save');
  p.git('update-ref', 'refs/omni-notes/base', before);
  p.check(id, 'pass');
  assert.equal(p.omni('save').code, 0);
  assert.match(p.omni('start').out, /From the other/);
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
});

test('the branch of dropped work does not come back with a sending that was on its way', async (t) => {
  const { p, hub } = cloud(t), hook = join(`${p.root}-hub`, 'git/hooks/pre-receive');
  const id = idea(p, 'Add a product');
  p.omni('save');
  writeFileSync(hook, '#!/bin/sh\ngrep -q refs/heads/omni/ && touch arrived && sleep 1.5\nexit 0\n'); chmodSync(hook, 0o755);
  commit(p, join(p.root, '.omni/copies', id), { 'product.js': '1\n' });
  p.omni('remember', 'decision', 'One'); // sends this commit too, for the first time
  for (let n = 0; n < 100 && !existsSync(join(`${p.root}-hub`, 'git/arrived')); n++) await wait(50);
  const { code, out } = p.omni('drop', id);
  assert.equal(code, 0, out);
  await wait(2000);
  assert.equal(hub.git('branch', '--list', `omni/${id}`), '');
});

// Each race is held open by the test: between a read and a write, whatever the speed of the machine.

/** Runs before the tool: stops it where it asks whether the holder of the lock is alive, says so, and then answers that it is not. */
const HOLD_KILL = `import { existsSync, writeFileSync } from 'node:fs';
const { HOLD } = process.env, real = process.kill.bind(process);
process.kill = (pid, signal) => {
  if (signal !== 0 || existsSync(HOLD + '.done')) return real(pid, signal);
  writeFileSync(HOLD + '.here', '');
  while (!existsSync(HOLD + '.go')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  writeFileSync(HOLD + '.done', '');
  throw Object.assign(new Error('gone'), { code: 'ESRCH' });
};
`;
test('the lock of a dead command is taken over, never the one of the next', async (t) => {
  const { p } = cloud(t), lock = join(p.root, '.git/omni-loop/lock'), hold = join(`${p.root}-hub`, 'hold');
  writeFileSync(`${hold}.mjs`, HOLD_KILL);
  p.omni('save');
  await until(() => !existsSync(lock));
  writeFileSync(lock, '999999999'); // it ends while the next command looks at it
  const running = p.omniBeside(['save'], { HOLD: hold, NODE_OPTIONS: `--import=${hold}.mjs` });
  await until(() => existsSync(`${hold}.here`));
  rmSync(lock); writeFileSync(lock, String(process.pid)); // and another has it by now, alive
  writeFileSync(`${hold}.go`, '');
  await until(() => existsSync(`${hold}.done`));
  await wait(400);
  assert.equal(existsSync(lock) && readFileSync(lock, 'utf8'), String(process.pid));
  rmSync(lock);
  assert.equal((await running).out, 'Sent.');
});

test('built, while the same commit is on its way already', async (t) => {
  const { p, hub } = cloud(t), hook = join(`${p.root}-hub`, 'git/hooks/pre-receive'), here = join(`${p.root}-hub`, 'here'), go = join(`${p.root}-hub`, 'go');
  const id = idea(p, 'Add a product'), copy = join(p.root, '.omni/copies', id);
  p.omni('save');
  commit(p, copy, { 'product.js': '1\n' });
  // The first sending of the branch is held at GitHub; a second one beside it is held as long.
  writeFileSync(hook, `#!/bin/sh\nif grep -q refs/heads/omni/; then touch ${here}; while [ ! -f ${go} ]; do sleep 0.05; done; fi\nexit 0\n`); chmodSync(hook, 0o755);
  const sending = p.omniBeside(['save']);
  await until(() => existsSync(here));
  const building = p.omniBeside(['built', id]);
  await wait(1000);
  writeFileSync(go, '');
  const { code, out } = await building;
  assert.equal(code, 0, out);
  assert.equal((await sending).code, 0);
  assert.equal(hub.git('rev-parse', `omni/${id}`), p.run('git', ['rev-parse', 'HEAD'], copy).out);
});

test('a record that changed while a command ran is never written over', async (t) => {
  const { p } = cloud(t), { id } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('prove', id); p.omni('check', id); p.omni('save');
  const record = join(p.root, '.omni/work', `${id}.json`), hub = `${p.root}-hub`, bin = join(hub, 'bin'), real = p.run('sh', ['-c', 'command -v git']).out;
  // Holds the verdict after it read the record, at its first call of git from the copy of the checker.
  mkdirSync(bin);
  writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$PWD" in *-check) touch ${hub}/here; while [ ! -f ${hub}/go ]; do sleep 0.05; done;; esac\nexec ${real} "$@"\n`); chmodSync(join(bin, 'git'), 0o755);
  const verdict = ['verdict', id, 'pass', '--saw', 'x'];
  const running = p.omniBeside(verdict, { PATH: `${bin}${delimiter}${dirname(fileURLToPath(import.meta.url))}/bin${delimiter}${process.env.PATH}` });
  await until(() => existsSync(join(hub, 'here')));
  writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), both: true })); // as the joining of the notes does
  writeFileSync(join(hub, 'go'), '');
  const { code, out } = await running;
  assert.equal(code, 2);
  assert.match(out, /changed while this ran: nothing was written/);
  assert.equal(JSON.parse(readFileSync(record, 'utf8')).both, true);
  assert.equal(p.omni(...verdict).code, 0, 'the same again works');
});

test('a yes said right after the branch was deleted by hand is the one that counts', (t) => {
  for (const anew of [false, true]) {
    const { p, hub, another } = cloud(t), q = another();
    q.omni('start');
    p.omni('remember', 'decision', 'Prices are in euros'); p.omni('save');
    hub.git('branch', '-D', NOTES);
    if (anew) { q.omni('handover', 'x'); q.omni('keep', 'yes', 'again'); }
    const { out } = p.omni('keep', 'yes', 'I deleted it, go on');
    assert.doesNotMatch(out, /was taken out/);
    assert.match(out, /Written\. The notes are on the branch/);
    assert.match(hub.git('ls-tree', '-r', '--name-only', NOTES), /decision-prices-are-in-euros/);
  }
});

test('removed while others wait their turn: nothing of ours stays, and nothing fails', async (t) => {
  const { p, hub } = cloud(t), lock = join(p.root, '.git/omni-loop/lock');
  p.omni('save');
  await until(() => !existsSync(lock));
  writeFileSync(lock, String(process.pid));
  const waiting = Array.from({ length: 6 }, () => p.omniBeside(['save', '--later']));
  await wait(800);
  const removing = p.omniBeside(['remove', '--yes']);
  await wait(300);
  rmSync(lock);
  const { code, out } = await removing;
  assert.equal(code, 0, out);
  await Promise.all(waiting);
  assert.equal(existsSync(join(p.root, '.omni')), false);
  assert.equal(hub.git('branch', '--list', NOTES), '');
});

test('a lock that is given back while it is looked at stops nobody', async (t) => {
  // Runs before the tool: takes the lock away just before it is read, the first time.
  const vanish = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const real = fs.readFileSync; let done = false;
fs.readFileSync = (file, ...more) => { if (!done && String(file).endsWith('/omni-loop/lock')) { done = true; fs.rmSync(file); fs.writeFileSync(process.env.SEEN, ''); } return real(file, ...more); };
syncBuiltinESMExports();`;
  for (const command of [['save'], ['handover', 'x'], ['remove', '--yes']]) {
    const { p } = cloud(t), lock = join(p.root, '.git/omni-loop/lock'), seen = join(`${p.root}-hub`, 'seen');
    writeFileSync(`${seen}.mjs`, vanish);
    p.omni('save');
    await until(() => !existsSync(lock));
    writeFileSync(lock, String(process.pid));
    const { code, out } = await p.omniBeside(command, { SEEN: seen, NODE_OPTIONS: `--import=${seen}.mjs` });
    assert.equal(existsSync(seen), true, 'the moment was held');
    assert.equal(code, 0, out);
  }
});

test('built, refused after it opened the pull request, finds it the next time', async (t) => {
  const { p, hub } = cloud(t), id = idea(p, 'Add a product'), copy = join(p.root, '.omni/copies', id), record = join(p.root, '.omni/work', `${id}.json`);
  commit(p, copy, { 'product.js': '1\n' });
  // The played GitHub opens the pull request, and at that moment another machine's notes change the record.
  const bin = join(`${p.root}-hub`, 'bin'), real = join(dirname(fileURLToPath(import.meta.url)), 'bin/gh');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$*" in *POST*pulls*) "${real}" "$@"; code=$?; printf ' ' >> "${record}"; exit $code;; esac\nexec "${real}" "$@"\n`); chmodSync(join(bin, 'gh'), 0o755);
  const first = await p.omniBeside(['built', id], { PATH: `${bin}${delimiter}${dirname(real)}${delimiter}${process.env.PATH}` });
  assert.equal(first.code, 2);
  assert.match(first.out, /changed while this ran/);
  assert.equal(hub.state().pulls.length, 1);
  const { code, out } = p.omni('built', id);
  assert.equal(code, 0, out);
  assert.match(out, /Pull request: .*\/pull\/1$/m);
  assert.equal(hub.state().pulls.length, 1);
  p.omni('prove', id); p.check(id);
  assert.equal(p.omni('merge', id).code, 0);
});

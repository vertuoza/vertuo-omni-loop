// A machine that is thrown away: what the person agreed to keep is on a branch of the project, and a new machine carries on from it.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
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
const commit = (p, copy, files) => { p.put(files, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'x'], copy); };

test('a machine goes, and a new one carries on with a decision, a correction and the unfinished work', (t) => {
  const { p, hub, another } = cloud(t);
  p.omni('remember', 'decision', 'Prices are in euros');
  p.omni('remember', 'correction', 'Say it in French');
  const { id, copy } = p.build('Add a product', { 'product.js': '1\n' });
  p.omni('prove', id);
  p.omni('answer', /Question: (\S+)/.exec(p.omni('ask', 'Round up?', '--advice', 'x', '--work', id).out)[1], 'no', 'never');
  commit(p, copy, { 'more.js': '2\n' });
  assert.equal(p.omni('save').out, 'Sent.');
  rmSync(p.root, { recursive: true, force: true });

  const q = another(), { code, out } = q.omni('start');
  assert.equal(code, 0, out);
  for (const known of [/Prices are in euros/, /Say it in French/, /"never" \(their no to: Round up\?\)/, /add-a-product: Add a product/, /proof stayed on another machine|not proven/]) assert.match(out, known);
  assert.doesNotMatch(out, /Ask the person this first/, 'the question is asked once');
  assert.equal(readFileSync(join(q.root, '.omni/copies', id, 'more.js'), 'utf8'), '2\n');
  assert.equal(q.git('status', '--porcelain'), '', 'the project itself shows nothing');
  q.omni('built', id); q.omni('prove', id);
  q.check(id, 'pass', '--respects', 'question-round-up.1: Nothing is rounded.');
  assert.equal(q.omni('merge', id).code, 0);
  assert.equal(hub.git('show', 'main:more.js'), '2');
});

test('the notes never mix with the code', (t) => {
  const { p, hub } = cloud(t);
  p.build('Add a product', { 'product.js': '1\n' });
  p.omni('handover', 'carry on');
  const files = hub.git('ls-tree', '-r', '--name-only', NOTES).split('\n');
  assert.ok(files.includes('handover.md') && files.includes('work/add-a-product.json'));
  assert.deepEqual(files.filter((f) => !/^(settings\.json|handover\.md|(memory|answers|asked|work)\/)/.test(f)), []);
  assert.equal(hub.git('merge-base', 'main', NOTES), '', 'no common history');
  assert.doesNotMatch(hub.git('ls-tree', '-r', '--name-only', 'omni/add-a-product'), /\.omni/);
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
  const { p, hub, another } = cloud(t), question = /Question: (\S+)/.exec(p.omni('ask', 'Round up?', '--advice', 'x').out)[1];
  p.omni('save');
  const q = another();
  q.omni('start');
  p.omni('answer', question, 'yes', 'go'); p.omni('save');
  q.omni('answer', question, 'no', 'never'); q.omni('handover', 'x');
  assert.match(hub.git('ls-tree', '-r', '--name-only', NOTES), /answers\/question-round-up\.1\.json\nanswers\/question-round-up\.2\.json/);
  p.omni('handover', 'y');
  for (const one of [p, q]) assert.match(one.omni('answers').out, /"never"/);
});

test('when the notes do not pass, the next command says since when, and what is lost', (t) => {
  const { p, hub } = cloud(t), hook = join(`${p.root}-hub`, 'git/hooks/pre-receive');
  writeFileSync(hook, '#!/bin/sh\necho "not on this branch" >&2\nexit 1\n'); chmodSync(hook, 0o755);
  assert.match(p.omni('handover', 'x').out, /Your notes since .* are on this machine only: GitHub refused it: .*lost with the machine/);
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
  assert.match(p.omni('forget', 'decision-a-thing-to-forget').out, /delete that branch on GitHub/);
  hub.git('branch', '-D', NOTES);
  p.omni('handover', 'x');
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

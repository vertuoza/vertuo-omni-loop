// Every way we know in which an answer of the person was lost, or covered more than they were asked. Each case landed in a version before.
import assert from 'node:assert/strict';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { project, SUM } from './project.mjs';

test('after a no, the work does not land before it changed and was checked again', (t) => {
  const p = project(t, { ...SUM, 'migrations/1.sql': 'create' });
  p.init();
  const { id, copy } = p.build('Drop the old table', { 'migrations/2.sql': 'drop' });
  const again = (...risk) => { p.omni('built', id); p.omni('prove', id); p.check(id, 'pass', ...risk); return p.omni('merge', id); };
  const commit = (...args) => { p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'more', ...args], copy); };
  const question = /Question: (\S+)/.exec(p.omni('ask', 'Delete it for good?', '--advice', 'No.', '--work', id).out)[1];
  assert.match(p.omni('answer', question, 'Keep it').out, /say yes or no/);
  assert.equal(p.omni('answer', question, 'no', 'Keep it').code, 0);
  assert.match(again('--risk', 'harmless').out, /said no to exactly this: "Keep it" \(their no to: Delete it for good\?\)/);
  commit('--allow-empty');
  assert.match(again('--risk', 'harmless').out, /said no to exactly this/, 'an empty commit is not a change');
  p.put({ 'migrations/2.sql': 'rename' }, copy);
  commit();
  assert.match(p.omni('merge', id).out, /not checked/);
  assert.match(again().out, /ask the person, or have the checker say why/, 'a no opens nothing');
  assert.match(again('--risk', 'Nothing is deleted now.').out, /the checker must say how it respects "Keep it"/);
  assert.match(again('--risk', 'x', '--respects', `${question}.1: Nothing is deleted now.`).out, /^"Keep it" \(their no to: Delete it for good\?\): Nothing is deleted now\.$/m);
});

/** A risky change, with what a person says and what the builder does next. */
function risky(t) {
  const p = project(t, { ...SUM, 'migrations/1.sql': 'create' });
  p.init();
  const { id, copy } = p.build('Change the tables', { 'migrations/2.sql': 'drop' });
  const said = (text, ...answer) => p.omni('answer', /Question: (\S+)/.exec(p.omni('ask', text, '--advice', 'x', '--work', id).out)[1], ...answer);
  const change = (files) => { p.put(files, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'more'], copy); };
  const merge = (...words) => { p.omni('built', id); p.omni('prove', id); p.check(id, 'pass', ...words); return p.omni('merge', id); };
  return { p, id, said, change, merge };
}

test('two questions: a no holds, whatever is answered to the other', (t) => {
  for (const order of [['A?', 'B?'], ['B?', 'A?']]) {
    const { said, merge } = risky(t);
    for (const question of order) said(question, question === 'A?' ? 'no' : 'yes', 'x');
    assert.match(merge().out, /said no to exactly this: "x" \(their no to: A\?\)/, order.join());
  }
});

test('a no is lifted by a yes to that very question', (t) => {
  const { said, merge } = risky(t);
  said('Drop it?', 'no', 'not now');
  said('drop it?', 'yes', 'now it is fine');
  assert.equal(merge().code, 0);
});

test('a yes is for the content it was given for: the person is asked again when a risky file changed, or another comes', (t) => {
  const { p, id, said, change, merge } = risky(t);
  said('Drop it?', 'yes', 'x');
  change({ 'product.js': 'not risky' });
  assert.equal(p.omni('ask', 'Something else?', '--advice', 'x', '--work', id).out.includes('git diff'), false);
  p.omni('forget', 'question-something-else');
  change({ 'migrations/2.sql': 'drop, and more' });
  assert.match(merge('--risk', 'harmless').out, /migrations\/2\.sql is not what the person said yes to any more: ask again/);
  const asked = p.omni('ask', 'And now?', '--advice', 'x', '--work', id).out;
  const diff = /git diff (\w+) (\w+)/.exec(asked);
  assert.match(p.git('diff', diff[1], diff[2]), /\+drop, and more/);
  p.omni('answer', /Question: (\S+)/.exec(asked)[1], 'yes', 'x');
  change({ 'migrations/3 été.sql': 'drop more' });
  assert.match(merge().out, /it touches migrations\/3 été\.sql: ask the person/);
  said('And this one?', 'yes', 'x');
  assert.equal(merge().code, 0);
});

test('when only main moved in a file the person said yes to, the question says it first', (t) => {
  const lines = (first, last) => `${[first, ...'abcdefgh', last].join('\n')}\n`;
  const p = project(t, { ...SUM, 'migrations/1.sql': lines('one', 'nine') });
  p.init();
  const { id, copy } = p.build('Change the tables', { 'migrations/1.sql': lines('one', 'NINE') });
  const ask = () => p.omni('ask', 'May it land?', '--advice', 'x', '--work', id).out;
  p.omni('answer', /Question: (\S+)/.exec(ask())[1], 'yes', 'x');
  p.put({ 'migrations/1.sql': lines('ONE', 'nine') });
  p.git('commit', '-qam', 'main moves');
  p.run('git', ['merge', '-q', '--no-edit', 'main'], copy);
  p.omni('answer', /Question: (\S+)/.exec(ask())[1], 'yes', 'x');
  const second = `${lines('ONE', 'nine').replace('d\n', 'D\n')}`;
  p.put({ 'migrations/1.sql': second });
  p.git('commit', '-qam', 'main moves again');
  p.run('git', ['merge', '-q', '--no-edit', 'main'], copy);
  assert.match(ask(), /Ask it so: Your yes still covers the same change: only the main branch moved in migrations\/1\.sql\. May it land\?/);
  assert.match(ask(), /Question: question-may-it-land\n/, 'it stays the same question');
});

/** Work with an ordinary change the person refused. */
function refused(t) {
  const p = project(t, SUM);
  p.init();
  const work = p.build('New sum', { 'a.js': '1\n' }), question = /Question: (\S+)/.exec(p.omni('ask', 'May I?', '--advice', 'x', '--work', work.id).out)[1];
  p.omni('answer', question, 'no', 'not that');
  const elsewhere = () => { p.put({ 'other.txt': 'x' }); p.git('add', 'other.txt'); p.git('commit', '-qm', 'main moves'); };
  const land = (id = work.id) => { p.omni('built', id); p.check(id); p.omni('prove', id); return p.omni('merge', id).out; };
  return { p, ...work, question, elsewhere, land };
}

test('a no holds when only something else moved', (t) => {
  const said = /said no to exactly this: "not that"/;
  const moves = {
    'main moved after a proof': ({ land, elsewhere }) => { land(); elsewhere(); return land(); },
    'main was brought into the copy': ({ p, copy, land, elsewhere }) => { elsewhere(); p.run('git', ['merge', '-q', '--no-edit', 'main'], copy); return land(); },
    'the question was forgotten': ({ p, question, land }) => { assert.equal(p.omni('forget', question).code, 2); return land(); },
    'the work was dropped and started again': ({ p, id, land }) => { p.omni('drop', id); return land(p.build('New sum', { 'a.js': '1\n' }).id); },
    'it was answered after the work was dropped': ({ p, id, question, land }) => {
      p.omni('answer', question, 'yes', 'x');
      const asked = /Question: (\S+)/.exec(p.omni('ask', 'Really?', '--advice', 'x', '--work', id).out)[1];
      p.omni('drop', id);
      p.omni('answer', asked, 'no', 'not that');
      return land(p.build('New sum', { 'a.js': '1\n' }).id);
    },
    'other work got a yes to the same words': ({ p, land }) => {
      const other = p.build('Other', { 'z.js': '1\n' });
      p.omni('answer', /Question: (\S+)/.exec(p.omni('ask', 'May I?', '--advice', 'x', '--work', other.id).out)[1], 'yes', 'x');
      return land();
    },
    'git was told to show no difference': ({ p, land }) => { p.put({ '.gitattributes': '*.js -diff\n' }); p.git('add', '.gitattributes'); p.git('commit', '-qm', 'x'); return land(); },
    'other work took the change with it': ({ p, id, land }) => {
      const other = p.build('Other', { 'z.js': '1\n' });
      p.run('git', ['merge', '-q', '--no-edit', `omni/${id}`], other.copy);
      return land(other.id);
    },
  };
  for (const [name, move] of Object.entries(moves)) assert.match(move(refused(t)), said, name);
});

test('a no that is not exactly this change any more is put to the checker, and shown when it lands', (t) => {
  const prices = { 'price.js': 'x10\n', 'docs.md': 'about\n', 'migrations/2.sql': 'add\n' };
  const cases = {
    'one of the files changed': { 'docs.md': 'more\n' },
    'it was repaired, and the rest stayed': { 'price.js': 'x1\n' },
    'a file was added': { 'late.js': 'x\n' },
  };
  for (const [name, repair] of Object.entries(cases)) {
    const p = project(t, SUM);
    p.init();
    const { id, copy } = p.build('New prices', prices);
    const question = /Question: (\S+)/.exec(p.omni('ask', 'May prices go up?', '--advice', 'x', '--work', id).out)[1];
    p.omni('answer', question, 'no', 'keep them');
    p.put(repair, copy);
    p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'x'], copy);
    p.omni('built', id); p.omni('prove', id);
    assert.match(p.omni('check', id).out, /"keep them" \(their no to: May prices go up\?\) It was about: .*price\.js/, name);
    p.omni('verdict', id, 'pass', '--saw', 'x', '--risk', 'x');
    assert.match(p.omni('merge', id).out, /the checker must say how it respects "keep them"/, name);
    p.check(id, 'pass', '--risk', 'x', '--respects', `${question}.1: Prices are as before.`);
    assert.match(p.omni('merge', id).out, /^"keep them" \(their no to: May prices go up\?\): Prices are as before\.$/m, name);
  }
});

test('a no without a change goes to the checker of all later work, until the person takes it back', (t) => {
  const p = project(t, SUM);
  p.init();
  const question = /Question: (\S+)/.exec(p.omni('ask', 'May I delete old orders?', '--advice', 'No.').out)[1];
  p.omni('answer', question, 'no', 'never');
  assert.match(p.omni('start').out, /# Answers that stand\n- "never" \(their no to: May I delete old orders\?\)/);
  for (let n = 1; n <= 5; n++) {
    const { id } = p.build(`Change ${n}`, { [`${n}.js`]: 'x\n' });
    p.omni('prove', id);
    p.check(id);
    assert.match(p.omni('merge', id).out, /must say how it respects "never"/);
    p.check(id, 'pass', '--respects', `${question}.1: No order is deleted.`);
    assert.equal(p.omni('merge', id).code, 0);
    assert.equal(/it is a rule/.test(p.omni('answers').out), n === 5);
  }
  p.omni('answer', question, 'yes', 'you may now');
  assert.equal(p.omni('answers').out, '- none');
});

/** What an agent does in a copy, and what a person answers. */
function steps(t, files = SUM) {
  const p = project(t, files);
  p.init();
  const commit = (copy, change) => { p.put(change, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'x'], copy); };
  const ask = (id, text = 'May I?') => /Question: (\S+)/.exec(p.omni('ask', text, '--advice', 'x', '--work', id).out)[1];
  const land = (id, ...more) => { p.omni('built', id); p.omni('prove', id); p.check(id, 'pass', ...more); return p.omni('merge', id); };
  return { p, commit, ask, land };
}

test('a yes covers what there was when the question was asked, and nothing after', (t) => {
  const { p, commit, ask, land } = steps(t);
  const { id, copy } = p.build('Tables', { 'migrations/2.sql': 'add column\n' }), question = ask(id);
  commit(copy, { 'migrations/2.sql': 'drop table\n' });
  p.omni('answer', question, 'yes', 'add it');
  assert.match(land(id, '--risk', 'x').out, /is not what the person said yes to any more/);
});

test('a no taken back covers what was refused, and nothing after', (t) => {
  const { p, commit, ask, land } = steps(t);
  const { id, copy } = p.build('Prices', { 'price.js': 'x2\n' }), question = ask(id);
  p.omni('answer', question, 'no', 'x');
  commit(copy, { 'migrations/9.sql': 'drop table\n' });
  p.omni('answer', question, 'yes', 'fine for the price');
  assert.match(land(id).out, /it touches migrations\/9\.sql: ask the person/);
});

test('a yes is for one change of a file, not for another that ends the same', (t) => {
  const { p, ask, land } = steps(t, { ...SUM, 'auth/r.js': 'v0\n', 'migrations/1.sql': 'old\n' });
  const agreed = (idea, make) => { const { id } = make(idea); p.omni('answer', ask(id), 'yes', 'x'); assert.equal(land(id).code, 0); };
  const without = (idea) => {
    const id = /Work: (\S+)/.exec(p.omni('idea', idea, '--done', 'x').out)[1], copy = join(p.root, '.omni/copies', id);
    p.run('git', ['rm', '-q', 'migrations/1.sql'], copy); p.run('git', ['commit', '-qm', 'x'], copy);
    return { id };
  };
  agreed('Let staff in', (idea) => p.build(idea, { 'auth/r.js': 'staff\n' }));
  agreed('Ask for a code', (idea) => p.build(idea, { 'auth/r.js': 'staff, with a code\n' }));
  assert.match(land(p.build('Tidy up', { 'auth/r.js': 'staff\n' }).id).out, /it touches auth\/r\.js: ask the person/);
  agreed('Delete the old one', without);
  p.put({ 'migrations/1.sql': 'a new one\n' }); p.git('add', '-A'); p.git('commit', '-qm', 'by a person');
  assert.match(land(without('Delete it again').id).out, /it touches migrations\/1\.sql: ask the person/);
});

test('a no about work that was dropped, or not committed yet, goes to the checker of later work', (t) => {
  for (const [first, saved, next] of [['price.js', true, 'prices.js'], ['docs.md', false, 'price.js']]) {
    const { p, ask, land } = steps(t);
    const { id, copy } = p.build('Prices', { [first]: 'price = 10\n' });
    if (!saved) p.put({ 'price.js': 'price = 10\n' }, copy);
    p.omni('answer', ask(id), 'no', 'not above 5');
    p.omni('drop', id);
    assert.match(land(p.build('Prices', { [next]: 'price = 10\n\n' }).id).out, /must say how it respects "not above 5"/, first);
  }
});

test('a no about what was not committed yet does not hold the rest', (t) => {
  const { p, ask, land } = steps(t);
  const { id, copy } = p.build('Prices', { 'docs.md': 'about\n' });
  p.put({ 'price.js': 'x10\n' }, copy);
  const question = ask(id);
  p.omni('answer', question, 'no', 'x');
  p.run('git', ['clean', '-qf'], copy);
  assert.equal(land(id, '--respects', `${question}.1: Prices did not change.`).code, 0);
});

test('a sentence of the checker is about one answer, not about a later one', (t) => {
  const { p, commit, ask, land } = steps(t);
  const { id, copy } = p.build('Prices', { 'price.js': 'x10\n' }), question = ask(id);
  p.omni('answer', question, 'no', 'not above 5 percent');
  commit(copy, { 'price.js': '4 percent\n' });
  p.omni('built', id); p.omni('prove', id); p.check(id, 'pass', '--respects', `${question}.1: It is 4 percent.`);
  p.omni('answer', question, 'no', 'never raise a price');
  assert.match(p.omni('merge', id).out, /must say how it respects "never raise a price"/);
  assert.equal(land(id, '--respects', `${question}.2: It is as before.`).code, 0);
});

test('a file with a name that JavaScript uses is a file like another', (t) => {
  const { p, ask, land } = steps(t);
  const { id } = p.build('Odd', { ['__proto__']: 'x\n' });
  p.omni('answer', ask(id), 'no', 'not that');
  assert.match(land(id).out, /said no to exactly this/);
});

test('a no given while the branch is sent is kept', (t) => {
  const p = project(t, SUM);
  p.hub();
  p.init();
  const { id, copy } = p.build('Add a product', { 'product.js': 'x\n' }), hook = join(p.root, '.git/hooks/pre-push');
  const question = /Question: (\S+)/.exec(p.omni('ask', 'May I?', '--advice', 'x', '--work', id).out)[1];
  writeFileSync(hook, `#!/bin/sh\ncd "${p.root}" && env -u GIT_DIR "${process.execPath}" "${join(import.meta.dirname, '../omni.mjs')}" answer ${question} no "not that"\n`);
  chmodSync(hook, 0o755);
  p.put({ 'more.js': 'x' }, copy); p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'more'], copy);
  p.omni('built', id); p.omni('prove', id); p.check(id);
  assert.match(p.omni('merge', id).out, /must say how it respects "not that"/);
});

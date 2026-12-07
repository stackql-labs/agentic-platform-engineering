import './env.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ascii, box, hang, markdown, strip, table, width } from '../src/console.ts';
import { checkLines, grid } from '../src/screen.ts';
import { intendedHosts, loadAgent, rulesFor } from '../src/spec.ts';

const V = '\u2502';
const TL = '\u250c';

test('width: the terminal less one column, capped, never under 60, and a sane default with no terminal', () => {
  const saved = process.env.COLUMNS;
  try {
    delete process.env.COLUMNS;
    assert.equal(width(112), 112);
    process.env.COLUMNS = '0';
    assert.equal(width(112), 112);
    process.env.COLUMNS = '40';
    assert.equal(width(112), 60);
    process.env.COLUMNS = '100';
    assert.equal(width(112), 99);
  } finally {
    if (saved === undefined) delete process.env.COLUMNS;
    else process.env.COLUMNS = saved;
  }
});

test('hang wraps a long line under the text after its label, keeping the spacing', () => {
  const line = `before  ${'word '.repeat(30).trim()}`;
  const out = hang(line, 50);
  assert.ok(out.length > 1);
  assert.ok(out.every((l) => l.length <= 50));
  assert.ok(out[0].startsWith('before  word'));
  assert.ok(out.slice(1).every((l) => l.startsWith(' '.repeat(8)) && l[8] !== ' '));
  assert.deepEqual(hang('short', 50), ['short']);
});

test('hang leaves a line alone when the width is unusable, so a terminal of 0 columns cannot hang it', () => {
  const long = 'x'.repeat(200);
  assert.deepEqual(hang(long, 0), [long]);
  assert.deepEqual(hang(long, -1), [long]);
});

test('box keeps every line inside its frame', () => {
  const lines = box([`label  ${'a '.repeat(150)}`, 'b'.repeat(300)], { title: 'look 1', note: '3 rows  0.4 s', width: 60 });
  assert.ok(strip(lines[0]).startsWith(TL));
  assert.ok(lines.every((l) => strip(l).length === 60), lines.map((l) => strip(l).length).join(','));
});

test('table fits a width by wrapping its widest column, and keeps every word', () => {
  const evidence = '198.51.100.20 is not targeted by any aie- record; public IPv4 costs about USD 3.60/month';
  const lines = table(['Policy', 'Result', 'Evidence'], [['FIN-03 No idle addresses', 'FAIL', evidence]], (s) => s, 60);
  assert.ok(lines.every((l) => l.length <= 60), lines.map((l) => l.length).join(','));
  const text = lines.join(' ').replace(new RegExp(`[${V}\\s]+`, 'g'), ' ');
  for (const word of evidence.split(' ')) assert.ok(text.includes(word), word);
});

test('markdown draws a pipe table as a table, and ascii replaces the model\'s punctuation', () => {
  const lines = markdown('# report\n| a | b |\n| --- | --- |\n| 1 | 2 |', 60).map(strip);
  assert.ok(lines.some((l) => l.startsWith(TL)));
  assert.ok(lines.some((l) => l.includes(`${V} 1 `)));
  assert.equal(ascii('a \u2014 b \u201cq\u201d it\u2019s \u2026'), 'a - b "q" it\'s ...');
});

test('grid shortens 32-character ids, shows null as none, and keeps the SELECT column order', () => {
  const out = grid([{ public_ip: null, id: 'abcdef0123456789abcdef0123456789' }], 'SELECT id, public_ip FROM cloudflare.dns.zones_dns_records').map(strip);
  assert.match(out[0], /^id\s+public_ip/);
  assert.match(out[1], /^abcdef01\.\.\s+none/);
});

test('checkLines shows the checks reached and names the ones not reached on one line', () => {
  const out = checkLines([
    { name: 'never', state: 'no', note: 'a DELETE' },
    { name: 'door', state: 'not-reached', note: '' },
    { name: 'shape', state: 'not-reached', note: '' },
  ]).map(strip);
  assert.equal(out.length, 2);
  assert.match(out[0], /^never\s+NO\s+a DELETE/);
  assert.match(out[1], /not reached: door, shape/);
});

test('every agent loads; the read_only one lists no writes; the gate scope is the intent', () => {
  assert.deepEqual(intendedHosts(), ['aie-app', 'aie-api']);
  const finops = loadAgent('finops');
  assert.equal(finops.mode, 'read_only');
  assert.deepEqual(finops.writes, []);
  const sre = loadAgent('sre');
  assert.deepEqual(sre.hold, ['github.issues.issues']);
  assert.equal(rulesFor(sre).zone, 'example.org');
  assert.match(sre.instructions, /acme\/ops/, 'settings are filled into the instructions');
  assert.doesNotMatch(sre.instructions, /\{\{/);
});

test('an aside wraps under its own text, whatever colour its label carries', async () => {
  const { aside, setSink } = await import('../src/screen.ts');
  const out: string[] = [];
  setSink((t) => out.push(t));
  aside('[IAC   ]', '\x1b[38;5;27mthinks  \x1b[39m', 'word '.repeat(60));
  const lines = out.join('\n').split('\n').map(strip);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].search(/\S/), lines[0].indexOf('word'));
});

test('keys typed before a question are thrown away and counted; input that is not a terminal is left alone', async () => {
  const { EventEmitter } = await import('node:events');
  const { discardTyped } = await import('../src/screen.ts');
  const typed = new EventEmitter();
  const calls: string[] = [];
  const terminal = {
    isTTY: true,
    isRaw: false,
    setRawMode: (mode: boolean) => calls.push(`raw ${mode}`),
    // a stray Enter and a y, waiting in the terminal's buffer, arrive as soon as reading starts
    resume: () => {
      calls.push('resume');
      queueMicrotask(() => typed.emit('data', Buffer.from('\ny')));
    },
    pause: () => calls.push('pause'),
    on: (event: 'data', listener: (chunk: Buffer | string) => void) => typed.on(event, listener),
    off: (event: 'data', listener: (chunk: Buffer | string) => void) => typed.off(event, listener),
  };
  assert.equal(await discardTyped(terminal, 10), 2);
  assert.deepEqual(calls, ['raw true', 'resume', 'pause', 'raw false']);
  assert.equal(typed.listenerCount('data'), 0, 'nothing is left listening, so the question gets the next key');

  calls.length = 0;
  assert.equal(await discardTyped({ ...terminal, isTTY: false }, 10), 0);
  assert.deepEqual(calls, [], 'a pipe is not read, so a piped answer still reaches the question');
});

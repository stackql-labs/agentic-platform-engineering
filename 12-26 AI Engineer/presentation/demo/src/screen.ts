/**
 * The one terminal every agent shares.
 *
 *   - A frame is written in one piece, so three agents running at once never tear each
 *     other's output. Each agent's frames carry its badge.
 *   - When a person is asked to approve something, everyone else's output is held back until
 *     they answer, then shown in the order it happened. Keys typed before the question was
 *     on screen are thrown away first, so they cannot answer it.
 *   - Everything shown is also written, with its time, to the run's transcript, so
 *     `npm run replay` plays a run back at the speed it happened.
 *
 * Colours mean one thing each: cyan a look, magenta a proposal, green applied or already so,
 * amber held for a person, red refused, declined or failed.
 */
import { appendFileSync } from 'node:fs';
import readline from 'node:readline';

import { bold, box, dim, green, grey, red, strip, width, wrap, yellow, type Paint } from './console.ts';
import type { Check } from './gate.ts';
import type { Row } from './platform.ts';

export const W = width(112);

let transcript: string | undefined;
let started = performance.now();
let paused = false;
const queue: string[] = [];

export function openTranscript(file: string): void {
  transcript = file;
  started = performance.now();
}

let sink = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

/** where output goes: the terminal, unless a test collects it */
export function setSink(fn: (text: string) => void): void {
  sink = fn;
}

function emit(text: string): void {
  if (transcript) appendFileSync(transcript, `${JSON.stringify({ t: Math.round(performance.now() - started), s: text })}\n`);
  sink(text);
}

/** a line or a block, shown now, or after the question on screen is answered */
export function say(text = ''): void {
  if (paused) queue.push(text);
  else emit(text);
}

export type FrameOptions = { edge?: Paint; lead?: string; note?: string };

/** a frame, written in one piece and followed by a blank line */
export function frame(title: string, lines: string[], options: FrameOptions = {}): void {
  say(`${box(lines, { title, width: W, ...options }).join('\n')}\n`);
}

let turn: Promise<unknown> = Promise.resolve();

/**
 * Show a frame and ask a person a question, holding everyone else's output until they
 * answer. Two questions at once take turns. Returns the answer as typed.
 */
export function ask(title: string, lines: string[], options: FrameOptions, question: string): Promise<string> {
  const mine = turn.then(async () => {
    paused = true;
    emit(box(lines, { title, width: W, ...options }).join('\n'));
    if ((await discardTyped()) > 0) emit(dim('  keys typed before this question was shown were ignored'));
    const answer = await prompt(question);
    if (transcript) appendFileSync(transcript, `${JSON.stringify({ t: Math.round(performance.now() - started), s: `${question}${answer}` })}\n`);
    emit('');
    paused = false;
    while (queue.length > 0) emit(queue.shift() as string);
    return answer;
  });
  turn = mine.catch(() => undefined);
  return mine;
}

/** the part of a terminal's input that discarding needs; a test passes a stand-in */
export type KeyInput = {
  isTTY?: boolean;
  isRaw?: boolean;
  setRawMode?: (mode: boolean) => unknown;
  resume: () => unknown;
  pause: () => unknown;
  on: (event: 'data', listener: (chunk: Buffer | string) => void) => unknown;
  off: (event: 'data', listener: (chunk: Buffer | string) => void) => unknown;
};

/**
 * Throw away whatever was typed before a question is on screen, and say how many keys it was.
 * A key pressed before a statement was shown cannot be an answer to it. Without this, a second
 * Enter at the start of a run waited in the terminal's buffer and answered the approval with its
 * default, no. Raw mode, so a key typed without Enter goes too. Input that is not a terminal
 * (a pipe, a test) is left alone.
 */
export async function discardTyped(input: KeyInput = process.stdin, ms = 80): Promise<number> {
  if (!input.isTTY || typeof input.setRawMode !== 'function') return 0;
  const wasRaw = Boolean(input.isRaw);
  let keys = 0;
  let interrupted = false;
  const drop = (chunk: Buffer | string): void => {
    keys += chunk.length;
    if (typeof chunk === 'string' ? chunk.includes('\x03') : chunk.includes(3)) interrupted = true;
  };
  input.setRawMode(true);
  input.on('data', drop);
  input.resume();
  await new Promise((resolve) => setTimeout(resolve, ms));
  input.pause();
  input.off('data', drop);
  input.setRawMode(wasRaw);
  // raw mode turns Ctrl+C into a byte, and it still means stop
  if (interrupted) process.kill(process.pid, 'SIGINT');
  return keys;
}

function prompt(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    let done = false;
    const finish = (answer: string) => {
      if (done) return;
      done = true;
      rl.close();
      resolve(answer.trim());
    };
    rl.question(question, finish);
    rl.once('close', () => finish(''));
  });
}

// ------------------------------------------------------------------ what goes inside frames

const KEYWORDS = /\b(SELECT|FROM|WHERE|AND|INNER JOIN|LEFT JOIN|JOIN|ON|WITH|AS|IN|LIKE|UPDATE|SET|INSERT INTO|DELETE FROM|VALUES)\b/g;

/** a statement on one logical line, wrapped to the frame, keywords bold, at most `max` lines */
export function sqlLines(sql: string, max = 4, paint: Paint = (s) => s): string[] {
  const lines = wrap(sql.replace(/\s+/g, ' ').trim(), W - 4);
  const shown = lines.length > max ? [...lines.slice(0, max - 1), `${lines[max - 1].slice(0, W - 8)} ...`] : lines;
  return shown.map((l) => paint(l.replace(KEYWORDS, (k) => bold(k))));
}

/** a 32-character id is noise on a projector: its first eight are enough to tell them apart */
const shortId = (v: string): string => (/^[0-9a-f]{32}$/.test(v) ? `${v.slice(0, 8)}..` : v);

/** the columns of a SELECT in the order it names them (the server can return them sorted) */
function order(sql: string, keys: string[]): string[] {
  const at = sql.search(/\)\s*select\b(?![\s\S]*\)\s*select\b)/i);
  const body = /^\s*with\b/i.test(sql) && at >= 0 ? sql.slice(at) : sql;
  const rank = (k: string) => {
    const hit = body.search(new RegExp(`(\\bAS\\s+${k}\\b|\\.${k}\\b|\\b${k}\\b)`, 'i'));
    return hit < 0 ? Number.MAX_SAFE_INTEGER : hit;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** rows as aligned columns that fit the frame; null shows as a red `none` (nothing behind it) */
export function grid(rows: Row[], sql = '', max = 6): string[] {
  if (rows.length === 0) return [dim('no rows')];
  const text = (v: unknown): string => (v === null || v === undefined || v === 'null' ? 'none' : typeof v === 'object' ? JSON.stringify(v) : shortId(String(v))).slice(0, 30);
  const keys = order(sql, Object.keys(rows[0]));
  const shown = rows.slice(0, max);
  const widths = keys.map((k) => Math.max(k.length, ...shown.map((r) => text(r[k]).length)));
  const cols: number[] = [];
  let used = 0;
  for (let i = 0; i < keys.length; i++) {
    if (used + widths[i] + 2 > W - 4) break;
    cols.push(i);
    used += widths[i] + 2;
  }
  const cell = (r: Row, i: number) => {
    const v = text(r[keys[i]]);
    return v === 'none' ? red(v.padEnd(widths[i])) : v.padEnd(widths[i]);
  };
  const out = [
    cols.map((i) => bold(keys[i].padEnd(widths[i]))).join('  '),
    ...shown.map((r) => cols.map((i) => cell(r, i)).join('  ')),
  ];
  if (rows.length > max) out.push(dim(`... ${rows.length - max} more`));
  if (cols.length < keys.length) out.push(dim(`(not shown: ${keys.filter((_, i) => !cols.includes(i)).join(', ')})`));
  return out;
}

const MARK: Record<Check['state'], string> = { ok: green('ok'), no: red(bold('NO')), waiting: yellow(bold('..')), same: green(bold('= ')), 'not-reached': dim('- ') };

/** the gate's checks, one line each; the ones it never reached, together on one dim line */
export function checkLines(checks: Check[]): string[] {
  const reached = checks.filter((c) => c.state !== 'not-reached');
  const rest = checks.filter((c) => c.state === 'not-reached').map((c) => c.name);
  return [
    ...reached.map((c) => {
      const note = c.state === 'no' ? red(c.note) : c.state === 'waiting' ? yellow(c.note) : c.state === 'same' ? green(c.note) : c.note;
      return `${bold(c.name.padEnd(7))} ${MARK[c.state]}  ${note}`;
    }),
    ...(rest.length > 0 ? [dim(`${'-'.padEnd(7)} ${MARK['not-reached']}  not reached: ${rest.join(', ')}`)] : []),
  ];
}

/** one dim line from an agent, outside any frame: what it is thinking, or what it proposes */
export function aside(lead: string, label: string, text: string, paint: Paint = grey): void {
  const room = W - strip(lead).length - strip(label).length - 3;
  const lines = wrap(text.replace(/\s+/g, ' ').trim(), room);
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = `${shown[1].slice(0, room - 4)} ...`;
  say(shown.map((l, i) => `${i === 0 ? lead : ' '.repeat(strip(lead).length)} ${i === 0 ? label : ' '.repeat(strip(label).length)} ${paint(l)}`).join('\n'));
}

export const secs = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

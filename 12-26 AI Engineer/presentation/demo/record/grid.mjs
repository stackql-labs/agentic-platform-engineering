/**
 * One recorded run, a pane per agent: the "all at once" view.
 *
 * Reads a run's transcript.jsonl (every block the run put on screen, with its time) and plays
 * it back into a 2x2 grid: one pane for each of three agents and one for the platform (the
 * header, the servers, the scoreboard). Every block carries its agent's badge, which is how it
 * finds its pane. The timing is the run's own. Nothing is added to a pane that the run did not
 * print; the bar above each pane names the agent and collects the gate's decisions on its
 * writes as they arrive, read from the frame titles. The footer says what the video is.
 *
 *   node record/grid.mjs                          the last agents run
 *   node record/grid.mjs --run runs/<folder>      another run
 *   --name <prefix>   file name prefix (default: grid)     --lead <s>   before the run starts (default 1)
 *   --hold <s>        how long the last screen stays (default 6)
 *
 * It is a playback of a recorded run and the footer says so. Do not present it as live.
 * Run it from the demo folder. Needs ffmpeg on the PATH and Edge or Chrome. No network.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const demo = path.resolve(here, '..');
const outDir = path.join(demo, 'runs', 'video');

const argv = process.argv.slice(2);
const one = (name, fallback) => {
  const i = argv.lastIndexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};
const name = one('--name', 'grid');
const lead = Number(one('--lead', 1)) * 1000;
const hold = Number(one('--hold', 6)) * 1000;
const COLS = Number(one('--columns', 112));
const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 30;

const fail = (message) => {
  console.error(`not recorded: ${message}`);
  process.exit(1);
};

function latestRun() {
  const runs = path.join(demo, 'runs');
  const dirs = existsSync(runs) ? readdirSync(runs).filter((d) => d.endsWith('-agents') && existsSync(path.join(runs, d, 'transcript.jsonl'))).sort() : [];
  return dirs.length ? path.join(runs, dirs.at(-1)) : undefined;
}
const runDir = one('--run') ? path.resolve(one('--run')) : latestRun();
if (!runDir || !existsSync(path.join(runDir, 'transcript.jsonl'))) fail('no run with a transcript.jsonl');

// ---------------------------------------------------------------- the transcript, a pane for each block

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const entries = readFileSync(path.join(runDir, 'transcript.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const BADGE = /\x1b\[1;97;48;5;(\d+)m ([A-Z]+) +\x1b/g;
const badges = (s) => [...s.matchAll(BADGE)].map((m) => ({ colour: Number(m[1]), name: m[2] }));

/** an xterm 256-colour number as #rrggbb */
function hex(n) {
  const h = (v) => v.toString(16).padStart(2, '0');
  if (n >= 232) return `#${h(8 + 10 * (n - 232)).repeat(3)}`;
  const level = [0, 95, 135, 175, 215, 255];
  const c = n - 16;
  return `#${h(level[Math.floor(c / 36)])}${h(level[Math.floor(c / 6) % 6])}${h(level[c % 6])}`;
}

// the agents, their colours and their jobs, from the run's own header
const header = entries[0];
const headerLines = strip(header.s).split('\n');
const agents = [];
for (const b of badges(header.s)) {
  if (agents.some((a) => a.name === b.name)) continue;
  const line = headerLines.find((l) => new RegExp(`^\\S\\s+${b.name}\\s{2,}\\S`).test(l)) ?? '';
  agents.push({ id: b.name.toLowerCase(), name: b.name, colour: hex(b.colour), job: line.replace(/^\S\s+[A-Z]+\s+/, '').replace(/\s*\S$/, '').trim() });
}
if (agents.length !== 3) fail(`the grid is for a run of three agents; this one has ${agents.length}`);
const tiles = [...agents, { id: 'platform', name: 'PLATFORM', colour: '#585858', job: 'one contract, one gate for every write, one record' }];

const GREEN = '#16c60c';
const RED = '#e74856';
const AMBER = '#e5c100';
const CYAN = '#61d6d6';
const MAGENTA = '#d670d6';
const GREY = '#9a9a9a';

/** what a block says happened, for the bar above the pane */
function mark(text) {
  const first = strip(text).split('\n')[0];
  const frame = first.match(/^\S─\s+[A-Z]+\s+(.+?)\s+─{2,}/);
  if (frame) {
    const k = frame[1];
    if (/^look/.test(k)) return { now: { text: k, colour: CYAN } };
    if (/^APPLIED/.test(k)) return { chip: { text: 'APPLIED', colour: GREEN } };
    if (/^ALREADY SO/.test(k)) return { chip: { text: 'ALREADY SO', colour: GREEN } };
    if (/^HELD/.test(k)) return { chip: { text: 'HELD', colour: AMBER } };
    if (/^REFUSED/.test(k)) return { chip: { text: 'REFUSED', colour: RED } };
    if (/^DECLINED/.test(k)) return { chip: { text: 'DECLINED', colour: RED } };
    if (/^FAILED/.test(k)) return { chip: { text: 'FAILED', colour: RED } };
    if (/^report/.test(k)) return { now: { text: 'report', colour: GREY } };
    return {};
  }
  const proposes = first.match(/^\s*[A-Z]+\s+proposes\s+(\w+)/);
  if (proposes) return { now: { text: `proposes ${proposes[1]}`, colour: MAGENTA } };
  return {};
}

const steps = [];
let pane = 'platform';
let lastAgentPane = 'platform';
for (const [i, e] of entries.entries()) {
  const names = [...new Set(badges(e.s).map((b) => b.name))].filter((n) => agents.some((a) => a.name === n));
  const question = strip(e.s).match(/^(.*\[y\/N\]\s?)(.*)$/s);
  if (names.length === 1) {
    pane = names[0].toLowerCase();
    lastAgentPane = pane;
    steps.push({ t: e.t, pane, text: `${e.s}\n`, ...mark(e.s) });
  } else if (names.length === 0 && question) {
    // the approval: the question is on screen from when its frame was, the answer when it was given
    pane = lastAgentPane;
    const cut = e.s.lastIndexOf(question[2]);
    const asked = question[2] ? e.s.slice(0, cut) : e.s;
    const shownAt = (entries[i - 1]?.t ?? e.t) + 150;
    steps.push({ t: Math.min(shownAt, e.t), pane, text: `${asked}\x1b[?25h` });
    const yes = /^y/i.test(question[2].trim());
    steps.push({ t: Math.max(e.t - 400, shownAt), pane, text: question[2] });
    steps.push({ t: e.t, pane, text: '\x1b[?25l\n', chip: yes ? { text: 'APPROVED', colour: GREEN } : { text: 'DECLINED', colour: RED } });
  } else if (names.length === 0 && e.s === '') {
    steps.push({ t: e.t, pane, text: '\n' });
  } else {
    pane = 'platform';
    steps.push({ t: e.t, pane, text: `${e.s}\n` });
  }
}
const endAt = entries.at(-1).t + 300;

// when the run was, for the footer
let when = '';
try {
  const firstEvent = JSON.parse(readFileSync(path.join(runDir, 'events.jsonl'), 'utf8').split('\n')[0]);
  when = new Date(firstEvent.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
} catch {
  when = '';
}
const caption = `One live run${when ? `, recorded ${when}` : ''}, played back at the speed it happened. One terminal's output, shown here with a pane for each agent.`;

const theme = {
  background: '#0c0c0c', foreground: '#cccccc', cursor: '#ffffff', cursorAccent: '#0c0c0c',
  black: '#0c0c0c', red: '#c50f1f', green: '#13a10e', yellow: '#c19c00', blue: '#0037da', magenta: '#881798', cyan: '#3a96dd', white: '#cccccc',
  brightBlack: '#767676', brightRed: '#e74856', brightGreen: '#16c60c', brightYellow: '#f9f1a5', brightBlue: '#3b78ff', brightMagenta: '#b4009e', brightCyan: '#61d6d6', brightWhite: '#f2f2f2',
};

// ---------------------------------------------------------------- play it in a headless page, keep the frames

const browserPath = [one('--browser'), 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
if (!browserPath) fail('cannot find Edge or Chrome (give --browser <path>)');

mkdirSync(outDir, { recursive: true });
const now = new Date();
const two = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
const base = path.join(outDir, `${name}-${stamp}`);
const framesDir = `${base}-frames`;
mkdirSync(framesDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: true,
  defaultViewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 },
  args: ['--hide-scrollbars', '--force-device-scale-factor=1', '--force-color-profile=srgb', '--allow-file-access-from-files'],
});
let failed = '';
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
  await page.goto(pathToFileURL(path.join(here, 'grid.html')).href, { waitUntil: 'load' });
  const geo = await page.evaluate((cfg) => window.setup(cfg), { tiles, cols: COLS, theme, caption });
  if (geo.cols !== COLS) throw new Error(`the panes have ${geo.cols} columns, not ${COLS}`);
  console.log(`panes     ${geo.cols} columns x ${geo.rows} rows each, ${geo.size} px font, cells ${geo.cellWidth} x ${geo.cellHeight} px (${geo.renderer}), in a ${WIDTH}x${HEIGHT} frame`);
  console.log(`run       ${path.relative(demo, runDir)}: ${entries.length} blocks over ${(endAt / 1000).toFixed(1)} s, ${tiles.map((t) => t.name).join(', ')}`);

  const frames = [];
  const cdp = await page.createCDPSession();
  cdp.on('Page.screencastFrame', (f) => {
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    const file = `f${String(frames.length + 1).padStart(6, '0')}.png`;
    writeFileSync(path.join(framesDir, file), Buffer.from(f.data, 'base64'));
    frames.push({ file, t: f.metadata.timestamp });
  });
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: WIDTH, maxHeight: HEIGHT, everyNthFrame: 1 });
  console.log('recording');
  await page.evaluate((s, l, end) => window.play(s, l, end), steps, lead, endAt);
  await new Promise((resolve) => setTimeout(resolve, hold));
  await cdp.send('Page.stopScreencast');
  const ended = Date.now() / 1000;
  const wrapped = await page.evaluate(() => window.wrapped());
  if (wrapped > 0) console.log(`  WARNING  ${wrapped} lines wrapped at ${COLS} columns: look at the video before using it`);
  if (frames.length < 2) throw new Error(`only ${frames.length} frames were captured`);

  const list = ['ffconcat version 1.0'];
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : Math.max(ended, f.t + 1 / FPS);
    list.push(`file '${f.file}'`, `duration ${Math.max(next - f.t, 0.001).toFixed(4)}`);
  });
  // the last frame is listed again so that its time on screen is kept. ffmpeg then counts that time
  // twice, so -t ends the video where the recording ended
  list.push(`file '${frames.at(-1).file}'`);
  const total = Math.max(ended, frames.at(-1).t + 1 / FPS) - frames[0].t;
  writeFileSync(path.join(framesDir, 'frames.txt'), `${list.join('\n')}\n`);
  const out = `${base}.mp4`;
  const enc = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'frames.txt',
      '-vf', `fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-g', String(FPS), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-t', total.toFixed(3), '-movflags', '+faststart', '-an', out],
    { cwd: framesDir, encoding: 'utf8' },
  );
  if (enc.status !== 0 || !existsSync(out)) throw new Error(`ffmpeg failed:\n${enc.stderr}`);
  console.log(`saved     ${out}`);
  console.log(`          ${(ended - frames[0].t).toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB, ${WIDTH}x${HEIGHT} at ${FPS} fps, no audio. The run starts ${(lead / 1000).toFixed(1)} s in`);
  if (!argv.includes('--keep-frames')) rmSync(framesDir, { recursive: true, force: true });
} catch (error) {
  failed = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close().catch(() => {});
}
if (failed) fail(failed);

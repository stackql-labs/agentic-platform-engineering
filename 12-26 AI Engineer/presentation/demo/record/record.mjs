/**
 * Record the demo terminal to MP4, video only, without using the screen.
 *
 * ttyd serves a PowerShell in the demo folder to a headless browser. The page is exactly
 * 1920x1080 and the terminal in it exactly 112 columns, at the largest font that fits, so
 * nothing wraps. The commands are typed into it, the browser's frames are kept with their
 * times, and ffmpeg turns them into an MP4 that plays at the speed it happened.
 *
 *   node record/record.mjs --cmd "npm run agents" --answer y --until "the record"
 *   node record/record.mjs --name estate --cmd "npm run estate"
 *   node record/record.mjs --name record --cmd "npm run events -- --writes"
 *
 *   --cmd "<command>"   a command to type; give it more than once to run several in one video
 *   --answer y|n        what to type at an approval prompt. Without it the recorder asks you,
 *                       in its own terminal, when the prompt is on the recorded screen
 *   --until "<text>"    the command is finished when this text is on screen, without waiting
 *                       for the shell prompt. On Windows the agents run does not exit once its
 *                       approval prompt has been used (it waits for a key), so give it the
 *                       scoreboard's last line: --until "the record"
 *   --name <prefix>     file name prefix (default: agents)
 *   --think <s>         pause before answering a prompt (default 3)
 *   --pause <s>         pause before typing each command (default 1.2)
 *   --hold <s>          how long the last screen stays at the end (default 4)
 *   --columns <n>       terminal columns (default 112)
 *   --timeout <s>       longest a command may take (default 240)
 *
 * Run it from the demo folder. Needs ffmpeg on the PATH, Edge or Chrome, and ttyd.exe on the
 * PATH or in runs/video/bin (https://github.com/tsl0922/ttyd/releases, ttyd.win32.exe).
 * The video goes to runs/video, which git ignores.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import puppeteer from 'puppeteer-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const demo = path.resolve(here, '..');
const outDir = path.join(demo, 'runs', 'video');

// ---------------------------------------------------------------- options

const argv = process.argv.slice(2);
const all = (name) => argv.flatMap((a, i) => (a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
const one = (name, fallback) => all(name).at(-1) ?? fallback;
const cmds = all('--cmd');
const answer = one('--answer');
const until = one('--until');
const name = one('--name', 'agents');
const COLS = Number(one('--columns', 112));
const WIDTH = Number(one('--width', 1920));
const HEIGHT = Number(one('--height', 1080));
const FPS = Number(one('--fps', 30));
const think = Number(one('--think', 3)) * 1000;
const pause = Number(one('--pause', 1.2)) * 1000;
const hold = Number(one('--hold', 4)) * 1000;
const timeout = Number(one('--timeout', 240)) * 1000;
const PORT = Number(one('--port', 17681));
const PROMPT = 'PS demo>';

if (cmds.length === 0) {
  console.error('nothing to record: give at least one --cmd "<command>"');
  process.exit(2);
}
if (answer !== undefined && !/^[yn]$/i.test(answer)) {
  console.error('--answer is y or n');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => {
  throw new Error(message);
};

function find(candidates, what) {
  const hit = candidates.find((c) => c && existsSync(c));
  return hit ?? fail(`cannot find ${what}`);
}
const onPath = (exe) => {
  const r = spawnSync('where.exe', [exe], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : undefined;
};

const ttyd = find([onPath('ttyd.exe'), path.join(outDir, 'bin', 'ttyd.exe')], 'ttyd.exe (put it in runs/video/bin)');
const browserPath = find(
  [one('--browser'), 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
  'Edge or Chrome (give --browser <path>)',
);
if (!onPath('ffmpeg.exe')) fail('ffmpeg is not on the PATH');
const shellExe = onPath('pwsh.exe') ? 'pwsh.exe' : 'powershell.exe';

// Windows Terminal's default colours (Campbell), so it looks like the terminal it was rehearsed in
const theme = {
  background: '#0c0c0c', foreground: '#cccccc', cursor: '#ffffff', cursorAccent: '#0c0c0c', selectionBackground: '#264f78',
  black: '#0c0c0c', red: '#c50f1f', green: '#13a10e', yellow: '#c19c00', blue: '#0037da', magenta: '#881798', cyan: '#3a96dd', white: '#cccccc',
  brightBlack: '#767676', brightRed: '#e74856', brightGreen: '#16c60c', brightYellow: '#f9f1a5', brightBlue: '#3b78ff', brightMagenta: '#b4009e', brightCyan: '#61d6d6', brightWhite: '#f2f2f2',
};

// ---------------------------------------------------------------- the terminal and the page

mkdirSync(outDir, { recursive: true });
const now = new Date();
const two = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
const base = path.join(outDir, `${name}-${stamp}`);
const framesDir = `${base}-frames`;
mkdirSync(framesDir, { recursive: true });

// a short prompt, no suggestions from history, a clean screen. The setup travels in the
// environment: ttyd's Windows build does not pass an argument with spaces or base64 padding intact
const init = `Set-PSReadLineOption -PredictionSource None; function prompt { '${PROMPT} ' }; Clear-Host`;
const shell = [shellExe, '-NoLogo', '-NoProfile', '-NoExit', '-Command', 'iex($env:REC_INIT)'];

const server = spawn(ttyd, ['-p', String(PORT), '-i', '127.0.0.1', '-W', '-t', 'disableLeaveAlert=true', '-t', 'disableResizeOverlay=true', '-t', 'rendererType=canvas', ...shell], {
  cwd: demo,
  env: { ...process.env, REC_INIT: init },
  stdio: ['ignore', 'ignore', 'pipe'],
  windowsHide: true,
});
let serverLog = '';
server.stderr.on('data', (d) => (serverLog += d));

let browser;
let failed = false;
try {
  await sleep(800);
  if (server.exitCode !== null) fail(`ttyd stopped at once:\n${serverLog}`);

  browser = await puppeteer.launch({
    executablePath: browserPath,
    headless: true,
    defaultViewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 },
    args: ['--hide-scrollbars', '--force-device-scale-factor=1', '--force-color-profile=srgb'],
  });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.term && window.term.element && window.term.cols > 0, { timeout: 20000 });
  await page.addStyleTag({
    content: `html, body { background: ${theme.background} !important; margin: 0; overflow: hidden; }
      .xterm-viewport { overflow: hidden !important; scrollbar-width: none; }
      .xterm-viewport::-webkit-scrollbar { display: none; }`,
  });

  // the largest font at which the columns fit the frame with a margin, then exactly that many columns
  const geo = await page.evaluate(
    async ({ cols, width, height, theme }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const term = window.term;
      term.options.theme = theme;
      term.options.fontFamily = '"Cascadia Mono", Consolas, monospace';
      term.options.cursorBlink = true;
      term.options.scrollback = 5000;
      const cell = () => {
        const r = document.querySelector('.xterm-screen').getBoundingClientRect();
        return { w: r.width / term.cols, h: r.height / term.rows };
      };
      let size = 44;
      let c;
      for (; size >= 8; size--) {
        term.options.fontSize = size;
        await wait(80);
        c = cell();
        if (c.w * cols <= width - 16) break;
      }
      const top = 10;
      term.resize(cols, Math.floor((height - top) / c.h));
      await wait(200);
      c = cell();
      const left = Math.floor((width - c.w * cols) / 2);
      const box = document.querySelector('.terminal');
      box.style.padding = `${top}px 0 0 ${left}px`;
      box.style.height = '100%';
      box.style.boxSizing = 'border-box';
      term.focus();
      return { size, cols: term.cols, rows: term.rows, cellWidth: c.w, cellHeight: c.h, left, font: getComputedStyle(document.querySelector('.xterm-rows') ?? box).fontFamily };
    },
    { cols: COLS, width: WIDTH, height: HEIGHT, theme },
  );
  if (geo.cols !== COLS) fail(`the terminal has ${geo.cols} columns, not ${COLS}. Nothing was recorded.`);
  if (geo.cellWidth * COLS > WIDTH) fail(`${COLS} columns are ${geo.cellWidth * COLS} px wide, more than the ${WIDTH} px frame. Nothing was recorded.`);
  console.log(`terminal  ${geo.cols} columns x ${geo.rows} rows, ${geo.size} px font, cells ${geo.cellWidth} x ${geo.cellHeight} px, in a ${WIDTH}x${HEIGHT} frame`);

  const screen = () =>
    page.evaluate(() => {
      const b = window.term.buffer.active;
      const lines = [];
      let wrapped = 0;
      for (let i = 0; i < b.length; i++) {
        const line = b.getLine(i);
        if (line.isWrapped) wrapped++;
        lines.push(line.translateToString(true));
      }
      return { lines, wrapped, cursorLine: b.getLine(b.baseY + b.cursorY)?.translateToString(true) ?? '', cols: window.term.cols };
    });
  const atPrompt = async (ms) => {
    const until = Date.now() + ms;
    for (;;) {
      const s = await screen();
      if (s.cursorLine.trimEnd() === PROMPT) return s;
      if (Date.now() > until) fail(`no shell prompt after ${ms / 1000} s. The screen:\n${s.lines.filter(Boolean).slice(-15).join('\n')}`);
      await sleep(150);
    }
  };

  // the shell has to hear about its size before anything is typed
  await atPrompt(30000);
  await sleep(700);
  await page.keyboard.type('Clear-Host');
  await page.keyboard.press('Enter');
  await sleep(700);
  await atPrompt(15000);
  const reported = await screen();
  if (reported.cols !== COLS) fail(`the terminal changed to ${reported.cols} columns`);

  // ---------------------------------------------------------------- record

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

  const ask = async () => {
    if (answer !== undefined) return answer;
    if (!process.stdin.isTTY) fail('an approval prompt is on the recorded screen and there is no --answer');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const typed = (await rl.question('  the approval prompt is on the recorded screen. Approve it? [y/N] ')).trim().toLowerCase();
    rl.close();
    return typed === 'y' ? 'y' : 'n';
  };

  for (const cmd of cmds) {
    await sleep(pause);
    await page.keyboard.type(cmd, { delay: 55 });
    await sleep(600);
    let answered = (await screen()).lines.filter((l) => /\[y\/N\]/.test(l)).length;
    await page.keyboard.press('Enter');
    const t0 = Date.now();
    console.log(`  typed    ${cmd}`);
    for (;;) {
      await sleep(150);
      const s = await screen();
      const asks = s.lines.filter((l) => /\[y\/N\]/.test(l)).length;
      if (asks > answered && /\[y\/N\]\s*$/.test(s.cursorLine)) {
        const reply = await ask();
        if (answer !== undefined) await sleep(think);
        await page.keyboard.type(reply);
        await sleep(500);
        await page.keyboard.press('Enter');
        answered = asks;
        console.log(`  answered ${reply}  (${s.cursorLine.trim()})`);
        continue;
      }
      if (s.cursorLine.trimEnd() === PROMPT && Date.now() - t0 > 1200) break;
      if (until && s.lines.some((l) => l.includes(until))) break;
      if (Date.now() - t0 > timeout) fail(`"${cmd}" did not finish in ${timeout / 1000} s`);
    }
    console.log(`  finished ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  await sleep(hold);
  await cdp.send('Page.stopScreencast');
  const ended = Date.now() / 1000;
  const wrapped = (await screen()).wrapped;
  if (wrapped > 0) console.log(`  WARNING  ${wrapped} lines wrapped at ${COLS} columns: look at the video before using it`);

  // ---------------------------------------------------------------- frames to MP4, at the speed it happened

  if (frames.length < 2) fail(`only ${frames.length} frames were captured`);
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
  if (enc.status !== 0 || !existsSync(out)) fail(`ffmpeg failed:\n${enc.stderr}`);
  const seconds = frames.at(-1).t - frames[0].t + Math.max(ended - frames.at(-1).t, 0);
  console.log(`saved     ${out}`);
  console.log(`          ${seconds.toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB, ${WIDTH}x${HEIGHT} at ${FPS} fps, no audio (${frames.length} screen changes captured)`);
  if (!argv.includes('--keep-frames')) rmSync(framesDir, { recursive: true, force: true });
} catch (error) {
  failed = true;
  console.error(`\nnot recorded: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await browser?.close().catch(() => {});
  // ttyd, the shell under it and anything still running in that shell
  if (server.pid && server.exitCode === null) spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
}
process.exit(failed ? 1 : 0);

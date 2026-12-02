// Headless replay export using the same ordered frames and pixel interpreter as the wall.
import { mkdtemp, mkdir, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { panelByline } from '../src/credits.js';
import { desk, project } from '../src/live.js';
import { planReplay } from '../src/replay.js';
import { compile, render, PALETTE } from '../src/paint.js';

const root = new URL('../', import.meta.url);
let timeline;
if (process.argv.length === 4 && process.argv[2] === '--timeline') {
  timeline = JSON.parse(await readFile(process.argv[3], 'utf8'));
} else if (process.argv.length === 2) {
  try {
    const response = await fetch(desk('timeline'), { credentials: 'omit', signal: AbortSignal.timeout(6000) });
    if (response.ok) timeline = await response.json();
  } catch { /* Published order is available offline. */ }
} else throw Error('Usage: node tools/make-replay.mjs [--timeline path.json]');

const index = JSON.parse(await readFile(new URL('panels/index.json', root), 'utf8'));
const replay = planReplay(index.panels, timeline?.project === project ? timeline : null);
const frames = Array.from({ length: replay.steps.length + 1 }, (_, i) => {
  const frame = replay.frame(i), event = replay.steps[i - 1];
  const caption = event ? event.row.item_id.toUpperCase() + ' · ' + (event.remove ? 'Removed' : event.byline) : 'Before the first print';
  return {
    art: frame.panels.map(p => p.id), former: frame.former.map(r => ({ id: r.item_id, title: r.title, byline: frame.placements.get(r.item_id) })),
    caption, date: event?.date ? new Date(event.date).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : i ? 'Date unrecorded' : '',
    count: frame.count
  };
});
const art = index.panels.map(p => ({
  id: p.id, title: p.title, byline: panelByline(p), pixels: Array.from(render(compile(p.expression)))
}));
const scratch = await mkdtemp(fileURLToPath(new URL('.replay-frames-', root)));
try {
  const input = { art, frames, palette: PALETTE };
  execFileSync('python3', [fileURLToPath(new URL('replay-frames.py', import.meta.url)), scratch],
    { input: JSON.stringify(input), stdio: ['pipe', 'inherit', 'inherit'] });
  const name = i => String(i).padStart(5, '0') + '.jpg';
  const last = name(frames.length - 1);
  const script = frames.map((_, i) => "file '" + name(i) + "'\nduration " +
    (i === 0 ? .75 : i === frames.length - 1 ? 1.5 : replay.duration / replay.steps.length / 1000)).join('\n');
  await writeFile(join(scratch, 'frames.txt'), script + "\nfile '" + last + "'\n");
  execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-f', 'concat', '-i', 'frames.txt', '-r', '24',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-crf', '32', '-b:v', '0', 'replay.webm'], { cwd: scratch });
  const shots = fileURLToPath(new URL('shots/', root));
  await mkdir(shots, { recursive: true });
  await copyFile(join(scratch, 'replay.webm'), join(shots, 'wall-history.webm'));
  await copyFile(join(scratch, last), join(shots, 'wall-history.jpg'));
  console.log(replay.steps.length + ' replay steps rendered to shots/wall-history.webm and shots/wall-history.jpg');
} finally {
  await rm(scratch, { recursive: true, force: true });
}

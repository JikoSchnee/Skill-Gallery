import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assignFingers, readTimeline } from './score.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const localBlender = resolve(here, '../cards/holo-forge/tools/Blender.app/Contents/MacOS/Blender');

function command(program, args) {
  const result = spawnSync(program, args, { stdio: 'inherit' });
  if (result.error?.code === 'ENOENT') {
    throw new Error(`Cannot find "${program}". Use PATH, --blender, BLENDER_PATH or FFMPEG_PATH as appropriate.`);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.signal ?? result.status}).`);
}

function soundtrack(timeline) {
  const rate = 48000;
  const length = Math.round((timeline.duration + 0.6) * rate);
  const samples = new Float32Array(length);
  for (const { start, end, pitch } of timeline.notes) {
    const onset = Math.round((start + 0.30) * rate);
    const count = Math.min(length - onset, Math.round((end - start) * rate));
    const phase = (Math.PI * 2 * 440 * 2 ** ((pitch - 69) / 12)) / rate;
    for (let i = 0; i < count; i++) {
      const envelope = Math.min(1, i / (0.003 * rate), (count - i) / (0.022 * rate));
      const carrier = Math.sin(phase * i) + 0.40 * Math.sin(phase * 2 * i) +
        0.18 * Math.sin(phase * 3 * i);
      samples[onset + i] += 0.34 * envelope * Math.exp(-5 * i / rate) * carrier;
    }
  }
  const wave = Buffer.alloc(44 + length * 2);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) wave.writeInt16LE(Math.round(32767 * samples[i]), 44 + i * 2);
  return wave;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      track: { type: 'string', default: '1' },
      bars: { type: 'string' },
      blender: { type: 'string' },
      out: { type: 'string' },
      preview: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  const usage = 'npm run render -- file.gp5 [--track 1] [--bars 1:4] [--blender PATH] [--out DIR] [--preview]';
  if (values.help) return console.log(usage);
  if (positionals.length !== 1) throw new Error(usage);
  if (!/^[1-9]\d*$/.test(values.track)) throw new Error('--track must be a positive track number.');
  if (values.bars && !/^[1-9]\d*:[1-9]\d*$/.test(values.bars)) {
    throw new Error('--bars must be an inclusive range, for example 1:4.');
  }
  const input = resolve(positionals[0]);
  const timeline = await readTimeline(input, Number(values.track), values.bars?.split(':').map(Number));
  timeline.notes = assignFingers(timeline.notes);
  const output = resolve(values.out ?? (values.preview ? "output/preview" : "output"));
  const blender = values.blender ?? process.env.BLENDER_PATH ??
    (existsSync(localBlender) ? localBlender : 'blender');
  const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
  await mkdir(output, { recursive: true });
  // Use a staging directory on the same volume to avoid stale frames on reruns.
  const scratch = await mkdtemp(join(output, '.render-'));
  const json = join(scratch, 'timeline.json');
  try {
    await writeFile(json, JSON.stringify(timeline, null, 2) + '\n');
    await mkdir(join(scratch, 'frames'));
    command(blender, [
      '--background', '--factory-startup', '--python-exit-code', '1',
      '--python', join(here, 'animate.py'), '--', json, scratch,
      ...(values.preview ? ['--preview'] : []),
    ]);
    const files = ['timeline.json', 'contacts.json', 'scene.blend'];
    if (values.preview) {
      for (const frame of [10, 82, 154, 226]) {
        const name = `preview-${String(frame).padStart(4, '0')}.png`;
        if (existsSync(join(scratch, name))) files.push(name);
      }
    } else {
      const audio = join(scratch, 'score.wav');
      await writeFile(audio, soundtrack(timeline));
      command(ffmpeg, [
        '-hide_banner', '-loglevel', 'warning', '-framerate', '30',
        '-start_number', '1', '-i', join(scratch, 'frames', 'frame-%04d.png'),
        '-i', audio, '-c:v', 'libx264', '-crf', '19', '-preset', 'fast',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
        '-af', 'apad', '-shortest', '-movflags', '+faststart', join(scratch, 'demo.mp4'),
      ]);
      files.push('demo.mp4');
    }
    for (const file of files) await rename(join(scratch, file), join(output, file));
    console.log(`Saved ${files.join(', ')} to ${output}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

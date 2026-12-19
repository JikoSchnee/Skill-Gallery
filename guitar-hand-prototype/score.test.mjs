import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Settings, exporter, importer, model } from '@coderline/alphatab';
import { assignFingers, readTimeline } from './score.mjs';

const sample = new URL('./examples/position-shifts.gp5', import.meta.url);
const compact = ({ notes }) => notes.map(({ string, fret, finger }) => [string, fret, finger]);

test('reads the original GP5 with correct strings, timing and annotations', async () => {
  const timeline = await readTimeline(sample);
  assert.equal(timeline.bpm, 100);
  assert.equal(timeline.duration, 9.6);
  assert.deepEqual(compact(timeline), [
    [3, 2, 1], [3, 4, null], [2, 3, 2], [1, 0, null],
    [2, 7, 1], [2, 9, null], [1, 8, null],
    [3, 10, 1], [3, 12, null], [2, 11, 2], [1, 0, null],
    [2, 2, 1], [3, 4, null], [3, 2, 1],
  ]);
  assert.equal(timeline.notes[7].start, 4.8);
  assert.equal(timeline.notes[0].pitch, 57);
  const resolved = assignFingers(timeline.notes);
  assert.deepEqual(resolved.filter((note) => note.fret).map((note) => note.position),
    [2, 2, 2, 7, 7, 7, 10, 10, 10, 2, 2, 2]);
  assert.equal(resolved[1].finger, 3);
  assert.ok(resolved.every((note) => !note.annotatedFinger || note.finger === note.annotatedFinger));
  assert.equal(resolved[3].finger, null);
  assert.equal(resolved[3].position, undefined);
});

test('selects inclusive bars and rebases their timeline to zero', async () => {
  const timeline = await readTimeline(sample, 1, [2, 3]);
  assert.equal(timeline.duration, 4.8);
  assert.equal(timeline.notes[0].start, 0);
  assert.equal(timeline.notes[0].bar, 2);
  assert.equal(timeline.notes.at(-1).end, 4.8);
  await assert.rejects(readTimeline(sample, 2), /Track 2 is out of range/);
  await assert.rejects(readTimeline(sample, 1, [2, 5]), /Bar range/);
});

test('reads a modern GP archive and reports corrupt input and slide locations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'guitar-score-test-'));
  try {
    const settings = new Settings();
    const score = importer.ScoreLoader.loadScoreFromBytes(await readFile(sample), settings);
    const file = join(dir, 'modern.gp');
    const exportScore = () => new exporter.Gp7Exporter().export(score, settings);
    await writeFile(file, exportScore());
    assert.deepEqual(await readTimeline(file), await readTimeline(sample));

    const bar = score.tracks[0].staves[0].bars[1];
    bar.voices[0].beats[0].notes[0].slideOutType = model.SlideOutType.Shift;
    await writeFile(file, exportScore());
    await assert.rejects(readTimeline(file), /Bar 2: only ordinary plucked notes/);

    await writeFile(file, 'this is not a score');
    await assert.rejects(readTimeline(file), /Cannot read Guitar Pro score/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

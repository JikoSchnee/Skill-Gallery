import { readFile } from 'node:fs/promises';
import { Settings, importer, model } from '@coderline/alphatab';

const TUNING = [64, 59, 55, 50, 45, 40];
const TICKS_PER_QUARTER = 960;
const FINGERS = new Map([
  [model.Fingers.IndexFinger, 1],
  [model.Fingers.MiddleFinger, 2],
  [model.Fingers.AnnularFinger, 3],
  [model.Fingers.LittleFinger, 4],
]);

export async function readTimeline(path, trackNumber = 1, bars) {
  let score;
  try {
    score = importer.ScoreLoader.loadScoreFromBytes(await readFile(path), new Settings());
  } catch (error) {
    throw new Error(`Cannot read Guitar Pro score "${path}": ${error.message}`, { cause: error });
  }
  const track = score.tracks[trackNumber - 1];
  if (!track) throw new Error(`Track ${trackNumber} is out of range (1–${score.tracks.length}).`);
  const [staff] = track.staves;
  if (track.staves.length !== 1 || staff.isPercussion || staff.capo !== 0 ||
      staff.tuning.join(',') !== TUNING.join(',')) {
    throw new Error(`Track ${trackNumber} must be a standard-tuned six-string guitar without a capo.`);
  }
  const [first, last] = bars ?? [1, staff.bars.length];
  if (first < 1 || last < first || last > staff.bars.length) {
    throw new Error(`Bar range must be within 1–${staff.bars.length}.`);
  }

  const bpm = score.tempo;
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error('The score has no valid tempo.');
  const secondsPerTick = 60 / (bpm * TICKS_PER_QUARTER);
  const notes = [];
  let offset = 0;
  for (let number = first; number <= last; number++) {
    const bar = staff.bars[number - 1];
    const master = score.masterBars[number - 1];
    const fail = (reason) => { throw new Error(`Bar ${number}: ${reason}.`); };
    if (master.isRepeatStart || master.repeatCount > 0 || master.alternateEndings ||
        master.directions?.size) fail('repeats and jumps are unsupported');
    // A tempo change before the excerpt also affects its timing.
    if (number === first) {
      for (let previous = 0; previous < first - 1; previous++) {
        if (score.masterBars[previous].tempoAutomations.some((tempo) => tempo.value !== bpm)) {
          throw new Error(`Bar ${previous + 1}: tempo changes are unsupported.`);
        }
      }
    }
    if (master.tempoAutomations.some((tempo) => tempo.value !== bpm)) {
      fail('tempo changes are unsupported');
    }
    if (master.tripletFeel || master.fermata?.size || master.isFreeTime) {
      fail('swing, fermatas and free time are unsupported');
    }
    const voices = bar.voices.filter((voice) => voice.beats.some((beat) => !beat.isEmpty));
    if (voices.length > 1) fail('multiple voices are unsupported');
    const barTicks = master.calculateDuration();
    for (const beat of voices[0]?.beats ?? []) {
      if (beat.isEmpty || beat.isRest) continue;
      if (beat.notes.length !== 1) fail('chords are unsupported');
      const note = beat.notes[0];
      if (note.isTieOrigin || note.isTieDestination || note.isHammerPullOrigin ||
          note.isHammerPullDestination || note.hasBend || note.slideInType || note.slideOutType ||
          note.harmonicType || note.isDead || note.isTrill || note.vibrato ||
          note.isPalmMute || note.isLetRing || note.isStaccato || note.isGhost || note.isLeftHandTapped ||
          beat.graceType || beat.tap || beat.slap || beat.pop || beat.tremoloPicking) {
        fail('only ordinary plucked notes and rests are supported');
      }
      // alphaTab counts from the lowest string.
      const string = 7 - note.string;
      const fret = note.fret;
      if (!Number.isInteger(string) || string < 1 || string > 6 ||
          !Number.isInteger(fret) || fret < 0 || fret > 24) fail('invalid string or fret');
      const finger = FINGERS.get(note.leftHandFinger) ?? null;
      if (note.leftHandFinger === model.Fingers.Thumb) fail('thumb fretting is unsupported');
      const start = (offset + beat.playbackStart) * secondsPerTick;
      const end = (offset + beat.playbackStart + beat.playbackDuration) * secondsPerTick;
      if (start < offset * secondsPerTick - 1e-7 || end <= start ||
          end > (offset + barTicks) * secondsPerTick + 1e-7 ||
          start < (notes.at(-1)?.end ?? 0) - 1e-7) fail('invalid or overlapping note timing');
      if (end - start < 1 / 30 - 1e-7) fail('notes shorter than one video frame are unsupported');
      notes.push({ bar: number, start, end, string, fret, finger, pitch: TUNING[string - 1] + fret });
    }
    offset += barTicks;
  }
  if (!notes.some((note) => note.fret > 0)) throw new Error('The selected bars have no fretted notes.');
  return { title: score.title, track: track.name, bpm, duration: offset * secondsPerTick, notes };
}

export function assignFingers(notes) {
  const fretted = notes.filter((note) => note.fret > 0);
  let candidates = [{ cost: 0, previous: null }];
  for (const note of fretted) {
    const fingers = note.finger ? [note.finger] : [1, 2, 3, 4];
    const next = [];
    for (const finger of fingers) {
      const naturalPosition = note.fret - (finger - 1);
      for (let position = Math.max(1, naturalPosition - 1); position <= naturalPosition + 1; position++) {
        const stretch = Math.abs(position - naturalPosition) * 1.4;
        const comfort = (finger - 1) * 0.14;
        let best;
        for (const prior of candidates) {
          const shift = prior.note ? Math.abs(position - prior.position) : 0;
          const sameFingerJump = prior.note && prior.finger === finger &&
            (prior.note.fret !== note.fret || prior.note.string !== note.string);
          const gap = prior.note ? Math.max(0, note.start - prior.note.end) : 0;
          const cost = prior.cost + stretch + comfort + shift * (gap >= 0.2 ? 0.65 : 1.15) +
            (sameFingerJump ? 1.25 : 0);
          if (!best || cost < best.cost) best = { note, finger, position, previous: prior, cost };
        }
        next.push(best);
      }
    }
    if (!next.length) throw new Error(`Bar ${note.bar}: annotated finger cannot reach fret ${note.fret} in this rig.`);
    candidates = next;
  }
  let chosen = candidates.reduce((best, candidate) => candidate.cost < best.cost ? candidate : best);
  const poses = new Map();
  while (chosen.note) {
    poses.set(chosen.note, { finger: chosen.finger, position: chosen.position });
    chosen = chosen.previous;
  }
  return notes.map((note) => ({ ...note, annotatedFinger: note.finger, ...poses.get(note) }));
}

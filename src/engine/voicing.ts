import { qualityByName } from "./chordLibrary";
import { clamp, clampMidi, nearestMidiForPc, pitchClass, uniqueSorted } from "./music";
import { Rng } from "./rng";
import type { ChordGesture, ChordIdentity, GlobalControls, PitchRange, Voicing, VoicingFamily } from "./types";

export interface BuildVoicingOptions {
  controls: GlobalControls;
  pitchRange: PitchRange;
  rng: Rng;
  previous?: Voicing;
  targetBassMidi?: number;
  targetTopMidi?: number;
  honorTargets?: boolean;
  avoidBassMidis?: ReadonlySet<number>;
}

const VOICING_FAMILIES: VoicingFamily[] = [
  "compact",
  "shell/guide-tone",
  "two-hand jazz",
  "open tenths",
  "upper-structure",
  "quartal",
  "bass-plus-cluster"
];

const FAMILY_TARGET_SPREAD: Record<VoicingFamily, number> = {
  compact: 12,
  "shell/guide-tone": 18,
  "two-hand jazz": 32,
  "open tenths": 45,
  "upper-structure": 49,
  quartal: 43,
  "bass-plus-cluster": 52
};

export function buildVoicing(identity: ChordIdentity, options: BuildVoicingOptions): Voicing {
  const quality = qualityByName(identity.quality);
  const lowFloor = Math.max(options.pitchRange.min, 30);
  const lowCeiling = Math.max(lowFloor, options.pitchRange.max - 8);
  const bassCenterTarget = clamp(options.targetBassMidi ?? 42, lowFloor, lowCeiling);
  const previousBass = options.previous?.bassMidi ?? bassCenterTarget;
  const targetBass = options.targetBassMidi ?? previousBass;
  const targetTop = options.targetTopMidi ?? options.previous?.topMidi;
  const rootTarget = clamp(targetBass, lowFloor, lowCeiling);
  const preferredRoot = nearestMidiForPc(identity.rootPc, rootTarget, { min: lowFloor, max: lowCeiling });
  const previousTop = options.previous?.topMidi ?? clamp(74, options.pitchRange.min, options.pitchRange.max);
  const desiredTopRaw = targetTop ?? previousTop + options.rng.float(-4, 4);
  const desiredDensity = Math.round(
    clamp(3.4 + options.controls.color * 3.2 + quality.densityBias + options.controls.spread * 0.9, quality.requiredIntervals.length, 8)
  );

  const candidates: Voicing[] = [];
  const rootCandidates = uniqueSorted([preferredRoot - 24, preferredRoot - 12, preferredRoot, preferredRoot + 12, preferredRoot + 24]).filter(
    (midi) => midi >= options.pitchRange.min && midi <= options.pitchRange.max - 3 && pitchClass(midi) === identity.rootPc
  );

  for (const rootMidi of rootCandidates) {
    const topFloor = Math.max(rootMidi + 7, options.pitchRange.min);
    const topCeiling = options.pitchRange.max;
    for (const family of VOICING_FAMILIES) {
      const familyTop = rootMidi + FAMILY_TARGET_SPREAD[family];
      const desiredTop = clamp(
        Math.max(options.honorTargets ? desiredTopRaw : desiredTopRaw * 0.05 + familyTop * 0.95, rootMidi + 7),
        topFloor,
        topCeiling
      );
      for (let topShift = -12; topShift <= 12; topShift += 12) {
        const topMidi = nearestChordTone(identity.rootPc, topCandidateIntervals(quality.requiredIntervals), desiredTop + topShift, {
          min: topFloor,
          max: topCeiling
        });
        const notes = makeFamilyNotes(identity.rootPc, rootMidi, topMidi, quality.intervals, quality.requiredIntervals, desiredDensity, family);
        if (notes.length < 4) {
          continue;
        }

        const voicing: Voicing = {
          notes,
          rootMidi,
          bassMidi: rootMidi,
          topMidi: notes[notes.length - 1],
          handModel: family,
          density: notes.length,
          spread: notes[notes.length - 1] - notes[0]
        };

        if (isPlayable(voicing, options.pitchRange) && containsRequiredIntervals(voicing.notes, identity.rootPc, quality.requiredIntervals)) {
          candidates.push(voicing);
        }
      }
    }
  }

  if (candidates.length === 0) {
    const rootMidi = rootCandidates[0] ?? preferredRoot;
    const safeTop = clamp(rootMidi + 24, rootMidi + 7, options.pitchRange.max);
    const notes = makeNotes(identity.rootPc, rootMidi, safeTop, quality.intervals, quality.requiredIntervals, Math.max(4, quality.requiredIntervals.length));
    return {
      notes,
      rootMidi,
      bassMidi: rootMidi,
      topMidi: notes[notes.length - 1],
      handModel: quality.handModel,
      density: notes.length,
      spread: notes[notes.length - 1] - notes[0]
    };
  }

  const nonDuplicateCandidates = avoidDuplicateBass(candidates, options.avoidBassMidis);
  const eligibleCandidates = options.honorTargets ? candidatesNearTargets(nonDuplicateCandidates, options) : nonDuplicateCandidates;
  return eligibleCandidates.sort((a, b) => scoreVoicing(b, options) - scoreVoicing(a, options))[0];
}

export function hasRootBearingBass(gesture: ChordGesture): boolean {
  return pitchClass(gesture.voicing.bassMidi) === gesture.chord.rootPc && gesture.voicing.notes.includes(gesture.voicing.bassMidi);
}

export function voicingContainsRequiredIntervals(identity: ChordIdentity, voicing: Voicing): boolean {
  const quality = qualityByName(identity.quality);
  return containsRequiredIntervals(voicing.notes, identity.rootPc, quality.requiredIntervals);
}

export function revoiceGestureRange(
  gesture: ChordGesture,
  bassMidi: number,
  topMidi: number,
  pitchRange: PitchRange,
  controls: GlobalControls
): ChordGesture {
  const rng = new Rng(hashGesture(gesture));
  const low = clampMidi(bassMidi, pitchRange);
  const high = clampMidi(topMidi, pitchRange);
  const voicing = buildVoicing(gesture.chord, {
    controls,
    pitchRange,
    rng,
    previous: gesture.voicing,
    targetBassMidi: low,
    targetTopMidi: high,
    honorTargets: true
  });

  return {
    ...gesture,
    bassMidi: low,
    topMidi: high,
    voicing
  };
}

export function transposeGesture(
  gesture: ChordGesture,
  semitones: number,
  pitchRange: PitchRange,
  controls: GlobalControls
): ChordGesture {
  const shiftedBass = clampMidi(gesture.bassMidi + semitones, pitchRange);
  const shiftedTop = clampMidi(gesture.topMidi + semitones, pitchRange);
  return {
    ...revoiceGestureRange(gesture, shiftedBass, shiftedTop, pitchRange, controls),
    bassMidi: shiftedBass,
    topMidi: shiftedTop
  };
}

function makeFamilyNotes(
  rootPc: number,
  rootMidi: number,
  topMidi: number,
  intervals: number[],
  requiredIntervals: number[],
  desiredDensity: number,
  family: VoicingFamily
): number[] {
  const top = nearestChordTone(rootPc, topCandidateIntervals(requiredIntervals), topMidi, { min: rootMidi + 7, max: Math.max(rootMidi + 7, topMidi) });
  if (family === "compact") {
    return fillToDensity([rootMidi, top], rootPc, rootMidi, top, intervals, requiredIntervals, Math.min(desiredDensity, 5));
  }
  if (family === "shell/guide-tone") {
    return fillToDensity(
      [
        rootMidi,
        nearestGuideTone(rootPc, intervals, rootMidi + 16, rootMidi + 7, top),
        nearestGuideTone(rootPc, intervals, rootMidi + 23, rootMidi + 7, top),
        top
      ],
      rootPc,
      rootMidi,
      top,
      intervals,
      requiredIntervals,
      Math.max(4, Math.min(desiredDensity, 5))
    );
  }
  if (family === "open tenths") {
    return fillToDensity(
      [
        rootMidi,
        nearestGuideTone(rootPc, intervals, rootMidi + 16, rootMidi + 12, top),
        nearestChordTone(rootPc, intervals, rootMidi + 28, { min: rootMidi + 18, max: top }),
        top
      ],
      rootPc,
      rootMidi,
      top,
      intervals,
      requiredIntervals,
      Math.max(4, Math.min(desiredDensity, 6))
    );
  }
  if (family === "upper-structure") {
    return fillToDensity(
      [
        rootMidi,
        nearestGuideTone(rootPc, intervals, rootMidi + 16, rootMidi + 7, top),
        nearestGuideTone(rootPc, intervals, rootMidi + 23, rootMidi + 7, top),
        nearestChordTone(rootPc, intervals, top - 7, { min: rootMidi + 18, max: top }),
        nearestChordTone(rootPc, intervals, top - 3, { min: rootMidi + 18, max: top }),
        top
      ],
      rootPc,
      rootMidi,
      top,
      intervals,
      requiredIntervals,
      Math.max(5, desiredDensity)
    );
  }
  if (family === "quartal") {
    return fillToDensity(
      [
        rootMidi,
        nearestChordTone(rootPc, intervals, rootMidi + 17, { min: rootMidi + 7, max: top }),
        nearestChordTone(rootPc, intervals, rootMidi + 22, { min: rootMidi + 7, max: top }),
        nearestChordTone(rootPc, intervals, rootMidi + 29, { min: rootMidi + 7, max: top }),
        top
      ],
      rootPc,
      rootMidi,
      top,
      intervals,
      requiredIntervals,
      Math.max(5, Math.min(desiredDensity, 7))
    );
  }
  if (family === "bass-plus-cluster") {
    return fillToDensity(
      [
        rootMidi,
        nearestChordTone(rootPc, intervals, top - 8, { min: rootMidi + 14, max: top }),
        nearestChordTone(rootPc, intervals, top - 5, { min: rootMidi + 14, max: top }),
        nearestChordTone(rootPc, intervals, top - 2, { min: rootMidi + 14, max: top }),
        top
      ],
      rootPc,
      rootMidi,
      top,
      intervals,
      requiredIntervals,
      Math.max(5, desiredDensity)
    );
  }
  return makeNotes(rootPc, rootMidi, top, intervals, requiredIntervals, desiredDensity);
}

function fillToDensity(
  notes: number[],
  rootPc: number,
  rootMidi: number,
  topMidi: number,
  intervals: number[],
  requiredIntervals: number[],
  desiredDensity: number
): number[] {
  const requiredNotes = requiredIntervals.map((interval) => nearestIntervalTone(rootPc, interval, interval === 0 ? rootMidi : midpoint(rootMidi, topMidi), {
    min: interval === 0 ? rootMidi : rootMidi + 7,
    max: topMidi
  }));
  const filled = uniqueSorted([...notes, ...requiredNotes, ...makeNotes(rootPc, rootMidi, topMidi, intervals, requiredIntervals, desiredDensity)]);
  if (filled.length <= desiredDensity) {
    return filled;
  }
  const required = new Set<number>([rootMidi]);
  for (const interval of requiredIntervals) {
    const pc = pitchClass(rootPc + interval);
    const note = filled
      .filter((candidate) => pitchClass(candidate) === pc)
      .sort((a, b) => Math.abs(a - midpoint(rootMidi, topMidi)) - Math.abs(b - midpoint(rootMidi, topMidi)))[0];
    if (note !== undefined) {
      required.add(note);
    }
  }
  const inner = filled
    .filter((note) => !required.has(note))
    .sort((a, b) => Math.abs(a - (rootMidi + topMidi) / 2) - Math.abs(b - (rootMidi + topMidi) / 2))
    .slice(0, Math.max(0, desiredDensity - required.size));
  return uniqueSorted([...required, ...inner]);
}

function nearestGuideTone(rootPc: number, intervals: number[], target: number, min: number, max: number): number {
  const guideIntervals = intervals.filter((interval) => [3, 4, 10, 11].includes(interval % 12));
  return nearestChordTone(rootPc, guideIntervals.length > 0 ? guideIntervals : intervals, target, { min, max: Math.max(min, max) });
}

function makeNotes(rootPc: number, rootMidi: number, topMidi: number, intervals: number[], requiredIntervals: number[], desiredDensity: number): number[] {
  const topPc = pitchClass(topMidi);
  const pool: number[] = [];
  const maxInterval = Math.max(...intervals);
  for (let octave = 0; octave <= 5; octave += 1) {
    for (const interval of intervals) {
      const note = rootMidi + 12 + octave * 12 + (interval % 12);
      const normalized = note + Math.floor(interval / 12) * 12;
      if (normalized > rootMidi + 6 && normalized < topMidi) {
        pool.push(normalized);
      }
    }
  }

  const targets = Array.from({ length: Math.max(1, desiredDensity - 2) }, (_, index) => {
    const ratio = (index + 1) / Math.max(2, desiredDensity - 1);
    return rootMidi + 10 + (topMidi - rootMidi - 12) * ratio;
  });

  const selected: number[] = requiredIntervals.map((interval) =>
    nearestIntervalTone(rootPc, interval, interval === 0 ? rootMidi : midpoint(rootMidi, topMidi), {
      min: interval === 0 ? rootMidi : rootMidi + 7,
      max: topMidi
    })
  );
  for (const target of targets) {
    const candidate = pool
      .filter((note) => !selected.includes(note))
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    if (candidate !== undefined) {
      selected.push(candidate);
    }
  }

  const exactTop = pitchClass(topMidi) === topPc ? topMidi : nearestChordTone(pitchClass(rootMidi), intervals, topMidi, {
    min: rootMidi + 18,
    max: Math.max(rootMidi + 18, topMidi)
  });

  const notes = uniqueSorted([rootMidi, ...selected, exactTop]);
  if (maxInterval >= 18 && notes.length < desiredDensity) {
    const color = rootMidi + 12 + maxInterval;
    if (color > rootMidi && color < exactTop) {
      return uniqueSorted([...notes, color]);
    }
  }
  return notes;
}

function topCandidateIntervals(requiredIntervals: number[]): number[] {
  const nonRoot = requiredIntervals.filter((interval) => interval % 12 !== 0);
  return nonRoot.length > 0 ? nonRoot : requiredIntervals;
}

function nearestIntervalTone(rootPc: number, interval: number, target: number, range: PitchRange): number {
  return nearestChordTone(rootPc, [interval], target, range);
}

function midpoint(a: number, b: number): number {
  return (a + b) / 2;
}

function nearestChordTone(rootPc: number, intervals: number[], target: number, range: PitchRange): number {
  let best: number | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let midi = range.min; midi <= range.max; midi += 1) {
    const relative = (pitchClass(midi) - rootPc + 12) % 12;
    if (!intervals.some((interval) => interval % 12 === relative)) {
      continue;
    }
    const distance = Math.abs(midi - target);
    if (distance < bestDistance) {
      best = midi;
      bestDistance = distance;
    }
  }
  if (best !== undefined) {
    return best;
  }
  for (let midi = range.min - 24; midi <= range.max + 24; midi += 1) {
    const relative = (pitchClass(midi) - rootPc + 12) % 12;
    if (!intervals.some((interval) => interval % 12 === relative)) {
      continue;
    }
    const distance = Math.abs(midi - target);
    if (distance < bestDistance) {
      best = midi;
      bestDistance = distance;
    }
  }
  return best ?? range.min;
}

function candidatesNearTargets(candidates: Voicing[], options: BuildVoicingOptions): Voicing[] {
  let narrowed = candidates;
  if (options.targetBassMidi !== undefined) {
    narrowed = retainNearestTarget(narrowed, options.targetBassMidi, (voicing) => voicing.bassMidi, 6);
  }
  if (options.targetTopMidi !== undefined) {
    narrowed = retainNearestTarget(narrowed, options.targetTopMidi, (voicing) => voicing.topMidi, 6);
  }
  return narrowed.length > 0 ? narrowed : candidates;
}

function avoidDuplicateBass(candidates: Voicing[], avoidBassMidis: ReadonlySet<number> | undefined): Voicing[] {
  if (!avoidBassMidis || avoidBassMidis.size === 0) {
    return candidates;
  }
  const nonDuplicates = candidates.filter((voicing) => !avoidBassMidis.has(voicing.bassMidi));
  return nonDuplicates.length > 0 ? nonDuplicates : candidates;
}

function retainNearestTarget(
  candidates: Voicing[],
  target: number,
  select: (voicing: Voicing) => number,
  tolerance: number
): Voicing[] {
  if (candidates.length === 0) {
    return candidates;
  }
  const nearestDistance = candidates.reduce(
    (best, voicing) => Math.min(best, Math.abs(select(voicing) - target)),
    Number.POSITIVE_INFINITY
  );
  const allowedDistance = Math.max(tolerance, nearestDistance);
  return candidates.filter((voicing) => Math.abs(select(voicing) - target) <= allowedDistance);
}

function isPlayable(voicing: Voicing, range: PitchRange): boolean {
  if (voicing.notes[0] < range.min || voicing.notes[voicing.notes.length - 1] > range.max) {
    return false;
  }
  if (voicing.spread > 58) {
    return false;
  }
  for (let index = 1; index < voicing.notes.length; index += 1) {
    const previous = voicing.notes[index - 1];
    const current = voicing.notes[index];
    if (previous < 52 && current - previous < 5) {
      return false;
    }
    if (previous < 45 && current - previous < 12) {
      return false;
    }
  }
  return true;
}

function containsRequiredIntervals(notes: number[], rootPc: number, requiredIntervals: number[]): boolean {
  const pcs = new Set(notes.map((note) => pitchClass(note)));
  return requiredIntervals.every((interval) => pcs.has(pitchClass(rootPc + interval)));
}

function scoreVoicing(voicing: Voicing, options: BuildVoicingOptions): number {
  const previous = options.previous;
  const topTarget = options.targetTopMidi ?? previous?.topMidi ?? voicing.topMidi;
  const bassTarget = options.targetBassMidi ?? previous?.bassMidi ?? voicing.bassMidi;
  const targetTop = options.honorTargets ? topTarget : topTarget + options.controls.spread * 32 - (1 - options.controls.spread) * 5;
  const targetBass = options.honorTargets ? bassTarget : bassTarget - options.controls.spread * 24 + (1 - options.controls.spread) * 4;
  const densityTarget = 4 + options.controls.color * 3.5 + options.controls.spread * 0.8;
  const familyIndex = Math.max(0, VOICING_FAMILIES.indexOf(voicing.handModel as VoicingFamily));
  const familyTarget = options.controls.spread * (VOICING_FAMILIES.length - 1);
  const familySpreadTarget = FAMILY_TARGET_SPREAD[voicing.handModel as VoicingFamily] ?? 32;
  const physicalSpreadTarget = 13 + options.controls.spread * 39;
  const targetWeight = options.honorTargets ? 1 : 0.68;
  let score = 120;
  score -= Math.abs(voicing.topMidi - targetTop) * 2.4 * targetWeight;
  score -= Math.abs(voicing.bassMidi - targetBass) * 1.8 * targetWeight;
  score -= Math.abs(voicing.density - densityTarget) * 4;
  score -= Math.abs(familyIndex - familyTarget) * 7.5;
  score -= Math.abs(voicing.spread - familySpreadTarget) * 0.9;
  score -= Math.abs(voicing.spread - physicalSpreadTarget) * 1.1;
  score -= Math.max(0, voicing.spread - 58) * 0.8;

  if (previous) {
    const smoothness = 1 - options.controls.motion;
    const outerMotion = Math.abs(voicing.bassMidi - previous.bassMidi) + Math.abs(voicing.topMidi - previous.topMidi);
    score -= Math.abs(voicing.bassMidi - previous.bassMidi) * (0.45 + smoothness * 2.15);
    score -= Math.abs(voicing.topMidi - previous.topMidi) * (0.4 + smoothness * 1.95);
    const commonTones = commonToneCount(previous.notes, voicing.notes);
    score -= innerVoiceMotion(previous.notes, voicing.notes) * smoothness * 0.62;
    score += commonTones * smoothness * 10.5;
    score -= commonTones * options.controls.motion * 2.3;
    score += outerMotion * options.controls.motion * 0.54;
  }

  return score;
}

function innerVoiceMotion(a: number[], b: number[]): number {
  const innerA = a.slice(1, -1);
  const innerB = b.slice(1, -1);
  return innerB.reduce((sum, note) => {
    const nearest = innerA.reduce((best, candidate) => Math.min(best, Math.abs(candidate - note)), 12);
    return sum + nearest;
  }, 0);
}

function commonToneCount(a: number[], b: number[]): number {
  const pcs = new Set(a.map(pitchClass));
  return b.reduce((count, note) => count + (pcs.has(pitchClass(note)) ? 1 : 0), 0);
}

function hashGesture(gesture: ChordGesture): number {
  let hash = 17;
  for (const char of gesture.id) {
    hash = Math.imul(hash, 31) + char.charCodeAt(0);
  }
  hash += Math.round(gesture.x * 10_000) + gesture.bassMidi * 13 + gesture.topMidi * 17;
  return hash >>> 0;
}

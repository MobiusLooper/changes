import {
  chooseNextIdentity,
  identityFromQuality,
  isDiatonicQualityForRoot,
  looksLikeObviousTwoFiveOne,
  nearestDiatonicPitchClass,
  phraseRoleForIndex,
  QUALITY_LIBRARY,
  qualityByName,
  TENSION_CLASS_ORDER,
  type PhraseContext
} from "./chordLibrary";
import { clamp, clamp01, clampMidi, DEFAULT_PITCH_RANGE, pitchClass } from "./music";
import { normalizeSeed, Rng } from "./rng";
import { buildVoicing, revoiceGestureRange, transposeGesture, voicingContainsRequiredIntervals } from "./voicing";
import type { ChordGesture, ChordIdentity, GenerationOptions, GlobalControls, SequenceState } from "./types";
import { SEQUENCE_VERSION } from "./types";

export const DEFAULT_GLOBAL_CONTROLS: GlobalControls = {
  tonality: 0.35,
  motion: 0.25,
  color: 0.45,
  spread: 0.5,
  glissando: 0,
  showLabels: true
};

const DEFAULT_COUNT = 8;

export function createInitialSequence(seed = Date.now()): SequenceState {
  const normalizedSeed = normalizeSeed(seed);
  return generateSequence(undefined, { seed: normalizedSeed, count: DEFAULT_COUNT });
}

export function generateSequence(previous?: SequenceState, options: GenerationOptions = {}): SequenceState {
  const seed = normalizeSeed(options.seed ?? ((previous?.seed ?? Date.now()) + 1));
  const rng = new Rng(seed);
  const count = options.count ?? previous?.chords.length ?? DEFAULT_COUNT;
  const controls = sanitizeControls(previous?.globalControls ?? DEFAULT_GLOBAL_CONTROLS);
  const pitchRange = previous?.pitchRange ?? DEFAULT_PITCH_RANGE;
  const phrasePlan = createPhrasePlan(rng, controls, previous, count);
  const lockedByIndex = new Map<number, ChordGesture>();
  previous?.chords.forEach((chord, index) => {
    if (chord.locked) {
      lockedByIndex.set(index, deepCloneGesture(chord));
    }
  });

  const chords: ChordGesture[] = [];
  for (let index = 0; index < count; index += 1) {
    const locked = lockedByIndex.get(index);
    if (locked) {
      chords.push(locked);
      continue;
    }

    const previousChord = chords[index - 1];
    const nextAnchor = findNextAnchor(previous, index);
    const existing = previous?.chords[index];
    const hasEditedTargets = Boolean(existing && !existing.locked && hasEditedRange(existing));
    const phrase = phraseContextForSlot(index, count, phrasePlan);
    const identity = avoidObviousCadence(
      chooseIdentityForSlot(
        rng,
        controls,
        phrase,
        previousChord?.chord,
        nextAnchor?.chord.chord,
        nextAnchor ? nextAnchor.index - index : 0,
        existing
      ),
      chords[index - 2]?.chord,
      previousChord?.chord,
      rng,
      controls,
      phrase
    );
    const x = existing && !existing.locked ? existing.x : defaultX(index, count, rng);
    const durationBeats = clamp(rng.float(0.95, 1.55) + (1 - controls.motion) * 0.22, 0.75, 2.1);
    const motionWindow = 4 + controls.motion * 18;
    const targetTopMidi =
      (hasEditedTargets ? existing?.topMidi : undefined) ??
      (previousChord
        ? previousChord.topMidi + rng.float(-motionWindow * 0.8, motionWindow * 0.8)
        : 72 + Math.sin(index * 0.9 + rng.float(-1, 1)) * 4);
    const targetBassMidi =
      hasEditedTargets && existing
        ? existing.bassMidi
        : previousChord
          ? previousChord.bassMidi + rng.float(-motionWindow, motionWindow)
          : 42 + rng.float(-2, 4);
    const voicing = buildVoicing(identity, {
      controls,
      pitchRange,
      rng,
      previous: previousChord?.voicing,
      targetBassMidi,
      targetTopMidi,
      honorTargets: hasEditedTargets,
      avoidBassMidis: new Set(chords.map((chord) => chord.voicing.bassMidi))
    });

    chords.push({
      id: existing?.id ?? `chord-${index + 1}-${seed.toString(36)}`,
      locked: false,
      x,
      bassMidi: voicing.bassMidi,
      topMidi: voicing.topMidi,
      durationBeats,
      chord: identity,
      voicing,
      performance: {
        velocity: clamp(0.54 + rng.float(0, 0.22) + controls.color * 0.08, 0.42, 0.92),
        arpeggioDirection: rng.weighted(
          ["up", "down", "inside-out"] as const,
          (direction) => (direction === "up" ? 0.62 : direction === "down" ? 0.28 : 0.2 + controls.motion)
        ),
        sustain: clamp(0.46 + controls.color * 0.28 + (1 - controls.motion) * 0.08, 0.4, 0.95)
      }
    });
  }

  return sortSequence({
    version: SEQUENCE_VERSION,
    seed,
    tempo: previous?.tempo ?? 74,
    swing: previous?.swing ?? 0.12,
    pitchRange,
    chords,
    globalControls: controls
  });
}

export function regenerateUnlocked(sequence: SequenceState): SequenceState {
  return generateSequence(sequence, { seed: sequence.seed + 1, count: sequence.chords.length });
}

export function regenerateChord(sequence: SequenceState, chordId: string): SequenceState {
  const index = sequence.chords.findIndex((chord) => chord.id === chordId);
  if (index === -1 || sequence.chords[index].locked) {
    return sequence;
  }

  const seed = normalizeSeed(sequence.seed + 1);
  const rng = new Rng(seed + index * 97);
  const phrasePlan = createPhrasePlan(rng, sequence.globalControls, sequence, sequence.chords.length);
  const phrase = phraseContextForSlot(index, sequence.chords.length, phrasePlan);
  const previousChord = sequence.chords[index - 1];
  const nextAnchor = sequence.chords.slice(index + 1).find((chord) => chord.locked) ?? sequence.chords[index + 1];
  const source = sequence.chords[index];
  const hasEditedTargets = hasEditedRange(source);
  const identity = chooseIdentityForSlot(
    rng,
    sequence.globalControls,
    phrase,
    previousChord?.chord,
    nextAnchor?.chord,
    nextAnchor ? Math.max(1, sequence.chords.indexOf(nextAnchor) - index) : 0,
    source
  );
  const voicing = buildVoicing(identity, {
    controls: sequence.globalControls,
    pitchRange: sequence.pitchRange,
    rng,
    previous: previousChord?.voicing,
    targetBassMidi: source.bassMidi,
    targetTopMidi: source.topMidi,
    honorTargets: hasEditedTargets,
    avoidBassMidis: new Set(sequence.chords.filter((chord) => chord.id !== chordId).map((chord) => chord.voicing.bassMidi))
  });

  return sortSequence({
    ...sequence,
    seed,
    chords: sequence.chords.map((chord) =>
      chord.id === chordId
        ? {
            ...source,
            chord: identity,
            bassMidi: voicing.bassMidi,
            topMidi: voicing.topMidi,
            voicing,
            durationBeats: clamp(rng.float(0.95, 1.55) + (1 - sequence.globalControls.motion) * 0.22, 0.75, 2.1),
            performance: {
              ...source.performance,
              velocity: clamp(0.54 + rng.float(0, 0.22) + sequence.globalControls.color * 0.08, 0.42, 0.92),
              sustain: clamp(0.46 + sequence.globalControls.color * 0.28 + (1 - sequence.globalControls.motion) * 0.08, 0.4, 0.95)
            }
          }
        : chord
    )
  });
}

export function clearLocks(sequence: SequenceState): SequenceState {
  return {
    ...sequence,
    chords: sequence.chords.map((chord) => ({ ...chord, locked: false }))
  };
}

export function updateControls(sequence: SequenceState, partial: Partial<GlobalControls>): SequenceState {
  const globalControls = sanitizeControls({ ...sequence.globalControls, ...partial });
  return {
    ...sequence,
    globalControls
  };
}

export function repairInvalidVoicings(sequence: SequenceState): SequenceState {
  let changed = false;
  const chords: ChordGesture[] = [];
  for (const chord of sequence.chords) {
    if (voicingContainsRequiredIntervals(chord.chord, chord.voicing)) {
      chords.push(chord);
      continue;
    }
    changed = true;
    const voicing = buildVoicing(chord.chord, {
      controls: sequence.globalControls,
      pitchRange: sequence.pitchRange,
      rng: new Rng(sequence.seed + chord.id.length * 97),
      previous: chords[chords.length - 1]?.voicing,
      targetBassMidi: chord.bassMidi,
      targetTopMidi: chord.topMidi,
      honorTargets: true,
      avoidBassMidis: new Set(chords.map((candidate) => candidate.voicing.bassMidi))
    });
    chords.push({
      ...chord,
      bassMidi: voicing.bassMidi,
      topMidi: voicing.topMidi,
      voicing
    });
  }

  return changed ? sortSequence({ ...sequence, chords }) : sequence;
}

export function updateChord(sequence: SequenceState, chordId: string, updater: (chord: ChordGesture) => ChordGesture): SequenceState {
  return sortSequence({
    ...sequence,
    chords: sequence.chords.map((chord) => (chord.id === chordId ? updater(chord) : chord))
  });
}

export function setChordLock(sequence: SequenceState, chordId: string, locked: boolean): SequenceState {
  return updateChord(sequence, chordId, (chord) => ({ ...chord, locked }));
}

export function moveChordX(sequence: SequenceState, chordId: string, x: number): SequenceState {
  return updateChord(sequence, chordId, (chord) => ({ ...chord, x: clamp01(x) }));
}

export function moveChordRegister(sequence: SequenceState, chordId: string, semitones: number): SequenceState {
  return updateChord(sequence, chordId, (chord) => ({
    ...chord,
    bassMidi: clampMidi(chord.bassMidi + semitones, sequence.pitchRange),
    topMidi: clampMidi(chord.topMidi + semitones, sequence.pitchRange)
  }));
}

export function setChordRange(sequence: SequenceState, chordId: string, bassMidi: number, topMidi: number): SequenceState {
  return updateChord(sequence, chordId, (chord) => ({
    ...chord,
    bassMidi: clampMidi(bassMidi, sequence.pitchRange),
    topMidi: clampMidi(topMidi, sequence.pitchRange)
  }));
}

export function respellChord(sequence: SequenceState, chordId: string): SequenceState {
  return updateChord(sequence, chordId, (chord) => {
    const sharp = chord.chord.colorTags.includes("sharp-spelling");
    return {
      ...chord,
      chord: {
        ...chord.chord,
        colorTags: sharp
          ? chord.chord.colorTags.filter((tag) => tag !== "sharp-spelling")
          : [...chord.chord.colorTags, "sharp-spelling"]
      }
    };
  });
}

export function transposeIdentity(sequence: SequenceState, chordId: string, semitones: number): SequenceState {
  return updateChord(sequence, chordId, (chord) => {
    const shifted: ChordIdentity = {
      ...chord.chord,
      rootPc: ((chord.chord.rootPc + semitones) % 12 + 12) % 12
    };
    const voicing = buildVoicing(shifted, {
      controls: sequence.globalControls,
      pitchRange: sequence.pitchRange,
      rng: new Rng(sequence.seed + chord.id.length + semitones),
      previous: chord.voicing,
      targetBassMidi: chord.bassMidi + semitones,
      targetTopMidi: chord.topMidi + semitones,
      honorTargets: true,
      avoidBassMidis: new Set(sequence.chords.filter((candidate) => candidate.id !== chordId).map((candidate) => candidate.voicing.bassMidi))
    });
    return {
      ...chord,
      chord: shifted,
      bassMidi: voicing.bassMidi,
      topMidi: voicing.topMidi,
      voicing
    };
  });
}

export function sortSequence(sequence: SequenceState): SequenceState {
  return {
    ...sequence,
    chords: [...sequence.chords].sort((a, b) => a.x - b.x)
  };
}

export function sanitizeControls(controls: Partial<GlobalControls> & LegacyControls = {}): GlobalControls {
  return {
    tonality: clamp01(controls.tonality ?? controls.surprise ?? DEFAULT_GLOBAL_CONTROLS.tonality),
    motion: clamp01(controls.motion ?? (controls.coherence === undefined ? DEFAULT_GLOBAL_CONTROLS.motion : 1 - controls.coherence)),
    color: clamp01(controls.color ?? controls.density ?? DEFAULT_GLOBAL_CONTROLS.color),
    spread: clamp01(controls.spread ?? controls.register ?? DEFAULT_GLOBAL_CONTROLS.spread),
    glissando: clamp01(controls.glissando ?? controls.rollAmount ?? DEFAULT_GLOBAL_CONTROLS.glissando),
    showLabels: controls.showLabels ?? DEFAULT_GLOBAL_CONTROLS.showLabels
  };
}

interface LegacyControls {
  surprise?: number;
  coherence?: number;
  density?: number;
  register?: number;
  rollAmount?: number;
}

function defaultX(index: number, count: number, rng: Rng): number {
  const step = 1 / Math.max(1, count - 1);
  const jitter = rng.float(-0.018, 0.018);
  return clamp(0.04 + index * step * 0.92 + jitter, 0.02, 0.98);
}

function findNextAnchor(sequence: SequenceState | undefined, index: number): { index: number; chord: ChordGesture } | undefined {
  if (!sequence) {
    return undefined;
  }
  for (let candidate = index + 1; candidate < sequence.chords.length; candidate += 1) {
    if (sequence.chords[candidate].locked) {
      return { index: candidate, chord: sequence.chords[candidate] };
    }
  }
  return undefined;
}

function chooseIdentityForSlot(
  rng: Rng,
  controls: GlobalControls,
  phrase: PhraseContext,
  previous: ChordIdentity | undefined,
  nextAnchor: ChordIdentity | undefined,
  remainingToAnchor: number,
  existing: ChordGesture | undefined
): ChordIdentity {
  const suggested = chooseNextIdentity(rng, controls, phrase, previous, nextAnchor, remainingToAnchor);
  if (!existing || existing.locked || !hasEditedRange(existing)) {
    return suggested;
  }

  const rootPc =
    controls.tonality === 0
      ? nearestDiatonicPitchClass(pitchClass(existing.bassMidi), phrase.homePc)
      : pitchClass(existing.bassMidi);
  const span = Math.abs(existing.topMidi - existing.bassMidi);
  const functionTag = suggested.functionTag;
  const qualityPool =
    controls.tonality === 0
      ? QUALITY_LIBRARY.filter((candidate) => isDiatonicQualityForRoot(rootPc, candidate, phrase.homePc))
      : QUALITY_LIBRARY;
  const quality = rng.weighted(qualityPool.length > 0 ? qualityPool : QUALITY_LIBRARY, (candidate) => {
    const generatedFit = candidate.quality === suggested.quality ? 0.5 : 0;
    const tensionIndex = TENSION_CLASS_ORDER.indexOf(candidate.tensionClass);
    const targetIndex = controls.color * Math.max(1, TENSION_CLASS_ORDER.length - 1);
    const colorFit = 1 - Math.min(1, Math.abs(tensionIndex - targetIndex) / Math.max(1, TENSION_CLASS_ORDER.length - 1));
    const spanFit = span < 18 ? (candidate.densityBias < 0.45 ? 0.45 : 0.05) : candidate.densityBias;
    const centerInterval = pitchClass(rootPc - phrase.homePc);
    const centerFit = centerInterval === 0 ? 0.8 : [2, 4, 5, 7, 9, 11].includes(centerInterval) ? 0.45 : 0.18;
    return 0.2 + generatedFit + colorFit * 1.2 + spanFit * 0.45 + (1 - controls.tonality) * centerFit;
  });

  return identityFromQuality(rootPc, quality, functionTag, phrase);
}

function avoidObviousCadence(
  identity: ChordIdentity,
  twoBack: ChordIdentity | undefined,
  oneBack: ChordIdentity | undefined,
  rng: Rng,
  controls: GlobalControls,
  phrase: PhraseContext
): ChordIdentity {
  if (!twoBack || !oneBack || !looksLikeObviousTwoFiveOne(twoBack, oneBack, identity)) {
    return identity;
  }
  if (controls.tonality === 0) {
    return identity;
  }
  const quality = qualityByName(identity.quality);
  const fallback = rng.pick(QUALITY_LIBRARY.filter((candidate) => candidate.instability >= quality.instability));
  return identityFromQuality(identity.rootPc + rng.pick([1, 3, 6]), fallback, `${phrase.role} cadence evasion`, phrase);
}

function deepCloneGesture(gesture: ChordGesture): ChordGesture {
  return JSON.parse(JSON.stringify(gesture)) as ChordGesture;
}

function hasEditedRange(gesture: ChordGesture): boolean {
  return gesture.bassMidi !== gesture.voicing.bassMidi || gesture.topMidi !== gesture.voicing.topMidi;
}

function createPhrasePlan(
  rng: Rng,
  controls: GlobalControls,
  previous: SequenceState | undefined,
  count: number
): Pick<PhraseContext, "homePc" | "returnMode" | "count"> & { localCenters: number[] } {
  const homePc = inferHomePc(previous) ?? previous?.chords[0]?.chord.rootPc ?? rng.int(0, 11);
  const existingFinalRole = previous?.chords[previous.chords.length - 1]?.chord.colorTags.find((tag) => tag.startsWith("phrase:"));
  const returnMode =
    existingFinalRole === "phrase:evasion" || existingFinalRole === "phrase:return"
      ? existingFinalRole.replace("phrase:", "") as "return" | "evasion"
      : rng.bool(0.26 + controls.tonality * 0.42)
        ? "evasion"
        : "return";
  const localCenters = createLocalCenters(rng, controls, homePc, count, returnMode);
  return { homePc, returnMode, count, localCenters };
}

function phraseContextForSlot(
  index: number,
  count: number,
  plan: Pick<PhraseContext, "homePc" | "returnMode" | "count"> & { localCenters: number[] }
): PhraseContext {
  return {
    homePc: plan.homePc,
    localCenterPc: plan.localCenters[index] ?? plan.homePc,
    role: phraseRoleForIndex(index, count, plan.returnMode),
    index,
    count,
    returnMode: plan.returnMode
  };
}

function createLocalCenters(
  rng: Rng,
  controls: GlobalControls,
  homePc: number,
  count: number,
  returnMode: "return" | "evasion"
): number[] {
  const tonality = controls.tonality;
  let current = homePc;
  return Array.from({ length: count }, (_, index) => {
    const role = phraseRoleForIndex(index, count, returnMode);
    if (tonality === 0 || role === "start") {
      current = homePc;
      return current;
    }

    const roleDrift = role === "departure" ? 0.45 : role === "intensification" ? 0.72 : role === "pivot" ? 0.82 : role === "evasion" ? 0.9 : 0.25;
    const returnGravity = role === "return" ? 1 - tonality * 0.85 : 0;
    if (returnGravity > 0 && rng.bool(returnGravity)) {
      current = homePc;
      return current;
    }

    const driftChance = Math.min(0.9, tonality ** 1.15 * roleDrift);
    if (rng.bool(driftChance)) {
      current = chooseLocalCenter(rng, tonality, homePc, role);
    }
    return current;
  });
}

function chooseLocalCenter(rng: Rng, tonality: number, homePc: number, role: PhraseContext["role"]): number {
  const tonalIntervals = role === "return" ? [0, 5, 7] : role === "departure" ? [2, 5, 7, 9] : [2, 4, 5, 7, 9, 11];
  const chromaticIntervals = role === "pivot" || role === "evasion" ? [1, 3, 6, 8, 10, 11] : [1, 3, 6, 8, 10];
  const intervals = [...tonalIntervals, ...chromaticIntervals];
  const interval = rng.weighted(intervals, (candidate) => {
    const diatonic = [0, 2, 4, 5, 7, 9, 11].includes(candidate);
    const tonalWeight = diatonic ? 1.2 * (1 - tonality) + 0.35 : 0.08 + tonality ** 1.3 * 1.8;
    const roleWeight = tonalIntervals.includes(candidate) || chromaticIntervals.includes(candidate) ? 1 : 0.3;
    return tonalWeight * roleWeight;
  });
  return pitchClass(homePc + interval);
}

function inferHomePc(sequence: SequenceState | undefined): number | undefined {
  for (const chord of sequence?.chords ?? []) {
    const tag = chord.chord.colorTags.find((candidate) => candidate.startsWith("home-pc:"));
    const value = tag ? Number(tag.slice("home-pc:".length)) : Number.NaN;
    if (Number.isInteger(value) && value >= 0 && value <= 11) {
      return value;
    }
  }
  return undefined;
}

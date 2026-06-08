import { TENSION_CLASS_ORDER } from "./chordLibrary";
import { pitchClass } from "./music";
import type { SequenceState, VoicingFamily } from "./types";

export const CONTROL_SWEEP_VALUES = [0, 0.25, 0.5, 0.75, 1] as const;

const DIATONIC_INTERVALS = new Set([0, 2, 4, 5, 7, 9, 11]);
const VOICING_FAMILY_ORDER: VoicingFamily[] = [
  "compact",
  "shell/guide-tone",
  "two-hand jazz",
  "open tenths",
  "upper-structure",
  "quartal",
  "bass-plus-cluster"
];

export interface EngineMetrics {
  uniqueLocalCenters: number;
  centerEntropy: number;
  chromaticRootRate: number;
  diatonicNoteRate: number;
  averageMidiMovement: number;
  averageOuterLeap: number;
  averageInnerVoiceTravel: number;
  commonToneOverlap: number;
  averageTensionIndex: number;
  highTensionRate: number;
  tensionEntropy: number;
  averageVoicingFamilyIndex: number;
  averageSpan: number;
  averageBassTopDistance: number;
  openFamilyRate: number;
}

export function evaluateSequences(sequences: SequenceState[]): EngineMetrics {
  const uniqueLocalCenters = sequences.map((sequence) => new Set(sequence.chords.map((chord) => tagNumber(chord.chord.colorTags, "local-center-pc"))).size);
  const localCenterEntropies = sequences.map((sequence) => entropy(sequence.chords.map((chord) => tagNumber(chord.chord.colorTags, "local-center-pc"))));
  const chromaticRoots = sequences.flatMap((sequence) => {
    const homePc = tagNumber(sequence.chords[0]?.chord.colorTags ?? [], "home-pc");
    return sequence.chords.map((chord) => (isDiatonicTo(chord.chord.rootPc, homePc) ? 0 : 1));
  });
  const diatonicNotes = sequences.flatMap((sequence) => {
    const homePc = tagNumber(sequence.chords[0]?.chord.colorTags ?? [], "home-pc");
    return sequence.chords.flatMap((chord) => chord.voicing.notes.map((note) => (isDiatonicTo(pitchClass(note), homePc) ? 1 : 0)));
  });
  const adjacent = sequences.flatMap((sequence) =>
    sequence.chords.slice(1).map((chord, index) => ({
      previous: sequence.chords[index],
      current: chord
    }))
  );
  const outerLeaps = adjacent.map(({ previous, current }) => Math.abs(current.voicing.bassMidi - previous.voicing.bassMidi) + Math.abs(current.voicing.topMidi - previous.voicing.topMidi));
  const innerTravel = adjacent.map(({ previous, current }) => innerVoiceTravel(previous.voicing.notes, current.voicing.notes));
  const commonToneOverlap = adjacent.map(({ previous, current }) => commonToneRatio(previous.voicing.notes, current.voicing.notes));
  const tensionIndexes = sequences.flatMap((sequence) =>
    sequence.chords.map((chord) => Math.max(0, TENSION_CLASS_ORDER.indexOf(tagValue(chord.chord.colorTags, "tension") as (typeof TENSION_CLASS_ORDER)[number])))
  );
  const voicingFamilyIndexes = sequences.flatMap((sequence) =>
    sequence.chords.map((chord) => Math.max(0, VOICING_FAMILY_ORDER.indexOf(chord.voicing.handModel as VoicingFamily)))
  );
  const spans = sequences.flatMap((sequence) => sequence.chords.map((chord) => chord.voicing.spread));

  return {
    uniqueLocalCenters: average(uniqueLocalCenters),
    centerEntropy: average(localCenterEntropies),
    chromaticRootRate: average(chromaticRoots),
    diatonicNoteRate: average(diatonicNotes),
    averageMidiMovement: average(outerLeaps.map((outer, index) => outer + innerTravel[index])),
    averageOuterLeap: average(outerLeaps),
    averageInnerVoiceTravel: average(innerTravel),
    commonToneOverlap: average(commonToneOverlap),
    averageTensionIndex: average(tensionIndexes),
    highTensionRate: average(tensionIndexes.map((index) => (index >= 4 ? 1 : 0))),
    tensionEntropy: entropy(tensionIndexes),
    averageVoicingFamilyIndex: average(voicingFamilyIndexes),
    averageSpan: average(spans),
    averageBassTopDistance: average(spans),
    openFamilyRate: average(voicingFamilyIndexes.map((index) => (index >= 3 ? 1 : 0)))
  };
}

export function metricSeries<T extends keyof EngineMetrics>(metrics: EngineMetrics[], key: T): number[] {
  return metrics.map((item) => item[key]);
}

export function spearmanRankCorrelation(values: number[]): number {
  if (values.length < 2) {
    return 1;
  }
  const ranks = rank(values);
  const expected = values.map((_, index) => index + 1);
  const meanRank = average(ranks);
  const meanExpected = average(expected);
  const numerator = ranks.reduce((sum, item, index) => sum + (item - meanRank) * (expected[index] - meanExpected), 0);
  const denominator =
    Math.sqrt(ranks.reduce((sum, item) => sum + (item - meanRank) ** 2, 0)) *
    Math.sqrt(expected.reduce((sum, item) => sum + (item - meanExpected) ** 2, 0));
  return denominator === 0 ? 0 : numerator / denominator;
}

function rank(values: number[]): number[] {
  return values.map((value) => 1 + values.filter((other) => other < value).length + (values.filter((other) => other === value).length - 1) / 2);
}

function tagValue(tags: string[], prefix: string): string {
  return tags.find((tag) => tag.startsWith(`${prefix}:`))?.slice(prefix.length + 1) ?? "";
}

function tagNumber(tags: string[], prefix: string): number {
  const value = Number(tagValue(tags, prefix));
  return Number.isFinite(value) ? value : 0;
}

function isDiatonicTo(pc: number, centerPc: number): boolean {
  return DIATONIC_INTERVALS.has(pitchClass(pc - centerPc));
}

function innerVoiceTravel(a: number[], b: number[]): number {
  const innerA = a.slice(1, -1);
  const innerB = b.slice(1, -1);
  return innerB.reduce((sum, note) => {
    const nearest = innerA.reduce((best, candidate) => Math.min(best, Math.abs(candidate - note)), 12);
    return sum + nearest;
  }, 0);
}

function commonToneRatio(a: number[], b: number[]): number {
  const pcs = new Set(a.map(pitchClass));
  return b.reduce((count, note) => count + (pcs.has(pitchClass(note)) ? 1 : 0), 0) / Math.max(1, b.length);
}

function entropy(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const counts = new Map<number, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.values()].reduce((sum, count) => {
    const probability = count / values.length;
    return sum - probability * Math.log2(probability);
  }, 0);
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

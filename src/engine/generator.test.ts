import { describe, expect, it } from "vitest";
import {
  createInitialSequence,
  DEFAULT_GLOBAL_CONTROLS,
  moveChordX,
  repairInvalidVoicings,
  regenerateChord,
  regenerateUnlocked,
  setChordLock,
  setChordRange,
  updateControls
} from "./generator";
import { QUALITY_LIBRARY, qualityByName, TENSION_CLASS_ORDER } from "./chordLibrary";
import { CONTROL_SWEEP_VALUES, evaluateSequences, metricSeries, spearmanRankCorrelation, type EngineMetrics } from "./evals";
import { DEFAULT_PITCH_RANGE, midiToChordNoteName, pitchClass } from "./music";
import { buildVoicing, hasRootBearingBass } from "./voicing";
import { Rng } from "./rng";
import type { ChordIdentity, SequenceState, VoicingFamily } from "./types";

describe("sequence generation", () => {
  it("uses the redesigned generation defaults with no glissando", () => {
    expect(DEFAULT_GLOBAL_CONTROLS).toMatchObject({
      tonality: 0.35,
      motion: 0.25,
      color: 0.45,
      spread: 0.5,
      glissando: 0
    });
    expect(createInitialSequence(1001).globalControls.glissando).toBe(0);
  });

  it("keeps generated voicings inside the visible MIDI range", () => {
    const sequence = createInitialSequence(1234);
    for (const chord of sequence.chords) {
      expect(chord.voicing.notes.length).toBeGreaterThanOrEqual(4);
      expect(Math.min(...chord.voicing.notes)).toBeGreaterThanOrEqual(sequence.pitchRange.min);
      expect(Math.max(...chord.voicing.notes)).toBeLessThanOrEqual(sequence.pitchRange.max);
      expect(chord.bassMidi).toBeGreaterThanOrEqual(sequence.pitchRange.min);
      expect(chord.topMidi).toBeLessThanOrEqual(sequence.pitchRange.max);
    }
    expect(new Set(sequence.chords.map((chord) => chord.voicing.bassMidi)).size).toBe(sequence.chords.length);
    expect(new Set(sequence.chords.map((chord) => chord.bassMidi)).size).toBe(sequence.chords.length);
  });

  it("enforces root-bearing generated bass support", () => {
    const sequence = createInitialSequence(5678);
    for (const chord of sequence.chords) {
      expect(hasRootBearingBass(chord)).toBe(true);
      expect(pitchClass(chord.bassMidi)).toBe(chord.chord.rootPc);
    }
  });

  it("keeps generated voicings aligned with the named chord quality", () => {
    const sequences = sampleSequences({}, 24);
    for (const sequence of sequences) {
      for (const chord of sequence.chords) {
        const quality = qualityByName(chord.chord.quality);
        expect(hasRequiredIntervals(chord.voicing.notes, chord.chord.rootPc, quality.requiredIntervals)).toBe(true);
      }
    }
  });

  it("builds B9#5 with the third, sharp fifth, seventh, and ninth present", () => {
    const identity: ChordIdentity = {
      rootPc: 11,
      quality: "9#5",
      extensions: ["9"],
      alterations: ["#5"],
      functionTag: "test",
      colorTags: []
    };
    const voicing = buildVoicing(identity, {
      controls: { ...DEFAULT_GLOBAL_CONTROLS, color: 1, spread: 0.5 },
      pitchRange: DEFAULT_PITCH_RANGE,
      rng: new Rng(99),
      targetBassMidi: 47,
      targetTopMidi: 83,
      honorTargets: true
    });

    expect(hasRequiredIntervals(voicing.notes, identity.rootPc, qualityByName("9#5").requiredIntervals)).toBe(true);
    expect(voicing.notes.map((note) => midiToChordNoteName(note, identity)).some((name) => name.startsWith("D#"))).toBe(true);
  });

  it("repairs persisted voicings whose notes do not match the chord symbol", () => {
    const sequence = createInitialSequence(6060);
    const broken: SequenceState = {
      ...sequence,
      chords: [
        {
          ...sequence.chords[0],
          chord: {
            rootPc: 11,
            quality: "9#5",
            extensions: ["9"],
            alterations: ["#5"],
            functionTag: "test",
            colorTags: []
          },
          voicing: {
            notes: [71, 83, 87, 95],
            rootMidi: 71,
            bassMidi: 71,
            topMidi: 95,
            handModel: "broken",
            density: 4,
            spread: 24
          }
        },
        ...sequence.chords.slice(1)
      ]
    };

    const repaired = repairInvalidVoicings(broken);
    const first = repaired.chords[0];
    expect(hasRequiredIntervals(first.voicing.notes, first.chord.rootPc, qualityByName("9#5").requiredIntervals)).toBe(true);
  });

  it("declares required intervals that are available in each chord quality vocabulary entry", () => {
    for (const quality of QUALITY_LIBRARY) {
      const intervalPcs = new Set(quality.intervals.map((interval) => pitchClass(interval)));
      for (const interval of quality.requiredIntervals) {
        expect(intervalPcs.has(pitchClass(interval))).toBe(true);
      }
    }
  });

  it("preserves locked chords exactly during regeneration", () => {
    const sequence = createInitialSequence(42);
    const target = sequence.chords[2];
    const locked = setChordLock(sequence, target.id, true);
    const before = JSON.stringify(locked.chords.find((chord) => chord.id === target.id));
    const regenerated = regenerateUnlocked(locked);
    const after = JSON.stringify(regenerated.chords.find((chord) => chord.id === target.id));
    expect(after).toBe(before);
  });

  it("keeps voice motion bounded around locked anchors", () => {
    const sequence = createInitialSequence(777);
    const withAnchors = setChordLock(setChordLock(sequence, sequence.chords[0].id, true), sequence.chords[7].id, true);
    const regenerated = regenerateUnlocked(withAnchors);
    for (let index = 1; index < regenerated.chords.length; index += 1) {
      const previous = regenerated.chords[index - 1];
      const current = regenerated.chords[index];
      expect(Math.abs(current.topMidi - previous.topMidi)).toBeLessThanOrEqual(24);
      expect(Math.abs(current.bassMidi - previous.bassMidi)).toBeLessThanOrEqual(24);
    }
  });

  it("updates gesture controls without changing chord ids", () => {
    const sequence = createInitialSequence(91);
    const target = sequence.chords[0];
    const moved = moveChordX(sequence, target.id, 0.92);
    const ranged = setChordRange(moved, target.id, 48, 84);
    const updated = ranged.chords.find((chord) => chord.id === target.id);
    expect(updated?.x).toBeCloseTo(0.92);
    expect(updated?.bassMidi).toBe(48);
    expect(updated?.topMidi).toBe(84);
    expect(updated?.id).toBe(target.id);
  });

  it("honors edited bass and top targets during regeneration", () => {
    const sequence = createInitialSequence(31415);
    const lower = sequence.chords[0];
    const target = sequence.chords[1];
    const targetBass = lower.bassMidi + 24;
    const targetTop = lower.topMidi + 24;
    const sketched = setChordRange(sequence, target.id, targetBass, targetTop);

    for (const regenerated of [regenerateChord(sketched, target.id), regenerateUnlocked(sketched)]) {
      const updated = regenerated.chords.find((chord) => chord.id === target.id);
      expect(updated?.voicing.bassMidi).toBeGreaterThan(lower.voicing.bassMidi);
      expect(updated?.voicing.topMidi).toBeGreaterThan(lower.voicing.topMidi);
      expect(Math.abs((updated?.voicing.bassMidi ?? 0) - targetBass)).toBeLessThan(12);
      expect(Math.abs((updated?.voicing.topMidi ?? 0) - targetTop)).toBeLessThan(12);
    }
  });

  it("does not reuse bass notes when regenerating around edited targets", () => {
    const sequence = createInitialSequence(4242);
    const source = sequence.chords[1];
    const duplicatedBass = sequence.chords[0].bassMidi;
    const sketched = setChordRange(sequence, source.id, duplicatedBass, source.topMidi);
    const regenerated = regenerateChord(sketched, source.id);

    expect(new Set(regenerated.chords.map((chord) => chord.bassMidi)).size).toBe(regenerated.chords.length);
    expect(new Set(regenerated.chords.map((chord) => chord.voicing.bassMidi)).size).toBe(regenerated.chords.length);
  });

  it("keeps low-tonality phrases closer to the hidden reference center", () => {
    const low = sampleSequences({ tonality: 0.02, color: 0.42 }, 20);
    const high = sampleSequences({ tonality: 0.98, color: 0.42 }, 20);

    expect(referenceCloseness(low)).toBeGreaterThan(referenceCloseness(high) + 0.12);
    expect(referenceCloseness(high)).toBeGreaterThan(0.28);
  });

  it("keeps Tonality 0 inside one hidden key center and scale", () => {
    const sequences = sampleSequences({ tonality: 0 }, 20);
    for (const sequence of sequences) {
      const homePc = Number(tagValue(sequence.chords[0].chord.colorTags, "home-pc"));
      for (const chord of sequence.chords) {
        expect([0, 2, 4, 5, 7, 9, 11]).toContain(pitchClass(chord.chord.rootPc - homePc));
        for (const note of chord.voicing.notes) {
          expect([0, 2, 4, 5, 7, 9, 11]).toContain(pitchClass(note - homePc));
        }
      }
    }
  });

  it("makes motion a post-selection MIDI-note voice-leading control", () => {
    const smooth = sampleSequences({ tonality: 0.9, motion: 0.02, color: 0.62 }, 18);
    const leaping = sampleSequences({ tonality: 0.9, motion: 0.98, color: 0.62 }, 18);

    expect(averageMidiMotion(smooth)).toBeLessThan(averageMidiMotion(leaping) * 0.82);
  });

  it("maps color to tension-class distribution", () => {
    const stable = sampleSequences({ color: 0.02 }, 18);
    const tense = sampleSequences({ color: 0.98 }, 18);

    expect(averageTension(stable)).toBeLessThan(averageTension(tense) - 1.3);
  });

  it("maps spread to voicing-family distribution and physical span", () => {
    const compact = sampleSequences({ spread: 0.02 }, 18);
    const open = sampleSequences({ spread: 0.98 }, 18);

    expect(averageFamilyIndex(compact)).toBeLessThan(averageFamilyIndex(open) - 1.2);
    expect(averageSpan(compact)).toBeLessThan(averageSpan(open) - 8);
  });

  it("assigns hidden phrase roles across an eight-chord phrase", () => {
    const sequence = createInitialSequence(5150);
    const roles = sequence.chords.map((chord) => tagValue(chord.chord.colorTags, "phrase"));

    expect(roles[0]).toBe("start");
    expect(roles).toContain("departure");
    expect(roles).toContain("intensification");
    expect(roles).toContain("pivot");
    expect(["return", "evasion"]).toContain(roles[roles.length - 1]);
    expect(new Set(sequence.chords.map((chord) => tagValue(chord.chord.colorTags, "home-pc"))).size).toBe(1);
  });

  it("makes tonality a continuous key-center and chromaticism distribution", () => {
    const metrics = sampleControlSweep("tonality", { color: 0.45, motion: 0.25, spread: 0.5 });
    const uniqueCenters = metricSeries(metrics, "uniqueLocalCenters");
    const centerEntropy = metricSeries(metrics, "centerEntropy");
    const chromaticRoots = metricSeries(metrics, "chromaticRootRate");
    const diatonicNotes = metricSeries(metrics, "diatonicNoteRate");

    expect(uniqueCenters[0]).toBe(1);
    expect(centerEntropy[0]).toBe(0);
    expectSweepTrend(uniqueCenters, { minimumCorrelation: 0.78, minimumTotalChange: 1.1, minimumAdjacentSteps: 3, minimumStep: 0.08 });
    expectSweepTrend(centerEntropy, { minimumCorrelation: 0.78, minimumTotalChange: 0.65, minimumAdjacentSteps: 3, minimumStep: 0.04 });
    expectSweepTrend(chromaticRoots, { minimumCorrelation: 0.7, minimumTotalChange: 0.15, minimumAdjacentSteps: 2, minimumStep: 0.015 });
    expectSweepTrend(diatonicNotes, { direction: "down", minimumCorrelation: 0.68, minimumTotalChange: 0.12, minimumAdjacentSteps: 2, minimumStep: 0.01 });
  });

  it("makes motion a continuous actual-MIDI voicing distribution", () => {
    const metrics = sampleControlSweep("motion", { tonality: 0.82, color: 0.55, spread: 0.5 });
    const movement = metricSeries(metrics, "averageMidiMovement");
    const outerLeap = metricSeries(metrics, "averageOuterLeap");
    const overlap = metricSeries(metrics, "commonToneOverlap");

    expectSweepTrend(movement, { minimumCorrelation: 0.78, minimumTotalChange: 8, minimumAdjacentSteps: 3, minimumStep: 0.35 });
    expectSweepTrend(outerLeap, { minimumCorrelation: 0.72, minimumTotalChange: 5, minimumAdjacentSteps: 3, minimumStep: 0.3 });
    expectSweepTrend(overlap, { direction: "down", minimumCorrelation: 0.55, minimumTotalChange: 0.025, minimumAdjacentSteps: 2, minimumStep: 0.005 });
  });

  it("makes color a continuous tension-class distribution", () => {
    const metrics = sampleControlSweep("color", { tonality: 0.42, motion: 0.25, spread: 0.5 });
    const tension = metricSeries(metrics, "averageTensionIndex");
    const highTension = metricSeries(metrics, "highTensionRate");
    const tensionEntropy = metricSeries(metrics, "tensionEntropy");

    expectSweepTrend(tension, { minimumCorrelation: 0.9, minimumTotalChange: 3.2, minimumAdjacentSteps: 4, minimumStep: 0.25 });
    expectSweepTrend(highTension, { minimumCorrelation: 0.82, minimumTotalChange: 0.35, minimumAdjacentSteps: 3, minimumStep: 0.03 });
    expect(Math.max(...tensionEntropy)).toBeGreaterThan(1.15);
  });

  it("makes spread a continuous voicing-family and physical-span distribution", () => {
    const metrics = sampleControlSweep("spread", { tonality: 0.42, motion: 0.25, color: 0.5 });
    const family = metricSeries(metrics, "averageVoicingFamilyIndex");
    const span = metricSeries(metrics, "averageSpan");
    const openFamily = metricSeries(metrics, "openFamilyRate");

    expectSweepTrend(family, { minimumCorrelation: 0.9, minimumTotalChange: 3, minimumAdjacentSteps: 3, minimumStep: 0.25 });
    expectSweepTrend(span, { minimumCorrelation: 0.85, minimumTotalChange: 22, minimumAdjacentSteps: 3, minimumStep: 2 });
    expectSweepTrend(openFamily, { minimumCorrelation: 0.8, minimumTotalChange: 0.35, minimumAdjacentSteps: 3, minimumStep: 0.04 });
  });

  it("keeps each continuous slider mostly focused on its intended metric", () => {
    const sampleCount = 12;
    const tonalitySweep = sampleControlSweep("tonality", { color: 0.45, motion: 0.25, spread: 0.5 }, sampleCount);
    const motionSweep = sampleControlSweep("motion", { tonality: 0.65, color: 0.55, spread: 0.5 }, sampleCount);
    const colorSweep = sampleControlSweep("color", { tonality: 0.42, motion: 0.25, spread: 0.5 }, sampleCount);
    const spreadSweep = sampleControlSweep("spread", { tonality: 0.42, motion: 0.25, color: 0.5 }, sampleCount);

    expect(effect(metricSeries(tonalitySweep, "chromaticRootRate"))).toBeGreaterThan(effect(metricSeries(tonalitySweep, "highTensionRate")));
    expect(effect(metricSeries(motionSweep, "averageMidiMovement"))).toBeGreaterThan(effect(metricSeries(colorSweep, "averageMidiMovement")) * 1.25);
    expect(effect(metricSeries(colorSweep, "highTensionRate"))).toBeGreaterThan(effect(metricSeries(colorSweep, "chromaticRootRate")));
    expect(effect(metricSeries(spreadSweep, "openFamilyRate"))).toBeGreaterThan(effect(metricSeries(spreadSweep, "highTensionRate")));
  });
});

const VOICING_FAMILY_ORDER: VoicingFamily[] = [
  "compact",
  "shell/guide-tone",
  "two-hand jazz",
  "open tenths",
  "upper-structure",
  "quartal",
  "bass-plus-cluster"
];

type GenerationControlKey = "tonality" | "motion" | "color" | "spread";

const SWEEP_SAMPLE_COUNT = 20;

function sampleSequences(controls: Partial<SequenceState["globalControls"]>, count: number): SequenceState[] {
  return Array.from({ length: count }, (_, index) => {
    const base = createInitialSequence(9000 + index);
    return regenerateUnlocked(updateControls(base, controls));
  });
}

function sampleControlSweep(
  control: GenerationControlKey,
  controls: Partial<SequenceState["globalControls"]>,
  count = SWEEP_SAMPLE_COUNT
): EngineMetrics[] {
  return CONTROL_SWEEP_VALUES.map((value) => evaluateSequences(sampleSequences({ ...controls, [control]: value }, count)));
}

function expectSweepTrend(
  series: number[],
  options: {
    direction?: "up" | "down";
    minimumCorrelation: number;
    minimumTotalChange: number;
    minimumAdjacentSteps: number;
    minimumStep: number;
  }
): void {
  const normalized = options.direction === "down" ? series.map((value) => -value) : series;
  expect(spearmanRankCorrelation(normalized)).toBeGreaterThan(options.minimumCorrelation);
  expect(normalized[normalized.length - 1] - normalized[0]).toBeGreaterThan(options.minimumTotalChange);
  expect(
    normalized.slice(1).filter((value, index) => value - normalized[index] > options.minimumStep).length
  ).toBeGreaterThanOrEqual(options.minimumAdjacentSteps);
}

function effect(series: number[]): number {
  return Math.abs(series[series.length - 1] - series[0]);
}

function referenceCloseness(sequences: SequenceState[]): number {
  const scores = sequences.flatMap((sequence) => {
    const homePc = Number(tagValue(sequence.chords[0].chord.colorTags, "home-pc"));
    return sequence.chords.map((chord) => {
      const interval = pitchClass(chord.chord.rootPc - homePc);
      if (interval === 0) {
        return 1;
      }
      return [2, 4, 5, 7, 9, 11].includes(interval) ? 0.62 : 0;
    });
  });
  return average(scores);
}

function averageMidiMotion(sequences: SequenceState[]): number {
  const motions = sequences.flatMap((sequence) =>
    sequence.chords.slice(1).map((chord, index) => {
      const previous = sequence.chords[index];
      return (
        Math.abs(chord.voicing.bassMidi - previous.voicing.bassMidi) +
        Math.abs(chord.voicing.topMidi - previous.voicing.topMidi) +
        innerVoiceMotion(previous.voicing.notes, chord.voicing.notes)
      );
    })
  );
  return average(motions);
}

function averageTension(sequences: SequenceState[]): number {
  return average(
    sequences.flatMap((sequence) =>
      sequence.chords.map((chord) => TENSION_CLASS_ORDER.indexOf(tagValue(chord.chord.colorTags, "tension") as (typeof TENSION_CLASS_ORDER)[number]))
    )
  );
}

function averageFamilyIndex(sequences: SequenceState[]): number {
  return average(sequences.flatMap((sequence) => sequence.chords.map((chord) => VOICING_FAMILY_ORDER.indexOf(chord.voicing.handModel as VoicingFamily))));
}

function averageSpan(sequences: SequenceState[]): number {
  return average(sequences.flatMap((sequence) => sequence.chords.map((chord) => chord.voicing.spread)));
}

function innerVoiceMotion(a: number[], b: number[]): number {
  return b.slice(1, -1).reduce((sum, note) => {
    const nearest = a.slice(1, -1).reduce((best, candidate) => Math.min(best, Math.abs(candidate - note)), 12);
    return sum + nearest;
  }, 0);
}

function tagValue(tags: string[], prefix: string): string {
  return tags.find((tag) => tag.startsWith(`${prefix}:`))?.slice(prefix.length + 1) ?? "";
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function hasRequiredIntervals(notes: number[], rootPc: number, intervals: number[]): boolean {
  const pcs = new Set(notes.map((note) => pitchClass(note)));
  return intervals.every((interval) => pcs.has(pitchClass(rootPc + interval)));
}

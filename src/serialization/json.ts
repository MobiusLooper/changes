import { DEFAULT_PITCH_RANGE, MAX_SUPPORTED_MIDI, MIN_SUPPORTED_MIDI } from "../engine/music";
import { DEFAULT_GLOBAL_CONTROLS, sanitizeControls, sortSequence } from "../engine/generator";
import type { ChordGesture, ChordIdentity, GlobalControls, Performance, SequenceState, Voicing } from "../engine/types";
import { SEQUENCE_VERSION } from "../engine/types";

export interface ParseResult {
  ok: boolean;
  value?: SequenceState;
  error?: string;
}

export function serializeSequence(sequence: SequenceState): string {
  return JSON.stringify(sortSequence(sequence), null, 2);
}

export function parseSequenceJson(text: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "That JSON could not be parsed." };
  }

  const error = validateSequenceShape(parsed);
  if (error) {
    return { ok: false, error };
  }

  return { ok: true, value: sortSequence(parsed as SequenceState) };
}

function validateSequenceShape(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return "Sequence must be a JSON object.";
  }
  if (value.version !== SEQUENCE_VERSION) {
    return `Unsupported version. Expected ${SEQUENCE_VERSION}.`;
  }
  if (!isFiniteNumber(value.seed) || !isFiniteNumber(value.tempo) || !isFiniteNumber(value.swing)) {
    return "Sequence seed, tempo, and swing must be numbers.";
  }
  if (!isRecord(value.pitchRange)) {
    return "pitchRange is required.";
  }
  if (!isMidi(value.pitchRange.min) || !isMidi(value.pitchRange.max) || value.pitchRange.min >= value.pitchRange.max) {
    return "pitchRange must contain valid min and max MIDI numbers.";
  }
  if (!isGlobalControls(value.globalControls)) {
    return "globalControls is missing or invalid.";
  }
  if (!Array.isArray(value.chords) || value.chords.length === 0 || value.chords.length > 32) {
    return "chords must be a non-empty array of at most 32 items.";
  }

  const ids = new Set<string>();
  for (const chord of value.chords) {
    const chordError = validateChord(chord);
    if (chordError) {
      return chordError;
    }
    const id = (chord as ChordGesture).id;
    if (ids.has(id)) {
      return "Chord ids must be unique.";
    }
    ids.add(id);
  }

  value.pitchRange = {
    min: value.pitchRange.min,
    max: value.pitchRange.max
  };
  const rawControls = value.globalControls as Partial<GlobalControls> & LegacyControls;
  const globalControls = sanitizeControls(rawControls);
  value.globalControls = globalControls;
  delete value.rubato;
  value.chords = (value.chords as (ChordGesture & { rollMs?: number })[]).map((chord) => {
    const { rollMs: _rollMs, performance, ...rest } = chord;
    return {
      ...rest,
      x: Math.min(1, Math.max(0, chord.x)),
      durationBeats: Math.max(0.25, Math.min(8, chord.durationBeats)),
      performance: {
        velocity: performance.velocity,
        arpeggioDirection: performance.arpeggioDirection,
        sustain: performance.sustain
      }
    };
  });
  return undefined;
}

function validateChord(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return "Each chord must be an object.";
  }
  if (typeof value.id !== "string" || value.id.length === 0) {
    return "Each chord requires an id.";
  }
  if (typeof value.locked !== "boolean") {
    return `Chord ${String(value.id)} has an invalid locked flag.`;
  }
  if (!isFiniteNumber(value.x) || value.x < 0 || value.x > 1) {
    return `Chord ${String(value.id)} has an invalid x position.`;
  }
  if (!isMidi(value.bassMidi) || !isMidi(value.topMidi)) {
    return `Chord ${String(value.id)} has invalid bass/top MIDI endpoints.`;
  }
  if (!isFiniteNumber(value.durationBeats) || value.durationBeats <= 0) {
    return `Chord ${String(value.id)} has an invalid durationBeats value.`;
  }
  if (!isChordIdentity(value.chord)) {
    return `Chord ${String(value.id)} has an invalid chord identity.`;
  }
  if (!isVoicing(value.voicing)) {
    return `Chord ${String(value.id)} has an invalid voicing.`;
  }
  if (!isPerformance(value.performance)) {
    return `Chord ${String(value.id)} has invalid performance data.`;
  }
  return undefined;
}

function isChordIdentity(value: unknown): value is ChordIdentity {
  return (
    isRecord(value) &&
    isIntegerInRange(value.rootPc, 0, 11) &&
    typeof value.quality === "string" &&
    Array.isArray(value.extensions) &&
    value.extensions.every((item) => typeof item === "string") &&
    Array.isArray(value.alterations) &&
    value.alterations.every((item) => typeof item === "string") &&
    typeof value.functionTag === "string" &&
    Array.isArray(value.colorTags) &&
    value.colorTags.every((item) => typeof item === "string")
  );
}

function isVoicing(value: unknown): value is Voicing {
  return (
    isRecord(value) &&
    Array.isArray(value.notes) &&
    value.notes.length >= 2 &&
    value.notes.every(isMidi) &&
    isMidi(value.rootMidi) &&
    isMidi(value.bassMidi) &&
    isMidi(value.topMidi) &&
    typeof value.handModel === "string" &&
    isFiniteNumber(value.density) &&
    isFiniteNumber(value.spread)
  );
}

function isPerformance(value: unknown): value is Performance {
  return (
    isRecord(value) &&
    isFiniteNumber(value.velocity) &&
    value.velocity >= 0 &&
    value.velocity <= 1 &&
    ["up", "down", "inside-out"].includes(String(value.arpeggioDirection)) &&
    isFiniteNumber(value.sustain) &&
    value.sustain >= 0 &&
    value.sustain <= 1.5
  );
}

function isGlobalControls(value: unknown): value is GlobalControls {
  const hasNewControls =
    isRecord(value) && ["tonality", "motion", "color", "spread"].every((key) => isFiniteNumber(value[key]));
  const hasLegacyControls =
    isRecord(value) && ["surprise", "coherence", "density", "register"].every((key) => isFiniteNumber(value[key]));
  return (
    isRecord(value) &&
    (hasNewControls || hasLegacyControls) &&
    (isFiniteNumber(value.glissando) || isFiniteNumber(value.rollAmount)) &&
    typeof value.showLabels === "boolean"
  );
}

interface LegacyControls {
  surprise?: number;
  coherence?: number;
  density?: number;
  register?: number;
  rollAmount?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
}

function isMidi(value: unknown): value is number {
  return isIntegerInRange(value, MIN_SUPPORTED_MIDI, MAX_SUPPORTED_MIDI);
}

export function fallbackImportedSequence(): SequenceState {
  return {
    version: SEQUENCE_VERSION,
    seed: Date.now(),
    tempo: 74,
    swing: 0.12,
    pitchRange: DEFAULT_PITCH_RANGE,
    chords: [],
    globalControls: DEFAULT_GLOBAL_CONTROLS
  };
}

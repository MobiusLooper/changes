import type { ChordIdentity, PitchRange } from "./types";

export const DEFAULT_PITCH_RANGE: PitchRange = { min: 36, max: 96 };
export const MIN_SUPPORTED_MIDI = 21;
export const MAX_SUPPORTED_MIDI = 108;
export const NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
export const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function clampMidi(value: number, range = DEFAULT_PITCH_RANGE): number {
  return Math.round(clamp(value, range.min, range.max));
}

export function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

export function midiToNoteName(midi: number, useSharps = false): string {
  const pc = pitchClass(midi);
  const octave = Math.floor(Math.round(midi) / 12) - 1;
  return `${useSharps ? NOTE_NAMES_SHARP[pc] : NOTE_NAMES_FLAT[pc]}${octave}`;
}

export function midiToChordNoteName(midi: number, identity: ChordIdentity): string {
  return midiToNoteName(midi, usesSharpSpelling(identity));
}

export function midiToToneNote(midi: number): string {
  return midiToNoteName(midi, true);
}

export function chordSymbol(identity: ChordIdentity): string {
  return `${usesSharpSpelling(identity) ? NOTE_NAMES_SHARP[identity.rootPc] : NOTE_NAMES_FLAT[identity.rootPc]}${identity.quality}`;
}

function usesSharpSpelling(identity: ChordIdentity): boolean {
  if (identity.colorTags.includes("sharp-spelling")) {
    return true;
  }
  return [1, 2, 4, 6, 7, 9, 11].includes(identity.rootPc);
}

export function nearestMidiForPc(pc: number, target: number, range: PitchRange): number {
  const normalizedPc = ((pc % 12) + 12) % 12;
  let best = range.min;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let midi = range.min; midi <= range.max; midi += 1) {
    if (pitchClass(midi) !== normalizedPc) {
      continue;
    }
    const distance = Math.abs(midi - target);
    if (distance < bestDistance) {
      best = midi;
      bestDistance = distance;
    }
  }
  return best;
}

export function signedPcDistance(fromPc: number, toPc: number): number {
  const up = ((toPc - fromPc) % 12 + 12) % 12;
  return up > 6 ? up - 12 : up;
}

export function uniqueSorted(notes: number[]): number[] {
  return [...new Set(notes.map(Math.round))].sort((a, b) => a - b);
}

export function quantizeMidiFromY(
  y: number,
  height: number,
  range: PitchRange,
  paddingTop: number,
  paddingBottom: number
): number {
  const innerHeight = Math.max(1, height - paddingTop - paddingBottom);
  const normalized = clamp01((y - paddingTop) / innerHeight);
  return clampMidi(range.max - normalized * (range.max - range.min), range);
}

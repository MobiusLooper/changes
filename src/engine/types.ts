export const SEQUENCE_VERSION = 1;

export interface PitchRange {
  min: number;
  max: number;
}

export interface GlobalControls {
  tonality: number;
  motion: number;
  color: number;
  spread: number;
  glissando: number;
  showLabels: boolean;
}

export interface SequenceState {
  version: typeof SEQUENCE_VERSION;
  seed: number;
  tempo: number;
  swing: number;
  pitchRange: PitchRange;
  chords: ChordGesture[];
  globalControls: GlobalControls;
}

export interface ChordGesture {
  id: string;
  locked: boolean;
  x: number;
  bassMidi: number;
  topMidi: number;
  durationBeats: number;
  chord: ChordIdentity;
  voicing: Voicing;
  performance: Performance;
}

export interface ChordIdentity {
  rootPc: number;
  quality: string;
  extensions: string[];
  alterations: string[];
  functionTag: string;
  colorTags: string[];
}

export interface Voicing {
  notes: number[];
  rootMidi: number;
  bassMidi: number;
  topMidi: number;
  handModel: string;
  density: number;
  spread: number;
}

export interface Performance {
  velocity: number;
  arpeggioDirection: "up" | "down" | "inside-out";
  sustain: number;
}

export interface GenerationOptions {
  count?: number;
  seed?: number;
}

export interface ChordQualityDefinition {
  quality: string;
  intervals: number[];
  requiredIntervals: number[];
  extensions: string[];
  alterations: string[];
  colors: string[];
  tensionClass: TensionClass;
  voicingFamilies: VoicingFamily[];
  densityBias: number;
  instability: number;
  handModel: string;
}

export type PhraseRole = "start" | "departure" | "intensification" | "pivot" | "return" | "evasion";

export type TensionClass =
  | "stable"
  | "added-color"
  | "suspended/modal"
  | "Lydian"
  | "altered dominant"
  | "symmetrical"
  | "cluster/ambiguous";

export type VoicingFamily =
  | "compact"
  | "shell/guide-tone"
  | "two-hand jazz"
  | "open tenths"
  | "upper-structure"
  | "quartal"
  | "bass-plus-cluster";

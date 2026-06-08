import * as Tone from "tone";
import { midiToToneNote } from "../engine/music";
import type { ChordGesture, SequenceState } from "../engine/types";

const PIANO_SAMPLE_URLS = {
  A0: "A0.mp3",
  C1: "C1.mp3",
  "D#1": "Ds1.mp3",
  "F#1": "Fs1.mp3",
  A1: "A1.mp3",
  C2: "C2.mp3",
  "D#2": "Ds2.mp3",
  "F#2": "Fs2.mp3",
  A2: "A2.mp3",
  C3: "C3.mp3",
  "D#3": "Ds3.mp3",
  "F#3": "Fs3.mp3",
  A3: "A3.mp3",
  C4: "C4.mp3",
  "D#4": "Ds4.mp3",
  "F#4": "Fs4.mp3",
  A4: "A4.mp3",
  C5: "C5.mp3",
  "D#5": "Ds5.mp3",
  "F#5": "Fs5.mp3",
  A5: "A5.mp3",
  C6: "C6.mp3",
  "D#6": "Ds6.mp3",
  "F#6": "Fs6.mp3",
  A6: "A6.mp3",
  C7: "C7.mp3",
  "D#7": "Ds7.mp3",
  "F#7": "Fs7.mp3",
  A7: "A7.mp3",
  C8: "C8.mp3"
};

type PlaybackInstrument = Tone.Sampler | Tone.PolySynth;

const QUICK_RELEASE_SECONDS = 0.12;
const MANUAL_REATTACK_DELAY_SECONDS = QUICK_RELEASE_SECONDS + 0.03;
const RELEASE_GUARD_SECONDS = QUICK_RELEASE_SECONDS;
const MAX_GLISSANDO_SECONDS = 0.95;

export interface PlaybackHandle {
  stop: () => void;
  pause: () => number;
}

export class PianoAudio {
  private sampler?: Tone.Sampler;
  private fallback?: Tone.PolySynth;
  private loaded = false;
  private started = false;
  private statusCallback: (status: string) => void;
  private timers: number[] = [];
  private playbackOriginMs = 0;
  private playbackDurationSeconds = 0;

  constructor(statusCallback: (status: string) => void) {
    this.statusCallback = statusCallback;
    this.init();
  }

  async ensureStarted(): Promise<boolean> {
    try {
      if (Tone.getContext().state !== "running") {
        await Tone.start();
      }
      this.started = true;
      this.emitStatus();
      return true;
    } catch {
      this.statusCallback("Audio could not be started by this browser.");
      return false;
    }
  }

  async playSequence(
    sequence: SequenceState,
    onActiveChord: (id: string | undefined) => void,
    onDone: () => void,
    startOffsetSeconds = 0
  ): Promise<PlaybackHandle | undefined> {
    const started = await this.ensureStarted();
    if (!started) {
      return undefined;
    }

    this.stop();
    const chords = [...sequence.chords].sort((a, b) => a.x - b.x);
    const beatSeconds = 60 / sequence.tempo;
    const totalBeats = 8;
    const startDelayMs = 80;
    const nowMs = window.performance.now();
    this.playbackOriginMs = nowMs - startOffsetSeconds * 1000 + startDelayMs;
    this.playbackDurationSeconds = Math.max(...chords.map((chord) => chord.x * totalBeats * beatSeconds)) + 2.4;

    chords.forEach((chord, index) => {
      const nextChord = chords[index + 1];
      const baseOffset = chord.x * totalBeats * beatSeconds;
      const attackOffsetSeconds = Math.max(0, baseOffset);
      const nextBaseOffset = nextChord ? nextChord.x * totalBeats * beatSeconds : baseOffset + chord.durationBeats * beatSeconds;
      const gapSeconds = Math.max(0.35, nextBaseOffset - baseOffset);
      const sustainSeconds = Math.min(gapSeconds * (0.68 + chord.performance.sustain * 0.32), chord.durationBeats * beatSeconds + 0.9);

      if (attackOffsetSeconds >= startOffsetSeconds - 0.02) {
        const delayMs = startDelayMs + Math.max(0, attackOffsetSeconds - startOffsetSeconds) * 1000;
        const chordTimer = window.setTimeout(() => {
          onActiveChord(chord.id);
          const attackTime = Tone.now() + 0.01;
          const nextAttackTime = nextChord ? attackTime + Math.max(0, nextBaseOffset - baseOffset) : undefined;
          this.scheduleChord(chord, attackTime, sustainSeconds, sequence.globalControls.glissando, nextAttackTime);
        }, delayMs);
        this.timers.push(chordTimer);
      }
    });

    const doneTimer = window.setTimeout(() => {
      onActiveChord(undefined);
      onDone();
    }, startDelayMs + Math.max(0, this.playbackDurationSeconds - startOffsetSeconds) * 1000);
    this.timers.push(doneTimer);

    return { stop: () => this.stop(), pause: () => this.pause() };
  }

  async playChord(chord: ChordGesture, glissando: number, onDone: () => void): Promise<boolean> {
    const started = await this.ensureStarted();
    if (!started) {
      return false;
    }

    this.stop();
    const glissandoSeconds = glissandoToSeconds(glissando);
    const sustainSeconds = Math.max(0.8, Math.min(2.4, chord.durationBeats * 0.9 + 0.8));
    this.scheduleChord(chord, Tone.now() + MANUAL_REATTACK_DELAY_SECONDS, sustainSeconds, glissando);
    const doneTimer = window.setTimeout(onDone, Math.round((MANUAL_REATTACK_DELAY_SECONDS + glissandoSeconds + sustainSeconds + QUICK_RELEASE_SECONDS) * 1000));
    this.timers.push(doneTimer);
    return true;
  }

  pause(): number {
    const elapsedSeconds = Math.max(0, (window.performance.now() - this.playbackOriginMs) / 1000);
    const offset = Math.min(this.playbackDurationSeconds, elapsedSeconds);
    this.stop();
    return offset;
  }

  stop(): void {
    this.timers.forEach((timer) => window.clearTimeout(timer));
    this.timers = [];
    try {
      this.sampler?.releaseAll(Tone.now());
      this.fallback?.releaseAll(Tone.now());
    } catch {
      // Release is best-effort; scheduled synth cleanup should not break the UI.
    }
  }

  dispose(): void {
    this.stop();
    this.sampler?.dispose();
    this.fallback?.dispose();
  }

  private init(): void {
    Tone.Destination.volume.value = -8;
    this.fallback = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: {
        attack: 0.015,
        decay: 0.18,
        sustain: 0.35,
        release: QUICK_RELEASE_SECONDS
      }
    }).toDestination();

    this.sampler = new Tone.Sampler({
      urls: PIANO_SAMPLE_URLS,
      release: QUICK_RELEASE_SECONDS,
      baseUrl: "https://tonejs.github.io/audio/salamander/",
      onload: () => {
        this.loaded = true;
        this.emitStatus();
      }
    }).toDestination();

    this.emitStatus();
  }

  private getInstrument(): PlaybackInstrument {
    return this.loaded && this.sampler ? this.sampler : this.fallback!;
  }

  private scheduleChord(
    chord: ChordGesture,
    attackTime: number,
    sustainSeconds: number,
    glissando: number,
    nextAttackTime?: number
  ): void {
    const instrument = this.getInstrument();
    const orderedNotes = orderNotes(chord.voicing.notes);
    const glissandoSpanSeconds = glissandoToSeconds(glissando);
    const stepSeconds = orderedNotes.length <= 1 ? 0 : glissandoSpanSeconds / (orderedNotes.length - 1);

    orderedNotes.forEach((midi, index) => {
      const curveRatio = orderedNotes.length <= 1 ? 0 : index / (orderedNotes.length - 1);
      const noteAttack = attackTime + curveRatio * glissandoSpanSeconds;
      const duration = Math.max(0.24, sustainSeconds - index * stepSeconds * 0.5);
      const cappedDuration =
        nextAttackTime === undefined ? duration : Math.min(duration, Math.max(0.08, nextAttackTime - noteAttack - RELEASE_GUARD_SECONDS));
      if (nextAttackTime !== undefined && noteAttack >= nextAttackTime - RELEASE_GUARD_SECONDS) {
        return;
      }
      const delayMs = Math.max(0, (noteAttack - Tone.now()) * 1000);
      const noteTimer = window.setTimeout(() => {
        instrument.triggerAttackRelease(midiToToneNote(midi), cappedDuration, Tone.now(), chord.performance.velocity);
      }, delayMs);
      this.timers.push(noteTimer);
    });
  }

  private emitStatus(): void {
    if (!this.started) {
      this.statusCallback("Click a chord step button once to unlock audio.");
      return;
    }
    this.statusCallback(this.loaded ? "Salamander grand piano loaded." : "Using synth fallback while piano samples load.");
  }
}

function orderNotes(notes: number[]): number[] {
  return [...notes].sort((a, b) => a - b);
}

function glissandoToSeconds(glissando: number): number {
  return Math.max(0, Math.min(1, glissando)) * MAX_GLISSANDO_SECONDS;
}

import { describe, expect, it } from "vitest";
import { createInitialSequence } from "../engine/generator";
import { parseSequenceJson, serializeSequence } from "./json";

describe("sequence json", () => {
  it("round-trips a valid SequenceState", () => {
    const sequence = createInitialSequence(2025);
    const text = serializeSequence(sequence);
    const parsed = parseSequenceJson(text);
    expect(parsed.ok).toBe(true);
    expect(parsed.value).toEqual(sequence);
  });

  it("rejects unsupported versions", () => {
    const sequence = createInitialSequence(2026);
    const invalid = JSON.stringify({ ...sequence, version: 999 });
    expect(parseSequenceJson(invalid)).toMatchObject({ ok: false });
  });

  it("rejects missing chord arrays", () => {
    const sequence = createInitialSequence(2027);
    const invalid = JSON.stringify({ ...sequence, chords: "nope" });
    const parsed = parseSequenceJson(invalid);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("chords");
  });

  it("rejects invalid MIDI ranges", () => {
    const sequence = createInitialSequence(2028);
    const invalid = JSON.stringify({
      ...sequence,
      chords: [
        {
          ...sequence.chords[0],
          bassMidi: 12
        }
      ]
    });
    expect(parseSequenceJson(invalid).ok).toBe(false);
  });

  it("migrates legacy rubato and roll fields to glissando", () => {
    const sequence = createInitialSequence(2029);
    const legacy = {
      ...sequence,
      rubato: 0.44,
      globalControls: {
        surprise: 0.72,
        coherence: 0.58,
        density: 0.64,
        register: 0.46,
        showLabels: true,
        rubato: 0.44,
        rollAmount: 0.82
      },
      chords: sequence.chords.map((chord) => ({
        ...chord,
        rollMs: 640,
        performance: {
          ...chord.performance,
          rollCurve: "ease-in",
          humanizeMs: 18
        }
      }))
    };

    const parsed = parseSequenceJson(JSON.stringify(legacy));
    expect(parsed.ok).toBe(true);
    expect(parsed.value?.globalControls.tonality).toBe(0.72);
    expect(parsed.value?.globalControls.motion).toBeCloseTo(0.42);
    expect(parsed.value?.globalControls.color).toBe(0.64);
    expect(parsed.value?.globalControls.spread).toBe(0.46);
    expect(parsed.value?.globalControls.glissando).toBe(0.82);
    expect("rubato" in (parsed.value ?? {})).toBe(false);
    expect("rollMs" in (parsed.value?.chords[0] ?? {})).toBe(false);
  });
});

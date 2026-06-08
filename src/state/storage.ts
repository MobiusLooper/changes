import { parseSequenceJson, serializeSequence } from "../serialization/json";
import { repairInvalidVoicings } from "../engine/generator";
import type { SequenceState } from "../engine/types";

const STORAGE_KEY = "changes:last-sequence";

export function loadStoredSequence(): SequenceState | undefined {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return undefined;
    }
    const parsed = parseSequenceJson(raw);
    return parsed.ok && parsed.value ? repairInvalidVoicings(parsed.value) : undefined;
  } catch {
    return undefined;
  }
}

export function storeSequence(sequence: SequenceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeSequence(sequence));
  } catch {
    // Storage can fail in private browsing modes; explicit JSON copy/paste remains the supported transfer path.
  }
}

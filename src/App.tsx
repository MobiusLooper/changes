import { useEffect, useMemo, useRef, useState } from "react";
import { PianoAudio } from "./audio/piano";
import { ChordDetailPanel } from "./components/ChordDetailPanel";
import { ChordGrid } from "./components/ChordGrid";
import { JsonPanel } from "./components/JsonPanel";
import { TransportControls } from "./components/TransportControls";
import {
  clearLocks,
  createInitialSequence,
  moveChordRegister,
  moveChordX,
  regenerateChord,
  regenerateUnlocked,
  respellChord,
  setChordLock,
  setChordRange,
  transposeIdentity,
  updateControls
} from "./engine/generator";
import { parseSequenceJson, serializeSequence } from "./serialization/json";
import { loadStoredSequence, storeSequence } from "./state/storage";
import type { GlobalControls, SequenceState } from "./engine/types";
import "./styles.css";

type NumericGenerationControl = "tonality" | "motion" | "color" | "spread";
const GENERATION_CONTROL_KEYS: NumericGenerationControl[] = ["tonality", "motion", "color", "spread"];

export default function App() {
  const [sequence, setSequence] = useState<SequenceState>(() => loadStoredSequence() ?? createInitialSequence());
  const [appliedControls, setAppliedControls] = useState<GlobalControls>(() => sequence.globalControls);
  const [dirtyChordIds, setDirtyChordIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | undefined>(() => sequence.chords[0]?.id);
  const [activeId, setActiveId] = useState<string | undefined>();
  const [audioStatus, setAudioStatus] = useState("Click a chord step button once to unlock audio.");
  const [jsonVisible, setJsonVisible] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [jsonMessage, setJsonMessage] = useState<string | undefined>();
  const [jsonError, setJsonError] = useState<string | undefined>();
  const audioRef = useRef<PianoAudio | undefined>();

  useEffect(() => {
    audioRef.current = new PianoAudio(setAudioStatus);
    return () => audioRef.current?.dispose();
  }, []);

  useEffect(() => {
    storeSequence(sequence);
    if (selectedId && !sequence.chords.some((chord) => chord.id === selectedId)) {
      setSelectedId(sequence.chords[0]?.id);
    }
  }, [selectedId, sequence]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if (typing || event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        generate();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const selectedChord = sequence.chords.find((chord) => chord.id === selectedId);
  const exportJson = useMemo(() => serializeSequence(sequence), [sequence]);
  const pendingControlKeys = useMemo(
    () =>
      new Set(
        GENERATION_CONTROL_KEYS.filter((key) => Math.abs(sequence.globalControls[key] - appliedControls[key]) > 0.0001)
      ),
    [appliedControls, sequence.globalControls]
  );
  const hasPendingGeneration = pendingControlKeys.size > 0 || dirtyChordIds.size > 0;

  function commit(updater: (current: SequenceState) => SequenceState) {
    setSequence((current) => updater(current));
  }

  function generate() {
    setSequence((current) => {
      const next = regenerateUnlocked(current);
      setAppliedControls(next.globalControls);
      setDirtyChordIds(new Set());
      return next;
    });
    setJsonMessage("Generated unlocked chords.");
    setJsonError(undefined);
  }

  function stopPlayback() {
    audioRef.current?.stop();
    setActiveId(undefined);
  }

  async function playChordById(chordId: string | undefined) {
    const chord = sequence.chords.find((candidate) => candidate.id === chordId);
    const engine = audioRef.current;
    if (!chord || !engine) {
      return;
    }
    setSelectedId(chord.id);
    setActiveId(chord.id);
    const played = await engine.playChord(chord, sequence.globalControls.glissando, () => setActiveId(undefined));
    if (!played) {
      setActiveId(undefined);
    }
  }

  function stepChord(direction: -1 | 1) {
    const sorted = [...sequence.chords].sort((a, b) => a.x - b.x);
    if (sorted.length === 0) {
      return;
    }
    const currentIndex = Math.max(0, sorted.findIndex((chord) => chord.id === selectedId));
    const nextIndex = (currentIndex + direction + sorted.length) % sorted.length;
    void playChordById(sorted[nextIndex].id);
  }

  async function copyJson() {
    setJsonVisible(true);
    setJsonError(undefined);
    try {
      await navigator.clipboard?.writeText(exportJson);
      setJsonMessage("Copied JSON to clipboard.");
    } catch {
      setJsonMessage("JSON is ready in the export box.");
    }
  }

  function importSequence() {
    const parsed = parseSequenceJson(importJson);
    if (!parsed.ok || !parsed.value) {
      setJsonError(parsed.error ?? "Invalid sequence JSON.");
      setJsonMessage(undefined);
      return;
    }
    stopPlayback();
    setSequence(parsed.value);
    setAppliedControls(parsed.value.globalControls);
    setDirtyChordIds(new Set());
    setSelectedId(parsed.value.chords[0]?.id);
    setJsonError(undefined);
    setJsonMessage("Imported sequence.");
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>Changes</h1>
          <p>{audioStatus}</p>
        </div>
        <div className="header-meta">
          <span>{sequence.chords.length} chords</span>
          <span>{sequence.tempo} bpm</span>
        </div>
      </header>

      <TransportControls
        controls={sequence.globalControls}
        hasPendingGeneration={hasPendingGeneration}
        pendingControlKeys={pendingControlKeys}
        onGenerate={generate}
        onPreviousChord={() => stepChord(-1)}
        onReplayChord={() => playChordById(selectedId ?? sequence.chords[0]?.id)}
        onNextChord={() => stepChord(1)}
        onCopy={copyJson}
        onPasteToggle={() => {
          setJsonVisible((visible) => !visible);
          setJsonError(undefined);
        }}
        onClearLocks={() => commit(clearLocks)}
        onControlsChange={(partial) => commit((current) => updateControls(current, partial))}
      />

      <JsonPanel
        visible={jsonVisible}
        exportJson={exportJson}
        importJson={importJson}
        message={jsonMessage}
        error={jsonError}
        onImportJsonChange={setImportJson}
        onImport={importSequence}
      />

      <section className="workbench">
        <ChordGrid
          sequence={sequence}
          pendingChordIds={dirtyChordIds}
          hasPendingGeneration={hasPendingGeneration}
          selectedId={selectedId}
          activeId={activeId}
          onSelect={setSelectedId}
          onMoveX={(id, x) => commit((current) => moveChordX(current, id, x))}
          onMoveRegister={(id, semitones) => {
            setDirtyChordIds((current) => new Set(current).add(id));
            commit((current) => moveChordRegister(current, id, semitones));
          }}
          onSetRange={(id, bass, top) => {
            setDirtyChordIds((current) => new Set(current).add(id));
            commit((current) => setChordRange(current, id, bass, top));
          }}
          onToggleLock={(id) =>
            commit((current) => setChordLock(current, id, !current.chords.find((chord) => chord.id === id)?.locked))
          }
        />

        <ChordDetailPanel
          chord={selectedChord}
          isPending={Boolean(selectedId && dirtyChordIds.has(selectedId))}
          onToggleLock={(id) =>
            commit((current) => setChordLock(current, id, !current.chords.find((chord) => chord.id === id)?.locked))
          }
          onRegenerate={(id) => {
            commit((current) => regenerateChord(current, id));
            setDirtyChordIds((current) => {
              const next = new Set(current);
              next.delete(id);
              return next;
            });
          }}
          onRespell={(id) => commit((current) => respellChord(current, id))}
          onTransposeIdentity={(id, semitones) => commit((current) => transposeIdentity(current, id, semitones))}
          onTransposeRegister={(id, semitones) => {
            setDirtyChordIds((current) => new Set(current).add(id));
            commit((current) => moveChordRegister(current, id, semitones));
          }}
        />
      </section>
    </main>
  );
}

import { Lock, RefreshCcw, Repeat, RotateCcw, RotateCw, Unlock } from "lucide-react";
import { chordSymbol, midiToChordNoteName } from "../engine/music";
import type { ChordGesture } from "../engine/types";
import { IconButton } from "./IconButton";

interface ChordDetailPanelProps {
  chord?: ChordGesture;
  isPending?: boolean;
  onToggleLock: (id: string) => void;
  onRegenerate: (id: string) => void;
  onRespell: (id: string) => void;
  onTransposeIdentity: (id: string, semitones: number) => void;
  onTransposeRegister: (id: string, semitones: number) => void;
}

export function ChordDetailPanel({
  chord,
  isPending = false,
  onToggleLock,
  onRegenerate,
  onRespell,
  onTransposeIdentity,
  onTransposeRegister
}: ChordDetailPanelProps) {
  if (!chord) {
    return (
      <aside className="detail-panel" aria-label="Chord detail panel">
        <div className="empty-detail">
          <span>No chord selected</span>
        </div>
      </aside>
    );
  }

  return (
    <aside className="detail-panel" aria-label="Chord detail panel" data-testid="detail-panel">
      <div className="detail-panel__heading">
        <div>
          <p className="eyebrow">{isPending ? "Shape changed" : "Selected"}</p>
          <h2>{chordSymbol(chord.chord)}</h2>
        </div>
        <IconButton
          icon={chord.locked ? <Lock size={17} /> : <Unlock size={17} />}
          label={chord.locked ? "Unlock chord" : "Lock chord"}
          onClick={() => onToggleLock(chord.id)}
          compact
        />
      </div>
      {isPending ? <p className="detail-panel__pending">Regenerate this chord to fit the edited shape.</p> : null}

      <dl className="detail-list">
        <div>
          <dt>Notes</dt>
          <dd>{chord.voicing.notes.map((note) => midiToChordNoteName(note, chord.chord)).join(" ")}</dd>
        </div>
        <div>
          <dt>Function</dt>
          <dd>{chord.chord.functionTag}</dd>
        </div>
        <div>
          <dt>Hand Model</dt>
          <dd>{chord.voicing.handModel}</dd>
        </div>
      </dl>

      <div className="detail-panel__actions">
        <IconButton
          icon={<RefreshCcw size={17} />}
          label="Regenerate selected"
          onClick={() => onRegenerate(chord.id)}
          disabled={chord.locked}
        >
          Regenerate
        </IconButton>
        <IconButton icon={<Repeat size={17} />} label="Respell" onClick={() => onRespell(chord.id)}>
          Respell
        </IconButton>
      </div>

      <div className="segmented-actions" aria-label="Transpose controls">
        <button onClick={() => onTransposeIdentity(chord.id, -1)} aria-label="Transpose chord down a semitone">
          -1
        </button>
        <button onClick={() => onTransposeIdentity(chord.id, 1)} aria-label="Transpose chord up a semitone">
          +1
        </button>
        <button onClick={() => onTransposeRegister(chord.id, -12)} aria-label="Move register down an octave">
          <RotateCcw size={16} />
        </button>
        <button onClick={() => onTransposeRegister(chord.id, 12)} aria-label="Move register up an octave">
          <RotateCw size={16} />
        </button>
      </div>
    </aside>
  );
}

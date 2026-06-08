import { Clipboard, Eye, EyeOff, FileInput, MoveLeft, MoveRight, RotateCcw, Shuffle, UnlockKeyhole } from "lucide-react";
import type { GlobalControls } from "../engine/types";
import { IconButton } from "./IconButton";
import { SliderControl } from "./SliderControl";

interface TransportControlsProps {
  controls: GlobalControls;
  hasPendingGeneration: boolean;
  pendingControlKeys: Set<keyof GlobalControls>;
  onGenerate: () => void;
  onPreviousChord: () => void;
  onReplayChord: () => void;
  onNextChord: () => void;
  onCopy: () => void;
  onPasteToggle: () => void;
  onClearLocks: () => void;
  onControlsChange: (controls: Partial<GlobalControls>) => void;
}

export function TransportControls({
  controls,
  hasPendingGeneration,
  pendingControlKeys,
  onGenerate,
  onPreviousChord,
  onReplayChord,
  onNextChord,
  onCopy,
  onPasteToggle,
  onClearLocks,
  onControlsChange
}: TransportControlsProps) {
  return (
    <section className="transport" aria-label="Transport and generation controls">
      <div className="transport__buttons">
        <IconButton
          icon={<Shuffle size={18} />}
          label={hasPendingGeneration ? "Generate with pending settings" : "Generate"}
          onClick={onGenerate}
          className={`icon-button--primary ${hasPendingGeneration ? "icon-button--pending" : ""}`}
          data-testid="generate-button"
        >
          {hasPendingGeneration ? "Generate *" : "Generate"}
        </IconButton>
        <div className="step-transport" aria-label="Chord step transport">
          <IconButton icon={<MoveLeft size={18} />} label="Previous chord" onClick={onPreviousChord} compact data-testid="previous-chord-button" />
          <IconButton icon={<RotateCcw size={18} />} label="Replay current chord" onClick={onReplayChord} compact data-testid="replay-chord-button" />
          <IconButton icon={<MoveRight size={18} />} label="Next chord" onClick={onNextChord} compact data-testid="next-chord-button" />
        </div>
        <IconButton icon={<Clipboard size={18} />} label="Copy sequence JSON" onClick={onCopy} data-testid="copy-json-button">
          Copy
        </IconButton>
        <IconButton icon={<FileInput size={18} />} label="Import sequence JSON" onClick={onPasteToggle} data-testid="paste-json-button">
          Import
        </IconButton>
        <IconButton icon={<UnlockKeyhole size={18} />} label="Clear locks" onClick={onClearLocks}>
          Clear locks
        </IconButton>
        <IconButton
          icon={controls.showLabels ? <Eye size={18} /> : <EyeOff size={18} />}
          label={controls.showLabels ? "Hide chord labels" : "Show chord labels"}
          onClick={() => onControlsChange({ showLabels: !controls.showLabels })}
          compact
        />
      </div>
      {hasPendingGeneration ? (
        <div className="pending-banner" role="status">
          Generation settings or chord shapes changed. Press Generate or Regenerate to resample chords.
        </div>
      ) : null}
      <div className="slider-grid">
        <SliderControl
          label="Tonality"
          value={controls.tonality}
          pending={pendingControlKeys.has("tonality")}
          description="How strongly regeneration stays attached to the hidden reference center, from tonal gravity to chromatic reinterpretation."
          onChange={(tonality) => onControlsChange({ tonality })}
        />
        <SliderControl
          label="Motion"
          value={controls.motion}
          pending={pendingControlKeys.has("motion")}
          description="How much actual-note voice leading may loosen after chords are selected, from overlapping neighbors to larger leaps."
          onChange={(motion) => onControlsChange({ motion })}
        />
        <SliderControl
          label="Color"
          value={controls.color}
          pending={pendingControlKeys.has("color")}
          description="Which tension classes regeneration favors, from stable and added-color chords to altered, symmetrical, and ambiguous sonorities."
          onChange={(color) => onControlsChange({ color })}
        />
        <SliderControl
          label="Spread"
          value={controls.spread}
          pending={pendingControlKeys.has("spread")}
          description="Which voicing families regeneration favors, from compact shapes to open, quartal, upper-structure, and bass-plus-cluster voicings."
          onChange={(spread) => onControlsChange({ spread })}
        />
        <SliderControl
          label="Glissando"
          value={controls.glissando}
          description="How far chord attacks spread from bass to top. This applies immediately."
          onChange={(glissando) => onControlsChange({ glissando })}
        />
      </div>
    </section>
  );
}

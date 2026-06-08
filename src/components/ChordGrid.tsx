import { Lock, Unlock } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import { chordSymbol, midiToChordNoteName, midiToNoteName, quantizeMidiFromY } from "../engine/music";
import type { ChordGesture, SequenceState } from "../engine/types";
import { useElementSize } from "./useElementSize";

const PADDING = {
  left: 58,
  right: 28,
  top: 22,
  bottom: 38
};

const GRID_PALETTE = {
  paper: "#f4f0e6",
  field: "#fffdf7",
  octave: "rgba(36, 32, 27, 0.22)",
  semitone: "rgba(36, 32, 27, 0.06)",
  pitchText: "rgba(36, 32, 27, 0.62)",
  strongBeat: "rgba(36, 87, 138, 0.32)",
  weakBeat: "rgba(36, 87, 138, 0.14)",
  beatText: "rgba(36, 32, 27, 0.56)",
  timing: "rgba(180, 59, 42, 0.34)",
  activeStart: "rgba(63, 111, 89, 0)",
  activeCenter: "rgba(63, 111, 89, 0.32)"
};

type DragMode = "body" | "bass" | "top";

interface DragState {
  id: string;
  mode: DragMode;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startX: number;
  startBass: number;
  startTop: number;
}

interface ChordGridProps {
  sequence: SequenceState;
  pendingChordIds: Set<string>;
  hasPendingGeneration: boolean;
  selectedId?: string;
  activeId?: string;
  onSelect: (id: string) => void;
  onMoveX: (id: string, x: number) => void;
  onMoveRegister: (id: string, semitones: number) => void;
  onSetRange: (id: string, bassMidi: number, topMidi: number) => void;
  onToggleLock: (id: string) => void;
}

export function ChordGrid({
  sequence,
  pendingChordIds,
  hasPendingGeneration,
  selectedId,
  activeId,
  onSelect,
  onMoveX,
  onMoveRegister,
  onSetRange,
  onToggleLock
}: ChordGridProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(rootRef);
  const [hoveredId, setHoveredId] = useState<string | undefined>();
  const dragRef = useRef<DragState | undefined>();

  const metrics = useMemo(() => createMetrics(size.width, size.height, sequence), [size.width, size.height, sequence]);

  useEffect(() => {
    function move(event: globalThis.PointerEvent) {
      if (!dragRef.current) {
        return;
      }
      event.preventDefault();
      applyDrag(event.clientX, event.clientY);
    }

    function end() {
      dragRef.current = undefined;
    }

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("mousemove", moveMouse);
    window.addEventListener("mouseup", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("mousemove", moveMouse);
      window.removeEventListener("mouseup", end);
    };

    function moveMouse(event: globalThis.MouseEvent) {
      if (!dragRef.current) {
        return;
      }
      event.preventDefault();
      applyDrag(event.clientX, event.clientY);
    }
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) {
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * ratio);
    canvas.height = Math.floor(size.height * ratio);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawGrid(ctx, size.width, size.height, sequence, metrics, activeId);
  }, [activeId, metrics, sequence, size.height, size.width]);

  function pointerToLocal(clientX: number, clientY: number) {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) {
      return { x: 0, y: 0 };
    }
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  function beginDrag(event: ReactPointerEvent<SVGElement>, chord: ChordGesture, mode: DragMode) {
    event.preventDefault();
    event.stopPropagation();
    onSelect(chord.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: chord.id,
      mode,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: chord.x,
      startBass: chord.bassMidi,
      startTop: chord.topMidi
    };
  }

  function beginMouseDrag(event: ReactMouseEvent<SVGElement>, chord: ChordGesture, mode: DragMode) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onSelect(chord.id);
    dragRef.current = {
      id: chord.id,
      mode,
      pointerId: -1,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: chord.x,
      startBass: chord.bassMidi,
      startTop: chord.topMidi
    };
  }

  function applyDrag(clientX: number, clientY: number) {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const local = pointerToLocal(clientX, clientY);
    if (drag.mode === "body") {
      const nextX = metrics.pxToX(local.x);
      const semitones = Math.round((drag.startClientY - clientY) / metrics.pixelsPerSemitone);
      onMoveX(drag.id, nextX);
      if (semitones !== 0) {
        onMoveRegister(drag.id, semitones);
        drag.startClientY = clientY;
      }
      return;
    }
    if (drag.mode === "bass") {
      const bassMidi = quantizeMidiFromY(local.y, size.height, sequence.pitchRange, PADDING.top, PADDING.bottom);
      onSetRange(drag.id, bassMidi, drag.startTop);
      return;
    }
    if (drag.mode === "top") {
      const topMidi = quantizeMidiFromY(local.y, size.height, sequence.pitchRange, PADDING.top, PADDING.bottom);
      onSetRange(drag.id, drag.startBass, topMidi);
      return;
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    applyDrag(event.clientX, event.clientY);
  }

  function endDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (dragRef.current) {
      try {
        event.currentTarget.releasePointerCapture(dragRef.current.pointerId);
      } catch {
        // The pointer may already be released by the browser.
      }
    }
    dragRef.current = undefined;
  }

  return (
    <div className={`grid-root ${hasPendingGeneration ? "is-pending" : ""}`} ref={rootRef} data-testid="grid-root">
      <canvas ref={canvasRef} className="grid-canvas" aria-hidden="true" />
      <svg
        className="grid-svg"
        role="application"
        aria-label="Time and pitch chord grid"
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {sequence.chords.map((chord, index) => {
          const x = metrics.xToPx(chord.x);
          const bassY = metrics.midiToY(chord.bassMidi);
          const topY = metrics.midiToY(chord.topMidi);
          const glissandoX = x + Math.max(4, sequence.globalControls.glissando * 120);
          const lowY = Math.max(bassY, topY);
          const highY = Math.min(bassY, topY);
          const selected = chord.id === selectedId;
          const active = chord.id === activeId;
          const hovered = chord.id === hoveredId;
          const pending = pendingChordIds.has(chord.id);
          const colorClass = active ? "is-active" : selected ? "is-selected" : hovered ? "is-hovered" : "";
          return (
            <g
              key={chord.id}
              className={`chord-glyph ${colorClass} ${pending ? "is-pending" : ""}`}
              onMouseEnter={() => setHoveredId(chord.id)}
              onMouseLeave={() => setHoveredId(undefined)}
            >
              <path
                d={`M ${x} ${lowY} L ${glissandoX} ${highY}`}
                className="chord-glyph__hit"
                onPointerDown={(event) => beginDrag(event, chord, "body")}
                onMouseDown={(event) => beginMouseDrag(event, chord, "body")}
              >
                <title>Drag the chord shape through time and register</title>
              </path>
              <rect
                x={x - 16}
                y={Math.min(topY, bassY)}
                width="32"
                height={Math.max(36, Math.abs(bassY - topY))}
                className="chord-glyph__body-target"
                data-testid={`chord-body-${chord.id}`}
                onPointerDown={(event) => beginDrag(event, chord, "body")}
                onMouseDown={(event) => beginMouseDrag(event, chord, "body")}
              >
                <title>Drag the chord shape through time and register</title>
              </rect>
              <path d={`M ${x} ${bassY} L ${x} ${topY}`} className="chord-glyph__range-line" />
              <path d={`M ${x} ${lowY} L ${glissandoX} ${highY}`} className="chord-glyph__line" />
              <circle
                cx={x}
                cy={bassY}
                r="8"
                className="chord-glyph__handle"
                data-testid={`bass-handle-${chord.id}`}
                onPointerDown={(event) => beginDrag(event, chord, "bass")}
                onMouseDown={(event) => beginMouseDrag(event, chord, "bass")}
              >
                <title>Move the bass target anywhere on the pitch grid</title>
              </circle>
              <circle
                cx={x}
                cy={topY}
                r="8"
                className="chord-glyph__handle chord-glyph__handle--top"
                data-testid={`top-handle-${chord.id}`}
                onPointerDown={(event) => beginDrag(event, chord, "top")}
                onMouseDown={(event) => beginMouseDrag(event, chord, "top")}
              >
                <title>Move the top-note target anywhere on the pitch grid</title>
              </circle>
              <rect
                x={glissandoX - 7}
                y={topY - 7}
                width="14"
                height="14"
                rx="2"
                className="chord-glyph__glissando-diamond"
                data-testid={`glissando-diamond-${chord.id}`}
              >
                <title>Global glissando span</title>
              </rect>
              <foreignObject x={x - 16} y={Math.min(size.height - 32, bassY + 13)} width="32" height="28">
                <button
                  className="svg-lock-button"
                  data-testid={`lock-${chord.id}`}
                  aria-label={chord.locked ? `Unlock ${chordSymbol(chord.chord)}` : `Lock ${chordSymbol(chord.chord)}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleLock(chord.id);
                  }}
                >
                  {chord.locked ? <Lock size={15} /> : <Unlock size={15} />}
                </button>
              </foreignObject>
              {sequence.globalControls.showLabels ? (
                <g className="chord-label" transform={`translate(${Math.min(size.width - 128, glissandoX + 10)} ${topY - 8})`}>
                  <rect width="116" height="42" rx="6" />
                  <text x="8" y="17">
                    {index + 1}. {chordSymbol(chord.chord)}
                  </text>
                  <text x="8" y="33">
                    {midiToChordNoteName(chord.bassMidi, chord.chord)}-{midiToChordNoteName(chord.topMidi, chord.chord)}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function createMetrics(width: number, height: number, sequence: SequenceState) {
  const innerWidth = Math.max(1, width - PADDING.left - PADDING.right);
  const innerHeight = Math.max(1, height - PADDING.top - PADDING.bottom);
  const pitchSpan = Math.max(1, sequence.pitchRange.max - sequence.pitchRange.min);
  return {
    xToPx: (x: number) => PADDING.left + x * innerWidth,
    pxToX: (x: number) => (x - PADDING.left) / innerWidth,
    midiToY: (midi: number) => PADDING.top + ((sequence.pitchRange.max - midi) / pitchSpan) * innerHeight,
    pixelsPerSemitone: innerHeight / pitchSpan
  };
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sequence: SequenceState,
  metrics: ReturnType<typeof createMetrics>,
  activeId?: string
) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = GRID_PALETTE.paper;
  ctx.fillRect(0, 0, width, height);

  const innerLeft = PADDING.left;
  const innerRight = width - PADDING.right;
  const innerTop = PADDING.top;
  const innerBottom = height - PADDING.bottom;

  ctx.fillStyle = GRID_PALETTE.field;
  ctx.fillRect(innerLeft, innerTop, innerRight - innerLeft, innerBottom - innerTop);
  ctx.font = '11px "Avenir Next", "Helvetica Neue", Arial, sans-serif';

  for (let midi = sequence.pitchRange.min; midi <= sequence.pitchRange.max; midi += 1) {
    const y = metrics.midiToY(midi);
    const octave = midi % 12 === 0;
    ctx.strokeStyle = octave ? GRID_PALETTE.octave : GRID_PALETTE.semitone;
    ctx.lineWidth = octave ? 1.2 : 0.7;
    ctx.beginPath();
    ctx.moveTo(innerLeft, y);
    ctx.lineTo(innerRight, y);
    ctx.stroke();
    if (octave) {
      ctx.fillStyle = GRID_PALETTE.pitchText;
      ctx.fillText(midiToNoteName(midi), 14, y + 4);
    }
  }

  for (let beat = 0; beat <= 8; beat += 1) {
    const x = innerLeft + ((innerRight - innerLeft) * beat) / 8;
    ctx.strokeStyle = beat % 2 === 0 ? GRID_PALETTE.strongBeat : GRID_PALETTE.weakBeat;
    ctx.lineWidth = beat % 2 === 0 ? 1.2 : 0.8;
    ctx.beginPath();
    ctx.moveTo(x, innerTop);
    ctx.lineTo(x, innerBottom);
    ctx.stroke();
    ctx.fillStyle = GRID_PALETTE.beatText;
    ctx.fillText(String(beat + 1), x + 4, height - 14);
  }

  drawTimingOverlay(ctx, sequence, metrics, innerTop, innerBottom);

  const active = activeId ? sequence.chords.find((chord) => chord.id === activeId) : undefined;
  if (active) {
    const x = metrics.xToPx(active.x);
    const gradient = ctx.createLinearGradient(x - 18, 0, x + 18, 0);
    gradient.addColorStop(0, GRID_PALETTE.activeStart);
    gradient.addColorStop(0.5, GRID_PALETTE.activeCenter);
    gradient.addColorStop(1, GRID_PALETTE.activeStart);
    ctx.fillStyle = gradient;
    ctx.fillRect(x - 18, innerTop, 36, innerBottom - innerTop);
  }
}

function drawTimingOverlay(
  ctx: CanvasRenderingContext2D,
  sequence: SequenceState,
  metrics: ReturnType<typeof createMetrics>,
  innerTop: number,
  innerBottom: number
) {
  sequence.chords.forEach((chord) => {
    const x = metrics.xToPx(chord.x);
    ctx.fillStyle = GRID_PALETTE.timing;
    ctx.fillRect(x - 1, innerTop, 2, innerBottom - innerTop);
  });
}

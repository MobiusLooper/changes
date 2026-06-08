interface SliderControlProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  description?: string;
  pending?: boolean;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

export function SliderControl({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  description,
  pending = false,
  format = (current) => `${Math.round(current * 100)}`,
  onChange
}: SliderControlProps) {
  return (
    <label className={`slider-control ${pending ? "is-pending" : ""}`} title={description}>
      <span className="slider-control__row">
        <span>
          {label}
          {description ? <span className="slider-control__info" aria-hidden="true">?</span> : null}
        </span>
        <span className="slider-control__value">{format(value)}</span>
      </span>
      <input
        aria-label={label}
        title={description}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </label>
  );
}

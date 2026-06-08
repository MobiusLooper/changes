interface JsonPanelProps {
  visible: boolean;
  exportJson: string;
  importJson: string;
  message?: string;
  error?: string;
  onImportJsonChange: (value: string) => void;
  onImport: () => void;
}

export function JsonPanel({
  visible,
  exportJson,
  importJson,
  message,
  error,
  onImportJsonChange,
  onImport
}: JsonPanelProps) {
  return (
    <section className={`json-panel ${visible ? "is-visible" : ""}`} aria-label="JSON import and export">
      <div className="json-panel__column">
        <label htmlFor="export-json">Export</label>
        <textarea id="export-json" data-testid="export-json" readOnly value={exportJson} />
      </div>
      <div className="json-panel__column">
        <label htmlFor="import-json">Import</label>
        <textarea
          id="import-json"
          data-testid="import-json"
          value={importJson}
          onChange={(event) => onImportJsonChange(event.currentTarget.value)}
          placeholder="Paste a SequenceState JSON object"
        />
        <button className="plain-command" onClick={onImport} data-testid="import-json-button">
          Import JSON
        </button>
      </div>
      <div className="json-panel__status" role="status" aria-live="polite">
        {error ? <span className="status-error">{error}</span> : message ? <span>{message}</span> : null}
      </div>
    </section>
  );
}

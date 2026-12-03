'use client';

import { useState, type DragEvent } from 'react';

interface FileDropProps {
  /** Id of the file input, for an outside `<label htmlFor>`. */
  id: string;
  accept?: string;
  /** The picked file's name; the box itself holds no file. */
  fileName?: string | null;
  invalid?: boolean;
  /** A dropped or browsed file, or null when Remove is pressed. */
  onFile: (file: File | null) => void;
}

/**
 * One-file upload box: drop a file on it, or click it to browse. `accept`
 * only filters the browse dialog, so callers still check what they get.
 */
export function FileDrop({ id, accept, fileName, invalid, onFile }: FileDropProps) {
  const [over, setOver] = useState(false);

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setOver(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped) onFile(dropped);
  };

  return (
    <div>
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          // Moving over the box's own children fires dragleave too.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-6 text-center text-[13px] transition-colors focus-within:border-primary ${
          over
            ? 'border-primary bg-blue-50'
            : invalid
              ? 'border-red-300 bg-surface hover:bg-slate-50'
              : 'border-line bg-surface hover:border-slate-400 hover:bg-slate-50'
        }`}
      >
        <input
          id={id}
          type="file"
          accept={accept}
          aria-invalid={invalid ? true : undefined}
          className="sr-only"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) onFile(picked);
            // Cleared so picking the same file again still fires onChange.
            event.target.value = '';
          }}
        />
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-muted">
          <path
            d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="text-ink">
          Drag and drop a file here, or{' '}
          <span className="font-semibold text-primary underline-offset-2 hover:underline">browse</span>
        </span>
      </label>
      {fileName && (
        <p className="mt-2 flex items-center gap-2 text-[13px]">
          <span className="truncate font-medium text-ink">{fileName}</span>
          <button
            type="button"
            className="shrink-0 font-medium text-danger hover:underline"
            onClick={() => onFile(null)}
          >
            Remove
          </button>
        </p>
      )}
    </div>
  );
}

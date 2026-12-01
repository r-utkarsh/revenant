/**
 * @file        src/ui/DropZone/index.tsx
 * @purpose     Crypt shell DropZone: drag-and-drop and file-picker landing region with the
 *              product copy, styled only with the design-system CSS variables.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - DropZone(props?: DropZoneProps): ReactElement
 * @invariants  Renders the product copy plus a file input; reports picked files via onFiles.
 * @security    File bytes are never handled here (core reads them); input is type=file only.
 * @tests       src/ui/DropZone/index.test.tsx
 * @spec        blueprint §12 (B1 design system and shell), .kiro/steering/design-system.md
 */

import React, { useRef, useState } from 'react';
import { sanitiseFilename } from '../../core/sanitise.ts';

export interface DropZoneProps {
  onFiles?: (files: File[]) => void;
}

export function DropZone({ onFiles }: DropZoneProps = {}): React.ReactElement {
  const [dragging, setDragging] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = (): void => {
    inputRef.current?.click();
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      onFiles?.(files);
    }
    setPicked(files.length > 0 ? sanitiseFilename(files[0]!.name) : null);
    // Reset so choosing the same file again (for example after an error) fires onChange.
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      onFiles?.(files);
    }
  };

  return (
    <section
      aria-label="Drop a dead file"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        // Moving over a child fires dragleave; only clear when the pointer leaves the zone.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
      className="flex min-h-[40vh] w-full flex-col items-center justify-center gap-6 rounded-none border border-grave bg-surface px-6 py-16 text-center"
    >
      <p className="font-mono text-2xl text-bone">Drop the deceased here.</p>
      <p className="font-mono text-sm text-grave">or</p>
      <button
        type="button"
        onClick={openPicker}
        className="rounded-none border border-phosphor px-6 py-3 font-mono text-sm text-phosphor focus-visible:outline focus-visible:outline-2 focus-visible:outline-phosphor"
      >
        Choose a dead file
      </button>
      <input
        ref={inputRef}
        type="file"
        aria-label="Choose a dead file"
        className="sr-only"
        onChange={handleChange}
      />
      {picked !== null ? (
        <p role="status" className="font-mono text-sm text-grave">
          Selected: {picked}
        </p>
      ) : null}
      {dragging ? (
        <p role="status" className="font-mono text-sm text-phosphor">
          Receiving…
        </p>
      ) : null}
    </section>
  );
}

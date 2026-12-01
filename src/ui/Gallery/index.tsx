/**
 * @file        src/ui/Gallery/index.tsx
 * @purpose     Crypt shell Gallery: exhumed samples grid (metadata-only cards) with empty state.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - Gallery(props?: GalleryProps): ReactElement
 * @invariants  Renders display metadata only (id, name, formatId); never bytes or user ids.
 * @security    No file bytes, no scripts; names are display-only.
 * @tests       src/ui/Gallery/index.test.tsx
 * @spec        blueprint §12 (B2 reanimation, gallery, onboarding), .kiro/steering/design-system.md
 */

import React from 'react';

export interface GalleryItem {
  id: string;
  name: string;
  formatId: string;
}

export interface GalleryProps {
  items?: GalleryItem[];
}

export function Gallery({ items = [] }: GalleryProps = {}): React.ReactElement {
  return (
    <section
      aria-label="Gallery"
      className="flex w-full max-w-3xl flex-col gap-4 rounded-none border border-grave bg-surface p-6"
    >
      <h2 className="font-display text-2xl text-bone">Gallery</h2>
      {items.length === 0 ? (
        <p className="font-mono text-sm text-grave">No dead files exhumed yet.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-1 rounded-none border border-grave p-4"
            >
              <p className="font-mono text-bone">{item.name}</p>
              <p className="font-mono text-sm text-grave">{item.formatId}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

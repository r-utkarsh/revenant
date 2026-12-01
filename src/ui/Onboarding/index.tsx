/**
 * @file        src/ui/Onboarding/index.tsx
 * @purpose     Crypt welcome: the promise, the three phases (identify, resurrect, preserve), the five
 *              supported families and the Begin action.
 * @layer       ui (design tokens from CSS vars; no core imports)
 * @keyFunctions
 *   - Onboarding(props?: OnboardingProps): ReactElement
 * @invariants  Copy names only formats this build reads (no Lotus WK1 yet). Begin fires onDone once.
 * @security    No file bytes, no personal data; copy is static product text.
 * @tests       src/ui/Onboarding/index.test.tsx
 * @spec        blueprint §12 (B2 onboarding), DESIGN.md (01 Onboarding)
 */

import React, { useRef } from 'react';

export interface OnboardingProps {
  onDone?: () => void;
}

const PHASES = [
  { tag: '01 · Carbon-date', colour: 'text-phosphor', title: 'Identify', body: 'Signatures and structure, not guesses. Every verdict comes with its evidence.' },
  { tag: '02 · Reanimate', colour: 'text-spectral', title: 'Resurrect', body: 'Decoded in a worker, shown in a viewer built for that format. No installs.' },
  { tag: '03 · Embalm', colour: 'text-ember', title: 'Preserve', body: 'Export to modern formats plus a preservation report listing every loss.' },
];

const FAMILIES = ['Flash .swf', 'dBASE · SYLK', 'Tracker .mod', 'ANSI / BBS art', 'PCX · TGA'];

export function Onboarding({ onDone }: OnboardingProps = {}): React.ReactElement {
  const done = useRef(false);
  const begin = (): void => {
    if (done.current) return;
    done.current = true;
    onDone?.();
  };

  // Sizes scale with the viewport height so the whole welcome fits one desktop screen without
  // scrolling (checked by scripts/e2e-browser.mjs at 1280x720 to 2560x1440). Phones still scroll.
  return (
    <main
      aria-label="Onboarding"
      className="flex flex-1 flex-col items-center justify-center gap-10 px-[18px] py-14 text-center md:gap-[clamp(12px,3vh,40px)] md:px-10 md:py-[clamp(12px,2.5vh,56px)]"
    >
      <div className="flex max-w-[880px] flex-col items-center gap-5 md:gap-[clamp(8px,1.6vh,20px)]">
        <p className="lbl">Resurrection engine</p>
        <h1 className="disp text-[44px] leading-[1.02] tracking-[0.01em] md:text-[length:clamp(40px,7vh,76px)]">
          Drop a dead file.
          <br />
          Watch it walk again.
        </h1>
        <p className="max-w-[760px] text-[17px] text-ash md:text-[length:clamp(14px,2.1vh,17px)]">
          Revenant identifies files from dead software, brings them back to life in your browser, and embalms them as
          modern formats with an honest report of what could not be recovered.
        </p>
      </div>

      <ol className="grid w-full max-w-[960px] grid-cols-1 gap-5 text-left md:grid-cols-3">
        {PHASES.map((phase) => (
          <li key={phase.title} className="panel flex flex-col gap-2 p-[22px] md:gap-[clamp(4px,0.9vh,8px)] md:p-[clamp(12px,2.2vh,22px)]">
            <span className={`lbl ${phase.colour}`}>{phase.tag}</span>
            <h2 className="disp text-[26px] md:text-[length:clamp(20px,3vh,26px)]">{phase.title}</h2>
            <p className="text-ash">{phase.body}</p>
          </li>
        ))}
      </ol>

      <div className="flex flex-col items-center gap-3.5 md:gap-[clamp(6px,1.2vh,14px)]">
        <p className="lbl">Five kinds of the dead</p>
        <ul className="flex max-w-[820px] flex-wrap justify-center gap-2">
          {FAMILIES.map((family) => (
            <li key={family} className="chip">
              {family}
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col items-center gap-3 md:gap-[clamp(6px,1.2vh,12px)]">
        <button type="button" className="btn" onClick={begin}>
          Begin
        </button>
        <p className="text-xs text-muted">No uploads. No accounts. No analytics.</p>
      </div>
    </main>
  );
}

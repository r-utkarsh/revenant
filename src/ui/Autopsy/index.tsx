/**
 * @file        src/ui/Autopsy/index.tsx
 * @purpose     Crypt Autopsy: the toe tag of facts beside the verdict, in three modes:
 *              confident (one candidate pre-selected), pick (the user chooses), and unidentified
 *              (nothing scored 50% or higher, including empty files).
 * @layer       ui (design tokens from CSS vars; format details arrive as props)
 * @keyFunctions
 *   - Autopsy(props?: AutopsyProps): ReactElement
 *   - autopsyMode(candidates, autoSelected, picking): AutopsyMode
 * @invariants  Nothing is pre-selected unless identification auto-selected it (blueprint section 7).
 *              The confidence shown is always the selected candidate's own score, never a stand-in 0%.
 * @security    Filename and evidence are sanitised upstream and rendered as text only.
 * @tests       src/ui/Autopsy/index.test.tsx
 * @spec        blueprint §7, §12, DESIGN.md (04 Autopsy confident, 05 Autopsy pick / unidentified)
 */

import React, { useId, useState } from 'react';
import { Mark } from '../icons.tsx';
import { ToeTag } from '../ToeTag/index.tsx';
import { formatBytes, formatTag, shortSha } from '../format.ts';

export interface AutopsyCandidate {
  handlerId: string;
  formatId: string;
  confidence: number;
  evidence: string[];
  formatName?: string;
  era?: [number, number];
  endOfLife?: string;
}

export interface FormatOption {
  handlerId: string;
  formatId: string;
  name: string;
  era?: [number, number];
  endOfLife?: string;
}

export interface AutopsyProps {
  filename?: string;
  sizeBytes?: number;
  sha256?: string;
  exhibit?: number;
  candidates?: AutopsyCandidate[];
  /** True when identification pre-selected the top candidate (>= 85%, runner-up <= 50%). */
  autoSelected?: boolean;
  /** The chosen format, if any. */
  selected?: { handlerId: string; formatId: string; confidence: number } | null;
  onSelect?: (candidate: AutopsyCandidate) => void;
  /** Every registered format, for "Or choose another format". */
  formats?: FormatOption[];
  onResurrect?: () => void;
  onExhumeAnother?: () => void;
}

export type AutopsyMode = 'confident' | 'pick' | 'unidentified';

export function autopsyMode(candidateCount: number, autoSelected: boolean, picking: boolean): AutopsyMode {
  if (candidateCount === 0) return 'unidentified';
  return autoSelected && !picking ? 'confident' : 'pick';
}

const pctOf = (confidence: number): number => Math.max(0, Math.min(100, Math.round(confidence * 100)));

function displayName(c: { formatName?: string; formatId: string }): string {
  return c.formatName ? `${c.formatName} (${c.formatId.toUpperCase()})` : c.formatId.toUpperCase();
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

/** The axis pads the format's own life (15% before birth, 10% after death); the bar is its life. */
function Lifespan({ era, endOfLife }: { era: [number, number]; endOfLife?: string }): React.ReactElement {
  const life = Math.max(1, era[1] - era[0]);
  const axisStart = era[0] - life * 0.15;
  const span = life * 1.25;
  const left = ((era[0] - axisStart) / span) * 100;
  const right = ((axisStart + span - era[1]) / span) * 100;
  return (
    <div className="panel flex flex-col gap-3.5 p-[22px]">
      <h2 className="disp text-[26px]">Born and died</h2>
      <div className="relative h-11" role="img" aria-label={`In use from ${era[0]} to ${era[1]}`}>
        <div className="absolute inset-x-0 top-5 h-1 bg-grave" />
        <div className="absolute top-[18px] h-2 bg-ember" style={{ left: `${left}%`, right: `${right}%` }} />
        <div className="absolute top-0 text-xs" style={{ left: `${left}%` }}>
          {era[0]}
        </div>
        <div className="absolute top-0 text-right text-xs" style={{ right: `${right}%` }}>
          {era[1]}
        </div>
      </div>
      {endOfLife ? <p className="text-[13px] text-ash">{endOfLife}.</p> : null}
    </div>
  );
}

function Evidence({ evidence }: { evidence: string[] }): React.ReactElement | null {
  if (evidence.length === 0) return null;
  return (
    <div className="panel flex flex-col gap-2.5 p-[22px]">
      <h2 className="disp text-[26px]">Evidence</h2>
      <ul className="flex flex-col gap-1.5 text-[13px]">
        {evidence.map((item, index) => (
          <li key={`${index}:${item}`} className="flex gap-2">
            {/* Extension matches are a hint, never proof (capped at 60%), so they get a dash. */}
            <Mark kind={/extension/i.test(item) ? 'dash' : 'ok'} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Autopsy({
  filename = 'unknown',
  sizeBytes = 0,
  sha256,
  exhibit,
  candidates = [],
  autoSelected = false,
  selected = null,
  onSelect,
  formats = [],
  onResurrect,
  onExhumeAnother,
}: AutopsyProps): React.ReactElement {
  const [picking, setPicking] = useState(false);
  const selectId = useId();
  const mode = autopsyMode(candidates.length, autoSelected, picking);
  const chosenCandidate = selected
    ? (candidates.find((c) => c.handlerId === selected.handlerId && c.formatId === selected.formatId) ?? null)
    : null;
  const chosenFormat = selected ? formats.find((f) => f.formatId === selected.formatId && f.handlerId === selected.handlerId) : undefined;
  const chosenName = chosenCandidate?.formatName ?? chosenFormat?.name;
  const era = chosenCandidate?.era ?? chosenFormat?.era;
  const endOfLife = chosenCandidate?.endOfLife ?? chosenFormat?.endOfLife;

  const rows = [
    { label: 'Size', value: formatBytes(sizeBytes) },
    { label: 'SHA-256', value: shortSha(sha256) || 'not computed' },
    {
      label: 'Detected',
      value: mode === 'unidentified' ? 'Nothing confident' : (chosenName ?? 'Your pick'),
    },
    {
      label: 'Confidence',
      value: selected && chosenCandidate ? `${pctOf(selected.confidence)}%` : selected ? 'Chosen by you' : '–',
    },
    ...(era ? [{ label: 'Era', value: `${era[0]} – ${era[1]}` }] : []),
  ];

  const others = formats.filter((f) => !candidates.some((c) => c.formatId === f.formatId && c.handlerId === f.handlerId));

  return (
    <main
      aria-label="Autopsy"
      className="mx-auto flex w-full max-w-[1280px] flex-1 flex-wrap items-start gap-10 px-[18px] py-8 md:gap-14 md:px-10 md:py-12"
    >
      <div className="w-full max-w-[400px] flex-[1_1_340px] py-3 pb-5 pl-2 pr-5">
        <ToeTag filename={filename} exhibit={exhibit} rows={rows} status={mode === 'unidentified' ? 'UNKNOWN' : 'DECEASED'} />
      </div>

      <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
        {mode === 'confident' && chosenCandidate ? (
          <>
            <div className="flex flex-col gap-2">
              <p className="lbl">Phase 03 · Autopsy</p>
              <h1 className="disp text-[36px] leading-[1.05] md:text-[48px]">Carbon-dating complete.</h1>
              <p className="max-w-[600px] text-ash">One candidate cleared the bar, so it is pre-selected. You can still overrule it.</p>
            </div>
            <div className="panel flex flex-col gap-3.5 p-[22px]">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="disp text-[26px]">Format candidates</h2>
                <span className="lbl">Pre-selected: top ≥ 85%, runner-up ≤ 50%</span>
              </div>
              <div className="flex flex-col gap-2 border border-phosphor bg-phosphor/5 p-3.5">
                <div className="flex flex-wrap justify-between gap-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-phosphor" />
                    {displayName(chosenCandidate)}
                  </span>
                  <span className="font-semibold text-phosphor">{pctOf(chosenCandidate.confidence)}%</span>
                </div>
                <div
                  className="meter h-3"
                  role="meter"
                  aria-label="Confidence"
                  aria-valuenow={pctOf(chosenCandidate.confidence)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <i style={{ width: `${pctOf(chosenCandidate.confidence)}%` }} />
                </div>
              </div>
            </div>
            {era ? <Lifespan era={era} endOfLife={endOfLife} /> : null}
            <Evidence evidence={chosenCandidate.evidence} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn w-full md:w-auto" onClick={() => onResurrect?.()}>
                Resurrect
              </button>
              <button type="button" className="btn btn-ghost w-full md:w-auto" onClick={() => setPicking(true)}>
                Choose another format
              </button>
              <button type="button" className="btn btn-quiet w-full md:w-auto" onClick={() => onExhumeAnother?.()}>
                Exhume another
              </button>
            </div>
          </>
        ) : null}

        {mode === 'pick' ? (
          <>
            <div className="flex flex-col gap-2">
              <p className="lbl">Phase 03 · Autopsy</p>
              <h1 className="disp text-[36px] leading-[1.05] md:text-[48px]">Which dead format is it?</h1>
              <p className="max-w-[640px] text-ash">
                Weak magic numbers never earn a silent guess. Below 85%, or with a close runner-up, you choose.
              </p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Format candidates</legend>
              {candidates.map((candidate) => {
                const isSelected = selected?.formatId === candidate.formatId && selected?.handlerId === candidate.handlerId;
                const pct = pctOf(candidate.confidence);
                return (
                  <label
                    key={`${candidate.handlerId}:${candidate.formatId}`}
                    className={`flex cursor-pointer flex-col gap-2 border p-3.5 focus-within:outline focus-within:outline-2 focus-within:outline-offset-[3px] focus-within:outline-phosphor ${
                      isSelected ? 'border-spectral bg-spectral/10' : 'border-grave bg-bg hover:border-ghost'
                    }`}
                  >
                    <input
                      type="radio"
                      name="autopsy-format"
                      className="sr-only"
                      checked={isSelected}
                      onChange={() => onSelect?.(candidate)}
                    />
                    <span className="flex justify-between gap-3">
                      <span className="flex items-center gap-2 font-semibold">
                        <span
                          aria-hidden="true"
                          className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 ${isSelected ? 'border-spectral' : 'border-ghost'}`}
                        >
                          {isSelected ? <span className="h-1.5 w-1.5 rounded-full bg-spectral" /> : null}
                        </span>
                        {displayName(candidate)}
                      </span>
                      <span className={`font-semibold ${isSelected ? 'text-spectral-soft' : 'text-ash'}`}>{pct}%</span>
                    </span>
                    <span className="meter block" aria-hidden="true">
                      <i style={{ width: `${pct}%`, background: 'var(--spectral)' }} />
                    </span>
                    {candidate.evidence.length > 0 ? (
                      <span className="text-xs text-ash">{candidate.evidence.join(' · ')}</span>
                    ) : null}
                  </label>
                );
              })}
            </fieldset>
            {others.length > 0 ? (
              <div className="flex flex-col gap-2">
                <label htmlFor={selectId} className="lbl">
                  Or choose another format
                </label>
                <select
                  id={selectId}
                  value={chosenCandidate === null && selected ? `${selected.handlerId}:${selected.formatId}` : ''}
                  onChange={(event) => {
                    const option = others.find((f) => `${f.handlerId}:${f.formatId}` === event.target.value);
                    if (option) {
                      onSelect?.({
                        handlerId: option.handlerId,
                        formatId: option.formatId,
                        confidence: 0,
                        evidence: ['chosen by hand; no signature for this format was found'],
                        formatName: option.name,
                        era: option.era,
                        endOfLife: option.endOfLife,
                      });
                    }
                  }}
                  className="min-h-[44px] max-w-[420px] border border-ghost bg-surface px-3 font-mono text-sm text-bone"
                >
                  <option value="">Not one of these</option>
                  {others.map((f) => (
                    <option key={`${f.handlerId}:${f.formatId}`} value={`${f.handlerId}:${f.formatId}`}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {era ? <Lifespan era={era} endOfLife={endOfLife} /> : null}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn w-full md:w-auto" disabled={!selected} onClick={() => onResurrect?.()}>
                {selected ? `Resurrect as ${formatTag(selected.formatId)}` : 'Resurrect'}
              </button>
              <button type="button" className="btn btn-ghost w-full md:w-auto" onClick={() => onExhumeAnother?.()}>
                Exhume another
              </button>
            </div>
            {!selected ? <p className="text-xs text-muted">Pick a format above to resurrect the file.</p> : null}
          </>
        ) : null}

        {mode === 'unidentified' ? (
          <div className="panel flex flex-col gap-4 border-ember p-[26px]" aria-label="Unidentified" role="region">
            <p className="lbl text-ember">Phase 03 · Autopsy</p>
            <h1 className="disp text-[30px] leading-[1.1]">Nothing here is confident enough to name.</h1>
            <p className="text-ash">
              {sizeBytes === 0
                ? 'This file is empty. Zero bytes leave nothing to identify.'
                : 'No handler scored 50% or higher. Random bytes, empty files and one-byte files never produce a confident match, by design.'}
            </p>
            <ul className="flex flex-col gap-1.5 text-[13px]">
              {sizeBytes < 2 ? (
                <li className="flex gap-2">
                  <Mark kind="no" />
                  The file is {formatBytes(sizeBytes)} long
                </li>
              ) : (
                <>
                  <li className="flex gap-2">
                    <Mark kind="no" />
                    No known signature at the head, offset 1080 or tail
                  </li>
                  <li className="flex gap-2">
                    <Mark kind="no" />
                    {extensionOf(filename) ? `No handler reads the .${extensionOf(filename)} extension` : 'No extension hint'}
                  </li>
                </>
              )}
              <li className="flex gap-2">
                <Mark kind="dash" />
                Best guess: none above 50%
              </li>
            </ul>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn w-full md:w-auto" onClick={() => onExhumeAnother?.()}>
                Exhume another
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}

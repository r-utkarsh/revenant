---
inclusion: always
---
# Tech
- Vite + React 18 + TypeScript (strict) + Tailwind + Zustand, Vitest. Plain Tailwind utility classes and native elements; no shadcn/ui or Radix component library (approved 2026-11-23, to keep the dependency and supply-chain surface small).
- Decoding runs in a Web Worker unless `handler.needsMainThread` is true, in which case `src/core/decode-main.ts` runs it on the main thread behind the same signature and error handling.
- No runtime network calls except the optional, consent-gated, user-initiated POST to same-origin /api/note. Fonts, WASM and Ruffle are self-hosted.
- Ask before adding a dependency and record its licence in NOTICE.md. Pre-approved: Ruffle, SheetJS, a libopenmpt wrapper.
- Scripts: npm run dev | build | typecheck | test | test:handlers | lint | fixtures:build | fixtures:verify
- Node 20+ (`engines`), npm; CI runs the full gate on Node 20 and 24. Prefer named exports. No any without a comment.
- Fixtures are self-made and deterministic: never download a sample file; add a writer to scripts/fixtures/writers/ and run fixtures:build.

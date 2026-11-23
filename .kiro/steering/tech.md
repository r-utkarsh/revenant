---
inclusion: always
---
# Tech
- Vite + React 18 + TypeScript (strict) + Tailwind + shadcn/ui primitives, Zustand, Vitest.
- Decoding runs in a Web Worker unless handler.needsMainThread is true.
- No runtime network calls except the optional, consent-gated, user-initiated POST to same-origin /api/note. Fonts, WASM and Ruffle are self-hosted.
- Ask before adding a dependency and record its licence in NOTICE.md. Pre-approved: Ruffle, SheetJS, a libopenmpt wrapper.
- Scripts: npm run dev | build | typecheck | test | test:handlers | lint
- Node 20+, npm. Prefer named exports. No any without a comment.

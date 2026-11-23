---
inclusion: always
---
# Structure
- src/core is the frozen contract (types, registry, identify, worker). Never edit it inside a handler task.
- src/handlers/<id>/ holds index.ts, sniff.ts, decode.ts, View.tsx, exporters.ts and *.test.ts. Handlers auto-register through import.meta.glob.
- src/ui holds components only. State lives in src/state/store.ts.
- fixtures/<format>/ holds sample files; each is listed in fixtures/MANIFEST.json.
- Names: PascalCase components, camelCase functions, kebab-case folders, tests next to the code.

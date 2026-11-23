---
inclusion: fileMatch
fileMatchPattern: "src/handlers/**/*"
---
# Handler contract
- Implement Handler from src/core/types.ts exactly. Do not widen or change it.
- sniff() is synchronous, cheap, reads only the probe, never throws, and follows the confidence rules: extension alone never above 0.6; 0.9 or more needs signature plus structural check.
- decode() honours ctx.signal, calls ctx.progress, and throws RevenantError with a code. Never swallow errors.
- Every decode returns fidelity and losses. Be honest; an empty losses array must be earned.
- No network access, no global state, no imports from other handlers.
- Before writing any binary parser, inspect real fixture bytes with the revenant-bytes MCP tools (hexdump, read_struct). Never guess offsets.
- Tests: sniff positive and negative cases, a golden test per fixture, a corrupt-file test.
- Done means: tasks checked, fixtures in MANIFEST.json, README format row, one docs/KIRO_LOG.md entry.

# Architecture

See BLUEPRINT.md section 3 for the Mermaid diagram.

## Key decisions

- **Static SPA, no backend:** judges need no keys or logins, files stay private, deploy is free and reliable.
- **Handlers describe themselves** via sniff() + format metadata; adding a format means adding one folder.
- **Two-stage decode/view:** decode is pure, testable and worker-safe; View is React.
- **Main-thread exceptions:** Ruffle (needs the DOM) and tracker audio (AudioContext) set needsMainThread.
- **Metadata-only persistence:** the Morgue stores names, hashes and formats, never file bytes.

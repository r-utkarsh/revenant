// Auto-registers all handlers via import.meta.glob.
// Each handler's index.ts must call register(handler) from src/core/registry.
const mods = import.meta.glob('./*/index.ts', { eager: true });
// mods is consumed for its side-effects (each module calls register on import).
void mods;

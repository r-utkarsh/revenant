import type { Handler } from './types.ts';

const registry = new Map<string, Handler>();

export function register(handler: Handler): void {
  if (registry.has(handler.id)) {
    throw new Error(`Handler '${handler.id}' is already registered`);
  }
  registry.set(handler.id, handler);
}

export function getHandler(id: string): Handler | undefined {
  return registry.get(id);
}

export function getAllHandlers(): Handler[] {
  return [...registry.values()];
}

import { validSystem } from "./inspection.ts";

export const DEFAULT_SYSTEM = "x86_64-linux";

const COMMON_SYSTEMS = [
  DEFAULT_SYSTEM,
  "aarch64-linux",
  "x86_64-darwin",
  "aarch64-darwin",
];

/** The system that a new search uses: the configured one when it is usable. */
export function defaultSearchSystem(configured: string | undefined): string {
  return configured && validSystem(configured) ? configured : DEFAULT_SYSTEM;
}

/** The common systems, followed by any other valid system in use. */
export function systemOptions(...inUse: string[]): string[] {
  return Array.from(new Set([...COMMON_SYSTEMS, ...inUse.filter(validSystem)]));
}

import * as z from "zod";
import { validSystem } from "./inspection.ts";

// The router decodes JSON-like values, so a hand-written `?search=7zip` stays
// text while `?search=7` arrives as a number.
const text = z
  .union([z.string(), z.number(), z.boolean()])
  .transform(String)
  .pipe(z.string().max(1024))
  .transform((value) => value || undefined)
  .optional()
  .catch(undefined);

const flag = z
  .boolean()
  .transform((value) => value || undefined)
  .optional()
  .catch(undefined);

export const INSTALL_TABS = ["profile", "nixos", "shell", "env"] as const;
export type InstallTab = (typeof INSTALL_TABS)[number];
export const DEFAULT_INSTALL_TAB: InstallTab = "profile";

/** `/`: the submitted search, and what is shown of its results. */
export const packageSearchParams = z.object({
  search: text,
  system: z.string().refine(validSystem).optional().catch(undefined),
  filter: text,
  selected: text,
  tab: z
    .enum(INSTALL_TABS)
    .transform((tab) => (tab === DEFAULT_INSTALL_TAB ? undefined : tab))
    .optional()
    .catch(undefined),
});

/** `/profile`: whether the generation history is open. */
export const profileSearchParams = z.object({
  showHistory: flag,
});

/** `/store`: whether the GC roots are open, and their filter. */
export const storeSearchParams = z.object({
  showRoots: flag,
  filter: text,
});

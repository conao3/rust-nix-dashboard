import * as z from "zod";

export const nixPackageSchema = z.looseObject({
  pname: z.string(),
  version: z.string(),
  description: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  longDescription: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  homepage: z.string().optional(),
  license: z.string().optional(),
  platforms: z.array(z.string()).optional(),
});

export const searchResultsSchema = z.record(z.string(), nixPackageSchema);

export interface NixPackage {
  pname: string;
  version: string;
  description?: string;
  longDescription?: string;
  homepage?: string;
  license?: string;
  platforms?: string[];
}

export type NixSearchResults = Record<string, NixPackage>;

export interface NixPackageLicense {
  label: string;
  shortName?: string;
  spdxId?: string;
  fullName?: string;
  url?: string;
  free?: boolean;
  redistributable?: boolean;
  deprecated?: boolean;
}

export interface NixPackageMaintainer {
  name?: string;
  email?: string;
  github?: string;
  githubId?: number;
  matrix?: string;
}

export const rawPackageDetailSchema = z.looseObject({
  name: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  description: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  longDescription: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  homepage: z.unknown().optional(),
  license: z.unknown().optional(),
  platforms: z.unknown().optional(),
  changelog: z.unknown().optional(),
  mainProgram: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  available: z
    .boolean()
    .nullish()
    .transform((value) => value ?? undefined),
  broken: z
    .boolean()
    .nullish()
    .transform((value) => value ?? undefined),
  insecure: z
    .boolean()
    .nullish()
    .transform((value) => value ?? undefined),
  unfree: z
    .boolean()
    .nullish()
    .transform((value) => value ?? undefined),
  unsupported: z
    .boolean()
    .nullish()
    .transform((value) => value ?? undefined),
});

export interface NixPackageDetail {
  name?: string;
  description?: string;
  longDescription?: string;
  homepages: string[];
  licenses: NixPackageLicense[];
  platforms: string[];
  changelogs: string[];
  mainProgram?: string;
  available?: boolean;
  broken?: boolean;
  insecure?: boolean;
  unfree?: boolean;
  unsupported?: boolean;
}

export interface NixDerivationOutput {
  path?: string;
  hash?: string;
  method?: string;
}

export interface NixDerivationInputDrv {
  dynamicOutputs: Record<string, unknown>;
  outputs: string[];
}

export interface NixDerivationInputs {
  drvs: Record<string, NixDerivationInputDrv>;
  srcs: string[];
}

export interface NixDerivation {
  name: string;
  system: string;
  builder: string;
  args: string[];
  env: Record<string, string>;
  inputs: NixDerivationInputs;
  outputs: Record<string, NixDerivationOutput>;
  version: number;
}

export interface NixDerivationShowResult {
  derivations: Record<string, NixDerivation>;
  version: number;
}

export const derivationNodeSchema = z.looseObject({
  name: z.string(),
  system: z.string(),
  inputs: z.looseObject({
    drvs: z.record(z.string(), z.unknown()),
  }),
});

export const derivationsSchema = z.looseObject({
  derivations: z.record(z.string(), derivationNodeSchema),
});

export type NixParsedDerivations = z.infer<typeof derivationsSchema>;

export const profileElementSchema = z.looseObject({
  active: z.boolean(),
  priority: z.number().default(5),
  storePaths: z.array(z.string()).default([]),
});

export const profileListSchema = z.looseObject({
  elements: z.record(z.string(), profileElementSchema).default({}),
  version: z.number().default(3),
});

export type NixProfileElement = z.infer<typeof profileElementSchema>;
export type NixProfileListResult = z.infer<typeof profileListSchema>;

export const storeStatsSchema = z.object({
  usedBytes: z.number().nonnegative(),
  storePathCount: z.number().int().nonnegative(),
});

export type NixStoreStats = z.infer<typeof storeStatsSchema>;

export const gcRootsCategorySchema = z.object({
  count: z.number().int().nonnegative(),
  items: z.array(z.string()),
});

export const gcRootsSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  ignoredLines: z.number().int().nonnegative().optional(),
  categories: z.record(z.string(), gcRootsCategorySchema),
});

export type NixGcRootsCategory = z.infer<typeof gcRootsCategorySchema>;
export type NixGcRootsSummary = z.infer<typeof gcRootsSummarySchema>;

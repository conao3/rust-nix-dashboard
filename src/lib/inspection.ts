import Anser from "anser";
import {
  rawPackageDetailSchema,
  type NixGcRootsSummary,
  type NixPackageDetail,
  type NixPackageLicense,
  type NixParsedDerivations,
  type NixSearchResults,
} from "../types/nix.ts";
import { formatInvokeError } from "./errors.ts";

export { formatInvokeError };

const NIX_STORE_HASH_PREFIX = /^[0-9abcdfghijklmnpqrsvwxyz]{32}-/;
const VALID_ATTR_SEGMENT = /^[a-zA-Z0-9_'-]+$/;
const UNQUOTED_NIX_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_'-]*$/;
const NIX_RESERVED_WORDS = new Set([
  "assert",
  "else",
  "if",
  "in",
  "inherit",
  "let",
  "or",
  "rec",
  "then",
  "with",
]);

export function validSystem(system: string): boolean {
  if (system.length === 0 || system.length > 80 || !system.includes("-")) {
    return false;
  }
  return system
    .split("-")
    .every((part) => part.length > 0 && /^[a-zA-Z0-9_]+$/.test(part));
}

type SearchRow = NixSearchResults[string] & { id: string; key: string };

export function filterSearchResults(results: NixSearchResults, filter: string) {
  const rows = Object.entries(results).map(([key, pkg]) => ({
    ...pkg,
    id: key,
    key,
  }));
  return filterSearchRows(rows, filter).sort(
    (a, b) => a.pname.localeCompare(b.pname) || a.key.localeCompare(b.key),
  );
}

/** Filters rows of `filterSearchResults` in order, without sorting again. */
export function filterSearchRows(
  rows: SearchRow[],
  filter: string,
): SearchRow[] {
  const needle = filter.trim().toLowerCase();
  return rows.filter(({ key, pname, version, description }) =>
    [key, pname, version, description ?? ""].some((value) =>
      value.toLowerCase().includes(needle),
    ),
  );
}

export function filterGcRoots(summary: NixGcRootsSummary, filter: string) {
  const needle = filter.trim().toLowerCase();
  return Object.entries(summary.categories)
    .map(([name, category]) => {
      if (!needle) return { name, ...category };
      const items = category.items.filter((item) =>
        item.toLowerCase().includes(needle),
      );
      return { name, items, count: items.length };
    })
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function externalWebUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export function packageAttribute(key: string): string | undefined {
  if (key.length === 0 || key.length > 1024) {
    return undefined;
  }

  let attribute = key;
  if (key.startsWith("legacyPackages.") || key.startsWith("packages.")) {
    const firstDot = key.indexOf(".");
    const secondDot = key.indexOf(".", firstDot + 1);
    if (secondDot === -1) {
      return undefined;
    }
    const system = key.slice(firstDot + 1, secondDot);
    const rest = key.slice(secondDot + 1);
    if (!validSystem(system) || rest.length === 0) {
      return undefined;
    }
    attribute = rest;
  }

  const segments = attribute.split(".");
  return segments.every((segment) => VALID_ATTR_SEGMENT.test(segment))
    ? attribute
    : undefined;
}

function quoteNixString(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\$\{/g, "\\${");
  return `"${escaped}"`;
}

export function nixAttributePath(attribute: string): string {
  return attribute
    .split(".")
    .map((segment) =>
      UNQUOTED_NIX_IDENTIFIER.test(segment) && !NIX_RESERVED_WORDS.has(segment)
        ? segment
        : quoteNixString(segment),
    )
    .join(".");
}

export function shellArgument(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

export function ansiToPlainText(value: string): string {
  return Anser.ansiToText(value);
}

export function formatLineList(items: readonly string[] | undefined): string {
  return (items ?? []).join("\n");
}

export function parseLineList(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function normalizeExternalUrls(raw: unknown): string[] {
  const seen = new Set<string>();
  function visit(item: unknown) {
    if (typeof item === "string") {
      const valid = externalWebUrl(item.trim());
      if (valid) seen.add(valid);
      return;
    }
    if (Array.isArray(item)) {
      for (const entry of item) {
        visit(entry);
      }
    }
  }
  visit(raw);
  return Array.from(seen);
}

export function normalizeLicenses(raw: unknown): NixPackageLicense[] {
  const result: NixPackageLicense[] = [];

  function visit(item: unknown) {
    if (item === null || item === undefined) return;
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) {
        result.push({ label: trimmed, fullName: trimmed });
      }
      return;
    }
    if (Array.isArray(item)) {
      for (const entry of item) {
        visit(entry);
      }
      return;
    }
    if (typeof item === "object") {
      const record = item as Record<string, unknown>;
      const fullName =
        typeof record.fullName === "string" && record.fullName.trim()
          ? record.fullName.trim()
          : undefined;
      const spdxId =
        typeof record.spdxId === "string" && record.spdxId.trim()
          ? record.spdxId.trim()
          : undefined;
      const shortName =
        typeof record.shortName === "string" && record.shortName.trim()
          ? record.shortName.trim()
          : undefined;
      const url = externalWebUrl(record.url);
      const free = typeof record.free === "boolean" ? record.free : undefined;
      const redistributable =
        typeof record.redistributable === "boolean"
          ? record.redistributable
          : undefined;
      const deprecated =
        typeof record.deprecated === "boolean" ? record.deprecated : undefined;
      const label = fullName ?? spdxId ?? shortName;
      if (label) {
        result.push({
          label,
          shortName,
          spdxId,
          fullName,
          url,
          free,
          redistributable,
          deprecated,
        });
      }
    }
  }

  visit(raw);
  return result;
}

function summarizePlatformRecord(
  record: Record<string, unknown>,
): string | undefined {
  if (typeof record.system === "string" && record.system.trim()) {
    return record.system.trim();
  }
  if (typeof record.name === "string" && record.name.trim()) {
    return record.name.trim();
  }
  const parts: string[] = [];
  for (const key of ["cpu", "kernel", "abi", "parsed"]) {
    const field = record[key];
    if (typeof field === "string" && field.trim()) {
      parts.push(`${key}:${field.trim()}`);
    } else if (
      typeof field === "object" &&
      field !== null &&
      typeof (field as Record<string, unknown>).name === "string"
    ) {
      const nestedName = (
        (field as Record<string, unknown>).name as string
      ).trim();
      if (nestedName) {
        parts.push(`${key}:${nestedName}`);
      }
    }
  }
  if (parts.length > 0) {
    return parts.join(", ");
  }
  const keys = Object.keys(record)
    .filter((key) => !key.startsWith("_"))
    .sort();
  return keys.length > 0 ? `{${keys.join(", ")}}` : undefined;
}

export function normalizePlatforms(raw: unknown): string[] {
  const seen = new Set<string>();

  function visit(item: unknown) {
    if (item === null || item === undefined) return;
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) seen.add(trimmed);
      return;
    }
    if (Array.isArray(item)) {
      for (const entry of item) {
        visit(entry);
      }
      return;
    }
    if (typeof item === "object") {
      const summary = summarizePlatformRecord(item as Record<string, unknown>);
      if (summary) seen.add(summary);
    }
  }

  visit(raw);
  return Array.from(seen);
}

export function parsePackageDetail(raw: unknown): NixPackageDetail {
  const parsed = rawPackageDetailSchema.parse(raw);
  return {
    name: parsed.name,
    description: parsed.description,
    longDescription: parsed.longDescription,
    homepages: normalizeExternalUrls(parsed.homepage),
    licenses: normalizeLicenses(parsed.license),
    platforms: normalizePlatforms(parsed.platforms),
    changelogs: normalizeExternalUrls(parsed.changelog),
    mainProgram: parsed.mainProgram,
    available: parsed.available,
    broken: parsed.broken,
    insecure: parsed.insecure,
    unfree: parsed.unfree,
    unsupported: parsed.unsupported,
  };
}

export function extractPackageName(drvPath: string): string {
  const parts = drvPath.split("/");
  const lastPart = parts[parts.length - 1] ?? drvPath;
  return lastPart.replace(NIX_STORE_HASH_PREFIX, "").replace(/\.drv$/, "");
}

function drvBasename(drvPath: string): string {
  const parts = drvPath.split("/");
  return parts[parts.length - 1] ?? drvPath;
}

function matchesPreferredPname(
  drvPath: string,
  drvName: string,
  preferredPname: string,
): boolean {
  const extracted = extractPackageName(drvPath);
  return (
    drvName === preferredPname ||
    drvName.startsWith(`${preferredPname}-`) ||
    extracted === preferredPname ||
    extracted.startsWith(`${preferredPname}-`)
  );
}

export interface DependencyTreeModel {
  drvPath: string;
  name: string;
  system: string;
  inputs: Array<{
    id: string;
    drvPath: string;
    name: string;
  }>;
}

export function buildDependencyTreeModel(
  drvResult: NixParsedDerivations | null | undefined,
  preferredPname?: string,
): DependencyTreeModel | null {
  if (!drvResult) return null;

  const entries = Object.entries(drvResult.derivations);
  if (entries.length === 0) return null;

  const referenced = new Set<string>();
  for (const [parentPath, drv] of entries) {
    const parentBase = drvBasename(parentPath);
    for (const childPath of Object.keys(drv.inputs.drvs)) {
      const childBase = drvBasename(childPath);
      if (childPath !== parentPath && childBase !== parentBase) {
        referenced.add(childPath);
        referenced.add(childBase);
      }
    }
  }

  const rootCandidates = entries.filter(
    ([drvPath]) =>
      !referenced.has(drvPath) && !referenced.has(drvBasename(drvPath)),
  );
  const pool = (rootCandidates.length > 0 ? rootCandidates : entries).sort(
    ([pathA], [pathB]) => (pathA < pathB ? -1 : pathA > pathB ? 1 : 0),
  );

  const selected =
    (preferredPname
      ? pool.find(([drvPath, drv]) =>
          matchesPreferredPname(drvPath, drv.name, preferredPname),
        )
      : undefined) ?? pool[0];

  const [mainDrvPath, mainDrv] = selected;
  const inputs = Object.keys(mainDrv.inputs.drvs).map((drvPath, idx) => ({
    id: `${drvPath}-${idx}`,
    drvPath,
    name: extractPackageName(drvPath),
  }));

  return {
    drvPath: mainDrvPath,
    name: mainDrv.name,
    system: mainDrv.system,
    inputs,
  };
}
